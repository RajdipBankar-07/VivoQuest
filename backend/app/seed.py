from sqlalchemy.orm import Session

from app.models import Role, User

ROLES = [
    ("admin", "Website dashboard: register patients, assign nurses, pricing, store"),
    ("doctor", "Website only: approve plans, view reports"),
    ("nurse", "Mobile app: home visits, vitals, photos, notes"),
    ("patient", "Mobile app and website: view reports, accept visits, invite family"),
    ("family", "Mobile app and website: view-only reports with patient consent"),
]


def seed_roles_and_admin(db: Session, hash_password_fn) -> None:
    """Ensure the 5 core roles exist and create a default admin if none exists."""
    for name, description in ROLES:
        if not db.query(Role).filter(Role.name == name).first():
            db.add(Role(name=name, description=description))
    db.commit()

    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if admin_role and not db.query(User).filter(User.email == "admin@vivoquest.com").first():
        db.add(
            User(
                email="admin@vivoquest.com",
                full_name="VivoQuest Admin",
                password_hash=hash_password_fn("Admin123!"),
                role_id=admin_role.id,
                is_active=True,
            )
        )
        db.commit()

    doctor_role = db.query(Role).filter(Role.name == "doctor").first()
    if doctor_role and not db.query(User).filter(User.email == "doctor@vivoquest.com").first():
        db.add(
            User(
                email="doctor@vivoquest.com",
                full_name="Dr. Mehta",
                password_hash=hash_password_fn("Doctor123!"),
                role_id=doctor_role.id,
                is_active=True,
            )
        )
        db.commit()
