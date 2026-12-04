from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Request, status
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
from app.database import Base, SessionLocal, engine, get_db
from app.models import AuditLog, Role, User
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
