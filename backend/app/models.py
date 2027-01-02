from datetime import datetime, timezone

from sqlalchemy import ARRAY, Boolean, DateTime, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Role(Base):
    """User role (admin, doctor, nurse, patient, family)."""

    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), default="", nullable=False)

    users: Mapped[list["User"]] = relationship(back_populates="role")


class User(Base):
    """Platform user account."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    phone: Mapped[str | None] = mapped_column(String(32), nullable=True)
    preferred_language: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    insurance_permissions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)

    role: Mapped["Role"] = relationship(back_populates="users")


class AuditLog(Base):
    """Audit trail for logins, views, and changes."""

    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    resource: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    details: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class Patient(Base):
    """Stores only our ID, CARE patient ID, creator, and timestamp."""

    __tablename__ = "patients"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_patient_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    patient_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    assigned_nurse_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    assigned_nurse_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    price_per_visit: Mapped[int | None] = mapped_column(Integer, nullable=True)
    total_price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    emergency_contact_name: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    emergency_contact_phone: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    emergency_contact_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    emergency_contact_relation: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    emergency_contact_consent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    template_ids_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    service_zone: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    state: Mapped[str] = mapped_column(String(64), default="Maharashtra", nullable=False)
    city: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False)
    preferred_nurse_gender: Mapped[str | None] = mapped_column(String(24), nullable=True)
    account_status: Mapped[str] = mapped_column(String(24), default="active", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PatientFile(Base):
    """Stores only our file metadata and CARE file ID."""

    __tablename__ = "patient_files"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    care_file_id: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(128), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    uploaded_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class CarePlan(Base):
    """Post-discharge care plan (DRAFT -> APPROVED or REJECTED)."""

    __tablename__ = "care_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    file_id: Mapped[int] = mapped_column(ForeignKey("patient_files.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="DRAFT", nullable=False, index=True)
    plan_json: Mapped[str] = mapped_column(Text, nullable=False)
    rejection_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    care_document_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    reviewed_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    uploaded_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    visit_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    visit_pattern: Mapped[str] = mapped_column(String(128), default="Once a day", nullable=False)
    admin_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    proposed_schedule_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    service_state: Mapped[str] = mapped_column(String(64), default="Maharashtra", nullable=False)
    service_city: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False)
    service_area: Mapped[str] = mapped_column(String(64), default="Andheri West", nullable=False)
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    consent_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retention_days: Mapped[int] = mapped_column(Integer, default=365, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Visit(Base):
    """Scheduled home care visit with two-sided handshake."""

    __tablename__ = "visits"
    __table_args__ = (
        UniqueConstraint("plan_id", "visit_date", name="uq_visits_plan_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    plan_id: Mapped[int | None] = mapped_column(ForeignKey("care_plans.id"), nullable=True, index=True)
    main_nurse_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    nurse_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    visit_date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    original_visit_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    visit_time: Mapped[str] = mapped_column(String(16), default="10:00 AM", nullable=False)
    visit_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    visit_total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    service_state: Mapped[str] = mapped_column(String(64), default="Maharashtra", nullable=False)
    service_city: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False, index=True)
    service_area: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="UNASSIGNED", nullable=False, index=True)
    nurse_accepted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    patient_accepted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    accepted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    accepted_by_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    change_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    proposed_by_role: Mapped[str | None] = mapped_column(String(16), nullable=True)
    previous_visit_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    previous_visit_time: Mapped[str | None] = mapped_column(String(16), nullable=True)
    proposal_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    charges_status: Mapped[str] = mapped_column(String(16), default="OPEN", nullable=False)
    charges_settled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    charges_settled_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    care_encounter_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    care_episode_id: Mapped[int | None] = mapped_column(ForeignKey("care_episodes.id"), nullable=True, index=True)
    care_request_id: Mapped[int | None] = mapped_column(ForeignKey("care_requests.id"), nullable=True, index=True)
    staff_type: Mapped[str] = mapped_column(String(24), default="nursing", nullable=False)
    price_total_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rate_snapshot_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    platform_fee_percent: Mapped[int | None] = mapped_column(Integer, nullable=True)
    staff_amount_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    scheduled_start_utc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    scheduled_end_utc: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    needs_nurse: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    cover_needed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    priority: Mapped[str] = mapped_column(String(16), default="NORMAL", nullable=False)
    in_progress: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    handover_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    assigned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_escalation_alert_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_patient_reminder_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class VisitReport(Base):
    """Stores CARE references, version metadata, and VivoQuest snapshot for a nurse visit report."""

    __tablename__ = "visit_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), unique=True, nullable=False, index=True)
    care_encounter_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    care_observation_ids: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    care_photo_ids: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    care_note_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    care_pdf_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    submitted_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    patient_hidden_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    visit_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    visit_total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    edited_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    edit_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sync_status: Mapped[str] = mapped_column(String(24), default="SYNCED", nullable=False)
    sync_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_sync_error: Mapped[str] = mapped_column(Text, default="", nullable=False)
    report_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class VisitReportVersion(Base):
    """Immutable history of every submitted/edited version of a visit report."""

    __tablename__ = "visit_report_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_report_id: Mapped[int] = mapped_column(ForeignKey("visit_reports.id"), nullable=False, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot_json: Mapped[str] = mapped_column(Text, nullable=False)
    care_encounter_id: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    care_observation_ids: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    care_photo_ids: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    care_note_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    care_pdf_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    submitted_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    edit_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    superseded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class FamilyConsent(Base):
    """Patient consent granting a family user read-only (and optional plan/reminder) access."""

    __tablename__ = "family_consents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    family_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    granted_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    can_view_plan: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_tick_reminders: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_visits: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_care_plan: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_medication_records: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_reports: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_checkins: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    can_view_charges: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    relation: Mapped[str] = mapped_column(String(32), default="Other", nullable=False)
    is_emergency_contact: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    emergency_contact_consent: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_legal_guardian: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    guardian_document_ref: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    guardian_verified_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    guardian_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    invite_status: Mapped[str] = mapped_column(String(24), default="ACCEPTED", nullable=False)
    chat_joined_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    join_notice_shown_to_patient: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class Reminder(Base):
    """Medicine and nutrition reminders generated strictly from an APPROVED plan."""

    __tablename__ = "reminders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    plan_id: Mapped[int | None] = mapped_column(ForeignKey("care_plans.id"), nullable=True, index=True)
    reminder_type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    dose: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    timing: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    time_of_day: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    duration: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    end_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    advice_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    last_done_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class CareTemplate(Base):
    """Condition-based visit form template (draft, to be reviewed by clinical team)."""

    __tablename__ = "care_templates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    fields_json: Mapped[str] = mapped_column(Text, nullable=False)
    supplies_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    skill_tag: Mapped[str] = mapped_column(String(64), default="general", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="ACTIVE", nullable=False)
    clinical_review_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class Notification(Base):
    """In-app notification for visit proposals, acceptances, time changes, and insurance updates."""

    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="general", nullable=False, index=True)
    event_type: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    title: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    title_key: Mapped[str] = mapped_column(String(96), default="", nullable=False)
    message_key: Mapped[str] = mapped_column(String(96), default="", nullable=False)
    template_params_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    entity_type: Mapped[str] = mapped_column(String(48), default="", nullable=False)
    entity_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    navigation_target: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    dedup_key: Mapped[str] = mapped_column(String(180), default="", nullable=False, index=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    is_dismissed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class DoctorNote(Base):
    """Reference to a doctor's clinical note stored in CARE (doctors-only)."""

    __tablename__ = "doctor_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    doctor_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    care_note_id: Mapped[str] = mapped_column(String(128), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class LoginAttempt(Base):
    """Tracks login attempts per email for rate limiting."""

    __tablename__ = "login_attempts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    success: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    attempted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class Product(Base):
    """Home-care equipment/nutrition product listed in the Store (external seller links)."""

    __tablename__ = "products"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    short_description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    price_inr: Mapped[int] = mapped_column(Integer, nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    image_url: Mapped[str] = mapped_column(Text, default="", nullable=False)
    buy_link: Mapped[str] = mapped_column(Text, nullable=False)
    seller_name: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ProductClick(Base):
    """Tracks each Buy button click in the Store."""

    __tablename__ = "product_clicks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    clicked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class StoreOrder(Base):
    """In-app Store order placed by a patient or an active Care Circle family member."""

    __tablename__ = "store_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    ordered_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    ordered_by_name: Mapped[str] = mapped_column(String(160), nullable=False)
    ordered_by_role: Mapped[str] = mapped_column(String(24), nullable=False)  # patient | family
    paid_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    paid_by_name: Mapped[str] = mapped_column(String(160), nullable=False)
    receipt_name: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    receipt_number: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    delivery_address: Mapped[str] = mapped_column(Text, default="", nullable=False)
    total_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending_payment", nullable=False, index=True)
    provider: Mapped[str] = mapped_column(String(24), default="mock", nullable=False)  # razorpay | mock
    gateway_order_id: Mapped[str] = mapped_column(String(128), default="", nullable=False, index=True)
    gateway_payment_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    gateway_refund_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    refund_amount_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    refund_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class StoreOrderItem(Base):
    """Line item belonging to a StoreOrder."""

    __tablename__ = "store_order_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    order_id: Mapped[int] = mapped_column(ForeignKey("store_orders.id"), nullable=False, index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), nullable=False, index=True)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    unit_price_paise: Mapped[int] = mapped_column(Integer, nullable=False)


class ClinicalThresholdConfig(Base):
    """Clinician-configurable vital sign thresholds and visit-comparison delta limits."""

    __tablename__ = "clinical_threshold_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    vital_key: Mapped[str] = mapped_column(String(48), unique=True, nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(128), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    min_value: Mapped[float] = mapped_column(Float, nullable=False)
    max_value: Mapped[float] = mapped_column(Float, nullable=False)
    urgent_min: Mapped[float | None] = mapped_column(Float, nullable=True)
    urgent_max: Mapped[float | None] = mapped_column(Float, nullable=True)
    delta_alert_threshold: Mapped[float | None] = mapped_column(Float, nullable=True)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class HealthAlert(Base):
    """Persistent clinical, vital-comparison, follow-up, and missed-medication alerts."""

    __tablename__ = "health_alerts"
    __table_args__ = (
        UniqueConstraint("patient_id", "source_ref", name="uq_health_alerts_patient_source"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    alert_type: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(24), default="health", nullable=False, index=True)
    priority: Mapped[str] = mapped_column(String(24), default="attention", nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    details_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    source_ref: Mapped[str] = mapped_column(String(128), nullable=False)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_dismissed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_critical: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    dismissed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PatientNurseConversation(Base):
    """Persistent conversation identity per (patient_id, nurse_id) pair, archived/reactivated by assignment."""

    __tablename__ = "patient_nurse_conversations"
    __table_args__ = (
        UniqueConstraint("patient_id", "nurse_id", name="uq_patient_nurse_conversation"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(16), default="ACTIVE", nullable=False, index=True)  # ACTIVE | ARCHIVED
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    last_message_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PatientMessage(Base):
    """One-to-one message thread between a patient and their assigned nurse."""

    __tablename__ = "patient_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    conversation_id: Mapped[int | None] = mapped_column(ForeignKey("patient_nurse_conversations.id"), nullable=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    sender_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    recipient_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    message_type: Mapped[str] = mapped_column(String(24), default="TEXT", nullable=False)
    lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    live_is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    live_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    live_ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    live_duration_label: Mapped[str | None] = mapped_column(String(32), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_for_sender: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_for_recipient: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_for_everyone: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_for_everyone_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    edit_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PatientMessageEditHistory(Base):
    """Audit log of original text and every edit made to a Care Circle chat message."""

    __tablename__ = "patient_message_edit_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    message_id: Mapped[int] = mapped_column(ForeignKey("patient_messages.id"), nullable=False, index=True)
    edited_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    old_body: Mapped[str] = mapped_column(Text, nullable=False)
    new_body: Mapped[str] = mapped_column(Text, nullable=False)
    edited_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PatientMessageHidden(Base):
    """Per-user hidden messages (delete for me / clear chat) in Care Circle group chat."""

    __tablename__ = "patient_message_hidden"
    __table_args__ = (
        UniqueConstraint("message_id", "user_id", name="uq_patient_message_hidden_msg_user"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    message_id: Mapped[int] = mapped_column(ForeignKey("patient_messages.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PatientCheckin(Base):
    """Daily patient check-in (one row per patient per day, upserted on same day)."""

    __tablename__ = "patient_checkins"
    __table_args__ = (
        UniqueConstraint("patient_id", "checkin_date", name="uq_patient_checkins_patient_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    checkin_date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    mood: Mapped[str] = mapped_column(String(16), nullable=False)
    symptoms: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    input_method: Mapped[str] = mapped_column(String(16), default="TYPED", nullable=False)
    original_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    original_lang: Mapped[str] = mapped_column(String(16), default="en", nullable=False)
    translated_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    translations_cache_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    translation_status: Mapped[str] = mapped_column(String(16), default="NONE", nullable=False)
    alert_level: Mapped[str] = mapped_column(String(24), default="NONE", nullable=False)
    alert_keywords: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CareRequest(Base):
    """Patient request for extra care services, handled by Admin."""

    __tablename__ = "care_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    care_type: Mapped[str] = mapped_column(String(24), nullable=False)
    staff_type: Mapped[str] = mapped_column(String(24), default="nursing", nullable=False)
    gender_preference: Mapped[str] = mapped_column(String(24), default="", nullable=False)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    start_time: Mapped[str] = mapped_column(String(16), default="10:00 AM", nullable=False)
    duration_text: Mapped[str] = mapped_column(String(128), nullable=False)
    duration_value: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    duration_unit: Mapped[str] = mapped_column(String(16), default="hours", nullable=False)
    hours_per_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    input_method: Mapped[str] = mapped_column(String(16), default="TYPED", nullable=False)
    original_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    original_lang: Mapped[str] = mapped_column(String(16), default="en", nullable=False)
    translated_en: Mapped[str | None] = mapped_column(Text, nullable=True)
    translation_status: Mapped[str] = mapped_column(String(16), default="NONE", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="sent", nullable=False, index=True)
    price_total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price_per_day: Mapped[int | None] = mapped_column(Integer, nullable=True)
    price_total_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rate_snapshot_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    terms_accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    terms_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    payment_status: Mapped[str] = mapped_column(String(24), default="none", nullable=False)
    price_offered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    price_reminder_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decline_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    confirmed_visit_ids_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    assigned_nurse_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    assigned_nurse_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    assignment_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    staff_care_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    start_photo_data_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    completion_photo_data_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    visit_summary_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    service_area: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False)
    matching_started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    matching_deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reminder_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_reminder_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ReminderTick(Base):
    """Per-day dose completion history for reminders (records exact taken_at timestamp)."""

    __tablename__ = "reminder_ticks"
    __table_args__ = (
        UniqueConstraint("reminder_id", "tick_date", name="uq_reminder_ticks_rem_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    reminder_id: Mapped[int] = mapped_column(ForeignKey("reminders.id"), nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    tick_date: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    taken_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CareEpisode(Base):
    """Groups a patient's care visits into an episode (closed once all visits are terminal)."""

    __tablename__ = "care_episodes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PendingContactChange(Base):
    """Pending verified email or phone change for a user."""

    __tablename__ = "pending_contact_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    change_type: Mapped[str] = mapped_column(String(16), nullable=False)  # email | phone
    new_value: Mapped[str] = mapped_column(String(255), nullable=False)
    otp_code: Mapped[str] = mapped_column(String(16), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class FamilyInviteToken(Base):
    """One-time invite link / OTP allowing a family member to set their own password."""

    __tablename__ = "family_invite_tokens"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    consent_id: Mapped[int] = mapped_column(ForeignKey("family_consents.id"), nullable=False, index=True)
    family_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    invite_token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    otp_code: Mapped[str] = mapped_column(String(16), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PrivacyDeleteRequest(Base):
    """Patient account/data deletion request for admin review (does not auto-delete)."""

    __tablename__ = "privacy_delete_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="PENDING", nullable=False, index=True)
    admin_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class NotificationPreference(Base):
    """Per-user notification preferences (urgent health alerts are always locked ON)."""

    __tablename__ = "notification_preferences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, nullable=False, index=True)
    medicine_reminders: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    visit_updates: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    alerts: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    daily_checkin_reminder: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    daily_checkin_reminder_time: Mapped[str] = mapped_column(String(8), default="09:00", nullable=False)
    chat_muted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    insurance_in_app: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    insurance_email: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    insurance_push: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    preferred_language: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsuranceNotificationOutbox(Base):
    """Transactional outbox for durable email & push delivery of insurance notifications."""

    __tablename__ = "insurance_notification_outbox"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    notification_id: Mapped[int | None] = mapped_column(ForeignKey("notifications.id"), nullable=True, index=True)
    recipient_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    recipient_role: Mapped[str] = mapped_column(String(24), default="patient", nullable=False)
    channel: Mapped[str] = mapped_column(String(16), nullable=False)  # email | push
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    event_ref: Mapped[str] = mapped_column(String(128), nullable=False)
    dedup_key: Mapped[str] = mapped_column(String(180), unique=True, nullable=False, index=True)
    language: Mapped[str] = mapped_column(String(8), default="en", nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    next_retry_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_error: Mapped[str] = mapped_column(Text, default="", nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CheckinEscalationConfig(Base):
    """Doctor/admin-configurable symptom keys that trigger immediate check-in escalation."""

    __tablename__ = "checkin_escalation_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    symptom_key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(128), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class NurseProfile(Base):
    """Service zones, skills, languages, gender, and capacity for a nurse."""

    __tablename__ = "nurse_profiles"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, nullable=False, index=True)
    service_zones: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, nullable=False)
    city: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False)
    home_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    home_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    skills: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, nullable=False)
    languages: Mapped[list[str]] = mapped_column(ARRAY(Text), default=list, nullable=False)
    gender: Mapped[str] = mapped_column(String(24), default="", nullable=False)
    max_visits_per_day: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    work_phone: Mapped[str | None] = mapped_column(String(24), nullable=True)
    share_phone_with_colleagues: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    phone_shared_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    organization_id: Mapped[str] = mapped_column(String(64), default="default", nullable=False)
    photo_data_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    home_address: Mapped[str] = mapped_column(Text, default="", nullable=False)
    education_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    certificates_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    weekly_availability_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    staff_type: Mapped[str] = mapped_column(String(24), default="nursing", nullable=False)
    id_verification_status: Mapped[str] = mapped_column(String(24), default="UNVERIFIED", nullable=False)
    id_verified_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    id_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    id_rejection_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    id_documents_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    payout_upi_id_enc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    payout_upi_masked: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    payout_bank_account_enc: Mapped[str] = mapped_column(Text, default="", nullable=False)
    payout_bank_last4: Mapped[str] = mapped_column(String(8), default="", nullable=False)
    payout_ifsc: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    payout_account_name: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class NurseUnavailability(Base):
    """Nurse leave, sick, or emergency unavailability windows."""

    __tablename__ = "nurse_unavailability"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    start_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    end_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    type: Mapped[str] = mapped_column(String(24), nullable=False)  # SICK | EMERGENCY | LEAVE | OTHER
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="REQUESTED", nullable=False, index=True)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class VisitAssignmentHistory(Base):
    """Audit trail of nurse assignments, replacements, and declines per visit."""

    __tablename__ = "visit_assignment_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    from_nurse: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    to_nurse: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    mode: Mapped[str] = mapped_column(String(24), nullable=False)  # AUTO | ADMIN | DECLINE_RETRY
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class PatientLocation(Base):
    """Saved home pin for a patient (kept across visits)."""

    __tablename__ = "patient_locations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), unique=True, nullable=False, index=True)
    home_lat: Mapped[float] = mapped_column(Float, nullable=False)
    home_lng: Mapped[float] = mapped_column(Float, nullable=False)
    label: Mapped[str] = mapped_column(String(128), default="Home", nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class VisitLocationShare(Base):
    """Time-boxed visit location share (PIN or LIVE) visible only to current assigned nurse."""

    __tablename__ = "visit_location_shares"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lng: Mapped[float] = mapped_column(Float, nullable=False)
    accuracy: Mapped[float | None] = mapped_column(Float, nullable=True)
    kind: Mapped[str] = mapped_column(String(16), default="PIN", nullable=False)  # PIN | LIVE
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class CoverRequest(Base):
    """Single-visit cover request from the original nurse to a candidate nurse."""

    __tablename__ = "cover_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    from_nurse: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    to_nurse: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), default="PENDING", nullable=False, index=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class SupportRequest(Base):
    """Escalation to admin when no cover nurse is available."""

    __tablename__ = "support_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    visit_ids: Mapped[list[int]] = mapped_column(ARRAY(Integer), default=list, nullable=False)
    reason: Mapped[str] = mapped_column(String(64), default="NO_COVER", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="OPEN", nullable=False, index=True)
    resolved_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    resolution: Mapped[str] = mapped_column(Text, default="", nullable=False)
    last_reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class VisitEvent(Base):
    """Server-truth arrive/finish timestamps and overdue report reminder tracking."""

    __tablename__ = "visit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), unique=True, nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    arrived_client_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_client_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    arrived_offline: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    arrive_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    arrive_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    arrive_accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    arrive_distance_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    arrive_location_status: Mapped[str] = mapped_column(String(24), default="ok", nullable=False)
    arrive_distance_flagged: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    finish_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    finish_lng: Mapped[float | None] = mapped_column(Float, nullable=True)
    finish_accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    finish_location_status: Mapped[str] = mapped_column(String(24), default="ok", nullable=False)
    nurse_overdue_reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_overdue_notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ExtraTestCatalog(Base):
    """Admin-managed catalog of point-of-care / extra tests with optional reference ranges."""

    __tablename__ = "extra_test_catalog"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    unit: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    normal_low: Mapped[float | None] = mapped_column(Float, nullable=True)
    normal_high: Mapped[float | None] = mapped_column(Float, nullable=True)
    default_price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    needs_clinical_review: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ExtraTest(Base):
    """Extra clinical test performed during or around a home visit."""

    __tablename__ = "extra_tests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int | None] = mapped_column(ForeignKey("visits.id"), nullable=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    catalog_id: Mapped[int | None] = mapped_column(ForeignKey("extra_test_catalog.id"), nullable=True)
    test_name: Mapped[str] = mapped_column(String(160), nullable=False)
    result_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str] = mapped_column(String(40), default="", nullable=False)
    result_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    price: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="RESULT_READY", nullable=False)
    source: Mapped[str] = mapped_column(String(32), default="NURSE_JUDGEMENT", nullable=False)
    advised_by_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    advised_doctor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    source_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    doctor_confirmation: Mapped[str] = mapped_column(String(24), default="NOT_NEEDED", nullable=False)
    doctor_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    photos_json: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    original_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="en", nullable=False)
    flag: Mapped[str] = mapped_column(String(32), default="NOT_INTERPRETED", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    edited_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    edit_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    performed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class SupplyCatalog(Base):
    """Admin-managed catalog of reimbursable/billable supplies."""

    __tablename__ = "supply_catalog"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    unit: Mapped[str] = mapped_column(String(40), default="unit", nullable=False)
    price: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class VisitExtraItem(Base):
    """Extra supply/consumable item used during a visit, requiring patient_ack and admin approval."""

    __tablename__ = "visit_extra_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    catalog_id: Mapped[int | None] = mapped_column(ForeignKey("supply_catalog.id"), nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    quantity: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    unit_price: Mapped[int] = mapped_column(Integer, nullable=False)
    total: Mapped[int] = mapped_column(Integer, nullable=False)
    original_total: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    receipt_photo: Mapped[str | None] = mapped_column(String(128), nullable=True)
    is_reimbursable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="PENDING", nullable=False, index=True)
    decided_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    admin_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    patient_ack: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    patient_visible: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_by_vivoquest: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    patient_update_note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class WoundPhotoTag(Base):
    """Tags a visit photo with a wound_site label for longitudinal comparison."""

    __tablename__ = "wound_photo_tags"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey("visits.id"), nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    care_file_id: Mapped[str] = mapped_column(String(128), nullable=False)
    wound_site: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class SupportThread(Base):
    """Patient-to-VivoQuest support thread (no phone numbers exposed)."""

    __tablename__ = "support_threads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    topic: Mapped[str] = mapped_column(String(24), default="GENERAL", nullable=False)
    linked_item_id: Mapped[int | None] = mapped_column(ForeignKey("visit_extra_items.id"), nullable=True, index=True)
    visit_id: Mapped[int | None] = mapped_column(ForeignKey("visits.id"), nullable=True, index=True)
    status: Mapped[str] = mapped_column(String(16), default="OPEN", nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SupportMessage(Base):
    """Message inside a patient-to-VivoQuest support thread."""

    __tablename__ = "support_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    thread_id: Mapped[int] = mapped_column(ForeignKey("support_threads.id"), nullable=False, index=True)
    sender: Mapped[str] = mapped_column(String(16), nullable=False)
    sender_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class NurseThread(Base):
    """Direct nurse-to-nurse chat thread, optionally linked to a cover request or visit."""

    __tablename__ = "nurse_threads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nurse_a: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    nurse_b: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    cover_request_id: Mapped[int | None] = mapped_column(ForeignKey("cover_requests.id"), nullable=True, index=True)
    visit_id: Mapped[int | None] = mapped_column(ForeignKey("visits.id"), nullable=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_by_nurse_a: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_by_nurse_b: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class NurseMessage(Base):
    """Message within a nurse-to-nurse chat thread."""

    __tablename__ = "nurse_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    thread_id: Mapped[int] = mapped_column(ForeignKey("nurse_threads.id"), nullable=False, index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class NurseAdminMessage(Base):
    """Direct message between a nurse and the admin team (e.g. when no cover nurse is free)."""

    __tablename__ = "nurse_admin_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    nurse_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    sender_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    sender_role: Mapped[str] = mapped_column(String(16), nullable=False)  # NURSE | ADMIN
    text: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PlatformFeeConfig(Base):
    """Admin-managed platform fee percent per staff_type with effective-from history."""

    __tablename__ = "platform_fee_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    staff_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # nursing | non_nursing
    fee_percent: Mapped[int] = mapped_column(Integer, nullable=False)
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class IdDocumentType(Base):
    """Admin-editable list of allowed staff ID document types."""

    __tablename__ = "id_document_types"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    code: Mapped[str] = mapped_column(String(48), unique=True, nullable=False)
    label: Mapped[str] = mapped_column(String(96), nullable=False)
    requires_last4: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_optional: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ExtraCareRateCard(Base):
    """Admin-managed rate card per staff_type with history (all money in paise)."""

    __tablename__ = "extra_care_rate_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    staff_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # nursing | non_nursing
    day_hourly_rate_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    night_hourly_rate_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    night_start_hour: Mapped[int] = mapped_column(Integer, default=22, nullable=False)
    night_end_hour: Mapped[int] = mapped_column(Integer, default=6, nullable=False)
    minimum_hours: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    full_day_rate_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    flat_24h_rate_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    night_shift_rate_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class RefundPolicyTier(Base):
    """Admin-editable cancellation & refund policy tiers (applied in Phase F; shown in Phase B terms)."""

    __tablename__ = "refund_policy_tiers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    scope: Mapped[str] = mapped_column(String(32), default="extra_care", nullable=False, index=True)
    scope_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    min_hours_before_start: Mapped[int] = mapped_column(Integer, nullable=False)
    refund_percent: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    deduction_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ExtraCarePayment(Base):
    """UPI payment record linked to a CareRequest."""

    __tablename__ = "extra_care_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_request_id: Mapped[int] = mapped_column(ForeignKey("care_requests.id"), nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    initiated_by: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    provider: Mapped[str] = mapped_column(String(24), default="mock", nullable=False)  # razorpay | mock
    gateway_order_id: Mapped[str] = mapped_column(String(128), default="", nullable=False, index=True)
    gateway_payment_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    upi_qr_payload: Mapped[str] = mapped_column(Text, default="", nullable=False)
    upi_intent_url: Mapped[str] = mapped_column(Text, default="", nullable=False)
    qr_id: Mapped[str] = mapped_column(String(128), default="", nullable=False, index=True)
    qr_image_url: Mapped[str] = mapped_column(Text, default="", nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)  # pending | paid | failed | expired
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    failure_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    test_mode: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    receipt_number: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    gateway_refund_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    refund_amount_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    refund_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ExtraCareMatchingConfig(Base):
    """Admin-configurable auto-matching timing, reminders, and service areas for paid Extra Care requests."""

    __tablename__ = "extra_care_matching_configs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    matching_deadline_hours: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    reminder_after_minutes: Mapped[int] = mapped_column(Integer, default=120, nullable=False)
    max_reminders: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    service_areas_json: Mapped[str] = mapped_column(Text, default='["Mumbai"]', nullable=False)
    arrive_distance_threshold_m: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    staff_response_timeout_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    max_hours_per_request: Mapped[int] = mapped_column(Integer, default=24, nullable=False)
    max_days_per_request: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    updated_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class StaffOffer(Base):
    """Broadcast offer row per (care_request_id, staff_id) for a paid Extra Care request."""

    __tablename__ = "staff_offers"
    __table_args__ = (
        UniqueConstraint("care_request_id", "staff_id", name="uq_staff_offer_req_staff"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_request_id: Mapped[int] = mapped_column(ForeignKey("care_requests.id"), nullable=False, index=True)
    staff_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False, index=True)  # open | accepted | declined | taken | expired | cancelled
    staff_amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    notified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decline_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)


class DeviceToken(Base):
    """Registered Expo push tokens per user/device for fast staff notifications."""

    __tablename__ = "device_tokens"
    __table_args__ = (
        UniqueConstraint("user_id", "token", name="uq_device_token_user_token"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    token: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    platform: Mapped[str] = mapped_column(String(24), default="unknown", nullable=False)
    device_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PasswordResetOTP(Base):
    """DB-backed, single-use, keyed-HMAC password reset OTP (survives restarts & multi-server)."""

    __tablename__ = "password_reset_otps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    otp_hmac: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class RateLimitEvent(Base):
    """DB-backed rate limit counter event (survives restarts & works across servers)."""

    __tablename__ = "rate_limit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    bucket_key: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class EarlyAccessLead(Base):
    """Early access lead submitted on the public landing page (no Firebase)."""

    __tablename__ = "early_access_leads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    phone: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    message: Mapped[str] = mapped_column(Text, default="", nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ConcernReport(Base):
    """Safety & trust concern report submitted on /safety."""

    __tablename__ = "concern_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    reference_number: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    reporter_name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact: Mapped[str] = mapped_column(String(255), nullable=False)
    city: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False, index=True)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ServiceLead(Base):
    """Public homecare service booking lead (no health details stored)."""

    __tablename__ = "service_leads"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    request_number: Mapped[str] = mapped_column(String(40), unique=True, index=True, nullable=False)
    service_slug: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    service_name: Mapped[str] = mapped_column(String(120), nullable=False)
    sub_option: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    city: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    preferred_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    time_window: Mapped[str] = mapped_column(String(24), nullable=False)
    contact_mode: Mapped[str] = mapped_column(String(24), nullable=False)
    consent_agreed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    consent_text_version: Mapped[str] = mapped_column(String(32), default="v1-2026-12", nullable=False)
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    source_page: Mapped[str] = mapped_column(String(120), default="/", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="new", nullable=False, index=True)
    assigned_admin_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    due_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    first_called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    provider_team: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    provider_slot: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    connected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    connected_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    callback_reminder_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    due_soon_notified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    overdue_notified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class ServiceLeadCallLog(Base):
    """Coordinator/admin call log entry for a service lead."""

    __tablename__ = "service_lead_call_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    lead_id: Mapped[int] = mapped_column(ForeignKey("service_leads.id", ondelete="CASCADE"), nullable=False, index=True)
    called_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    outcome: Mapped[str] = mapped_column(String(32), nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    callback_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)


class ServiceLeadSettings(Base):
    """Single-row configuration for service lead callback SLA, working hours, and retention."""

    __tablename__ = "service_lead_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    callback_hours: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    work_start_hour: Mapped[int] = mapped_column(Integer, default=8, nullable=False)
    work_end_hour: Mapped[int] = mapped_column(Integer, default=20, nullable=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=180, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class CareCase(Base):
    """Post-discharge / prescription intake care case with server-enforced state machine."""

    __tablename__ = "care_cases"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    case_number: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    public_token: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    full_name: Mapped[str] = mapped_column(String(160), nullable=False)
    phone: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    email: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    address: Mapped[str] = mapped_column(Text, nullable=False)
    city: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    pincode: Mapped[str] = mapped_column(String(12), default="", nullable=False)
    for_whom: Mapped[str] = mapped_column(String(24), default="self", nullable=False)
    patient_name: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    patient_phone: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    patient_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    consent_agreed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    consent_text_version: Mapped[str] = mapped_column(String(32), default="v1-2026-12", nullable=False)
    consent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    source_page: Mapped[str] = mapped_column(String(120), default="/upload-prescription", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="inquiry", nullable=False, index=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    service_area: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    service_type: Mapped[str] = mapped_column(String(24), default="nursing", nullable=False)
    doctor_hospital: Mapped[str] = mapped_column(Text, default="", nullable=False)
    first_36_hours: Mapped[str] = mapped_column(Text, default="", nullable=False)
    daily_routine: Mapped[str] = mapped_column(Text, default="", nullable=False)
    nutrition: Mapped[str] = mapped_column(Text, default="", nullable=False)
    rate_per_visit_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    calculated_total_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    final_total_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    price_override_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    rate_frozen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    plan_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    patient_id: Mapped[int | None] = mapped_column(ForeignKey("patients.id"), nullable=True, index=True)
    care_plan_id: Mapped[int | None] = mapped_column(ForeignKey("care_plans.id"), nullable=True, index=True)
    app_link_token: Mapped[str | None] = mapped_column(String(80), unique=True, index=True, nullable=True)
    app_link_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    patient_signed_in_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retention_days: Mapped[int] = mapped_column(Integer, default=365, nullable=False)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    documents: Mapped[list["CareCaseDocument"]] = relationship(
        back_populates="care_case",
        cascade="all, delete-orphan",
        order_by="CareCaseDocument.id",
    )
    plan_versions: Mapped[list["CareCasePlanVersion"]] = relationship(
        back_populates="care_case",
        cascade="all, delete-orphan",
        order_by="CareCasePlanVersion.version_number.desc()",
    )
    draft_visits: Mapped[list["CareCaseDraftVisit"]] = relationship(
        back_populates="care_case",
        cascade="all, delete-orphan",
        order_by="CareCaseDraftVisit.visit_number",
    )


class CareCaseDocument(Base):
    """Privately stored prescription or discharge summary document for a CareCase."""

    __tablename__ = "care_case_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_case_id: Mapped[int] = mapped_column(ForeignKey("care_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename: Mapped[str] = mapped_column(String(255), nullable=False)
    storage_path: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    care_case: Mapped["CareCase"] = relationship(back_populates="documents")


class CareCasePlanVersion(Base):
    """Version history for manual CareCase plan edits (no AI)."""

    __tablename__ = "care_case_plan_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_case_id: Mapped[int] = mapped_column(ForeignKey("care_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    doctor_hospital: Mapped[str] = mapped_column(Text, default="", nullable=False)
    first_36_hours: Mapped[str] = mapped_column(Text, default="", nullable=False)
    daily_routine: Mapped[str] = mapped_column(Text, default="", nullable=False)
    nutrition: Mapped[str] = mapped_column(Text, default="", nullable=False)
    edited_by_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    care_case: Mapped["CareCase"] = relationship(back_populates="plan_versions")


class CareCaseDraftVisit(Base):
    """Draft visit for a CareCase (not visible to patient or nurse until released)."""

    __tablename__ = "care_case_draft_visits"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_case_id: Mapped[int] = mapped_column(ForeignKey("care_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    visit_number: Mapped[int] = mapped_column(Integer, nullable=False)
    visit_total: Mapped[int] = mapped_column(Integer, nullable=False)
    visit_date: Mapped[str] = mapped_column(String(16), nullable=False)
    visit_time: Mapped[str] = mapped_column(String(16), default="10:00 AM", nullable=False)
    nurse_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True, index=True)
    service_city: Mapped[str] = mapped_column(String(64), default="Mumbai", nullable=False)
    service_area: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="DRAFT", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    care_case: Mapped["CareCase"] = relationship(back_populates="draft_visits")


class CareCasePayment(Base):
    """Payment link & Razorpay transaction record for a CareCase (all money in paise)."""

    __tablename__ = "care_case_payments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    care_case_id: Mapped[int] = mapped_column(ForeignKey("care_cases.id", ondelete="CASCADE"), nullable=False, index=True)
    link_token: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False, index=True)
    # active | paid | failed | expired | cancelled | late_paid_review | refunded
    provider: Mapped[str] = mapped_column(String(24), default="mock", nullable=False)
    gateway_link_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    gateway_short_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    gateway_order_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    gateway_payment_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    gateway_refund_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    payer_email: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    payer_name: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    receipt_number: Mapped[str | None] = mapped_column(String(64), nullable=True)
    failure_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    refund_amount_paise: Mapped[int | None] = mapped_column(Integer, nullable=True)
    refund_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    care_case: Mapped["CareCase"] = relationship()


class VisitRateCard(Base):
    """Per-visit rate card by city and service_type with effective start date (paise)."""

    __tablename__ = "visit_rate_cards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    city: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    service_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # nursing | non_nursing
    per_visit_rate_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    effective_from: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_by: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsurancePolicy(Base):
    """Patient-registered health insurance policy with explicit consent & verification state."""

    __tablename__ = "insurance_policies"
    __table_args__ = (
        UniqueConstraint("patient_id", "insurer_name", "policy_number_hash", name="uq_insurance_policy_patient_hash"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    created_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    insurer_name: Mapped[str] = mapped_column(String(160), nullable=False)
    policy_number_encrypted: Mapped[str] = mapped_column(Text, nullable=False)
    policy_number_last4: Mapped[str] = mapped_column(String(8), nullable=False)
    policy_number_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    policyholder_name: Mapped[str] = mapped_column(String(160), nullable=False)
    policy_type: Mapped[str] = mapped_column(String(32), default="individual", nullable=False)  # individual | family_floater
    relationship_to_patient: Mapped[str] = mapped_column(String(64), default="self", nullable=False)
    sum_insured_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    start_date: Mapped[str] = mapped_column(String(16), nullable=False)
    expiry_date: Mapped[str] = mapped_column(String(16), nullable=False)
    verification_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False, index=True)
    verification_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    verified_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consent_given: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    consent_text_version: Mapped[str] = mapped_column(String(32), default="v1", nullable=False)
    consent_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consent_withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consent_ip: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsuranceDocument(Base):
    """Uploaded or reused clinical/insurance documents stored behind backend proxy."""

    __tablename__ = "insurance_documents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    policy_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_policies.id"), nullable=True, index=True)
    claim_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_claims.id"), nullable=True, index=True)
    doc_type: Mapped[str] = mapped_column(String(48), nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="uploaded", nullable=False)  # uploaded | reused_care_case_doc | reused_patient_file
    reused_care_case_doc_id: Mapped[int | None] = mapped_column(ForeignKey("care_case_documents.id"), nullable=True)
    reused_patient_file_id: Mapped[int | None] = mapped_column(ForeignKey("patient_files.id"), nullable=True)
    care_file_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    local_storage_key: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(120), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sha256_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    uploaded_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    previous_document_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_documents.id"), nullable=True)
    is_current_version: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)
    verification_status: Mapped[str] = mapped_column(String(32), default="pending", nullable=False, index=True)
    rejection_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    verified_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    malware_scan_status: Mapped[str] = mapped_column(String(32), default="pending_scan", nullable=False, index=True)
    malware_scan_engine: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    malware_signature: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    malware_scanned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    malware_scan_attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    malware_last_error: Mapped[str] = mapped_column(Text, default="", nullable=False)
    quarantine_storage_key: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceDocumentScanJob(Base):
    """Durable malware scan job bound to an immutable document version & SHA-256 hash."""

    __tablename__ = "insurance_document_scan_jobs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("insurance_documents.id"), nullable=False, index=True)
    sha256_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending_scan", nullable=False, index=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    next_retry_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_error: Mapped[str] = mapped_column(Text, default="", nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsuranceClaim(Base):
    """Insurance reimbursement claim with 4 independent lifecycle tracks."""

    __tablename__ = "insurance_claims"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    claim_number: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    policy_id: Mapped[int] = mapped_column(ForeignKey("insurance_policies.id"), nullable=False, index=True)
    created_by_user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    source_payment_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)  # care_case | extra_care | visit_extra
    source_payment_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    total_service_fee_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    patient_paid_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    requested_claim_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    approved_amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    settlement_received_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    eligible_refund_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    patient_out_of_pocket_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    doc_verification_status: Mapped[str] = mapped_column(String(32), default="submitted", nullable=False, index=True)
    claim_status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False, index=True)
    settlement_status: Mapped[str] = mapped_column(String(32), default="not_applicable", nullable=False, index=True)
    refund_status: Mapped[str] = mapped_column(String(32), default="not_eligible", nullable=False, index=True)
    settlement_receiver: Mapped[str] = mapped_column(String(24), default="none", nullable=False)  # none | vivoquest | patient
    insurer_reference_no: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    tpa_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    tpa_reference_no: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    service_category: Mapped[str] = mapped_column(String(48), default="home_nursing_visits", nullable=False)
    coverage_status: Mapped[str] = mapped_column(String(32), default="unknown", nullable=False)
    submission_method: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    submission_channel: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    submitted_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    submission_evidence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    disallowed_amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    decision_date: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    decision_evidence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    package_ready: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    package_manifest_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    withdrawal_requested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    withdrawal_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    rejection_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    admin_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsuranceClaimStatusHistory(Base):
    """Immutable timestamped audit trail for each track transition on an insurance claim."""

    __tablename__ = "insurance_claim_status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("insurance_claims.id"), nullable=False, index=True)
    track: Mapped[str] = mapped_column(String(24), nullable=False)  # document | claim | settlement | refund
    from_status: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    to_status: Mapped[str] = mapped_column(String(32), nullable=False)
    reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    actor_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceSettlement(Base):
    """Recorded insurance settlement installment (received by VivoQuest or paid directly to patient)."""

    __tablename__ = "insurance_settlements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    settlement_ref: Mapped[str] = mapped_column(String(48), default="", nullable=False, index=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("insurance_claims.id"), nullable=False, index=True)
    insurer_name: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    tpa_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    external_claim_ref: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    receiver_type: Mapped[str] = mapped_column(String(24), nullable=False)  # vivoquest | patient
    payment_method: Mapped[str] = mapped_column(String(32), default="neft", nullable=False)
    received_amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    allocated_amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    utr_or_reference: Mapped[str] = mapped_column(String(120), default="", nullable=False, index=True)
    settlement_date: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    settlement_evidence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    verification_status: Mapped[str] = mapped_column(String(32), default="verification_pending", nullable=False, index=True)
    recorded_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceRefund(Base):
    """Durable, idempotent patient refund intent issued only after verified settlement receipt by VivoQuest."""

    __tablename__ = "insurance_refunds"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    refund_ref: Mapped[str] = mapped_column(String(48), default="", nullable=False, index=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("insurance_claims.id"), nullable=False, index=True)
    settlement_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_settlements.id"), nullable=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    source_payment_type: Mapped[str] = mapped_column(String(32), nullable=False)
    source_payment_id: Mapped[int] = mapped_column(Integer, nullable=False)
    original_payment_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    refund_amount_paise: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="pending_approval", nullable=False, index=True)
    gateway_refund_id: Mapped[str] = mapped_column(String(128), default="", nullable=False, index=True)
    gateway_status: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    failure_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    initiated_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approved_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reserved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class InsuranceWebhookEvent(Base):
    """Deduplicated Razorpay refund webhook event log for insurance refunds."""

    __tablename__ = "insurance_webhook_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    event_id: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    gateway_refund_id: Mapped[str] = mapped_column(String(128), default="", nullable=False, index=True)
    gateway_payment_id: Mapped[str] = mapped_column(String(128), default="", nullable=False)
    amount_paise: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    payload_json: Mapped[str] = mapped_column(Text, default="{}", nullable=False)
    processed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceDocumentRequest(Base):
    """Admin-to-patient request for additional or corrected insurance documents."""

    __tablename__ = "insurance_document_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    policy_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_policies.id"), nullable=True, index=True)
    claim_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_claims.id"), nullable=True, index=True)
    doc_type: Mapped[str] = mapped_column(String(48), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    instructions: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="open", nullable=False, index=True)  # open | resubmitted | resolved
    requested_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class InsuranceConsentRecord(Base):
    """Versioned audit record of explicit patient consent and withdrawal."""

    __tablename__ = "insurance_consent_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    policy_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_policies.id"), nullable=True, index=True)
    claim_id: Mapped[int | None] = mapped_column(ForeignKey("insurance_claims.id"), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False)
    purpose: Mapped[str] = mapped_column(String(64), default="insurance_claim_assistance", nullable=False)
    consent_text_version: Mapped[str] = mapped_column(String(32), default="v2", nullable=False)
    status: Mapped[str] = mapped_column(String(24), default="active", nullable=False, index=True)  # active | withdrawn
    consented_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    representative_info: Mapped[str] = mapped_column(String(160), default="", nullable=False)


class InsuranceInsurerQuery(Base):
    """Insurer request for additional information or documents during claim review."""

    __tablename__ = "insurance_insurer_queries"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    claim_id: Mapped[int] = mapped_column(ForeignKey("insurance_claims.id"), nullable=False, index=True)
    patient_id: Mapped[int] = mapped_column(ForeignKey("patients.id"), nullable=False, index=True)
    query_reference: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    received_date: Mapped[str] = mapped_column(String(16), nullable=False)
    requested_info: Mapped[str] = mapped_column(Text, nullable=False)
    requested_doc_type: Mapped[str] = mapped_column(String(48), default="", nullable=False)
    response_deadline: Mapped[str] = mapped_column(String(16), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="open", nullable=False, index=True)  # open | patient_responded | submitted_to_insurer | resolved
    supporting_evidence: Mapped[str] = mapped_column(Text, default="", nullable=False)
    patient_instructions: Mapped[str] = mapped_column(Text, default="", nullable=False)
    response_notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    recorded_by_user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), nullable=True)
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)







class FinancialStepUpGrant(Base):
    """Server-verified short-lived privileged re-authentication grant for financial actions."""

    __tablename__ = "financial_step_up_grants"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    jti: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), nullable=False, index=True)
    token_version: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    auth_method: Mapped[str] = mapped_column(String(32), default="password", nullable=False)
    verified_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ip_address: Mapped[str] = mapped_column(String(64), default="", nullable=False)
