from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Patient, Role, User

ROLES = [
    ("admin", "Website dashboard: register patients, assign nurses, pricing, store"),
    ("doctor", "Website only: approve plans, view reports"),
    ("care_coordinator", "Website only: manage service leads and coordinate callbacks"),
    ("nurse", "Mobile app: home visits, vitals, photos, notes"),
    ("patient", "Mobile app and website: view reports, accept visits, invite family"),
    ("family", "Mobile app and website: view-only reports with patient consent"),
]


def seed_roles_and_admin(db: Session, hash_password_fn) -> None:
    """Ensure the 6 core roles and default test users exist."""
    for name, description in ROLES:
        if not db.query(Role).filter(Role.name == name).first():
            db.add(Role(name=name, description=description))
    db.commit()

    if (settings.env or "development").strip().lower() != "development":
        return

    defaults = [
        ("admin", "admin@vivoquest.com", "VivoQuest Admin", "Admin123!"),
        ("doctor", "doctor@vivoquest.com", "Dr. Mehta", "Doctor123!"),
        ("care_coordinator", "coordinator@vivoquest.com", "Riya Coordinator", "Coord123!"),
        ("nurse", "nurse@vivoquest.com", "Nurse Priya", "Nurse123!"),
        ("patient", "patient@vivoquest.com", "Asha Test Patient", "Patient123!"),
    ]
    for role_name, email, full_name, password in defaults:
        role = db.query(Role).filter(Role.name == role_name).first()
        if role and not db.query(User).filter(User.email == email).first():
            try:
                db.add(
                    User(
                        email=email,
                        full_name=full_name,
                        password_hash=hash_password_fn(password),
                        role_id=role.id,
                        is_active=True,
                    )
                )
                db.commit()
            except IntegrityError:
                db.rollback()

    # Link patient@vivoquest.com to the latest unlinked patient if one exists
    patient_user = db.query(User).filter(User.email == "patient@vivoquest.com").first()
    if patient_user and not db.query(Patient).filter(Patient.patient_user_id == patient_user.id).first():
        latest_patient = db.query(Patient).filter(Patient.patient_user_id.is_(None)).order_by(Patient.id.desc()).first()
        if latest_patient:
            latest_patient.patient_user_id = patient_user.id
            db.commit()
