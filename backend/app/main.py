from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
from pathlib import Path

import httpx
from fastapi import Depends, FastAPI, File, HTTPException, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr
from sqlalchemy import text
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
from app.database import Base, SessionLocal, engine, get_db
from app.extractor import extract_plan
from app.models import AuditLog, CarePlan, Patient, PatientFile, Role, User
from app.seed import seed_roles_and_admin


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_roles_and_admin(db, hash_password)
    finally:
        db.close()
    yield


app = FastAPI(title="VivoQuest Backend", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://127.0.0.1:3000"],
    allow_credentials=True,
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
    """Authenticate user, log the login attempt, and return a JWT token."""
    ip = request.client.host if request.client else ""
    user = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.email == body.email)
        .first()
    )

    if not user or not user.is_active or not verify_password(body.password, user.password_hash):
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

        items.append(
            {
                "id": row.id,
                "care_patient_id": row.care_patient_id,
                "created_by": row.created_by,
                "created_at": row.created_at.isoformat(),
                "name": care_data.get("name", ""),
                "sex": care_data.get("gender", ""),
                "year_of_birth": care_data.get("year_of_birth"),
                "phone": care_data.get("phone_number", ""),
                "address": care_data.get("address", ""),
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
    return {
        "id": row.id,
        "care_patient_id": row.care_patient_id,
        "created_by": row.created_by,
        "created_at": row.created_at.isoformat(),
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
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """List uploaded discharge summary metadata for a patient."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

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
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Protected proxy download: streams file from CARE through our backend."""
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


def _serialize_plan(plan: CarePlan) -> dict:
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
        .first()
    )
    if not file_row:
        raise HTTPException(status_code=404, detail="Patient file not found")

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
    """List plans for a patient. Nurse, patient, and family ONLY see APPROVED plans."""
    query = db.query(CarePlan).filter(CarePlan.patient_id == patient_id)
    if user.role.name in ("nurse", "patient", "family"):
        query = query.filter(CarePlan.status == "APPROVED")
    rows = query.order_by(CarePlan.id.desc()).all()
    return [_serialize_plan(r) for r in rows]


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

    data = _serialize_plan(row)
    data["patient_name"] = patient_name
    data["file_name"] = file_row.file_name if file_row else ""
    data["file_mime_type"] = file_row.mime_type if file_row else ""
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
        raise HTTPException(status_code=400, detail="Only DRAFT plans can be edited")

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
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    if row.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Only DRAFT plans can be approved")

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
    row = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Plan not found")
    if row.status != "DRAFT":
        raise HTTPException(status_code=400, detail="Only DRAFT plans can be rejected")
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
