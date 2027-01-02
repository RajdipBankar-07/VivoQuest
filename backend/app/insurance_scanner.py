"""ClamAV malware scanning, document structure validation, and private quarantine workflow."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import hashlib
from pathlib import Path
import secrets
import socket
import struct
from typing import Tuple

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .config import settings
from .models import InsuranceDocument, InsuranceDocumentScanJob, Patient

QUARANTINE_DIR = Path(__file__).resolve().parent.parent / "private_uploads" / "insurance_quarantine"
CLEAN_INSURANCE_DIR = Path(__file__).resolve().parent.parent / "private_uploads" / "insurance"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def sanitize_filename(filename: str) -> str:
    raw = (filename or "document").replace("\\", "/").split("/")[-1].strip()
    if ".." in (filename or "") or not raw:
        raise HTTPException(status_code=422, detail="Invalid filename.")
    safe = "".join(ch if ch.isalnum() or ch in ("-", "_", ".") else "_" for ch in raw)
    return safe[:180] or "document"


def validate_document_structure(data: bytes, filename: str, content_type: str) -> tuple[str, str]:
    """Validate extension, MIME type, size, binary magic bytes, and structural integrity."""
    safe_name = sanitize_filename(filename)
    ext = Path(safe_name).suffix.lower()
    mime = (content_type or "").split(";")[0].strip().lower()

    allowed = {
        "application/pdf": {".pdf"},
        "image/jpeg": {".jpg", ".jpeg"},
        "image/png": {".png"},
    }
    if mime not in allowed:
        raise HTTPException(status_code=422, detail="Only PDF, JPEG, and PNG files are allowed.")
    if ext and ext not in allowed[mime]:
        raise HTTPException(status_code=422, detail="File extension does not match declared MIME type.")
    if not data or len(data) < 8:
        raise HTTPException(status_code=422, detail="Uploaded file is empty or too small.")
    if len(data) > int(settings.clamav_max_scan_bytes):
        raise HTTPException(status_code=422, detail="File exceeds 10 MB maximum size.")

    if mime == "application/pdf":
        if not data.startswith(b"%PDF-"):
            raise HTTPException(status_code=422, detail="Invalid PDF binary signature.")
        if len(data) > 64 and b"%%EOF" not in data[-2048:] and b"/Root" not in data[:4096]:
            raise HTTPException(status_code=422, detail="Malformed PDF structure.")
        # Reject dangerous embedded PDF actions
        lower_head = data.lower()
        if b"/launch" in lower_head or b"/javascript" in lower_head or b"/js " in lower_head:
            raise HTTPException(status_code=422, detail="PDF contains unsupported active scripts or launch actions.")
    elif mime == "image/jpeg":
        if not data.startswith(b"\xff\xd8\xff") or not data.endswith(b"\xff\xd9"):
            raise HTTPException(status_code=422, detail="Invalid or truncated JPEG image.")
    elif mime == "image/png":
        if not data.startswith(b"\x89PNG\r\n\x1a\n") or b"IEND" not in data[-64:]:
            raise HTTPException(status_code=422, detail="Invalid or truncated PNG image.")

    return safe_name, mime


class ClamAVClient:
    """ClamAV daemon client using native INSTREAM protocol over private TCP."""

    def __init__(self, host: str | None = None, port: int | None = None, timeout: float | None = None):
        self.host = (host or settings.clamav_host or "localhost").strip()
        self.port = int(port or settings.clamav_port or 3310)
        self.timeout = float(timeout or settings.clamav_timeout_seconds or 15.0)

    def ping(self) -> bool:
        try:
            with socket.create_connection((self.host, self.port), timeout=min(5.0, self.timeout)) as sock:
                sock.sendall(b"zPING\0")
                resp = sock.recv(64)
                return b"PONG" in resp
        except Exception:
            return False

    def version_info(self) -> dict:
        """Query ClamAV daemon version and signature database timestamp."""
        try:
            with socket.create_connection((self.host, self.port), timeout=min(5.0, self.timeout)) as sock:
                sock.sendall(b"zVERSION\0")
                raw = sock.recv(256).decode("utf-8", errors="ignore").strip("\x00\r\n ")
            # Example: "ClamAV 1.4.7/28228/Fri Jan  1 06:25:12 2027"
            parts = [p.strip() for p in raw.split("/", 2)]
            return {
                "raw": raw,
                "engine": parts[0] if len(parts) > 0 else "",
                "signature_version": parts[1] if len(parts) > 1 else "",
                "signature_timestamp": parts[2] if len(parts) > 2 else "",
            }
        except Exception as exc:
            return {"raw": "", "engine": "", "signature_version": "", "signature_timestamp": "", "error": str(exc)[:120]}

    def is_signature_fresh(self) -> Tuple[bool, dict]:
        """Verify that ClamAV signature database timestamp is within clamav_max_signature_age_days."""
        ver = self.version_info()
        ts_raw = (ver.get("signature_timestamp") or "").strip()
        if not ts_raw:
            return (False, ver)
        try:
            # Example: "Fri Jan  1 06:25:12 2027"
            normalized = " ".join(ts_raw.split())
            sig_dt = datetime.strptime(normalized, "%a %b %d %H:%M:%S %Y").replace(tzinfo=timezone.utc)
            age = _utcnow() - sig_dt
            max_age = timedelta(days=int(getattr(settings, "clamav_max_signature_age_days", 7)))
            return (age <= max_age, ver)
        except Exception:
            return (False, ver)

    def scan_bytes(self, data: bytes) -> Tuple[str, str]:
        """Return (status, detail): ('clean', ''), ('malware_detected', '<sig>'), or ('scan_failed', '<err>')."""
        if not settings.clamav_enabled:
            return ("scan_failed", "Scanner disabled by configuration")
        if len(data) > int(settings.clamav_max_scan_bytes):
            return ("scan_failed", "Payload exceeds max scan size")
        fresh, ver = self.is_signature_fresh()
        if not fresh:
            return (
                "scan_failed",
                f"ClamAV signature database stale or unavailable ({ver.get('signature_timestamp') or 'unknown'})",
            )
        try:
            with socket.create_connection((self.host, self.port), timeout=self.timeout) as sock:
                sock.settimeout(self.timeout)
                sock.sendall(b"zINSTREAM\0")
                chunk_size = 65536
                for i in range(0, len(data), chunk_size):
                    chunk = data[i : i + chunk_size]
                    sock.sendall(struct.pack("!I", len(chunk)) + chunk)
                sock.sendall(struct.pack("!I", 0))
                raw = sock.recv(1024).decode("utf-8", errors="replace").strip("\x00\r\n ")
                if raw.endswith("OK"):
                    return ("clean", "")
                if "FOUND" in raw:
                    sig = raw.replace("stream:", "").replace("FOUND", "").strip()
                    return ("malware_detected", sig[:150] or "Malware.Detected")
                return ("scan_failed", raw[:200] or "Unexpected scanner response")
        except Exception as exc:
            return ("scan_failed", str(exc)[:200])


def store_in_quarantine(data: bytes) -> str:
    QUARANTINE_DIR.mkdir(parents=True, exist_ok=True)
    key = f"q_{secrets.token_hex(16)}"
    (QUARANTINE_DIR / key).write_bytes(data)
    return key


def read_quarantine_bytes(quarantine_key: str) -> bytes | None:
    if not quarantine_key:
        return None
    p = QUARANTINE_DIR / Path(quarantine_key).name
    return p.read_bytes() if p.exists() else None


def promote_from_quarantine(quarantine_key: str) -> str:
    CLEAN_INSURANCE_DIR.mkdir(parents=True, exist_ok=True)
    q_path = QUARANTINE_DIR / Path(quarantine_key).name
    if not q_path.exists():
        raise FileNotFoundError("Quarantined file missing")
    clean_key = f"ins_{secrets.token_hex(16)}"
    (CLEAN_INSURANCE_DIR / clean_key).write_bytes(q_path.read_bytes())
    try:
        q_path.unlink()
    except Exception:
        pass
    return clean_key


def run_document_scan(db: Session, doc: InsuranceDocument, job: InsuranceDocumentScanJob | None = None) -> str:
    """Scan a quarantined InsuranceDocument and update its status fail-closed."""
    now = _utcnow()
    if job is None:
        job = (
            db.query(InsuranceDocumentScanJob)
            .filter(
                InsuranceDocumentScanJob.document_id == doc.id,
                InsuranceDocumentScanJob.version_number == doc.version_number,
            )
            .order_by(InsuranceDocumentScanJob.id.desc())
            .first()
        )
    if not job:
        job = InsuranceDocumentScanJob(
            document_id=doc.id,
            sha256_hash=doc.sha256_hash,
            version_number=doc.version_number,
            status="scanning",
        )
        db.add(job)
        db.flush()

    doc.malware_scan_status = "scanning"
    doc.malware_scan_attempts = int(doc.malware_scan_attempts or 0) + 1
    job.status = "scanning"
    job.attempt_count = int(job.attempt_count or 0) + 1
    job.started_at = now
    db.flush()

    raw_bytes = read_quarantine_bytes(doc.quarantine_storage_key)
    if raw_bytes is None and doc.local_storage_key:
        p = CLEAN_INSURANCE_DIR / Path(doc.local_storage_key).name
        if not p.exists():
            p = Path(__file__).resolve().parent.parent / "private_uploads" / Path(doc.local_storage_key).name
        if p.exists():
            raw_bytes = p.read_bytes()

    if raw_bytes is None:
        doc.malware_scan_status = "scan_failed"
        doc.malware_last_error = "Stored document bytes unavailable for scanning"
        job.status = "scan_failed"
        job.last_error = doc.malware_last_error
        db.flush()
        return doc.malware_scan_status

    actual_hash = hashlib.sha256(raw_bytes).hexdigest()
    if doc.sha256_hash and actual_hash != doc.sha256_hash:
        doc.malware_scan_status = "quarantined"
        doc.malware_last_error = "Integrity hash mismatch (TOCTOU guard)"
        job.status = "quarantined"
        job.last_error = doc.malware_last_error
        db.flush()
        return doc.malware_scan_status

    status, detail = ClamAVClient().scan_bytes(raw_bytes)
    doc.malware_scan_engine = "clamav"
    doc.malware_scanned_at = _utcnow()

    if status == "clean":
        if doc.quarantine_storage_key and not doc.local_storage_key:
            doc.local_storage_key = promote_from_quarantine(doc.quarantine_storage_key)
        doc.malware_scan_status = "clean"
        doc.malware_signature = ""
        doc.malware_last_error = ""
        job.status = "clean"
        job.completed_at = _utcnow()
        job.last_error = ""
    elif status == "malware_detected":
        doc.malware_scan_status = "malware_detected"
        doc.malware_signature = detail
        doc.malware_last_error = "Blocked by malware scanner"
        doc.local_storage_key = ""  # Ensure never promoted to clean storage
        job.status = "malware_detected"
        job.completed_at = _utcnow()
        job.last_error = detail
        # Notify patient safely (without exposing internal malware signature)
        pat = db.query(Patient).filter(Patient.id == doc.patient_id).first()
        if pat and pat.patient_user_id:
            from .insurance_notifications import emit_insurance_event
            from .models import User
            u = db.query(User).filter(User.id == pat.patient_user_id).first()
            if u:
                emit_insurance_event(
                    db,
                    event_type="insurance.document.rejected",
                    event_ref=f"doc_malware_{doc.id}",
                    recipients=[(u, "patient")],
                    entity_type="insurance_document",
                    entity_id=doc.id,
                    navigation_target=f"insurance_documents:{doc.policy_id or ''}:{doc.claim_id or ''}",
                )
    else:
        doc.malware_last_error = detail
        if job.attempt_count >= int(job.max_attempts or 3):
            doc.malware_scan_status = "quarantined"
            job.status = "quarantined"
        else:
            doc.malware_scan_status = "scan_failed"
            job.status = "scan_failed"
            job.next_retry_at = _utcnow() + timedelta(seconds=60 * job.attempt_count)
        job.last_error = detail

    db.flush()
    return doc.malware_scan_status


def dispatch_scan_jobs(db: Session, limit: int = 20) -> dict[str, int]:
    """Recover stale scanning jobs and process pending/failed scan jobs."""
    now = _utcnow()
    stale_cutoff = now - timedelta(minutes=5)
    db.query(InsuranceDocumentScanJob).filter(
        InsuranceDocumentScanJob.status == "scanning",
        InsuranceDocumentScanJob.started_at <= stale_cutoff,
    ).update({"status": "pending_scan"}, synchronize_session=False)

    jobs = (
        db.query(InsuranceDocumentScanJob)
        .filter(
            InsuranceDocumentScanJob.status.in_(("pending_scan", "scan_failed")),
            InsuranceDocumentScanJob.next_retry_at <= now,
        )
        .order_by(InsuranceDocumentScanJob.id.asc())
        .limit(limit)
        .with_for_update(skip_locked=True)
        .all()
    )
    clean_n = 0
    blocked_n = 0
    for job in jobs:
        doc = db.query(InsuranceDocument).filter(InsuranceDocument.id == job.document_id).first()
        if not doc:
            job.status = "quarantined"
            job.last_error = "Document record not found"
            continue
        res = run_document_scan(db, doc, job=job)
        if res == "clean":
            clean_n += 1
        else:
            blocked_n += 1
    db.commit()
    return {"clean": clean_n, "blocked_or_pending": blocked_n}


def backfill_legacy_document_scans(db: Session, limit: int = 50) -> int:
    """Create scan jobs for legacy InsuranceDocument rows lacking a clean scan result."""
    legacy_docs = (
        db.query(InsuranceDocument)
        .filter(InsuranceDocument.malware_scan_status.in_(("", "pending_scan")))
        .order_by(InsuranceDocument.id.asc())
        .limit(limit)
        .all()
    )
    created = 0
    for doc in legacy_docs:
        exists = (
            db.query(InsuranceDocumentScanJob.id)
            .filter(
                InsuranceDocumentScanJob.document_id == doc.id,
                InsuranceDocumentScanJob.version_number == doc.version_number,
            )
            .first()
        )
        if not exists:
            db.add(
                InsuranceDocumentScanJob(
                    document_id=doc.id,
                    sha256_hash=doc.sha256_hash or "",
                    version_number=doc.version_number,
                    status="pending_scan",
                )
            )
            created += 1
    if created:
        db.commit()
    return created
