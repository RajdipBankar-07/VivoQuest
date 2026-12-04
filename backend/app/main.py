from contextlib import asynccontextmanager
from datetime import datetime, timezone

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, status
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
from app.models import AuditLog, Patient, Role, User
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
