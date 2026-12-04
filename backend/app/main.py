import base64
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import secrets

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    log_audit,
    require_roles,
    verify_password,
)
from app.care_client import care_client
from app.alerts_service import (
    build_health_analysis_summary,
    build_vital_comparisons,
    ensure_default_thresholds,
    evaluate_visit_report_alerts,
    sync_followup_alert,
    sync_missed_medicine_alerts,
)
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.extractor import extract_plan
from app.pdf_util import build_visit_report_pdf
from app.models import (
    AuditLog,
    CarePlan,
    CareTemplate,
    ClinicalThresholdConfig,
    DoctorNote,
    FamilyConsent,
    HealthAlert,
    LoginAttempt,
    Notification,
    Patient,
    PatientFile,
    PatientMessage,
    Product,
    ProductClick,
    Reminder,
    Role,
    User,
    Visit,
    VisitReport,
)
from app.reminders_util import backfill_approved_plan_reminders, create_reminders_for_plan
from app.seed import seed_roles_and_admin
from app.store_seed import seed_store_products
from app.templates_seed import (
    evaluate_highlight,
    get_combined_fields_for_patient,
    seed_care_templates,
)
from app.vitals_config import VITALS_SAFE_RANGES, is_vital_outside_safe_range


def _ensure_patient_columns() -> None:
    """Add Phase 6/7/8C columns to existing tables if missing."""
    stmts = [
        "ALTER TABLE patients ADD COLUMN IF NOT EXISTS patient_user_id INTEGER REFERENCES users(id)",
        "ALTER TABLE patients ADD COLUMN IF NOT EXISTS assigned_nurse_id INTEGER REFERENCES users(id)",
        "ALTER TABLE patients ADD COLUMN IF NOT EXISTS price_per_visit INTEGER",
        "ALTER TABLE patients ADD COLUMN IF NOT EXISTS total_price INTEGER",
        "ALTER TABLE visits ADD COLUMN IF NOT EXISTS care_encounter_id VARCHAR(64)",
        "ALTER TABLE visits ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ",
        "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_plan BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_tick_reminders BOOLEAN NOT NULL DEFAULT FALSE",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS time_of_day VARCHAR(64) NOT NULL DEFAULT ''",
        "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS end_date VARCHAR(16)",
        "ALTER TABLE patients ADD COLUMN IF NOT EXISTS template_ids_json TEXT NOT NULL DEFAULT '[]'",
        "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN NOT NULL DEFAULT FALSE",
    ]
    with engine.begin() as conn:
        for stmt in stmts:
            conn.execute(text(stmt))
        # Add unique constraint on (plan_id, visit_date) when no duplicates exist
        conn.execute(
            text(
                """
                DO $$
                BEGIN
                    ALTER TABLE visits ADD CONSTRAINT uq_visits_plan_date UNIQUE (plan_id, visit_date);
                EXCEPTION
                    WHEN duplicate_table OR duplicate_object OR unique_violation THEN NULL;
                END $$;
                """
            )
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_patient_columns()
    db = SessionLocal()
    try:
        seed_roles_and_admin(db, hash_password)
        seed_care_templates(db)
        backfill_approved_plan_reminders(db)
        seed_store_products(db)
    finally:
        db.close()
    yield


app = FastAPI(title="VivoQuest Backend", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class CreateUserRequest(BaseModel):
    email: EmailStr
    full_name: str
    password: str
    role: str


@app.get("/health")
def health_check(db: Session = Depends(get_db)):
    """Verify API and PostgreSQL connectivity."""
    db.execute(text("SELECT 1"))
    return {"status": "ok", "database": "connected"}


@app.post("/auth/login")
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Authenticate user with rate limiting, log the attempt, and return a JWT token."""
    ip = request.client.host if request.client else ""
    email_key = body.email.strip().lower()
    window_start = datetime.now(timezone.utc) - timedelta(minutes=settings.login_rate_limit_window_minutes)

    last_success = (
        db.query(LoginAttempt)
        .filter(LoginAttempt.email == email_key, LoginAttempt.success.is_(True), LoginAttempt.attempted_at >= window_start)
        .order_by(LoginAttempt.attempted_at.desc())
        .first()
    )
    since = last_success.attempted_at if last_success else window_start
    recent_failures = (
        db.query(LoginAttempt)
        .filter(
            LoginAttempt.email == email_key,
            LoginAttempt.success.is_(False),
            LoginAttempt.attempted_at >= since,
        )
        .count()
    )
    if recent_failures >= settings.login_rate_limit_attempts:
        log_audit(
            db,
            action="login_rate_limited",
            user_id=None,
            resource="auth",
            details=f"email={email_key}",
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many failed login attempts. Please try again in {settings.login_rate_limit_window_minutes} minutes.",
        )

    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.email == body.email)
        .first()
    )

    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
        db.add(LoginAttempt(email=email_key, success=False))
        db.commit()
        log_audit(
            db,
            action="login_failed",
            user_id=user.id if user else None,
            resource="auth",
            details=f"email={body.email}",
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    db.add(LoginAttempt(email=email_key, success=True))
    db.commit()
    token = create_access_token(user.id, user.role.name)
    log_audit(
        db,
        action="login_success",
        user_id=user.id,
        resource="auth",
        details=f"role={user.role.name}",
        ip_address=ip,
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "role": user.role.name,
        },
    }


@app.get("/auth/me")
def get_me(current_user: User = Depends(get_current_user)):
    """Return the currently authenticated user."""
    return {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "role": current_user.role.name,
    }


@app.post("/admin/users", status_code=status.HTTP_201_CREATED)
def create_user(
    body: CreateUserRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create a user with one of the 5 roles."""
    role = db.query(Role).filter(Role.name == body.role).first()
    if not role:
        raise HTTPException(status_code=400, detail=f"Unknown role: {body.role}")

    if db.query(User).filter(User.email == body.email).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    new_user = User(
        email=body.email,
        full_name=body.full_name,
        password_hash=hash_password(body.password),
        role_id=role.id,
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="user_created",
        user_id=admin.id,
        resource=f"user:{new_user.id}",
        details=f"email={new_user.email}, role={role.name}",
        ip_address=ip,
    )
    return {
        "id": new_user.id,
        "email": new_user.email,
        "full_name": new_user.full_name,
        "role": role.name,
    }


@app.get("/admin/audit-logs")
def list_audit_logs(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list recent audit log entries."""
    logs = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(50).all()
    return [
        {
            "id": entry.id,
            "user_id": entry.user_id,
            "action": entry.action,
            "resource": entry.resource,
            "details": entry.details,
            "ip_address": entry.ip_address,
            "created_at": entry.created_at.isoformat(),
        }
        for entry in logs
    ]


@app.get("/doctor/ping")
def doctor_ping(current_user: User = Depends(require_roles("doctor"))):
    """Doctor-only endpoint for verifying role-based access."""
    return {"status": "ok", "doctor": current_user.email}


class CreatePatientRequest(BaseModel):
    name: str
    age: int | None = None
    year_of_birth: int | None = None
    sex: str
    phone: str
    address: str = ""


@app.post("/admin/patients", status_code=status.HTTP_201_CREATED)
def create_patient(
    body: CreatePatientRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create a patient in CARE and store only our reference in PostgreSQL."""
    if body.age is None and body.year_of_birth is None:
        raise HTTPException(status_code=400, detail="Provide either age or year_of_birth")

    age = body.age if body.age is not None else max(0, datetime.now(timezone.utc).year - body.year_of_birth)
    care_payload = {
        "name": body.name,
        "gender": body.sex,
        "phone_number": body.phone,
        "age": age,
        "address": body.address,
    }

    try:
        care_patient = care_client.create_patient(care_payload)
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"CARE rejected patient creation: {exc.response.text}",
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not reach CARE: {exc}",
        )

    patient_row = Patient(care_patient_id=str(care_patient["id"]), created_by=admin.id)
    db.add(patient_row)
    db.commit()
    db.refresh(patient_row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="patient_created",
        user_id=admin.id,
        resource=f"patient:{patient_row.id}",
        details=f"care_patient_id={patient_row.care_patient_id}",
        ip_address=ip,
    )

    return {
        "id": patient_row.id,
        "care_patient_id": patient_row.care_patient_id,
        "created_by": patient_row.created_by,
        "created_at": patient_row.created_at.isoformat(),
        "name": care_patient.get("name"),
        "sex": care_patient.get("gender"),
        "year_of_birth": care_patient.get("year_of_birth"),
        "phone": care_patient.get("phone_number"),
        "address": care_patient.get("address", ""),
    }


@app.get("/admin/patients")
def list_patients(
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list patients from our DB enriched with CARE patient details."""
    rows = db.query(Patient).order_by(Patient.id.desc()).all()
    items = []
    for row in rows:
        care_data = {}
        try:
            care_data = care_client.get_patient(row.care_patient_id)
        except httpx.HTTPError:
            care_data = {"name": "(CARE unavailable)", "gender": "", "phone_number": "", "address": ""}

        yob = care_data.get("year_of_birth")
        age = (datetime.now(timezone.utc).year - yob) if isinstance(yob, int) else None
        latest_plan = db.query(CarePlan).filter(CarePlan.patient_id == row.id).order_by(CarePlan.id.desc()).first()
        nurse_user = db.query(User).filter(User.id == row.assigned_nurse_id).first() if row.assigned_nurse_id else None
        today_str = datetime.now(timezone.utc).date().isoformat()
        next_visit = (
            db.query(Visit)
            .filter(Visit.patient_id == row.id, Visit.visit_date >= today_str, Visit.status != "CANCELLED")
            .order_by(Visit.visit_date.asc(), Visit.id.asc())
            .first()
        )
        items.append(
            {
                "id": row.id,
                "care_patient_id": row.care_patient_id,
                "created_by": row.created_by,
                "created_at": row.created_at.isoformat(),
                "name": care_data.get("name", ""),
                "sex": care_data.get("gender", ""),
                "year_of_birth": yob,
                "age": age,
                "phone": care_data.get("phone_number", ""),
                "address": care_data.get("address", ""),
                "latest_plan_status": latest_plan.status if latest_plan else None,
                "assigned_nurse_name": nurse_user.full_name if nurse_user else None,
                "next_visit_date": next_visit.visit_date if next_visit else None,
                "next_visit_status": next_visit.status if next_visit else None,
            }
        )

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="patients_listed",
        user_id=admin.id,
        resource="patients",
        details=f"count={len(items)}",
        ip_address=ip,
    )
    return items


@app.get("/admin/patients/{patient_id}")
def get_patient_detail(
    patient_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: fetch a single patient enriched with CARE details."""
    row = db.query(Patient).filter(Patient.id == patient_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Patient not found")
    try:
        care_data = care_client.get_patient(row.care_patient_id)
    except httpx.HTTPError:
        care_data = {"name": "(CARE unavailable)", "gender": "", "phone_number": "", "address": ""}
    visit_count = db.query(Visit).filter(Visit.patient_id == row.id).count()
    linked_user = db.query(User).filter(User.id == row.patient_user_id).first() if row.patient_user_id else None
    return {
        "id": row.id,
        "care_patient_id": row.care_patient_id,
        "created_by": row.created_by,
        "created_at": row.created_at.isoformat(),
        "patient_user_id": row.patient_user_id,
        "patient_user_email": linked_user.email if linked_user else None,
        "patient_user_name": linked_user.full_name if linked_user else None,
        "assigned_nurse_id": row.assigned_nurse_id,
        "price_per_visit": row.price_per_visit,
        "total_price": row.total_price,
        "visit_count": visit_count,
        "template_ids": json.loads(row.template_ids_json or "[]"),
        "name": care_data.get("name", ""),
        "sex": care_data.get("gender", ""),
        "year_of_birth": care_data.get("year_of_birth"),
        "phone": care_data.get("phone_number", ""),
        "address": care_data.get("address", ""),
    }


ALLOWED_MIME_TYPES = {"application/pdf", "image/jpeg", "image/png", "image/webp"}
ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
MAX_FILE_BYTES = 10 * 1024 * 1024


@app.post("/patients/{patient_id}/files", status_code=status.HTTP_201_CREATED)
async def upload_patient_file(
    patient_id: int,
    request: Request,
    file: UploadFile = File(...),
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: upload a discharge summary (PDF or photo, max 10 MB) to CARE."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    file_name = Path(file.filename or "document").name
    ext = Path(file_name).suffix.lower()
    mime_type = (file.content_type or "").lower()
    if mime_type not in ALLOWED_MIME_TYPES or ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail="Only PDF, JPG, PNG, or WEBP files are allowed",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 10 MB limit")

    try:
        care_file = care_client.upload_discharge_summary(
            patient.care_patient_id, file_name, data
        )
    except httpx.HTTPStatusError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"CARE rejected file upload: {exc.response.text}",
        )
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not reach CARE: {exc}",
        )

    file_row = PatientFile(
        patient_id=patient.id,
        care_file_id=str(care_file["id"]),
        file_name=file_name,
        mime_type=mime_type,
        size_bytes=len(data),
        uploaded_by=admin.id,
    )
    db.add(file_row)
    db.commit()
    db.refresh(file_row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="file_uploaded",
        user_id=admin.id,
        resource=f"patient:{patient.id}:file:{file_row.id}",
        details=f"care_file_id={file_row.care_file_id}, size={file_row.size_bytes}",
        ip_address=ip,
    )

    return {
        "id": file_row.id,
        "patient_id": file_row.patient_id,
        "care_file_id": file_row.care_file_id,
        "file_name": file_row.file_name,
        "mime_type": file_row.mime_type,
        "size_bytes": file_row.size_bytes,
        "uploaded_by": file_row.uploaded_by,
        "created_at": file_row.created_at.isoformat(),
    }


@app.get("/patients/{patient_id}/files")
def list_patient_files(
    patient_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient")),
    db: Session = Depends(get_db),
):
    """List uploaded discharge summary metadata for a patient (family excluded)."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "nurse":
        assigned = db.query(Visit).filter(Visit.patient_id == patient.id, Visit.nurse_id == user.id).first()
        if not assigned:
            raise HTTPException(status_code=403, detail="Access denied")

    rows = (
        db.query(PatientFile)
        .filter(PatientFile.patient_id == patient.id)
        .order_by(PatientFile.id.desc())
        .all()
    )

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="files_listed",
        user_id=user.id,
        resource=f"patient:{patient.id}:files",
        details=f"count={len(rows)}",
        ip_address=ip,
    )

    return [
        {
            "id": f.id,
            "patient_id": f.patient_id,
            "care_file_id": f.care_file_id,
            "file_name": f.file_name,
            "mime_type": f.mime_type,
            "size_bytes": f.size_bytes,
            "uploaded_by": f.uploaded_by,
            "created_at": f.created_at.isoformat(),
        }
        for f in rows
    ]


@app.get("/patients/{patient_id}/files/{file_id}/download")
def download_patient_file(
    patient_id: int,
    file_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient")),
    db: Session = Depends(get_db),
):
    """Protected proxy download: streams file from CARE through our backend (family excluded)."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "nurse":
        assigned = db.query(Visit).filter(Visit.patient_id == patient.id, Visit.nurse_id == user.id).first()
        if not assigned:
            raise HTTPException(status_code=403, detail="Access denied")

    file_row = (
        db.query(PatientFile)
        .filter(PatientFile.id == file_id, PatientFile.patient_id == patient_id)
        .first()
    )
    if not file_row:
        raise HTTPException(status_code=404, detail="File not found")

    try:
        content, mime_type = care_client.download_file_bytes(file_row.care_file_id)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not download file from CARE: {exc}",
        )

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="file_downloaded",
        user_id=user.id,
        resource=f"patient:{patient_id}:file:{file_row.id}",
        details=f"care_file_id={file_row.care_file_id}",
        ip_address=ip,
    )

    return Response(
        content=content,
        media_type=file_row.mime_type or mime_type,
        headers={"Content-Disposition": f'inline; filename="{file_row.file_name}"'},
    )


def _serialize_plan(plan: CarePlan, db: Session | None = None) -> dict:
    reviewer_name = ""
    if db is not None and plan.reviewed_by:
        reviewer = db.query(User).filter(User.id == plan.reviewed_by).first()
        if reviewer:
            reviewer_name = reviewer.full_name
    return {
        "id": plan.id,
        "patient_id": plan.patient_id,
        "file_id": plan.file_id,
        "status": plan.status,
        "plan": json.loads(plan.plan_json),
        "rejection_reason": plan.rejection_reason,
        "care_document_id": plan.care_document_id,
        "created_by": plan.created_by,
        "reviewed_by": plan.reviewed_by,
        "approved_by_name": reviewer_name,
        "reviewed_at": plan.reviewed_at.isoformat() if plan.reviewed_at else None,
        "created_at": plan.created_at.isoformat(),
        "updated_at": plan.updated_at.isoformat(),
    }


class PlanContentRequest(BaseModel):
    visits: dict
    medicines: list[dict]
    nutrition_advice: list[str]
    follow_up: dict


class RejectPlanRequest(BaseModel):
    reason: str


@app.post(
    "/patients/{patient_id}/files/{file_id}/draft-plan",
    status_code=status.HTTP_201_CREATED,
)
def create_draft_plan(
    patient_id: int,
    file_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: extract a DRAFT care plan from an uploaded discharge summary."""
    file_row = (
        db.query(PatientFile)
        .filter(PatientFile.id == file_id, PatientFile.patient_id == patient_id)
        .with_for_update()
        .first()
    )
    if not file_row:
        raise HTTPException(status_code=404, detail="Patient file not found")

    existing_draft = (
        db.query(CarePlan)
        .filter(CarePlan.file_id == file_id, CarePlan.status == "DRAFT")
        .first()
    )
    if existing_draft:
        raise HTTPException(status_code=409, detail="A DRAFT plan already exists for this file")

    try:
        file_bytes, mime_type = care_client.download_file_bytes(file_row.care_file_id)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not read file from CARE: {exc}",
        )

    plan_data = extract_plan(file_bytes, file_row.file_name, mime_type)
    plan_row = CarePlan(
        patient_id=patient_id,
        file_id=file_id,
        status="DRAFT",
        plan_json=json.dumps(plan_data),
        created_by=admin.id,
    )
    db.add(plan_row)
    db.commit()
    db.refresh(plan_row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="plan_draft_created",
        user_id=admin.id,
        resource=f"plan:{plan_row.id}",
        details=f"patient_id={patient_id}, file_id={file_id}, status=DRAFT",
        ip_address=ip,
    )
    return _serialize_plan(plan_row)


@app.get("/patients/{patient_id}/plans")
def list_patient_plans(
    patient_id: int,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """List plans for a patient. Nurse/patient/family see ONLY APPROVED; family needs can_view_plan."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == patient_id,
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not consent or not consent.can_view_plan:
            raise HTTPException(status_code=403, detail="Family member does not have permission to view plan")

    query = db.query(CarePlan).filter(CarePlan.patient_id == patient_id)
    if user.role.name in ("nurse", "patient", "family"):
        query = query.filter(CarePlan.status == "APPROVED")
    rows = query.order_by(CarePlan.id.desc()).all()
    return [_serialize_plan(r, db) for r in rows]


@app.get("/doctor/plans")
def doctor_list_plans(
    status_filter: str | None = None,
    _doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: list plans for review."""
    query = db.query(CarePlan)
    if status_filter:
        query = query.filter(CarePlan.status == status_filter.upper())
    rows = query.order_by(CarePlan.id.desc()).all()

    results = []
    for row in rows:
        patient = db.query(Patient).filter(Patient.id == row.patient_id).first()
        file_row = db.query(PatientFile).filter(PatientFile.id == row.file_id).first()
        patient_name = ""
        if patient:
            try:
                patient_name = care_client.get_patient(patient.care_patient_id).get("name", "")
            except httpx.HTTPError:
                patient_name = f"Patient #{patient.id}"
        item = _serialize_plan(row)
        item["patient_name"] = patient_name
        item["file_name"] = file_row.file_name if file_row else ""
        item["file_mime_type"] = file_row.mime_type if file_row else ""
        results.append(item)
    return results


@app.get("/doctor/plans/{plan_id}")
def doctor_get_plan(
    plan_id: int,
    _doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: fetch a single plan with patient and file metadata."""
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    patient = db.query(Patient).filter(Patient.id == row.patient_id).first()
    file_row = db.query(PatientFile).filter(PatientFile.id == row.file_id).first()

    patient_name = ""
    if patient:
        try:
            patient_name = care_client.get_patient(patient.care_patient_id).get("name", "")
        except httpx.HTTPError:
            patient_name = f"Patient #{patient.id}"

    data = _serialize_plan(row, db)
    data["patient_name"] = patient_name
    data["file_name"] = file_row.file_name if file_row else ""
    data["file_mime_type"] = file_row.mime_type if file_row else ""
    data["template_ids"] = json.loads(patient.template_ids_json or "[]") if patient else []
    return data


@app.put("/doctor/plans/{plan_id}")
def doctor_edit_plan(
    plan_id: int,
    body: PlanContentRequest,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: edit a DRAFT plan before approval."""
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    if row.status != "DRAFT":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Plan is {row.status} and cannot be edited",
        )

    row.plan_json = json.dumps(body.model_dump())
    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="plan_edited",
        user_id=doctor.id,
        resource=f"plan:{row.id}",
        details=f"patient_id={row.patient_id}",
        ip_address=ip,
    )
    return _serialize_plan(row)


@app.post("/doctor/plans/{plan_id}/approve")
def doctor_approve_plan(
    plan_id: int,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: approve a DRAFT plan and save it in CARE."""
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    if row.status != "DRAFT":
        raise HTTPException(status_code=409, detail=f"Plan is already {row.status}")

    patient = db.query(Patient).filter(Patient.id == row.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    plan_data = json.loads(row.plan_json)
    try:
        care_doc = care_client.upload_approved_plan(patient.care_patient_id, row.id, plan_data)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Could not save approved plan in CARE: {exc}",
        )

    now = datetime.now(timezone.utc)
    row.status = "APPROVED"
    row.care_document_id = str(care_doc["id"])
    row.reviewed_by = doctor.id
    row.reviewed_at = now
    row.updated_at = now

    create_reminders_for_plan(db, row)

    db.commit()
    db.refresh(row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="plan_approved",
        user_id=doctor.id,
        resource=f"plan:{row.id}",
        details=f"care_document_id={row.care_document_id}",
        ip_address=ip,
    )
    return _serialize_plan(row)


@app.post("/doctor/plans/{plan_id}/reject")
def doctor_reject_plan(
    plan_id: int,
    body: RejectPlanRequest,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: reject a DRAFT plan with a reason."""
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).with_for_update().first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    if row.status != "DRAFT":
        raise HTTPException(status_code=409, detail=f"Plan is already {row.status}")
    if not body.reason.strip():
        raise HTTPException(status_code=400, detail="Rejection reason is required")

    now = datetime.now(timezone.utc)
    row.status = "REJECTED"
    row.rejection_reason = body.reason.strip()
    row.reviewed_by = doctor.id
    row.reviewed_at = now
    row.updated_at = now
    db.commit()
    db.refresh(row)

    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="plan_rejected",
        user_id=doctor.id,
        resource=f"plan:{row.id}",
        details=f"reason={row.rejection_reason}",
        ip_address=ip,
    )
    return _serialize_plan(row)


def _notify(db: Session, user_id: int | None, text_msg: str) -> None:
    if not user_id:
        return
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=60)
    recent = (
        db.query(Notification)
        .filter(
            Notification.user_id == user_id,
            Notification.text == text_msg,
            Notification.created_at >= cutoff,
        )
        .first()
    )
    if not recent:
        db.add(Notification(user_id=user_id, text=text_msg))
        db.flush()


def _serialize_visit(db: Session, v: Visit) -> dict:
    patient = db.query(Patient).filter(Patient.id == v.patient_id).first()
    nurse = db.query(User).filter(User.id == v.nurse_id).first() if v.nurse_id else None
    patient_name = f"Patient #{v.patient_id}"
    if patient:
        try:
            patient_name = care_client.get_patient(patient.care_patient_id).get("name", patient_name)
        except httpx.HTTPError:
            pass
    return {
        "id": v.id,
        "patient_id": v.patient_id,
        "patient_name": patient_name,
        "plan_id": v.plan_id,
        "nurse_id": v.nurse_id,
        "nurse_name": nurse.full_name if nurse else "",
        "patient_user_id": patient.patient_user_id if patient else None,
        "visit_date": v.visit_date,
        "visit_time": v.visit_time,
        "status": v.status,
        "nurse_accepted": v.nurse_accepted,
        "patient_accepted": v.patient_accepted,
        "change_reason": v.change_reason,
        "price": v.price,
        "care_encounter_id": v.care_encounter_id,
        "created_at": v.created_at.isoformat(),
        "updated_at": v.updated_at.isoformat(),
    }


class AssignNurseRequest(BaseModel):
    nurse_id: int


class LinkPatientUserRequest(BaseModel):
    user_id: int


class PricingRequest(BaseModel):
    price_per_visit: int
    total_price: int | None = None


class ProposeTimeRequest(BaseModel):
    visit_date: str
    visit_time: str
    reason: str


@app.get("/admin/nurses")
def list_nurses(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all active nurses."""
    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    if not nurse_role:
        return []
    nurses = (
        db.query(User)
        .filter(User.role_id == nurse_role.id, User.is_active.is_(True))
        .all()
    )
    today_d = datetime.now(timezone.utc).date()
    week_start = (today_d - timedelta(days=today_d.weekday())).isoformat()
    week_end = (today_d + timedelta(days=6 - today_d.weekday())).isoformat()
    today_s = today_d.isoformat()
    out = []
    for n in nurses:
        v_today = db.query(Visit).filter(Visit.nurse_id == n.id, Visit.visit_date == today_s, Visit.status != "CANCELLED").count()
        v_week = db.query(Visit).filter(
            Visit.nurse_id == n.id,
            Visit.visit_date >= week_start,
            Visit.visit_date <= week_end,
            Visit.status != "CANCELLED",
        ).count()
        out.append({
            "id": n.id,
            "email": n.email,
            "full_name": n.full_name,
            "visits_today": v_today,
            "visits_this_week": v_week,
        })
    return out


@app.get("/admin/patient-users")
def list_patient_users(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all active users with the patient role."""
    patient_role = db.query(Role).filter(Role.name == "patient").first()
    if not patient_role:
        return []
    users = (
        db.query(User)
        .filter(User.role_id == patient_role.id, User.is_active.is_(True))
        .all()
    )
    return [{"id": u.id, "email": u.email, "full_name": u.full_name} for u in users]


@app.post("/admin/patients/{patient_id}/link-user")
def link_patient_user(
    patient_id: int,
    body: LinkPatientUserRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: link a patient user login to a patient record."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    target = db.query(User).options(joinedload(User.role)).filter(User.id == body.user_id).first()
    if not target or target.role.name != "patient":
        raise HTTPException(status_code=400, detail="User must have role 'patient'")
    patient.patient_user_id = target.id
    db.commit()
    log_audit(
        db,
        action="patient_user_linked",
        user_id=admin.id,
        resource=f"patient:{patient.id}",
        details=f"patient_user_id={target.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"patient_id": patient.id, "patient_user_id": patient.patient_user_id}


@app.post("/admin/plans/{plan_id}/create-visits", status_code=status.HTTP_201_CREATED)
def create_visits_from_plan(
    plan_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create UNASSIGNED visits from an APPROVED plan (idempotent)."""
    plan = db.query(CarePlan).filter(CarePlan.id == plan_id).with_for_update().first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    if plan.status != "APPROVED":
        raise HTTPException(status_code=400, detail="Visits can only be created from an APPROVED plan")

    if db.query(Visit).filter(Visit.plan_id == plan.id).first():
        raise HTTPException(status_code=409, detail="Visits already created for this plan")

    plan_data = json.loads(plan.plan_json)
    dates = plan_data.get("visits", {}).get("dates", [])
    if not dates:
        raise HTTPException(status_code=400, detail="Approved plan has no visit dates")

    created = []
    for d in dates:
        v = Visit(
            patient_id=plan.patient_id,
            plan_id=plan.id,
            nurse_id=None,
            visit_date=str(d),
            visit_time="10:00 AM",
            status="UNASSIGNED",
            price=None,
        )
        db.add(v)
        created.append(v)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Visits already created for this plan")

    for v in created:
        db.refresh(v)

    log_audit(
        db,
        action="visits_created",
        user_id=admin.id,
        resource=f"plan:{plan.id}",
        details=f"patient_id={plan.patient_id}, count={len(created)}",
        ip_address=request.client.host if request.client else "",
    )
    return [_serialize_visit(db, v) for v in created]


@app.post("/admin/patients/{patient_id}/assign-nurse")
def assign_nurse(
    patient_id: int,
    body: AssignNurseRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: assign a nurse to a patient and propose all UNASSIGNED visits (idempotent)."""
    patient = db.query(Patient).filter(Patient.id == patient_id).with_for_update().first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    nurse = db.query(User).options(joinedload(User.role)).filter(User.id == body.nurse_id).first()
    if not nurse or nurse.role.name != "nurse":
        raise HTTPException(status_code=400, detail="Selected user is not a nurse")

    unassigned = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id, Visit.status == "UNASSIGNED")
        .with_for_update()
        .all()
    )
    if patient.assigned_nurse_id == nurse.id and not unassigned:
        return {"patient_id": patient.id, "nurse_id": nurse.id, "proposed_count": 0, "already_assigned": True}

    patient.assigned_nurse_id = nurse.id
    now = datetime.now(timezone.utc)
    for v in unassigned:
        v.nurse_id = nurse.id
        v.status = "PROPOSED"
        v.nurse_accepted = False
        v.patient_accepted = False
        v.updated_at = now
        _notify(db, nurse.id, f"New visit proposed on {v.visit_date} at {v.visit_time} (Patient #{patient.id}).")
        _notify(db, patient.patient_user_id, f"New visit proposed with {nurse.full_name} on {v.visit_date} at {v.visit_time}.")

    db.commit()
    log_audit(
        db,
        action="nurse_assigned",
        user_id=admin.id,
        resource=f"patient:{patient.id}",
        details=f"nurse_id={nurse.id}, proposed_visits={len(unassigned)}",
        ip_address=request.client.host if request.client else "",
    )
    return {"patient_id": patient.id, "nurse_id": nurse.id, "proposed_count": len(unassigned)}


@app.put("/admin/patients/{patient_id}/pricing")
def set_patient_pricing(
    patient_id: int,
    body: PricingRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: set price per visit and total price for a patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if body.price_per_visit < 0:
        raise HTTPException(status_code=400, detail="Price cannot be negative")

    visits = db.query(Visit).filter(Visit.patient_id == patient.id).all()
    for v in visits:
        v.price = body.price_per_visit

    total = body.total_price if body.total_price is not None else body.price_per_visit * len(visits)
    patient.price_per_visit = body.price_per_visit
    patient.total_price = total
    db.commit()

    log_audit(
        db,
        action="pricing_updated",
        user_id=admin.id,
        resource=f"patient:{patient.id}",
        details=f"price_per_visit={body.price_per_visit}, total_price={total}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "patient_id": patient.id,
        "price_per_visit": patient.price_per_visit,
        "total_price": patient.total_price,
        "visit_count": len(visits),
    }


@app.get("/visits")
def list_visits(
    status_filter: str | None = None,
    patient_id: int | None = None,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """List visits scoped by role: admin/doctor see all, nurse/patient/family see only their own."""
    query = db.query(Visit)
    if user.role.name == "nurse":
        query = query.filter(Visit.nurse_id == user.id)
    elif user.role.name == "patient":
        patient_ids = [
            p.id for p in db.query(Patient.id).filter(Patient.patient_user_id == user.id).all()
        ]
        if not patient_ids:
            return []
        query = query.filter(Visit.patient_id.in_(patient_ids))
    elif user.role.name == "family":
        consents = (
            db.query(FamilyConsent.patient_id)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .all()
        )
        if not consents:
            raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
        query = query.filter(Visit.patient_id.in_([c.patient_id for c in consents]))
    elif patient_id is not None:
        query = query.filter(Visit.patient_id == patient_id)

    if status_filter and status_filter.upper() != "ALL":
        query = query.filter(Visit.status == status_filter.upper())

    rows = query.order_by(Visit.visit_date.asc(), Visit.id.asc()).all()
    return [_serialize_visit(db, v) for v in rows]


def _check_visit_actor(db: Session, visit: Visit, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if user.role.name == "nurse":
        if visit.nurse_id != user.id:
            raise HTTPException(status_code=403, detail="You can only act on your own visits")
    elif user.role.name == "patient":
        if not patient or patient.patient_user_id != user.id:
            raise HTTPException(status_code=403, detail="You can only act on your own visits")
    else:
        raise HTTPException(status_code=403, detail="Only nurse or patient can perform handshake actions")
    return patient


@app.post("/visits/{visit_id}/accept")
def accept_visit(
    visit_id: int,
    request: Request,
    user: User = Depends(require_roles("nurse", "patient")),
    db: Session = Depends(get_db),
):
    """Nurse or patient accepts the proposed visit date/time (idempotent)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")

    patient = _check_visit_actor(db, visit, user)
    if visit.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Visit is {visit.status} and cannot be accepted",
        )
    if visit.status == "UNASSIGNED":
        raise HTTPException(status_code=400, detail="Cannot accept visit in status UNASSIGNED")

    if user.role.name == "nurse" and visit.nurse_accepted:
        return _serialize_visit(db, visit)
    if user.role.name == "patient" and visit.patient_accepted:
        return _serialize_visit(db, visit)

    if user.role.name == "nurse":
        visit.nurse_accepted = True
        other_user_id = patient.patient_user_id
    else:
        visit.patient_accepted = True
        other_user_id = visit.nurse_id

    if visit.nurse_accepted and visit.patient_accepted:
        visit.status = "CONFIRMED"
        _notify(db, visit.nurse_id, f"Visit on {visit.visit_date} at {visit.visit_time} is CONFIRMED.")
        _notify(db, patient.patient_user_id, f"Visit on {visit.visit_date} at {visit.visit_time} is CONFIRMED.")
    else:
        visit.status = "NURSE_ACCEPTED" if user.role.name == "nurse" else "PATIENT_ACCEPTED"
        _notify(db, other_user_id, f"{user.role.name.title()} accepted visit on {visit.visit_date} at {visit.visit_time}.")

    visit.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(visit)

    log_audit(
        db,
        action="visit_accepted",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"role={user.role.name}, status={visit.status}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


@app.post("/visits/{visit_id}/propose-time")
def propose_visit_time(
    visit_id: int,
    body: ProposeTimeRequest,
    request: Request,
    user: User = Depends(require_roles("nurse", "patient")),
    db: Session = Depends(get_db),
):
    """Nurse or patient proposes a new date/time; clears both acceptances and resets to PROPOSED."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")

    patient = _check_visit_actor(db, visit, user)
    if visit.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Visit is {visit.status} and cannot be rescheduled",
        )
    if visit.status == "UNASSIGNED":
        raise HTTPException(status_code=400, detail="Cannot reschedule visit in status UNASSIGNED")
    if not body.reason.strip():
        raise HTTPException(status_code=400, detail="Reason for time change is required")

    new_date = body.visit_date.strip()
    new_time = body.visit_time.strip()
    new_reason = body.reason.strip()
    if (
        visit.status == "PROPOSED"
        and visit.visit_date == new_date
        and visit.visit_time == new_time
        and visit.change_reason == new_reason
    ):
        return _serialize_visit(db, visit)

    if new_date != visit.visit_date:
        collision = (
            db.query(Visit)
            .filter(Visit.plan_id == visit.plan_id, Visit.visit_date == new_date, Visit.id != visit.id)
            .first()
        )
        if collision:
            raise HTTPException(
                status_code=400,
                detail="Another visit for this plan is already scheduled on that date",
            )

    visit.visit_date = new_date
    visit.visit_time = new_time
    visit.change_reason = new_reason
    visit.nurse_accepted = False
    visit.patient_accepted = False
    visit.status = "PROPOSED"
    visit.updated_at = datetime.now(timezone.utc)

    other_user_id = patient.patient_user_id if user.role.name == "nurse" else visit.nurse_id
    _notify(
        db,
        other_user_id,
        f"{user.role.name.title()} proposed new time {visit.visit_date} {visit.visit_time} ({visit.change_reason}).",
    )

    db.commit()
    db.refresh(visit)

    log_audit(
        db,
        action="visit_time_proposed",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"date={visit.visit_date}, time={visit.visit_time}, reason={visit.change_reason}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


@app.get("/notifications")
def list_notifications(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List notifications for the logged-in user."""
    rows = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.is_dismissed.is_(False))
        .order_by(Notification.id.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": n.id,
            "user_id": n.user_id,
            "text": n.text,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat(),
        }
        for n in rows
    ]


@app.post("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark a notification as read."""
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": n.is_read}


@app.post("/notifications/read-all")
def mark_all_notifications_read(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark all active notifications for the logged-in user as read."""
    updated = (
        db.query(Notification)
        .filter(
            Notification.user_id == user.id,
            Notification.is_dismissed.is_(False),
            Notification.is_read.is_(False),
        )
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"marked_read": updated}


@app.post("/notifications/{notif_id}/dismiss")
def dismiss_notification(
    notif_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dismiss a notification from the active notification list."""
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_dismissed = True
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_dismissed": True}


def _resolve_alert_patient_id(db: Session, user: User, patient_id: int | None = None) -> int:
    role = user.role.name
    if role == "patient":
        pat = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not pat:
            raise HTTPException(status_code=403, detail="No linked patient")
        return pat.id
    if role == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="No active family consent")
        return consent.patient_id
    if role in ("admin", "doctor"):
        if not patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required")
        return patient_id
    raise HTTPException(status_code=403, detail="Access denied")


@app.get("/alerts")
def list_health_alerts(
    filter_by: str = "all",
    patient_id: int | None = None,
    user: User = Depends(require_roles("patient", "family", "doctor", "admin")),
    db: Session = Depends(get_db),
):
    """List clinical health & missed-medication alerts (strictly separate from operational notifications)."""
    pid = _resolve_alert_patient_id(db, user, patient_id)
    sync_missed_medicine_alerts(db, pid)
    sync_followup_alert(db, pid)

    q = db.query(HealthAlert).filter(HealthAlert.patient_id == pid, HealthAlert.is_dismissed.is_(False))
    if filter_by == "unread":
        q = q.filter(HealthAlert.is_read.is_(False))
    elif filter_by == "health":
        q = q.filter(HealthAlert.category == "health")
    elif filter_by == "medication":
        q = q.filter(HealthAlert.category == "medication")

    rows = q.order_by(HealthAlert.created_at.desc(), HealthAlert.id.desc()).limit(100).all()
    out = []
    for a in rows:
        try:
            details = json.loads(a.details_json or "{}")
        except json.JSONDecodeError:
            details = {}
        out.append(
            {
                "id": a.id,
                "patient_id": a.patient_id,
                "alert_type": a.alert_type,
                "category": a.category,
                "priority": a.priority,
                "title": a.title,
                "message": a.message,
                "details": details,
                "is_read": a.is_read,
                "is_critical": a.is_critical,
                "created_at": a.created_at.isoformat(),
            }
        )
    return out


@app.post("/alerts/{alert_id}/read")
def mark_health_alert_read(
    alert_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family", "doctor", "admin")),
    db: Session = Depends(get_db),
):
    """Mark a health alert as read."""
    a = db.query(HealthAlert).filter(HealthAlert.id == alert_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    if user.role.name in ("patient", "family"):
        pid = _resolve_alert_patient_id(db, user)
        if a.patient_id != pid:
            raise HTTPException(status_code=403, detail="Access denied")
    a.is_read = True
    a.read_at = datetime.now(timezone.utc)
    db.commit()
    log_audit(
        db,
        action="health_alert_read",
        user_id=user.id,
        resource=f"alert:{a.id}",
        details=f"type={a.alert_type}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": a.id, "is_read": a.is_read}


@app.post("/alerts/{alert_id}/dismiss")
def dismiss_health_alert(
    alert_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family", "doctor", "admin")),
    db: Session = Depends(get_db),
):
    """Dismiss a non-critical alert from active view without deleting underlying clinical data."""
    a = db.query(HealthAlert).filter(HealthAlert.id == alert_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    if user.role.name in ("patient", "family"):
        pid = _resolve_alert_patient_id(db, user)
        if a.patient_id != pid:
            raise HTTPException(status_code=403, detail="Access denied")
    if a.is_critical:
        raise HTTPException(
            status_code=400,
            detail="Critical clinical alerts require doctor review and cannot be dismissed.",
        )
    a.is_dismissed = True
    a.dismissed_at = datetime.now(timezone.utc)
    db.commit()
    log_audit(
        db,
        action="health_alert_dismissed",
        user_id=user.id,
        resource=f"alert:{a.id}",
        details=f"type={a.alert_type}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": a.id, "is_dismissed": True}


class UpdateThresholdRequest(BaseModel):
    min_value: float
    max_value: float
    urgent_min: float | None = None
    urgent_max: float | None = None
    delta_alert_threshold: float | None = None


@app.get("/clinical-thresholds")
def list_clinical_thresholds(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return clinician-configured vital thresholds."""
    cfg_map = ensure_default_thresholds(db)
    return [
        {
            "vital_key": c.vital_key,
            "label": c.label,
            "unit": c.unit,
            "min_value": c.min_value,
            "max_value": c.max_value,
            "urgent_min": c.urgent_min,
            "urgent_max": c.urgent_max,
            "delta_alert_threshold": c.delta_alert_threshold,
        }
        for c in cfg_map.values()
    ]


@app.put("/clinical-thresholds/{vital_key}")
def update_clinical_threshold(
    vital_key: str,
    body: UpdateThresholdRequest,
    request: Request,
    user: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    """Allow doctors/admins to configure clinical alert thresholds."""
    cfg_map = ensure_default_thresholds(db)
    cfg = cfg_map.get(vital_key)
    if not cfg:
        raise HTTPException(status_code=404, detail="Threshold key not found")
    if body.min_value >= body.max_value:
        raise HTTPException(status_code=400, detail="min_value must be less than max_value")
    cfg.min_value = body.min_value
    cfg.max_value = body.max_value
    cfg.urgent_min = body.urgent_min
    cfg.urgent_max = body.urgent_max
    cfg.delta_alert_threshold = body.delta_alert_threshold
    cfg.updated_by = user.id
    db.commit()
    log_audit(
        db,
        action="clinical_threshold_updated",
        user_id=user.id,
        resource=f"threshold:{vital_key}",
        details=f"min={body.min_value},max={body.max_value}",
        ip_address=request.client.host if request.client else "",
    )
    return {"vital_key": cfg.vital_key, "min_value": cfg.min_value, "max_value": cfg.max_value}


ALLOWED_PHOTO_MIME = {"image/jpeg", "image/png", "image/webp"}
MAX_PHOTO_BYTES = 5 * 1024 * 1024


def _validate_vitals(
    bp_systolic: int,
    bp_diastolic: int,
    pulse: int,
    weight: float,
    blood_sugar: float,
    spo2: int,
    temperature: float,
    temperature_unit: str = "F",
) -> str:
    if not (30 <= bp_systolic <= 300):
        raise HTTPException(status_code=400, detail="BP systolic must be between 30 and 300 mmHg")
    if not (20 <= bp_diastolic <= 200) or bp_diastolic >= bp_systolic:
        raise HTTPException(
            status_code=400,
            detail="BP diastolic must be between 20 and 200 mmHg and lower than systolic",
        )
    if not (20 <= pulse <= 250):
        raise HTTPException(status_code=400, detail="Pulse must be between 20 and 250 bpm")
    if not (1 <= weight <= 350):
        raise HTTPException(status_code=400, detail="Weight must be between 1 and 350 kg")
    if not (10 <= blood_sugar <= 1000):
        raise HTTPException(status_code=400, detail="Blood sugar must be between 10 and 1000 mg/dL")
    if not (40 <= spo2 <= 100):
        raise HTTPException(status_code=400, detail="SpO2 must be between 40 and 100%")
    unit = (temperature_unit or "F").strip().upper().lstrip("°")
    if unit not in ("F", "C"):
        raise HTTPException(status_code=400, detail="Temperature unit must be F or C")
    if unit == "F" and not (85 <= temperature <= 112):
        raise HTTPException(status_code=400, detail="Temperature must be between 85 and 112 °F")
    if unit == "C" and not (30 <= temperature <= 45):
        raise HTTPException(status_code=400, detail="Temperature must be between 30 and 45 °C")
    return unit


def _save_visit_report(
    db: Session,
    visit_id: int,
    user: User,
    request: Request,
    bp_systolic: int,
    bp_diastolic: int,
    pulse: int,
    weight: float,
    blood_sugar: float,
    spo2: int,
    temperature: float,
    temperature_unit: str,
    notes: str,
    photo_payloads: list[tuple[str, bytes]],
) -> dict:
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned nurse can submit this visit report")
    if visit.status != "CONFIRMED":
        raise HTTPException(status_code=400, detail="Visit must be CONFIRMED before submitting a report")

    temp_unit = _validate_vitals(
        bp_systolic, bp_diastolic, pulse, weight, blood_sugar, spo2, temperature, temperature_unit
    )
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    ucum_temp = {"code": "[degF]", "display": "°F"} if temp_unit == "F" else {"code": "Cel", "display": "°C"}

    try:
        if not visit.care_encounter_id:
            enc = care_client.create_encounter(patient.care_patient_id)
            visit.care_encounter_id = str(enc["id"])
            db.commit()

        now_iso = datetime.now(timezone.utc).isoformat()
        vital_cat = {
            "system": "http://terminology.hl7.org/CodeSystem/observation-category",
            "code": "vital-signs",
            "display": "Vital Signs",
        }
        obs_specs = [
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "85354-9", "display": "Blood pressure panel"},
                "effective_datetime": now_iso,
                "value_type": "string",
                "value": {"value": f"{bp_systolic}/{bp_diastolic} mmHg"},
                "component": [
                    {
                        "code": {"system": "http://loinc.org", "code": "8480-6", "display": "Systolic blood pressure"},
                        "value": {"value": str(bp_systolic), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                    },
                    {
                        "code": {"system": "http://loinc.org", "code": "8462-4", "display": "Diastolic blood pressure"},
                        "value": {"value": str(bp_diastolic), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                    },
                ],
            },
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(pulse), "unit": {"system": "http://unitsofmeasure.org", "code": "/min", "display": "bpm"}},
            },
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "29463-7", "display": "Body Weight"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(weight), "unit": {"system": "http://unitsofmeasure.org", "code": "kg", "display": "kg"}},
            },
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "2339-0", "display": "Glucose [Mass/volume] in Blood"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(blood_sugar), "unit": {"system": "http://unitsofmeasure.org", "code": "mg/dL", "display": "mg/dL"}},
            },
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "59408-5", "display": "Oxygen saturation in Arterial blood by Pulse oximetry"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(spo2), "unit": {"system": "http://unitsofmeasure.org", "code": "%", "display": "%"}},
            },
            {
                "encounter": visit.care_encounter_id,
                "status": "final",
                "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8310-5", "display": "Body temperature"},
                "effective_datetime": now_iso,
                "value_type": "quantity",
                "value": {"value": str(temperature), "unit": {"system": "http://unitsofmeasure.org", **ucum_temp}},
            },
        ]

        obs_ids = [str(care_client.create_observation(patient.care_patient_id, spec)["id"]) for spec in obs_specs]
        photo_ids = [
            str(care_client.upload_visit_photo(patient.care_patient_id, fname, raw)["id"])
            for fname, raw in photo_payloads
        ]
        note_id = None
        if notes.strip():
            note_id = str(care_client.upload_visit_note(patient.care_patient_id, visit.id, notes.strip())["id"])
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed saving visit report to CARE: {exc}",
        )

    now = datetime.now(timezone.utc)
    report = VisitReport(
        visit_id=visit.id,
        care_encounter_id=visit.care_encounter_id,
        care_observation_ids=json.dumps(obs_ids),
        care_photo_ids=json.dumps(photo_ids),
        care_note_id=note_id,
        submitted_by=user.id,
    )
    db.add(report)
    visit.status = "COMPLETED"
    visit.completed_at = now
    visit.updated_at = now
    _notify(db, patient.patient_user_id, f"Visit on {visit.visit_date} is COMPLETED. Report is available.")
    db.commit()
    db.refresh(report)

    try:
        curr_payload = _build_report_from_care(db, visit, patient, report)
        prev_payload = _get_previous_report_for_visit(db, visit, patient)
        evaluate_visit_report_alerts(db, visit=visit, current_report=curr_payload, previous_report=prev_payload)
    except Exception:
        pass

    log_audit(
        db,
        action="visit_report_submitted",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"care_encounter_id={visit.care_encounter_id}, obs={len(obs_ids)}, photos={len(photo_ids)}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": report.id,
        "visit_id": visit.id,
        "status": visit.status,
        "care_encounter_id": report.care_encounter_id,
        "care_observation_ids": obs_ids,
        "care_photo_ids": photo_ids,
        "care_note_id": note_id,
    }


class PhotoBase64Item(BaseModel):
    file_name: str
    content_type: str
    data_base64: str


class SubmitReportJsonRequest(BaseModel):
    bp_systolic: int | None = None
    bp_diastolic: int | None = None
    pulse: int | None = None
    weight: float | None = None
    blood_sugar: float | None = None
    spo2: int | None = None
    temperature: float | None = None
    temperature_unit: str = "F"
    notes: str = ""
    answers: dict | None = None
    photos: list[PhotoBase64Item] = []


def _validate_and_save_dynamic_report(
    db: Session,
    visit_id: int,
    user: User,
    request: Request,
    answers: dict,
    temperature_unit: str,
    notes: str,
    photo_payloads: list[tuple[str, bytes]],
) -> dict:
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned nurse can submit this visit report")
    if visit.status != "CONFIRMED":
        raise HTTPException(status_code=400, detail="Visit must be CONFIRMED before submitting a report")

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    _, fields = get_combined_fields_for_patient(db, patient)
    temp_unit = (temperature_unit or "F").strip().upper().lstrip("°")
    if temp_unit not in ("F", "C"):
        raise HTTPException(status_code=400, detail="Temperature unit must be F or C")

    cleaned: dict = {}
    for f in fields:
        key = f["key"]
        label = f["label"]
        ftype = f["type"]
        val = answers.get(key)
        is_empty = val is None or str(val).strip() == ""
        if f.get("required") and is_empty:
            raise HTTPException(status_code=400, detail=f"{label} is required")
        if is_empty:
            continue

        if ftype in ("number", "scale"):
            try:
                num = float(val)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail=f"{label} must be a number")
            if key == "temperature":
                if temp_unit == "F" and not (85 <= num <= 112):
                    raise HTTPException(status_code=400, detail="Body temperature must be between 85 and 112 °F")
                if temp_unit == "C" and not (30 <= num <= 45):
                    raise HTTPException(status_code=400, detail="Body temperature must be between 30 and 45 °C")
            else:
                fmin = f.get("min")
                fmax = f.get("max")
                if fmin is not None and num < fmin:
                    raise HTTPException(status_code=400, detail=f"{label} must be at least {fmin}")
                if fmax is not None and num > fmax:
                    raise HTTPException(status_code=400, detail=f"{label} must be at most {fmax}")
            cleaned[key] = int(num) if ftype == "scale" or key in ("bp_systolic", "bp_diastolic", "pulse", "spo2") else num
        elif ftype == "yes_no":
            sval = str(val).strip().lower()
            if sval not in ("yes", "no"):
                raise HTTPException(status_code=400, detail=f"{label} must be yes or no")
            cleaned[key] = sval
        elif ftype == "choice":
            sval = str(val).strip()
            choices = f.get("choices") or []
            if sval not in choices:
                raise HTTPException(status_code=400, detail=f"{label} must be one of: {', '.join(choices)}")
            cleaned[key] = sval
        else:
            cleaned[key] = str(val).strip()

    if "bp_systolic" in cleaned and "bp_diastolic" in cleaned:
        if cleaned["bp_diastolic"] >= cleaned["bp_systolic"]:
            raise HTTPException(status_code=400, detail="BP diastolic must be lower than BP systolic")

    ucum_temp = {"code": "[degF]", "display": "°F"} if temp_unit == "F" else {"code": "Cel", "display": "°C"}
    standard_keys = {"bp_systolic", "bp_diastolic", "pulse", "temperature", "spo2", "weight", "blood_sugar"}

    try:
        if not visit.care_encounter_id:
            enc = care_client.create_encounter(patient.care_patient_id)
            visit.care_encounter_id = str(enc["id"])
            db.commit()

        now_iso = datetime.now(timezone.utc).isoformat()
        vital_cat = {
            "system": "http://terminology.hl7.org/CodeSystem/observation-category",
            "code": "vital-signs",
            "display": "Vital Signs",
        }
        obs_specs = []
        if "bp_systolic" in cleaned and "bp_diastolic" in cleaned:
            obs_specs.append(
                {
                    "encounter": visit.care_encounter_id,
                    "status": "final",
                    "category": vital_cat,
                    "main_code": {"system": "http://loinc.org", "code": "85354-9", "display": "Blood pressure panel"},
                    "effective_datetime": now_iso,
                    "value_type": "string",
                    "value": {"value": f"{cleaned['bp_systolic']}/{cleaned['bp_diastolic']} mmHg"},
                    "component": [
                        {
                            "code": {"system": "http://loinc.org", "code": "8480-6", "display": "Systolic blood pressure"},
                            "value": {"value": str(cleaned["bp_systolic"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                        },
                        {
                            "code": {"system": "http://loinc.org", "code": "8462-4", "display": "Diastolic blood pressure"},
                            "value": {"value": str(cleaned["bp_diastolic"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mm[Hg]", "display": "mmHg"}},
                        },
                    ],
                }
            )
        if "pulse" in cleaned:
            obs_specs.append({
                "encounter": visit.care_encounter_id, "status": "final", "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8867-4", "display": "Heart rate"},
                "effective_datetime": now_iso, "value_type": "quantity",
                "value": {"value": str(cleaned["pulse"]), "unit": {"system": "http://unitsofmeasure.org", "code": "/min", "display": "bpm"}},
            })
        if "weight" in cleaned:
            obs_specs.append({
                "encounter": visit.care_encounter_id, "status": "final", "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "29463-7", "display": "Body Weight"},
                "effective_datetime": now_iso, "value_type": "quantity",
                "value": {"value": str(cleaned["weight"]), "unit": {"system": "http://unitsofmeasure.org", "code": "kg", "display": "kg"}},
            })
        if "blood_sugar" in cleaned:
            obs_specs.append({
                "encounter": visit.care_encounter_id, "status": "final", "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "2339-0", "display": "Glucose [Mass/volume] in Blood"},
                "effective_datetime": now_iso, "value_type": "quantity",
                "value": {"value": str(cleaned["blood_sugar"]), "unit": {"system": "http://unitsofmeasure.org", "code": "mg/dL", "display": "mg/dL"}},
            })
        if "spo2" in cleaned:
            obs_specs.append({
                "encounter": visit.care_encounter_id, "status": "final", "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "59408-5", "display": "Oxygen saturation in Arterial blood by Pulse oximetry"},
                "effective_datetime": now_iso, "value_type": "quantity",
                "value": {"value": str(cleaned["spo2"]), "unit": {"system": "http://unitsofmeasure.org", "code": "%", "display": "%"}},
            })
        if "temperature" in cleaned:
            obs_specs.append({
                "encounter": visit.care_encounter_id, "status": "final", "category": vital_cat,
                "main_code": {"system": "http://loinc.org", "code": "8310-5", "display": "Body temperature"},
                "effective_datetime": now_iso, "value_type": "quantity",
                "value": {"value": str(cleaned["temperature"]), "unit": {"system": "http://unitsofmeasure.org", **ucum_temp}},
            })

        obs_ids = [str(care_client.create_observation(patient.care_patient_id, spec)["id"]) for spec in obs_specs]
        photo_ids = [
            str(care_client.upload_visit_photo(patient.care_patient_id, fname, raw)["id"])
            for fname, raw in photo_payloads
        ]

        note_lines = []
        for f in fields:
            k = f["key"]
            if k not in standard_keys and k in cleaned:
                note_lines.append(f"ANS|{k}|{f['label']}: {cleaned[k]}")
        if notes.strip():
            note_lines.append(f"NOTE: {notes.strip()}")
        note_id = None
        if note_lines:
            note_id = str(care_client.upload_visit_note(patient.care_patient_id, visit.id, "\n".join(note_lines))["id"])
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Failed saving visit report to CARE: {exc}",
        )

    now = datetime.now(timezone.utc)
    report = VisitReport(
        visit_id=visit.id,
        care_encounter_id=visit.care_encounter_id,
        care_observation_ids=json.dumps(obs_ids),
        care_photo_ids=json.dumps(photo_ids),
        care_note_id=note_id,
        submitted_by=user.id,
    )
    db.add(report)
    visit.status = "COMPLETED"
    visit.completed_at = now
    visit.updated_at = now
    _notify(db, patient.patient_user_id, f"Visit on {visit.visit_date} is COMPLETED. Report is available.")
    db.commit()
    db.refresh(report)

    try:
        curr_payload = _build_report_from_care(db, visit, patient, report)
        prev_payload = _get_previous_report_for_visit(db, visit, patient)
        evaluate_visit_report_alerts(db, visit=visit, current_report=curr_payload, previous_report=prev_payload)
    except Exception:
        pass

    log_audit(
        db,
        action="visit_report_submitted",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"care_encounter_id={visit.care_encounter_id}, obs={len(obs_ids)}, photos={len(photo_ids)}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": report.id,
        "visit_id": visit.id,
        "status": visit.status,
        "care_encounter_id": report.care_encounter_id,
        "care_observation_ids": obs_ids,
        "care_photo_ids": photo_ids,
        "care_note_id": note_id,
    }


@app.post("/visits/{visit_id}/report-json", status_code=status.HTTP_201_CREATED)
def submit_visit_report_json(
    visit_id: int,
    body: SubmitReportJsonRequest,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only JSON report submission (supports base64 photos and dynamic template answers)."""
    if len(body.photos) > 3:
        raise HTTPException(status_code=400, detail="Maximum 3 photos allowed per visit")

    photo_payloads: list[tuple[str, bytes]] = []
    for p in body.photos:
        mime = (p.content_type or "").lower()
        if mime not in ALLOWED_PHOTO_MIME:
            raise HTTPException(status_code=400, detail="Photos must be JPG, PNG, or WEBP")
        try:
            raw = base64.b64decode(p.data_base64)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid base64 photo data")
        if len(raw) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail="Each photo must be 5 MB or less")
        if raw:
            photo_payloads.append((Path(p.file_name or "photo.jpg").name, raw))

    if body.answers is not None:
        return _validate_and_save_dynamic_report(
            db=db,
            visit_id=visit_id,
            user=user,
            request=request,
            answers=body.answers,
            temperature_unit=body.temperature_unit,
            notes=body.notes,
            photo_payloads=photo_payloads,
        )

    if None in (
        body.bp_systolic,
        body.bp_diastolic,
        body.pulse,
        body.weight,
        body.blood_sugar,
        body.spo2,
        body.temperature,
    ):
        raise HTTPException(status_code=400, detail="All vital signs are required")

    return _save_visit_report(
        db=db,
        visit_id=visit_id,
        user=user,
        request=request,
        bp_systolic=body.bp_systolic,
        bp_diastolic=body.bp_diastolic,
        pulse=body.pulse,
        weight=body.weight,
        blood_sugar=body.blood_sugar,
        spo2=body.spo2,
        temperature=body.temperature,
        temperature_unit=body.temperature_unit,
        notes=body.notes,
        photo_payloads=photo_payloads,
    )


@app.post("/visits/{visit_id}/report", status_code=status.HTTP_201_CREATED)
async def submit_visit_report(
    visit_id: int,
    request: Request,
    bp_systolic: int = Form(...),
    bp_diastolic: int = Form(...),
    pulse: int = Form(...),
    weight: float = Form(...),
    blood_sugar: float = Form(...),
    spo2: int = Form(...),
    temperature: float = Form(...),
    temperature_unit: str = Form("F"),
    notes: str = Form(""),
    photos: list[UploadFile] = File(default=[]),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only multipart form report submission."""
    if len(photos) > 3:
        raise HTTPException(status_code=400, detail="Maximum 3 photos allowed per visit")

    photo_payloads: list[tuple[str, bytes]] = []
    for p in photos:
        mime = (p.content_type or "").lower()
        if mime not in ALLOWED_PHOTO_MIME:
            raise HTTPException(status_code=400, detail="Photos must be JPG, PNG, or WEBP")
        raw = await p.read()
        if len(raw) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail="Each photo must be 5 MB or less")
        if raw:
            photo_payloads.append((Path(p.filename or "photo.jpg").name, raw))

    return _save_visit_report(
        db=db,
        visit_id=visit_id,
        user=user,
        request=request,
        bp_systolic=bp_systolic,
        bp_diastolic=bp_diastolic,
        pulse=pulse,
        weight=weight,
        blood_sugar=blood_sugar,
        spo2=spo2,
        temperature=temperature,
        temperature_unit=temperature_unit,
        notes=notes,
        photo_payloads=photo_payloads,
    )


def _check_report_access(db: Session, visit: Visit, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    role = user.role.name
    if role in ("admin", "doctor"):
        return patient
    if role == "nurse":
        if visit.nurse_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
        return patient
    if role == "patient":
        if patient.patient_user_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
        return patient
    if role == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == patient.id,
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
        return patient
    raise HTTPException(status_code=403, detail="Access denied")


def _get_previous_report_for_visit(db: Session, visit: Visit, patient: Patient) -> dict | None:
    prev_visits = (
        db.query(Visit)
        .filter(
            Visit.patient_id == patient.id,
            Visit.status == "COMPLETED",
            Visit.id != visit.id,
            Visit.visit_date <= visit.visit_date,
        )
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .all()
    )
    for pv in prev_visits:
        if pv.visit_date == visit.visit_date and pv.id > visit.id:
            continue
        p_rep = db.query(VisitReport).filter(VisitReport.visit_id == pv.id).first()
        if not p_rep:
            continue
        try:
            return _build_report_from_care(db, pv, patient, p_rep)
        except httpx.HTTPError:
            continue
    return None


def _get_visit_plan_context(db: Session, visit: Visit) -> tuple[str, str, str]:
    plan = db.query(CarePlan).filter(CarePlan.id == visit.plan_id).first()
    if not plan:
        return "", "", ""
    doc_name = ""
    if plan.reviewed_by:
        doc = db.query(User).filter(User.id == plan.reviewed_by).first()
        doc_name = doc.full_name if doc else ""
    fu_date = ""
    try:
        pdata = json.loads(plan.plan_json or "{}")
        fu = pdata.get("follow_up") or {}
        fu_date = str(fu.get("date") or "")
        if not doc_name:
            doc_name = str(fu.get("doctor") or "")
    except json.JSONDecodeError:
        pass
    return doc_name, plan.status, fu_date


@app.get("/visits/{visit_id}/report")
def get_visit_report(
    visit_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Read a completed visit's report from CARE (vitals, comparison, notes, proxy photo URLs)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    patient = _check_report_access(db, visit, user)

    if visit.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Report is only available for COMPLETED visits")
    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")

    try:
        payload = _build_report_from_care(db, visit, patient, report)
    except httpx.HTTPError:
        raise HTTPException(
            status_code=502,
            detail="The medical report could not be retrieved from the clinical record system right now. Please try again shortly.",
        )

    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_pat = {}

    prev_payload = _get_previous_report_for_visit(db, visit, patient)
    comparisons = build_vital_comparisons(db, payload, prev_payload)
    try:
        evaluate_visit_report_alerts(db, visit=visit, current_report=payload, previous_report=prev_payload)
    except Exception:
        pass

    yob = care_pat.get("year_of_birth")
    age = (datetime.now(timezone.utc).year - yob) if isinstance(yob, int) else None
    treating_doctor, review_status, fu_date = _get_visit_plan_context(db, visit)

    log_audit(
        db,
        action="visit_report_viewed",
        user_id=user.id,
        resource=f"visit:{visit.id}:report:{report.id}",
        details=f"role={user.role.name}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        **payload,
        "patient_name": care_pat.get("name") or f"Patient #{patient.id}",
        "patient_age": age,
        "patient_sex": care_pat.get("gender", ""),
        "treating_doctor": treating_doctor,
        "doctor_review_status": review_status,
        "follow_up_date": fu_date,
        "comparisons": comparisons,
    }


@app.get("/visits/{visit_id}/report/photos/{care_file_id}")
def get_visit_report_photo(
    visit_id: int,
    care_file_id: str,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Proxy a visit report photo through our backend (never expose CARE URLs)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    _check_report_access(db, visit, user)

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report or care_file_id not in json.loads(report.care_photo_ids or "[]"):
        raise HTTPException(status_code=404, detail="Photo not found")

    try:
        content, mime_type = care_client.download_file_bytes(care_file_id)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not download photo from CARE: {exc}")

    return Response(content=content, media_type=mime_type)


@app.get("/visits/{visit_id}/report/pdf")
def get_visit_report_pdf(
    visit_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Generate and stream a downloadable PDF for a completed visit report (authenticated & audited)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    patient = _check_report_access(db, visit, user)
    if visit.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Report is only available for completed visits")

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")

    try:
        payload = _build_report_from_care(db, visit, patient, report)
    except httpx.HTTPError:
        raise HTTPException(
            status_code=502,
            detail="The medical report PDF could not be generated because clinical records are temporarily unavailable. Please try again.",
        )

    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_pat = {}

    prev_payload = _get_previous_report_for_visit(db, visit, patient)
    comparisons = build_vital_comparisons(db, payload, prev_payload)
    treating_doctor, review_status, fu_date = _get_visit_plan_context(db, visit)

    photo_blobs: list[tuple[str, bytes]] = []
    for pid in json.loads(report.care_photo_ids or "[]")[:3]:
        try:
            raw_img, mime = care_client.download_file_bytes(pid)
            photo_blobs.append((mime, raw_img))
        except httpx.HTTPError:
            continue

    yob = care_pat.get("year_of_birth")
    age = (datetime.now(timezone.utc).year - yob) if isinstance(yob, int) else None

    pdf_bytes = build_visit_report_pdf(
        visit_id=visit.id,
        patient_id=patient.id,
        patient_name=care_pat.get("name") or f"Patient #{patient.id}",
        patient_age=age,
        patient_sex=care_pat.get("gender", ""),
        visit_date=visit.visit_date,
        visit_time=visit.visit_time,
        nurse_name=payload.get("nurse_name", ""),
        treating_doctor=treating_doctor,
        doctor_review_status=review_status,
        follow_up_date=fu_date,
        completed_at=visit.completed_at.isoformat() if visit.completed_at else None,
        vitals=payload.get("vitals", []),
        comparisons=comparisons,
        answers=payload.get("answers", []),
        notes=payload.get("notes", ""),
        photo_count=len(payload.get("photo_urls", [])),
        photo_blobs=photo_blobs,
    )

    log_audit(
        db,
        action="visit_report_pdf_downloaded",
        user_id=user.id,
        resource=f"visit:{visit.id}:report:{report.id}",
        details=f"role={user.role.name}",
        ip_address=request.client.host if request.client else "",
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="VivoQuest_Visit_{visit.id}_Report.pdf"'},
    )


class InviteFamilyRequest(BaseModel):
    full_name: str
    email: EmailStr
    can_view_plan: bool = False
    can_tick_reminders: bool = False


class UpdateFamilyPermissionsRequest(BaseModel):
    can_view_plan: bool
    can_tick_reminders: bool


def _require_patient_or_admin(db: Session, patient_id: int, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == patient_id).with_for_update().first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "nurse":
        assigned = db.query(Visit).filter(Visit.patient_id == patient.id, Visit.nurse_id == user.id).first()
        if not assigned:
            raise HTTPException(status_code=403, detail="Access denied")
    return patient


@app.get("/patient/me")
def get_my_patient_record(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Return the patient record and assigned care team linked to the logged-in patient user."""
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="No patient record linked to this login")
    nurse = db.query(User).filter(User.id == patient.assigned_nurse_id).first() if patient.assigned_nurse_id else None
    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    doctor_name = ""
    if plan:
        if plan.reviewed_by:
            doc = db.query(User).filter(User.id == plan.reviewed_by).first()
            doctor_name = doc.full_name if doc else ""
        if not doctor_name:
            try:
                doctor_name = str((json.loads(plan.plan_json or "{}").get("follow_up") or {}).get("doctor") or "")
            except json.JSONDecodeError:
                pass
    return {
        "id": patient.id,
        "care_patient_id": patient.care_patient_id,
        "assigned_nurse_id": patient.assigned_nurse_id,
        "assigned_nurse_name": nurse.full_name if nurse else "",
        "treating_doctor_name": doctor_name,
    }


def _check_trends_access(db: Session, patient_id: int, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    role = user.role.name
    if role in ("admin", "doctor"):
        return patient
    if role == "nurse":
        if patient.assigned_nurse_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
        return patient
    if role == "patient":
        if patient.patient_user_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
        return patient
    if role == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == patient.id,
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
        return patient
    raise HTTPException(status_code=403, detail="Access denied")


@app.get("/patients/{patient_id}/trends")
def get_patient_trends(
    patient_id: int,
    user: User = Depends(require_roles("patient", "family", "nurse", "doctor", "admin")),
    db: Session = Depends(get_db),
):
    """Return chronological vital trends, latest vs previous comparison, and clinical-rule summary."""
    patient = _check_trends_access(db, patient_id, user)
    visits = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id, Visit.status == "COMPLETED")
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    completed_reports: list[dict] = []
    for v in visits:
        rep = db.query(VisitReport).filter(VisitReport.visit_id == v.id).first()
        if not rep:
            continue
        try:
            completed_reports.append(_build_report_from_care(db, v, patient, rep))
        except httpx.HTTPError:
            continue

    points = [_extract_trend_point(r) for r in completed_reports]
    curr_rep = completed_reports[-1] if completed_reports else None
    prev_rep = completed_reports[-2] if len(completed_reports) >= 2 else None
    comparisons = build_vital_comparisons(db, curr_rep, prev_rep) if curr_rep else []
    active_alerts = (
        db.query(HealthAlert)
        .filter(HealthAlert.patient_id == patient.id, HealthAlert.is_dismissed.is_(False))
        .all()
    )
    summary_status, summary_text = build_health_analysis_summary(comparisons, active_alerts)
    return {
        "patient_id": patient.id,
        "report_count": len(completed_reports),
        "points": points,
        "comparisons": comparisons,
        "summary_status": summary_status,
        "summary_text": summary_text,
    }


def _resolve_message_participants(db: Session, user: User, patient_id: int | None = None) -> tuple[Patient, User | None, User | None]:
    role = user.role.name
    if role == "patient":
        patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not patient:
            raise HTTPException(status_code=403, detail="No linked patient record")
        nurse = db.query(User).filter(User.id == patient.assigned_nurse_id).first() if patient.assigned_nurse_id else None
        return patient, user, nurse
    if role == "nurse":
        if not patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required for nurse messages")
        patient = db.query(Patient).filter(Patient.id == patient_id).first()
        if not patient or patient.assigned_nurse_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
        pat_user = db.query(User).filter(User.id == patient.patient_user_id).first() if patient.patient_user_id else None
        return patient, pat_user, user
    raise HTTPException(status_code=403, detail="Only patients and their assigned nurse can access messages")


@app.get("/messages")
def list_patient_nurse_messages(
    patient_id: int | None = None,
    user: User = Depends(require_roles("patient", "nurse")),
    db: Session = Depends(get_db),
):
    """Fetch one-to-one messages between a patient and their assigned nurse."""
    patient, pat_user, nurse = _resolve_message_participants(db, user, patient_id)
    now = datetime.now(timezone.utc)
    # Mark incoming messages addressed to the current user as read
    (
        db.query(PatientMessage)
        .filter(
            PatientMessage.patient_id == patient.id,
            PatientMessage.recipient_user_id == user.id,
            PatientMessage.is_read.is_(False),
        )
        .update({"is_read": True, "read_at": now}, synchronize_session=False)
    )
    db.commit()

    rows = (
        db.query(PatientMessage)
        .filter(PatientMessage.patient_id == patient.id)
        .order_by(PatientMessage.id.asc())
        .limit(100)
        .all()
    )
    return {
        "patient_id": patient.id,
        "patient_name": pat_user.full_name if pat_user else f"Patient #{patient.id}",
        "assigned_nurse": {"id": nurse.id, "full_name": nurse.full_name} if nurse else None,
        "messages": [
            {
                "id": m.id,
                "patient_id": m.patient_id,
                "sender_user_id": m.sender_user_id,
                "recipient_user_id": m.recipient_user_id,
                "is_mine": m.sender_user_id == user.id,
                "body": m.body,
                "is_read": m.is_read,
                "read_at": m.read_at.isoformat() if m.read_at else None,
                "created_at": m.created_at.isoformat(),
            }
            for m in rows
        ],
    }


class SendMessageRequest(BaseModel):
    body: str
    patient_id: int | None = None


@app.post("/messages", status_code=status.HTTP_201_CREATED)
def send_patient_nurse_message(
    req_body: SendMessageRequest,
    request: Request,
    user: User = Depends(require_roles("patient", "nurse")),
    db: Session = Depends(get_db),
):
    """Send a message between a patient and their assigned nurse."""
    text = (req_body.body or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(text) > 2000:
        raise HTTPException(status_code=400, detail="Message is too long (max 2000 characters)")

    patient, pat_user, nurse = _resolve_message_participants(db, user, req_body.patient_id)
    recipient = nurse if user.role.name == "patient" else pat_user
    if not recipient:
        raise HTTPException(status_code=400, detail="Recipient account is not linked yet")

    msg = PatientMessage(
        patient_id=patient.id,
        sender_user_id=user.id,
        recipient_user_id=recipient.id,
        body=text,
    )
    db.add(msg)
    _notify(db, recipient.id, f"New message from {user.full_name}: {text[:80]}")
    db.commit()
    db.refresh(msg)

    log_audit(
        db,
        action="patient_message_sent",
        user_id=user.id,
        resource=f"patient:{patient.id}:message:{msg.id}",
        details=f"to={recipient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": msg.id,
        "patient_id": msg.patient_id,
        "sender_user_id": msg.sender_user_id,
        "recipient_user_id": msg.recipient_user_id,
        "is_mine": True,
        "body": msg.body,
        "is_read": msg.is_read,
        "read_at": None,
        "created_at": msg.created_at.isoformat(),
    }


@app.get("/family/me")
def get_my_family_access(
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Verify active family consent and return linked patient info."""
    consent = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
        .first()
    )
    if not consent:
        raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
    patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
    patient_name = f"Patient #{consent.patient_id}"
    if patient:
        try:
            patient_name = care_client.get_patient(patient.care_patient_id).get("name", patient_name)
        except httpx.HTTPError:
            pass
    return {
        "patient_id": consent.patient_id,
        "patient_name": patient_name,
        "granted_at": consent.created_at.isoformat(),
        "can_view_plan": consent.can_view_plan,
        "can_tick_reminders": consent.can_tick_reminders,
    }


@app.get("/patients/{patient_id}/family")
def list_family_members(
    patient_id: int,
    user: User = Depends(require_roles("admin", "patient")),
    db: Session = Depends(get_db),
):
    """List active family members with consent for this patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "nurse":
        assigned = db.query(Visit).filter(Visit.patient_id == patient.id, Visit.nurse_id == user.id).first()
        if not assigned:
            raise HTTPException(status_code=403, detail="Access denied")

    rows = (
        db.query(FamilyConsent, User)
        .join(User, FamilyConsent.family_user_id == User.id)
        .filter(FamilyConsent.patient_id == patient_id, FamilyConsent.is_active.is_(True))
        .order_by(FamilyConsent.id.asc())
        .all()
    )
    return [
        {
            "id": consent.id,
            "family_user_id": fam_user.id,
            "full_name": fam_user.full_name,
            "email": fam_user.email,
            "can_view_plan": consent.can_view_plan,
            "can_tick_reminders": consent.can_tick_reminders,
            "created_at": consent.created_at.isoformat(),
        }
        for consent, fam_user in rows
    ]


@app.post("/patients/{patient_id}/family", status_code=status.HTTP_201_CREATED)
def invite_family_member(
    patient_id: int,
    body: InviteFamilyRequest,
    request: Request,
    user: User = Depends(require_roles("admin", "patient")),
    db: Session = Depends(get_db),
):
    """Invite a family member (max 6) with consent; returns temporary password once."""
    patient = _require_patient_or_admin(db, patient_id, user)

    active_count = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.patient_id == patient.id, FamilyConsent.is_active.is_(True))
        .count()
    )
    if active_count >= 6:
        raise HTTPException(status_code=400, detail="Maximum 6 family members allowed per patient")

    existing_user = db.query(User).options(joinedload(User.role)).filter(User.email == body.email).first()
    temp_password: str | None = None

    if existing_user:
        if existing_user.role.name != "family":
            raise HTTPException(status_code=400, detail="Email already belongs to a non-family account")
        already_active = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == patient.id,
                FamilyConsent.family_user_id == existing_user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if already_active:
            raise HTTPException(status_code=409, detail="Family member already invited")
        temp_password = secrets.token_urlsafe(8)
        existing_user.password_hash = hash_password(temp_password)
        existing_user.full_name = body.full_name.strip()
        fam_user = existing_user
    else:
        family_role = db.query(Role).filter(Role.name == "family").first()
        if not family_role:
            raise HTTPException(status_code=500, detail="Family role not seeded")
        temp_password = secrets.token_urlsafe(8)
        fam_user = User(
            email=body.email,
            full_name=body.full_name.strip(),
            password_hash=hash_password(temp_password),
            role_id=family_role.id,
            is_active=True,
        )
        db.add(fam_user)
        db.flush()

    consent = FamilyConsent(
        patient_id=patient.id,
        family_user_id=fam_user.id,
        granted_by_user_id=user.id,
        can_view_plan=body.can_view_plan,
        can_tick_reminders=body.can_tick_reminders,
        is_active=True,
    )
    db.add(consent)
    db.commit()
    db.refresh(consent)

    log_audit(
        db,
        action="family_invited",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_email={fam_user.email}, can_view_plan={consent.can_view_plan}, can_tick_reminders={consent.can_tick_reminders}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "family_user_id": fam_user.id,
        "full_name": fam_user.full_name,
        "email": fam_user.email,
        "can_view_plan": consent.can_view_plan,
        "can_tick_reminders": consent.can_tick_reminders,
        "temporary_password": temp_password,
        "created_at": consent.created_at.isoformat(),
    }


@app.patch("/patients/{patient_id}/family/{consent_id}")
def update_family_permissions(
    patient_id: int,
    consent_id: int,
    body: UpdateFamilyPermissionsRequest,
    request: Request,
    user: User = Depends(require_roles("admin", "patient")),
    db: Session = Depends(get_db),
):
    """Update a family member's optional plan/reminder permissions."""
    patient = _require_patient_or_admin(db, patient_id, user)
    consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.id == consent_id,
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
        )
        .first()
    )
    if not consent:
        raise HTTPException(status_code=404, detail="Active family consent not found")

    consent.can_view_plan = body.can_view_plan
    consent.can_tick_reminders = body.can_tick_reminders
    db.commit()

    log_audit(
        db,
        action="family_permissions_updated",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"can_view_plan={consent.can_view_plan}, can_tick_reminders={consent.can_tick_reminders}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "can_view_plan": consent.can_view_plan,
        "can_tick_reminders": consent.can_tick_reminders,
    }


@app.delete("/patients/{patient_id}/family/{consent_id}")
def revoke_family_member(
    patient_id: int,
    consent_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "patient")),
    db: Session = Depends(get_db),
):
    """Revoke a family member's consent immediately."""
    patient = _require_patient_or_admin(db, patient_id, user)
    consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.id == consent_id,
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
        )
        .first()
    )
    if not consent:
        raise HTTPException(status_code=404, detail="Active family consent not found")

    consent.is_active = False
    consent.revoked_at = datetime.now(timezone.utc)
    db.commit()

    log_audit(
        db,
        action="family_removed",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_user_id={consent.family_user_id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": consent.id, "is_active": False}


def _get_reminder_patient_id(db: Session, user: User) -> int | None:
    if user.role.name == "patient":
        patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        return patient.id if patient else None
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent or not consent.can_tick_reminders:
            raise HTTPException(status_code=403, detail="Family member does not have permission for reminders")
        return consent.patient_id
    return None


@app.get("/reminders")
def list_today_reminders(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """List today's active reminders from the APPROVED plan (patient or permitted family)."""
    patient_id = _get_reminder_patient_id(db, user)
    if not patient_id:
        return []
    today_str = datetime.now(timezone.utc).date().isoformat()
    rows = (
        db.query(Reminder)
        .filter(Reminder.patient_id == patient_id, Reminder.is_active.is_(True))
        .order_by(Reminder.id.asc())
        .all()
    )
    return [
        {
            "id": r.id,
            "reminder_type": r.reminder_type,
            "title": r.title,
            "dose": r.dose,
            "timing": r.timing,
            "time_of_day": r.time_of_day,
            "duration": r.duration,
            "end_date": r.end_date,
            "advice_text": r.advice_text,
            "done_today": r.last_done_date == today_str,
        }
        for r in rows
        if r.end_date is None or r.end_date >= today_str
    ]


@app.post("/reminders/{reminder_id}/done")
def mark_reminder_done(
    reminder_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Mark a reminder as done for today (patient or permitted family)."""
    patient_id = _get_reminder_patient_id(db, user)
    if not patient_id:
        raise HTTPException(status_code=403, detail="No linked patient")
    reminder = db.query(Reminder).filter(Reminder.id == reminder_id, Reminder.is_active.is_(True)).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Reminder not found")
    if reminder.patient_id != patient_id:
        raise HTTPException(status_code=403, detail="Access denied")

    today_str = datetime.now(timezone.utc).date().isoformat()
    reminder.last_done_date = today_str
    db.commit()

    log_audit(
        db,
        action="reminder_done",
        user_id=user.id,
        resource=f"reminder:{reminder.id}",
        details=f"date={today_str}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": reminder.id, "done_today": True}


class UpdatePatientTemplatesRequest(BaseModel):
    template_ids: list[int]


@app.get("/care-templates")
def list_care_templates(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List all active care templates."""
    rows = db.query(CareTemplate).filter(CareTemplate.is_active.is_(True)).order_by(CareTemplate.id.asc()).all()
    return [
        {
            "id": t.id,
            "slug": t.slug,
            "name": t.name,
            "description": t.description,
            "fields": json.loads(t.fields_json),
        }
        for t in rows
    ]


@app.put("/patients/{patient_id}/templates")
def set_patient_templates(
    patient_id: int,
    body: UpdatePatientTemplatesRequest,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor")),
    db: Session = Depends(get_db),
):
    """Admin or doctor: assign one or more care templates to a patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    unique_ids = list(dict.fromkeys(body.template_ids))
    if unique_ids:
        found = db.query(CareTemplate).filter(CareTemplate.id.in_(unique_ids), CareTemplate.is_active.is_(True)).all()
        if len(found) != len(unique_ids):
            raise HTTPException(status_code=400, detail="One or more template IDs are invalid")

    patient.template_ids_json = json.dumps(unique_ids)
    db.commit()

    templates, fields = get_combined_fields_for_patient(db, patient)
    log_audit(
        db,
        action="patient_templates_updated",
        user_id=user.id,
        resource=f"patient:{patient.id}",
        details=f"template_ids={unique_ids}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "patient_id": patient.id,
        "template_ids": unique_ids,
        "templates": [{"id": t.id, "slug": t.slug, "name": t.name} for t in templates],
        "fields": fields,
    }


@app.get("/patients/{patient_id}/visit-form")
def get_patient_visit_form(
    patient_id: int,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient")),
    db: Session = Depends(get_db),
):
    """Return combined visit form fields for a patient (defaults to General)."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    templates, fields = get_combined_fields_for_patient(db, patient)
    return {
        "patient_id": patient.id,
        "templates": [{"id": t.id, "slug": t.slug, "name": t.name} for t in templates],
        "fields": fields,
    }


class DoctorNoteRequest(BaseModel):
    note: str


def _build_report_from_care(db: Session, visit: Visit, patient: Patient, report: VisitReport) -> dict:
    raw_obs = care_client.get_observations(patient.care_patient_id, report.care_encounter_id)
    notes_text = care_client.get_visit_note_text(report.care_note_id) if report.care_note_id else ""

    FRIENDLY_VITAL_LABELS = {
        "Blood pressure panel": "Blood pressure",
        "Heart rate": "Pulse",
        "Oxygen saturation in Arterial blood by Pulse oximetry": "Oxygen level (SpO2)",
        "Glucose [Mass/volume] in Blood": "Blood sugar",
        "Body Weight": "Weight",
        "Body temperature": "Body temperature",
    }
    _, template_fields = get_combined_fields_for_patient(db, patient)
    fields_by_key = {f["key"]: f for f in template_fields}
    KEY_BY_FRIENDLY = {
        "Blood pressure": "bp_systolic",
        "Pulse": "pulse",
        "Oxygen level (SpO2)": "spo2",
        "Blood sugar": "blood_sugar",
        "Weight": "weight",
        "Body temperature": "temperature",
    }
    RANGE_KEY_BY_FRIENDLY = {
        "Blood pressure": "bp",
        "Pulse": "pulse",
        "Oxygen level (SpO2)": "spo2",
        "Blood sugar": "blood_sugar",
        "Body temperature": "temperature",
    }

    vitals = []
    for ob in raw_obs:
        raw_display = (ob.get("main_code") or {}).get("display", "Observation")
        friendly_name = FRIENDLY_VITAL_LABELS.get(raw_display, raw_display)
        val_obj = ob.get("value") or {}
        val_str = val_obj.get("value", "")
        unit_obj = val_obj.get("unit") or {}
        unit_str = unit_obj.get("display", "")
        unit_code = unit_obj.get("code", "")
        if unit_code == "[degF]" or unit_str == "deg":
            unit_str = "°F"
        elif unit_code == "Cel":
            unit_str = "°C"
        fkey = KEY_BY_FRIENDLY.get(friendly_name, "")
        rkey = RANGE_KEY_BY_FRIENDLY.get(friendly_name, "")
        highlight = (
            (evaluate_highlight(fields_by_key.get(fkey, {}), val_str) if fkey in fields_by_key else False)
            or (is_vital_outside_safe_range(rkey, val_str, unit_str) if rkey else False)
        )
        vitals.append({"name": friendly_name, "value": val_str, "unit": unit_str, "highlight": highlight})

    answers = []
    clean_notes = []
    for line in (notes_text or "").splitlines():
        if line.startswith("ANS|") and ":" in line:
            meta, val = line.split(":", 1)
            parts = meta.split("|", 2)
            key = parts[1] if len(parts) > 1 else ""
            label = parts[2] if len(parts) > 2 else key
            val_clean = val.strip()
            answers.append({
                "key": key,
                "label": label,
                "value": val_clean,
                "highlight": evaluate_highlight(fields_by_key.get(key, {}), val_clean),
            })
        elif line.startswith("NOTE:"):
            clean_notes.append(line[5:].strip())
        elif line.strip():
            clean_notes.append(line.strip())

    photo_ids = json.loads(report.care_photo_ids or "[]")
    nurse = db.query(User).filter(User.id == visit.nurse_id).first() if visit.nurse_id else None
    return {
        "visit_id": visit.id,
        "patient_id": patient.id,
        "visit_date": visit.visit_date,
        "visit_time": visit.visit_time,
        "nurse_name": nurse.full_name if nurse else "",
        "vitals": vitals,
        "answers": answers,
        "notes": "\n".join(clean_notes),
        "photo_urls": [f"/visits/{visit.id}/report/photos/{pid}" for pid in photo_ids],
    }


def _to_float_or_none(val: str) -> float | None:
    try:
        return float(val.split()[0])
    except (ValueError, IndexError):
        return None


def _extract_trend_point(report_payload: dict) -> dict:
    point: dict = {
        "visit_id": report_payload["visit_id"],
        "visit_date": report_payload["visit_date"],
        "bp": None,
        "bp_systolic": None,
        "bp_diastolic": None,
        "pulse": None,
        "pulse_num": None,
        "weight": None,
        "weight_num": None,
        "blood_sugar": None,
        "sugar_num": None,
        "spo2": None,
        "spo2_num": None,
        "temperature": None,
        "temp_num": None,
        "alerts": [],
    }
    for v in report_payload.get("vitals", []):
        name = v["name"]
        val = str(v["value"]).strip()
        unit = str(v.get("unit") or "").strip()
        if name == "Blood pressure":
            bp_str = val.split()[0]
            point["bp"] = bp_str
            if "/" in bp_str:
                parts = bp_str.split("/", 1)
                point["bp_systolic"] = _to_float_or_none(parts[0])
                point["bp_diastolic"] = _to_float_or_none(parts[1])
        elif name == "Pulse":
            point["pulse"] = f"{val} {unit}".strip()
            point["pulse_num"] = _to_float_or_none(val)
        elif name == "Weight":
            point["weight"] = f"{val} {unit}".strip()
            point["weight_num"] = _to_float_or_none(val)
        elif name == "Blood sugar":
            point["blood_sugar"] = f"{val} {unit}".strip()
            point["sugar_num"] = _to_float_or_none(val)
        elif name == "Oxygen level (SpO2)":
            point["spo2"] = f"{val} {unit}".strip()
            point["spo2_num"] = _to_float_or_none(val)
        elif name == "Body temperature":
            point["temperature"] = f"{val} {unit}".strip()
            point["temp_num"] = _to_float_or_none(val)
        if v.get("highlight"):
            point["alerts"].append(name)
    return point


@app.get("/doctor/overview")
def doctor_overview(
    _doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only overview: stats, plans waiting, recent completed reports, abnormal-vital patients."""
    today_s = datetime.now(timezone.utc).date().isoformat()
    draft_plans = db.query(CarePlan).filter(CarePlan.status == "DRAFT").order_by(CarePlan.id.desc()).all()

    completed_visits = (
        db.query(Visit)
        .filter(Visit.status == "COMPLETED")
        .order_by(Visit.completed_at.desc(), Visit.id.desc())
        .limit(20)
        .all()
    )
    reports_today = sum(
        1 for v in completed_visits
        if (v.completed_at and v.completed_at.date().isoformat() == today_s) or v.visit_date == today_s
    )

    active_reminders = db.query(Reminder).filter(Reminder.is_active.is_(True)).all()
    missed_today = sum(
        1 for r in active_reminders
        if (not r.end_date or r.end_date >= today_s)
        and r.last_done_date != today_s
    )

    pids = {p.patient_id for p in draft_plans} | {v.patient_id for v in completed_visits}
    pnames = _patient_name_map(db, pids)
    patients_by_id = {p.id: p for p in db.query(Patient).filter(Patient.id.in_(list(pids))).all()} if pids else {}
    files_by_id = {
        f.id: f.file_name
        for f in db.query(PatientFile).filter(PatientFile.id.in_([p.file_id for p in draft_plans])).all()
    } if draft_plans else {}

    recent_reports = []
    attention_by_patient: dict[int, dict] = {}
    for v in completed_visits:
        pat = patients_by_id.get(v.patient_id)
        rep = db.query(VisitReport).filter(VisitReport.visit_id == v.id).first()
        if not pat or not rep:
            continue
        try:
            payload = _build_report_from_care(db, v, pat, rep)
        except httpx.HTTPError:
            continue
        abnormals = [vt["name"] for vt in payload.get("vitals", []) if vt.get("highlight")]
        has_abn = len(abnormals) > 0
        recent_reports.append({
            "visit_id": v.id,
            "patient_id": v.patient_id,
            "patient_name": pnames.get(v.patient_id, f"Patient #{v.patient_id}"),
            "nurse_name": payload.get("nurse_name", ""),
            "visit_date": v.visit_date,
            "visit_time": v.visit_time,
            "completed_at": v.completed_at.isoformat() if v.completed_at else None,
            "has_abnormal_vital": has_abn,
            "abnormal_vitals": abnormals,
        })
        if has_abn and v.patient_id not in attention_by_patient:
            attention_by_patient[v.patient_id] = {
                "patient_id": v.patient_id,
                "patient_name": pnames.get(v.patient_id, f"Patient #{v.patient_id}"),
                "visit_id": v.id,
                "visit_date": v.visit_date,
                "abnormal_vitals": abnormals,
            }

    return {
        "stats": {
            "plans_waiting_approval": len(draft_plans),
            "patients_with_abnormal_vitals": len(attention_by_patient),
            "reports_received_today": reports_today,
            "medicine_doses_missed_today": missed_today,
        },
        "plans_waiting": [
            {
                "plan_id": p.id,
                "patient_id": p.patient_id,
                "patient_name": pnames.get(p.patient_id, f"Patient #{p.patient_id}"),
                "file_name": files_by_id.get(p.file_id, ""),
                "created_at": p.created_at.isoformat(),
            }
            for p in draft_plans[:10]
        ],
        "recent_reports": recent_reports[:10],
        "patients_needing_attention": list(attention_by_patient.values()),
    }


@app.get("/doctor/patients")
def doctor_list_patients(
    _doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only patient list with latest plan status and last vitals summary."""
    patients = db.query(Patient).order_by(Patient.id.desc()).all()
    cur_year = datetime.now(timezone.utc).year
    out = []
    for p in patients:
        try:
            care_data = care_client.get_patient(p.care_patient_id)
        except httpx.HTTPError:
            care_data = {"name": f"Patient #{p.id}", "gender": "", "phone_number": "", "address": ""}
        yob = care_data.get("year_of_birth")
        age = (cur_year - yob) if isinstance(yob, int) else None
        latest_plan = db.query(CarePlan).filter(CarePlan.patient_id == p.id).order_by(CarePlan.id.desc()).first()
        visits = db.query(Visit).filter(Visit.patient_id == p.id).order_by(Visit.visit_date.desc(), Visit.id.desc()).all()
        nurse_user = db.query(User).filter(User.id == p.assigned_nurse_id).first() if p.assigned_nurse_id else None

        last_bp = None
        last_sugar = None
        last_spo2 = None
        last_visit_date = None
        has_abn = False
        last_completed = next((v for v in visits if v.status == "COMPLETED"), None)
        if last_completed:
            last_visit_date = last_completed.visit_date
            rep = db.query(VisitReport).filter(VisitReport.visit_id == last_completed.id).first()
            if rep:
                try:
                    rp = _build_report_from_care(db, last_completed, p, rep)
                    tp = _extract_trend_point(rp)
                    last_bp = tp["bp"]
                    last_sugar = tp["blood_sugar"]
                    last_spo2 = tp["spo2"]
                    has_abn = len(tp["alerts"]) > 0
                except httpx.HTTPError:
                    pass

        out.append({
            "id": p.id,
            "name": care_data.get("name", ""),
            "age": age,
            "sex": care_data.get("gender", ""),
            "phone": care_data.get("phone_number", ""),
            "address": care_data.get("address", ""),
            "assigned_nurse_name": nurse_user.full_name if nurse_user else None,
            "latest_plan_status": latest_plan.status if latest_plan else None,
            "visit_count": len(visits),
            "completed_visit_count": sum(1 for v in visits if v.status == "COMPLETED"),
            "last_visit_date": last_visit_date,
            "last_bp": last_bp,
            "last_sugar": last_sugar,
            "last_spo2": last_spo2,
            "has_abnormal_vital": has_abn,
        })
    return out


@app.get("/doctor/patients/{patient_id}")
def doctor_get_patient_detail(
    patient_id: int,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only patient detail: info, approved plan, files, visits, reports, vitals trend, doctor notes."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    templates, _ = get_combined_fields_for_patient(db, patient)
    approved_plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    files = (
        db.query(PatientFile)
        .filter(PatientFile.patient_id == patient.id)
        .order_by(PatientFile.id.desc())
        .all()
    )
    visits = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id)
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .all()
    )

    completed_reports = []
    for v in reversed(visits):  # chronological for trend
        if v.status == "COMPLETED":
            rep = db.query(VisitReport).filter(VisitReport.visit_id == v.id).first()
            if rep:
                try:
                    completed_reports.append(_build_report_from_care(db, v, patient, rep))
                except httpx.HTTPError as exc:
                    raise HTTPException(status_code=502, detail=f"Could not read report from CARE: {exc}")

    vitals_trend = [_extract_trend_point(r) for r in completed_reports]
    completed_reports.reverse()  # newest first for display

    note_rows = (
        db.query(DoctorNote)
        .filter(DoctorNote.patient_id == patient.id)
        .order_by(DoctorNote.id.desc())
        .all()
    )
    doctor_notes = []
    for dn in note_rows:
        doc_user = db.query(User).filter(User.id == dn.doctor_id).first()
        try:
            note_text = care_client.get_doctor_note_text(dn.care_note_id)
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Could not read doctor note from CARE: {exc}")
        doctor_notes.append({
            "id": dn.id,
            "doctor_id": dn.doctor_id,
            "doctor_name": doc_user.full_name if doc_user else f"Doctor #{dn.doctor_id}",
            "created_at": dn.created_at.isoformat(),
            "note": note_text,
        })

    log_audit(
        db,
        action="doctor_patient_viewed",
        user_id=doctor.id,
        resource=f"patient:{patient.id}",
        details=f"reports={len(completed_reports)}, notes={len(doctor_notes)}",
        ip_address=request.client.host if request.client else "",
    )

    try:
        care_data = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_data = {"name": f"Patient #{patient.id}", "gender": "", "phone_number": "", "address": ""}
    yob = care_data.get("year_of_birth")
    age = (datetime.now(timezone.utc).year - yob) if isinstance(yob, int) else None
    assigned_nurse = db.query(User).filter(User.id == patient.assigned_nurse_id).first() if patient.assigned_nurse_id else None

    return {
        "patient": {
            "id": patient.id,
            "name": care_data.get("name", ""),
            "age": age,
            "sex": care_data.get("gender", ""),
            "phone": care_data.get("phone_number", ""),
            "address": care_data.get("address", ""),
            "assigned_nurse_name": assigned_nurse.full_name if assigned_nurse else None,
            "template_ids": json.loads(patient.template_ids_json or "[]"),
            "templates": [{"id": t.id, "slug": t.slug, "name": t.name} for t in templates],
        },
        "approved_plan": _serialize_plan(approved_plan, db) if approved_plan else None,
        "files": [
            {
                "id": f.id,
                "file_name": f.file_name,
                "mime_type": f.mime_type,
                "size_bytes": f.size_bytes,
                "created_at": f.created_at.isoformat(),
            }
            for f in files
        ],
        "visits": [_serialize_visit(db, v) for v in visits],
        "completed_reports": completed_reports,
        "vitals_trend": vitals_trend,
        "safe_ranges": VITALS_SAFE_RANGES,
        "doctor_notes": doctor_notes,
    }


@app.get("/doctor/patients/{patient_id}/notes")
def doctor_list_notes(
    patient_id: int,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only clinical notes for a patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    note_rows = (
        db.query(DoctorNote)
        .filter(DoctorNote.patient_id == patient.id)
        .order_by(DoctorNote.id.desc())
        .all()
    )
    out = []
    for dn in note_rows:
        doc_user = db.query(User).filter(User.id == dn.doctor_id).first()
        try:
            note_text = care_client.get_doctor_note_text(dn.care_note_id)
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Could not read doctor note from CARE: {exc}")
        out.append({
            "id": dn.id,
            "doctor_id": dn.doctor_id,
            "doctor_name": doc_user.full_name if doc_user else f"Doctor #{dn.doctor_id}",
            "created_at": dn.created_at.isoformat(),
            "note": note_text,
        })
    log_audit(
        db,
        action="doctor_notes_viewed",
        user_id=doctor.id,
        resource=f"patient:{patient.id}:notes",
        details=f"count={len(out)}",
        ip_address=request.client.host if request.client else "",
    )
    return out


@app.post("/doctor/patients/{patient_id}/notes", status_code=status.HTTP_201_CREATED)
def doctor_add_note(
    patient_id: int,
    body: DoctorNoteRequest,
    request: Request,
    doctor: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only: add a clinical note saved in CARE linked to the patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    clean_note = (body.note or "").strip()
    if not clean_note:
        raise HTTPException(status_code=400, detail="Clinical note cannot be empty")

    now = datetime.now(timezone.utc)
    try:
        saved = care_client.upload_doctor_note(
            patient.care_patient_id,
            doctor.id,
            doctor.full_name,
            now.isoformat(),
            clean_note,
        )
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Failed saving doctor note to CARE: {exc}")

    dn = DoctorNote(
        patient_id=patient.id,
        doctor_id=doctor.id,
        care_note_id=str(saved["id"]),
        created_at=now,
    )
    db.add(dn)
    db.commit()
    db.refresh(dn)

    log_audit(
        db,
        action="doctor_note_added",
        user_id=doctor.id,
        resource=f"patient:{patient.id}:note:{dn.id}",
        details=f"doctor_id={doctor.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": dn.id,
        "doctor_id": doctor.id,
        "doctor_name": doctor.full_name,
        "created_at": dn.created_at.isoformat(),
        "note": clean_note,
    }


# ---------------------------------------------------------------------------
# Phase 10: The Store (external seller links + click tracking)
# ---------------------------------------------------------------------------

STORE_CATEGORIES = ("Beds", "Chairs", "Nutrition", "Mobility", "Monitoring")


class ProductCreateRequest(BaseModel):
    name: str
    short_description: str = ""
    price_inr: int
    category: str
    image_url: str = ""
    buy_link: str
    seller_name: str = ""
    is_active: bool = True


class ProductUpdateRequest(BaseModel):
    name: str | None = None
    short_description: str | None = None
    price_inr: int | None = None
    category: str | None = None
    image_url: str | None = None
    buy_link: str | None = None
    seller_name: str | None = None
    is_active: bool | None = None


def _serialize_product(p: Product, click_count: int | None = None) -> dict:
    out = {
        "id": p.id,
        "name": p.name,
        "short_description": p.short_description,
        "price_inr": p.price_inr,
        "category": p.category,
        "image_url": p.image_url,
        "buy_link": p.buy_link,
        "seller_name": p.seller_name,
        "is_active": p.is_active,
        "created_at": p.created_at.isoformat(),
    }
    if click_count is not None:
        out["click_count"] = click_count
    return out


@app.get("/store/products")
def list_store_products(
    category: str | None = None,
    _user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    """List active store products (accessible to patient, family, admin only)."""
    q = db.query(Product).filter(Product.is_active.is_(True))
    if category and category.strip() and category.strip().lower() != "all":
        q = q.filter(func.lower(Product.category) == category.strip().lower())
    rows = q.order_by(Product.id.asc()).all()
    return [_serialize_product(p) for p in rows]


@app.post("/store/products/{product_id}/click")
def track_store_product_click(
    product_id: int,
    user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    """Record a Buy click for an active product and return the seller link."""
    product = db.query(Product).filter(Product.id == product_id, Product.is_active.is_(True)).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    db.add(ProductClick(product_id=product.id, user_id=user.id))
    db.commit()
    return {"ok": True, "product_id": product.id, "buy_link": product.buy_link}


@app.get("/admin/store/products")
def admin_list_store_products(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all store products (including hidden) with click counts."""
    counts = dict(
        db.query(ProductClick.product_id, func.count(ProductClick.id))
        .group_by(ProductClick.product_id)
        .all()
    )
    rows = db.query(Product).order_by(Product.id.desc()).all()
    return [_serialize_product(p, click_count=int(counts.get(p.id, 0))) for p in rows]


@app.post("/admin/store/products", status_code=status.HTTP_201_CREATED)
def admin_create_store_product(
    body: ProductCreateRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create a store product (buy_link must start with https://)."""
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Product name is required")
    if body.price_inr <= 0:
        raise HTTPException(status_code=400, detail="Price must be greater than 0")
    buy_link = body.buy_link.strip()
    if not buy_link.startswith("https://"):
        raise HTTPException(status_code=400, detail="Buy link must start with https://")

    p = Product(
        name=name,
        short_description=body.short_description.strip(),
        price_inr=body.price_inr,
        category=body.category.strip() or "Monitoring",
        image_url=body.image_url.strip(),
        buy_link=buy_link,
        seller_name=body.seller_name.strip(),
        is_active=body.is_active,
    )
    db.add(p)
    db.commit()
    db.refresh(p)

    log_audit(
        db,
        action="product_created",
        user_id=admin.id,
        resource=f"product:{p.id}",
        details=f"name={p.name}, category={p.category}, price_inr={p.price_inr}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_product(p, click_count=0)


@app.put("/admin/store/products/{product_id}")
def admin_update_store_product(
    product_id: int,
    body: ProductUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit or hide/show a store product."""
    p = db.query(Product).filter(Product.id == product_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")

    if body.name is not None:
        if not body.name.strip():
            raise HTTPException(status_code=400, detail="Product name cannot be empty")
        p.name = body.name.strip()
    if body.short_description is not None:
        p.short_description = body.short_description.strip()
    if body.price_inr is not None:
        if body.price_inr <= 0:
            raise HTTPException(status_code=400, detail="Price must be greater than 0")
        p.price_inr = body.price_inr
    if body.category is not None:
        p.category = body.category.strip() or p.category
    if body.image_url is not None:
        p.image_url = body.image_url.strip()
    if body.buy_link is not None:
        link = body.buy_link.strip()
        if not link.startswith("https://"):
            raise HTTPException(status_code=400, detail="Buy link must start with https://")
        p.buy_link = link
    if body.seller_name is not None:
        p.seller_name = body.seller_name.strip()
    if body.is_active is not None:
        p.is_active = body.is_active

    p.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(p)

    click_count = db.query(ProductClick).filter(ProductClick.product_id == p.id).count()
    log_audit(
        db,
        action="product_updated",
        user_id=admin.id,
        resource=f"product:{p.id}",
        details=f"is_active={p.is_active}, price_inr={p.price_inr}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_product(p, click_count=click_count)


# ---------------------------------------------------------------------------
# Phase 10C: Admin Overview, Reports, and Store Image Upload
# ---------------------------------------------------------------------------

STORE_IMAGE_DIR = Path(__file__).resolve().parent.parent / "uploads" / "store_images"
STORE_IMAGE_DIR.mkdir(parents=True, exist_ok=True)


def _friendly_audit_message(entry: AuditLog, user_name: str) -> str:
    actor = user_name or "System"
    a = entry.action
    if a == "patient_created":
        return f"{actor} registered a new patient ({entry.resource})."
    if a == "file_uploaded":
        return f"{actor} uploaded a discharge file ({entry.resource})."
    if a == "draft_plan_created":
        return f"{actor} created a draft care plan ({entry.resource})."
    if a == "plan_approved":
        return f"{actor} approved care plan ({entry.resource})."
    if a == "plan_rejected":
        return f"{actor} rejected care plan ({entry.resource})."
    if a == "visits_created":
        return f"{actor} created scheduled visits ({entry.resource})."
    if a == "nurse_assigned":
        return f"{actor} assigned a nurse to patient visits ({entry.resource})."
    if a == "visit_accepted":
        return f"{actor} accepted a visit ({entry.resource})."
    if a == "visit_time_proposed":
        return f"{actor} proposed a new visit time ({entry.resource})."
    if a == "visit_report_submitted":
        return f"{actor} submitted a visit report ({entry.resource})."
    if a == "product_created":
        return f"{actor} added a store product ({entry.resource})."
    if a == "product_updated":
        return f"{actor} updated a store product ({entry.resource})."
    if a == "login_success":
        return f"{actor} signed in."
    if a == "login_rate_limited":
        return f"Login rate limit triggered ({entry.details})."
    return f"{actor} performed {a.replace('_', ' ')} ({entry.resource})."


def _patient_name_map(db: Session, patient_ids: set[int]) -> dict[int, str]:
    names: dict[int, str] = {}
    if not patient_ids:
        return names
    rows = db.query(Patient).filter(Patient.id.in_(list(patient_ids))).all()
    for p in rows:
        try:
            names[p.id] = care_client.get_patient(p.care_patient_id).get("name") or f"Patient #{p.id}"
        except httpx.HTTPError:
            names[p.id] = f"Patient #{p.id}"
    return names


@app.get("/admin/overview")
def admin_overview(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only overview statistics, needs-attention items, and recent activity."""
    now = datetime.now(timezone.utc)
    today_d = now.date()
    today_s = today_d.isoformat()
    week_start = (today_d - timedelta(days=today_d.weekday())).isoformat()
    week_end = (today_d + timedelta(days=6 - today_d.weekday())).isoformat()
    month_prefix = today_d.strftime("%Y-%m")
    stale_cutoff = now - timedelta(hours=24)

    total_patients = db.query(Patient).count()
    plans_waiting = db.query(CarePlan).filter(CarePlan.status == "DRAFT").order_by(CarePlan.id.desc()).all()
    visits_today = db.query(Visit).filter(Visit.visit_date == today_s, Visit.status != "CANCELLED").count()
    unassigned_rows = db.query(Visit).filter(Visit.status == "UNASSIGNED").order_by(Visit.visit_date.asc()).all()
    confirmed_week = db.query(Visit).filter(
        Visit.status == "CONFIRMED",
        Visit.visit_date >= week_start,
        Visit.visit_date <= week_end,
    ).count()
    completed_month = db.query(Visit).filter(
        Visit.status == "COMPLETED",
        Visit.visit_date.startswith(month_prefix),
    ).count()
    store_clicks = db.query(ProductClick).count()

    stale_rows = (
        db.query(Visit)
        .filter(
            Visit.status.in_(["PROPOSED", "NURSE_ACCEPTED", "PATIENT_ACCEPTED"]),
            Visit.updated_at <= stale_cutoff,
        )
        .order_by(Visit.updated_at.asc())
        .all()
    )

    pids = {v.patient_id for v in unassigned_rows} | {p.patient_id for p in plans_waiting} | {v.patient_id for v in stale_rows}
    pnames = _patient_name_map(db, pids)

    audit_rows = db.query(AuditLog).order_by(AuditLog.id.desc()).limit(15).all()
    user_ids = {a.user_id for a in audit_rows if a.user_id}
    users_by_id = {u.id: u.full_name for u in db.query(User).filter(User.id.in_(list(user_ids))).all()} if user_ids else {}

    return {
        "stats": {
            "total_patients": total_patients,
            "plans_waiting_approval": len(plans_waiting),
            "visits_today": visits_today,
            "unassigned_visits": len(unassigned_rows),
            "confirmed_visits_this_week": confirmed_week,
            "completed_visits_this_month": completed_month,
            "store_clicks": store_clicks,
        },
        "needs_attention": {
            "unassigned_visits": [
                {
                    "visit_id": v.id,
                    "patient_id": v.patient_id,
                    "patient_name": pnames.get(v.patient_id, f"Patient #{v.patient_id}"),
                    "visit_date": v.visit_date,
                    "visit_time": v.visit_time,
                }
                for v in unassigned_rows[:20]
            ],
            "plans_waiting": [
                {
                    "plan_id": p.id,
                    "patient_id": p.patient_id,
                    "patient_name": pnames.get(p.patient_id, f"Patient #{p.patient_id}"),
                    "created_at": p.created_at.isoformat(),
                }
                for p in plans_waiting[:20]
            ],
            "stale_proposed_visits": [
                {
                    "visit_id": v.id,
                    "patient_id": v.patient_id,
                    "patient_name": pnames.get(v.patient_id, f"Patient #{v.patient_id}"),
                    "visit_date": v.visit_date,
                    "status": v.status,
                    "updated_at": v.updated_at.isoformat(),
                }
                for v in stale_rows[:20]
            ],
        },
        "recent_activity": [
            {
                "id": a.id,
                "action": a.action,
                "message": _friendly_audit_message(a, users_by_id.get(a.user_id, "") if a.user_id else ""),
                "created_at": a.created_at.isoformat(),
            }
            for a in audit_rows
        ],
    }


@app.get("/admin/reports")
def admin_reports(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only analytics for Recharts: visits/week, store clicks/product, new patients/month."""
    visits = db.query(Visit).all()
    by_week: dict[str, dict] = {}
    for v in visits:
        try:
            d = datetime.strptime(v.visit_date, "%Y-%m-%d").date()
            iso = d.isocalendar()
            wk = f"{iso.year}-W{iso.week:02d}"
        except ValueError:
            wk = "Unknown"
        bucket = by_week.setdefault(
            wk,
            {"week": wk, "COMPLETED": 0, "CONFIRMED": 0, "PROPOSED": 0, "UNASSIGNED": 0, "CANCELLED": 0},
        )
        st = v.status if v.status in bucket else "PROPOSED"
        bucket[st] += 1

    products = db.query(Product).order_by(Product.id.asc()).all()
    clicks_by_pid = dict(
        db.query(ProductClick.product_id, func.count(ProductClick.id))
        .group_by(ProductClick.product_id)
        .all()
    )
    store_clicks = [
        {"name": p.name[:22], "clicks": int(clicks_by_pid.get(p.id, 0))}
        for p in products
    ]

    patients = db.query(Patient).all()
    by_month: dict[str, int] = {}
    for p in patients:
        m = p.created_at.strftime("%Y-%m")
        by_month[m] = by_month.get(m, 0) + 1

    return {
        "visits_per_week": [by_week[k] for k in sorted(by_week.keys())],
        "store_clicks_by_product": store_clicks,
        "new_patients_per_month": [{"month": m, "count": by_month[m]} for m in sorted(by_month.keys())],
    }


@app.post("/admin/store/upload-image", status_code=status.HTTP_201_CREATED)
async def admin_upload_store_image(
    file: UploadFile = File(...),
    _admin: User = Depends(require_roles("admin")),
):
    """Admin-only: upload a JPG or PNG product image (max 2 MB) served through our backend."""
    mime = (file.content_type or "").lower()
    if mime not in ("image/jpeg", "image/jpg", "image/png"):
        raise HTTPException(status_code=400, detail="Product image must be JPG or PNG")
    raw = await file.read()
    if len(raw) == 0:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Product image must be 2 MB or smaller")

    ext = ".png" if mime == "image/png" else ".jpg"
    fname = f"{secrets.token_hex(12)}{ext}"
    (STORE_IMAGE_DIR / fname).write_bytes(raw)
    return {"image_url": f"/store/images/{fname}"}


@app.get("/store/images/{filename}")
def get_store_image(filename: str):
    """Serve uploaded store product images safely from backend storage."""
    if Path(filename).name != filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = STORE_IMAGE_DIR / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Image not found")
    media = "image/png" if filename.lower().endswith(".png") else "image/jpeg"
    return Response(content=path.read_bytes(), media_type=media)


# ---------------------------------------------------------------------------
# Phase 10E: Nurse Web Dashboard Endpoints (nurse-only)
# ---------------------------------------------------------------------------


@app.get("/nurse/visits")
def nurse_list_visits(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only: list assigned visits enriched with patient age, address, and care template names."""
    rows = (
        db.query(Visit)
        .filter(Visit.nurse_id == user.id)
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    cur_year = datetime.now(timezone.utc).year
    patient_cache: dict[int, dict] = {}
    out = []
    for v in rows:
        if v.patient_id not in patient_cache:
            pat = db.query(Patient).filter(Patient.id == v.patient_id).first()
            care_data = {}
            if pat:
                try:
                    care_data = care_client.get_patient(pat.care_patient_id)
                except httpx.HTTPError:
                    care_data = {}
            yob = care_data.get("year_of_birth")
            age = (cur_year - yob) if isinstance(yob, int) else None
            tpls, _ = get_combined_fields_for_patient(db, pat) if pat else ([], [])
            patient_cache[v.patient_id] = {
                "name": care_data.get("name") or f"Patient #{v.patient_id}",
                "age": age,
                "address": care_data.get("address", ""),
                "template_names": [t.name for t in tpls],
            }
        pinfo = patient_cache[v.patient_id]
        base = _serialize_visit(db, v)
        base["patient_name"] = pinfo["name"]
        base["patient_age"] = pinfo["age"]
        base["patient_address"] = pinfo["address"]
        base["template_names"] = pinfo["template_names"]
        out.append(base)
    return out


@app.get("/nurse/patients")
def nurse_list_patients(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only: list patients assigned to this nurse with their latest completed visit report."""
    assigned_visits = db.query(Visit).filter(Visit.nurse_id == user.id).all()
    pids = {v.patient_id for v in assigned_visits}
    direct_patients = db.query(Patient).filter(Patient.assigned_nurse_id == user.id).all()
    for dp in direct_patients:
        pids.add(dp.id)
    if not pids:
        return []

    patients = db.query(Patient).filter(Patient.id.in_(list(pids))).order_by(Patient.id.desc()).all()
    cur_year = datetime.now(timezone.utc).year
    today_s = datetime.now(timezone.utc).date().isoformat()
    out = []
    for p in patients:
        try:
            care_data = care_client.get_patient(p.care_patient_id)
        except httpx.HTTPError:
            care_data = {"name": f"Patient #{p.id}", "gender": "", "phone_number": "", "address": ""}
        yob = care_data.get("year_of_birth")
        age = (cur_year - yob) if isinstance(yob, int) else None
        tpls, _ = get_combined_fields_for_patient(db, p)
        p_visits = (
            db.query(Visit)
            .filter(Visit.patient_id == p.id, Visit.nurse_id == user.id)
            .order_by(Visit.visit_date.desc(), Visit.id.desc())
            .all()
        )
        next_v = next((v for v in reversed(p_visits) if v.visit_date >= today_s and v.status != "CANCELLED"), None)
        last_comp = next((v for v in p_visits if v.status == "COMPLETED"), None)
        latest_report = None
        if last_comp:
            rep = db.query(VisitReport).filter(VisitReport.visit_id == last_comp.id).first()
            if rep:
                try:
                    latest_report = _build_report_from_care(db, last_comp, p, rep)
                except httpx.HTTPError:
                    latest_report = None
        out.append({
            "id": p.id,
            "name": care_data.get("name") or f"Patient #{p.id}",
            "age": age,
            "sex": care_data.get("gender", ""),
            "phone": care_data.get("phone_number", ""),
            "address": care_data.get("address", ""),
            "templates": [{"id": t.id, "name": t.name} for t in tpls],
            "next_visit_date": next_v.visit_date if next_v else None,
            "next_visit_status": next_v.status if next_v else None,
            "latest_report": latest_report,
        })
    return out
