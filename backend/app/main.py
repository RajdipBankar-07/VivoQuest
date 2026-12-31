import asyncio
import base64
from contextlib import asynccontextmanager
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import ipaddress
import json
import logging
import os
from pathlib import Path
import re
import secrets
import time
from typing import Literal

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import and_, func, or_, text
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
from app.checkin_keywords import detect_checkin_keywords
from app.discharge_plans_service import (
    DISCHARGE_DOCS_DIR,
    LOCATION_CATALOG,
    create_signed_doc_token,
    list_nurses_for_discharge_plan,
    map_discharge_visit_status,
    schedule_discharge_plan_visits,
    send_next_day_visit_reminders,
    validate_controlled_location,
    verify_signed_doc_token,
)
from app.alerts_service import (
    CLINIC_TZ,
    MEDICINE_SLOT_SCHEDULE,
    build_health_analysis_summary,
    build_vital_comparisons,
    ensure_default_thresholds,
    evaluate_visit_report_alerts,
    sync_followup_alert,
    sync_missed_medicine_alerts,
)
from app.config import settings
from app.database import Base, SessionLocal, engine, get_db
from app.email_service import send_family_invite_email
from app.extractor import extract_plan
from app.pdf_util import build_visit_report_pdf
from app.matching_service import (
    accept_care_request_by_staff,
    admin_assign_staff_for_care_request,
    broadcast_offers_for_care_request,
    compute_staff_amount_paise,
    decline_care_request_by_staff,
    get_configured_service_areas,
    get_matching_config,
    get_matching_staff_for_care_request,
    handle_staff_cancel_after_accept,
    map_care_request_stage,
    notify_patient_and_family_safe,
    refresh_open_requests_for_staff,
    run_extra_care_matching_sweep,
)
from app.service_leads_router import OPEN_SLA_STATUSES, router as service_leads_router
from app.care_cases_router import (
    cleanup_expired_care_case_documents,
    expire_unanswered_nurse_visits,
    handle_care_case_payment_link_webhook,
    handle_care_case_webhook_event,
    reconcile_unpaid_care_case_links,
    router as care_cases_router,
)
from app.payment_gateway import get_payment_gateway
from app.models import (
    AuditLog,
    CareEpisode,
    CarePlan,
    CareRequest,
    CareTemplate,
    CheckinEscalationConfig,
    ClinicalThresholdConfig,
    CoverRequest,
    DeviceToken,
    ConcernReport,
    EarlyAccessLead,
    ServiceLead,
    PasswordResetOTP,
    RateLimitEvent,
    DoctorNote,
    ExtraCareMatchingConfig,
    CareCase,
    CareCasePayment,
    ExtraCarePayment,
    ExtraCareRateCard,
    ExtraTest,
    ExtraTestCatalog,
    FamilyConsent,
    FamilyInviteToken,
    HealthAlert,
    IdDocumentType,
    LoginAttempt,
    Notification,
    NotificationPreference,
    NurseAdminMessage,
    NurseMessage,
    NurseProfile,
    NurseThread,
    NurseUnavailability,
    Patient,
    PatientCheckin,
    PatientFile,
    PatientLocation,
    PatientMessage,
    PatientMessageEditHistory,
    PatientMessageHidden,
    PatientNurseConversation,
    PendingContactChange,
    PlatformFeeConfig,
    PrivacyDeleteRequest,
    Product,
    ProductClick,
    RefundPolicyTier,
    Reminder,
    ReminderTick,
    Role,
    StaffOffer,
    StoreOrder,
    StoreOrderItem,
    SupplyCatalog,
    SupportMessage,
    SupportRequest,
    SupportThread,
    User,
    Visit,
    VisitAssignmentHistory,
    VisitEvent,
    VisitExtraItem,
    VisitLocationShare,
    VisitReport,
    VisitReportVersion,
    WoundPhotoTag,
)
from app.replacement_engine import (
    COVER_TRAVEL_BUFFER_MINUTES,
    _haversine_km,
    check_and_repeat_support_reminders,
    cleanup_expired_location_shares,
    expire_stale_cover_requests,
    first_visit_done_for_patient,
    get_cover_candidates,
    get_patient_meta,
    get_required_skills,
    get_reschedule_eligibility,
    notify_admins,
    notify_permitted_family,
)
from app.pdf_util import generate_extra_care_receipt_pdf_bytes
from app.push_service import send_push_to_user
from app.report_service import (
    build_snapshot_payload,
    filter_report_for_role,
    generate_snapshot_pdf_bytes,
    notify_report_distribution,
    push_report_to_care_with_retry,
)
from app.schedule_util import (
    IST,
    acquire_nurse_lock,
    acquire_patient_lock,
    compute_care_request_window_utc,
    find_nurse_unavailability_conflict,
    compute_suggested_slots,
    compute_visit_window_utc,
    find_nurse_conflict,
    find_patient_conflict,
    raise_if_nurse_unavailable,
    raise_nurse_conflict_409,
    raise_patient_conflict_409,
)
from app.reminders_util import (
    backfill_approved_plan_reminders,
    compute_end_date,
    create_reminders_for_plan,
    parse_times_of_day,
)
from app.sms_provider import get_sms_provider
from app.translator import get_translator
from app.seed import seed_roles_and_admin
from app.store_seed import seed_store_products
from app.templates_seed import (
    evaluate_highlight,
    get_combined_fields_for_patient,
    get_combined_form_for_patient,
    seed_care_templates,
)
from app.vitals_config import VITALS_SAFE_RANGES, is_vital_outside_safe_range


def _ensure_patient_columns() -> None:
    """Add Phase 6/7/8C+ columns to existing tables if missing (checks information_schema first to avoid locks)."""
    col_checks: list[tuple[str, str, str]] = [
        ("patients", "patient_user_id", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS patient_user_id INTEGER REFERENCES users(id)"),
        ("patients", "assigned_nurse_id", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS assigned_nurse_id INTEGER REFERENCES users(id)"),
        ("patients", "price_per_visit", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS price_per_visit INTEGER"),
        ("patients", "total_price", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS total_price INTEGER"),
        ("patients", "account_status", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS account_status VARCHAR(24) NOT NULL DEFAULT 'active'"),
        ("visits", "care_encounter_id", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS care_encounter_id VARCHAR(64)"),
        ("visits", "completed_at", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ"),
        ("visits", "accepted_by_user_id", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS accepted_by_user_id INTEGER REFERENCES users(id)"),
        ("visits", "accepted_by_name", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS accepted_by_name VARCHAR(255)"),
        ("family_consents", "can_view_plan", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_plan BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "can_tick_reminders", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_tick_reminders BOOLEAN NOT NULL DEFAULT FALSE"),
        ("reminders", "time_of_day", "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS time_of_day VARCHAR(64) NOT NULL DEFAULT ''"),
        ("reminders", "end_date", "ALTER TABLE reminders ADD COLUMN IF NOT EXISTS end_date VARCHAR(16)"),
        ("patients", "template_ids_json", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS template_ids_json TEXT NOT NULL DEFAULT '[]'"),
        ("notifications", "is_dismissed", "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_dismissed BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_checkins", "original_text", "ALTER TABLE patient_checkins ADD COLUMN IF NOT EXISTS original_text TEXT NOT NULL DEFAULT ''"),
        ("patient_checkins", "original_lang", "ALTER TABLE patient_checkins ADD COLUMN IF NOT EXISTS original_lang VARCHAR(16) NOT NULL DEFAULT 'en'"),
        ("patient_checkins", "translated_en", "ALTER TABLE patient_checkins ADD COLUMN IF NOT EXISTS translated_en TEXT"),
        ("patient_checkins", "translation_status", "ALTER TABLE patient_checkins ADD COLUMN IF NOT EXISTS translation_status VARCHAR(16) NOT NULL DEFAULT 'NONE'"),
        ("care_requests", "input_method", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS input_method VARCHAR(16) NOT NULL DEFAULT 'TYPED'"),
        ("care_requests", "original_text", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS original_text TEXT NOT NULL DEFAULT ''"),
        ("care_requests", "original_lang", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS original_lang VARCHAR(16) NOT NULL DEFAULT 'en'"),
        ("care_requests", "translated_en", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS translated_en TEXT"),
        ("care_requests", "translation_status", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS translation_status VARCHAR(16) NOT NULL DEFAULT 'NONE'"),
        ("visits", "care_episode_id", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS care_episode_id INTEGER REFERENCES care_episodes(id)"),
        ("visit_reports", "patient_hidden_at", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS patient_hidden_at TIMESTAMPTZ"),
        ("users", "phone", "ALTER TABLE users ADD COLUMN IF NOT EXISTS phone VARCHAR(32)"),
        ("users", "preferred_language", "ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(8) NOT NULL DEFAULT 'en'"),
        ("users", "token_version", "ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0"),
        ("patients", "emergency_contact_name", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact_name VARCHAR(128) NOT NULL DEFAULT ''"),
        ("patients", "assigned_nurse_at", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS assigned_nurse_at TIMESTAMPTZ"),
        ("family_consents", "chat_joined_at", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS chat_joined_at TIMESTAMPTZ"),
        ("family_consents", "join_notice_shown_to_patient", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS join_notice_shown_to_patient BOOLEAN NOT NULL DEFAULT TRUE"),
        ("patient_messages", "recipient_user_id", "ALTER TABLE patient_messages ALTER COLUMN recipient_user_id DROP NOT NULL"),
        ("patients", "emergency_contact_phone", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact_phone VARCHAR(32) NOT NULL DEFAULT ''"),
        ("patients", "emergency_contact_email", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact_email VARCHAR(255) NOT NULL DEFAULT ''"),
        ("patients", "emergency_contact_relation", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact_relation VARCHAR(32) NOT NULL DEFAULT ''"),
        ("patients", "emergency_contact_consent", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS emergency_contact_consent BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "is_legal_guardian", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS is_legal_guardian BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "guardian_document_ref", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS guardian_document_ref VARCHAR(255) NOT NULL DEFAULT ''"),
        ("family_consents", "guardian_verified_by_user_id", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS guardian_verified_by_user_id INTEGER REFERENCES users(id)"),
        ("family_consents", "guardian_verified_at", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS guardian_verified_at TIMESTAMPTZ"),
        ("family_consents", "can_view_visits", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_visits BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "can_view_care_plan", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_care_plan BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "can_view_medication_records", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_medication_records BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_messages", "deleted_for_sender", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS deleted_for_sender BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_messages", "deleted_for_recipient", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS deleted_for_recipient BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_messages", "deleted_for_everyone", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS deleted_for_everyone BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_messages", "deleted_for_everyone_at", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS deleted_for_everyone_at TIMESTAMPTZ"),
        ("patient_messages", "deleted_by_user_id", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS deleted_by_user_id INTEGER REFERENCES users(id)"),
        ("extra_tests", "price", "ALTER TABLE extra_tests ADD COLUMN IF NOT EXISTS price INTEGER"),
        ("family_consents", "can_view_reports", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_reports BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "can_view_checkins", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_checkins BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "relation", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS relation VARCHAR(32) NOT NULL DEFAULT 'Other'"),
        ("family_consents", "is_emergency_contact", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS is_emergency_contact BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "emergency_contact_consent", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS emergency_contact_consent BOOLEAN NOT NULL DEFAULT FALSE"),
        ("family_consents", "invite_status", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS invite_status VARCHAR(24) NOT NULL DEFAULT 'ACCEPTED'"),
        ("visits", "duration_minutes", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS duration_minutes INTEGER NOT NULL DEFAULT 60"),
        ("visits", "scheduled_start_utc", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS scheduled_start_utc TIMESTAMPTZ"),
        ("visits", "scheduled_end_utc", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS scheduled_end_utc TIMESTAMPTZ"),
        ("visit_reports", "care_pdf_id", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS care_pdf_id VARCHAR(64)"),
        ("visit_reports", "version", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1"),
        ("visit_reports", "edited_at", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ"),
        ("visit_reports", "edited_by", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS edited_by INTEGER REFERENCES users(id)"),
        ("visit_reports", "edit_reason", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS edit_reason TEXT NOT NULL DEFAULT ''"),
        ("visit_reports", "sync_status", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS sync_status VARCHAR(24) NOT NULL DEFAULT 'SYNCED'"),
        ("visit_reports", "sync_attempts", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS sync_attempts INTEGER NOT NULL DEFAULT 0"),
        ("visit_reports", "last_sync_error", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS last_sync_error TEXT NOT NULL DEFAULT ''"),
        ("visit_reports", "report_json", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS report_json TEXT NOT NULL DEFAULT '{}'"),
        ("visit_reports", "visit_number", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS visit_number INTEGER"),
        ("visit_reports", "visit_total", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS visit_total INTEGER"),
        ("care_templates", "supplies_json", "ALTER TABLE care_templates ADD COLUMN IF NOT EXISTS supplies_json TEXT NOT NULL DEFAULT '[]'"),
        ("care_templates", "skill_tag", "ALTER TABLE care_templates ADD COLUMN IF NOT EXISTS skill_tag VARCHAR(64) NOT NULL DEFAULT 'general'"),
        ("care_templates", "status", "ALTER TABLE care_templates ADD COLUMN IF NOT EXISTS status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE'"),
        ("care_templates", "clinical_review_note", "ALTER TABLE care_templates ADD COLUMN IF NOT EXISTS clinical_review_note TEXT NOT NULL DEFAULT ''"),
        ("patients", "service_zone", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS service_zone VARCHAR(64) NOT NULL DEFAULT ''"),
        ("patients", "city", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS city VARCHAR(64) NOT NULL DEFAULT 'Mumbai'"),
        ("patients", "preferred_nurse_gender", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS preferred_nurse_gender VARCHAR(24)"),
        ("visits", "needs_nurse", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS needs_nurse BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visits", "cover_needed", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS cover_needed BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visits", "priority", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS priority VARCHAR(16) NOT NULL DEFAULT 'NORMAL'"),
        ("visits", "in_progress", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS in_progress BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visits", "handover_note", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS handover_note TEXT NOT NULL DEFAULT ''"),
        ("visits", "assigned_at", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ"),
        ("visits", "last_escalation_alert_at", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS last_escalation_alert_at TIMESTAMPTZ"),
        ("patient_messages", "message_type", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS message_type VARCHAR(24) NOT NULL DEFAULT 'TEXT'"),
        ("patient_messages", "lat", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION"),
        ("patient_messages", "lng", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION"),
        ("nurse_profiles", "work_phone", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS work_phone VARCHAR(24)"),
        ("nurse_profiles", "share_phone_with_colleagues", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS share_phone_with_colleagues BOOLEAN NOT NULL DEFAULT TRUE"),
        ("nurse_profiles", "phone_shared_consent_at", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS phone_shared_consent_at TIMESTAMPTZ"),
        ("nurse_profiles", "organization_id", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS organization_id VARCHAR(64) NOT NULL DEFAULT 'default'"),
        ("nurse_profiles", "photo_data_url", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS photo_data_url TEXT"),
        ("nurse_profiles", "home_address", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS home_address TEXT NOT NULL DEFAULT ''"),
        ("nurse_profiles", "education_json", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS education_json TEXT NOT NULL DEFAULT '[]'"),
        ("nurse_profiles", "certificates_json", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS certificates_json TEXT NOT NULL DEFAULT '[]'"),
        ("nurse_profiles", "weekly_availability_json", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS weekly_availability_json TEXT NOT NULL DEFAULT '{}'"),
        ("nurse_threads", "deleted_by_nurse_a", "ALTER TABLE nurse_threads ADD COLUMN IF NOT EXISTS deleted_by_nurse_a BOOLEAN NOT NULL DEFAULT FALSE"),
        ("nurse_threads", "deleted_by_nurse_b", "ALTER TABLE nurse_threads ADD COLUMN IF NOT EXISTS deleted_by_nurse_b BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visits", "charges_status", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS charges_status VARCHAR(16) NOT NULL DEFAULT 'OPEN'"),
        ("visits", "charges_settled_at", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS charges_settled_at TIMESTAMPTZ"),
        ("visits", "charges_settled_note", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS charges_settled_note TEXT NOT NULL DEFAULT ''"),
        ("visits", "original_visit_date", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS original_visit_date VARCHAR(16)"),
        ("visits", "last_patient_reminder_at", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS last_patient_reminder_at TIMESTAMPTZ"),
        ("visit_reports", "is_synthetic", "ALTER TABLE visit_reports ADD COLUMN IF NOT EXISTS is_synthetic BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visit_extra_items", "updated_by_vivoquest", "ALTER TABLE visit_extra_items ADD COLUMN IF NOT EXISTS updated_by_vivoquest BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visit_extra_items", "patient_update_note", "ALTER TABLE visit_extra_items ADD COLUMN IF NOT EXISTS patient_update_note TEXT NOT NULL DEFAULT ''"),
        ("visit_extra_items", "original_total", "ALTER TABLE visit_extra_items ADD COLUMN IF NOT EXISTS original_total INTEGER"),
        ("family_consents", "can_view_charges", "ALTER TABLE family_consents ADD COLUMN IF NOT EXISTS can_view_charges BOOLEAN NOT NULL DEFAULT FALSE"),
        ("care_requests", "duration_value", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS duration_value INTEGER NOT NULL DEFAULT 2"),
        ("care_requests", "duration_unit", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS duration_unit VARCHAR(16) NOT NULL DEFAULT 'hours'"),
        ("care_requests", "hours_per_day", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS hours_per_day INTEGER"),
        ("care_requests", "price_total", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS price_total INTEGER"),
        ("care_requests", "price_per_day", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS price_per_day INTEGER"),
        ("care_requests", "staff_type", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS staff_type VARCHAR(24) NOT NULL DEFAULT 'nursing'"),
        ("care_requests", "gender_preference", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS gender_preference VARCHAR(24) NOT NULL DEFAULT ''"),
        ("care_requests", "start_time", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS start_time VARCHAR(16) NOT NULL DEFAULT '10:00 AM'"),
        ("care_requests", "price_total_paise", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS price_total_paise INTEGER"),
        ("care_requests", "rate_snapshot_json", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS rate_snapshot_json TEXT NOT NULL DEFAULT '{}'"),
        ("care_requests", "terms_accepted_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ"),
        ("care_requests", "terms_version", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS terms_version INTEGER"),
        ("care_requests", "payment_status", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS payment_status VARCHAR(24) NOT NULL DEFAULT 'none'"),
        ("visits", "care_request_id", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS care_request_id INTEGER"),
        ("visits", "staff_type", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS staff_type VARCHAR(24) NOT NULL DEFAULT 'nursing'"),
        ("nurse_profiles", "staff_type", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS staff_type VARCHAR(24) NOT NULL DEFAULT 'nursing'"),
        ("nurse_profiles", "id_verification_status", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS id_verification_status VARCHAR(24) NOT NULL DEFAULT 'UNVERIFIED'"),
        ("nurse_profiles", "id_verified_by", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS id_verified_by INTEGER"),
        ("nurse_profiles", "id_verified_at", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS id_verified_at TIMESTAMPTZ"),
        ("nurse_profiles", "id_rejection_reason", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS id_rejection_reason TEXT NOT NULL DEFAULT ''"),
        ("nurse_profiles", "id_documents_json", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS id_documents_json TEXT NOT NULL DEFAULT '[]'"),
        ("nurse_profiles", "payout_upi_id_enc", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_upi_id_enc TEXT NOT NULL DEFAULT ''"),
        ("nurse_profiles", "payout_upi_masked", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_upi_masked VARCHAR(64) NOT NULL DEFAULT ''"),
        ("nurse_profiles", "payout_bank_account_enc", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_bank_account_enc TEXT NOT NULL DEFAULT ''"),
        ("nurse_profiles", "payout_bank_last4", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_bank_last4 VARCHAR(8) NOT NULL DEFAULT ''"),
        ("nurse_profiles", "payout_ifsc", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_ifsc VARCHAR(16) NOT NULL DEFAULT ''"),
        ("nurse_profiles", "payout_account_name", "ALTER TABLE nurse_profiles ADD COLUMN IF NOT EXISTS payout_account_name VARCHAR(128) NOT NULL DEFAULT ''"),
        ("care_requests", "price_offered_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS price_offered_at TIMESTAMPTZ"),
        ("care_requests", "price_reminder_sent_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS price_reminder_sent_at TIMESTAMPTZ"),
        ("care_requests", "responded_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ"),
        ("care_requests", "decline_reason", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS decline_reason TEXT"),
        ("care_requests", "confirmed_visit_ids_json", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS confirmed_visit_ids_json TEXT NOT NULL DEFAULT '[]'"),
        ("patient_checkins", "translations_cache_json", "ALTER TABLE patient_checkins ADD COLUMN IF NOT EXISTS translations_cache_json TEXT NOT NULL DEFAULT '{}'"),
        ("notification_preferences", "daily_checkin_reminder", "ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS daily_checkin_reminder BOOLEAN NOT NULL DEFAULT TRUE"),
        ("notification_preferences", "daily_checkin_reminder_time", "ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS daily_checkin_reminder_time VARCHAR(8) NOT NULL DEFAULT '09:00'"),
        ("patient_messages", "live_is_active", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS live_is_active BOOLEAN NOT NULL DEFAULT FALSE"),
        ("patient_messages", "live_expires_at", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS live_expires_at TIMESTAMPTZ"),
        ("patient_messages", "live_ended_at", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS live_ended_at TIMESTAMPTZ"),
        ("patient_messages", "live_duration_label", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS live_duration_label VARCHAR(32)"),
        ("patient_messages", "conversation_id", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS conversation_id INTEGER REFERENCES patient_nurse_conversations(id)"),
        ("visits", "plan_id_nullable", "ALTER TABLE visits ALTER COLUMN plan_id DROP NOT NULL"),
        ("visits", "main_nurse_id", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS main_nurse_id INTEGER REFERENCES users(id)"),
        ("visits", "price_total_paise", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS price_total_paise INTEGER"),
        ("visits", "rate_snapshot_json", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS rate_snapshot_json TEXT NOT NULL DEFAULT '{}'"),
        ("visits", "platform_fee_percent", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS platform_fee_percent INTEGER"),
        ("visits", "staff_amount_paise", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS staff_amount_paise INTEGER"),
        ("care_requests", "matching_started_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS matching_started_at TIMESTAMPTZ"),
        ("care_requests", "matching_deadline_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS matching_deadline_at TIMESTAMPTZ"),
        ("care_requests", "reminder_count", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS reminder_count INTEGER NOT NULL DEFAULT 0"),
        ("care_requests", "last_reminder_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS last_reminder_at TIMESTAMPTZ"),
        ("extra_care_matching_configs", "reminder_after_minutes", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS reminder_after_minutes INTEGER NOT NULL DEFAULT 120"),
        ("extra_care_matching_configs", "max_reminders", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS max_reminders INTEGER NOT NULL DEFAULT 2"),
        ("extra_care_matching_configs", "service_areas_json", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS service_areas_json TEXT NOT NULL DEFAULT '[\"Mumbai\"]'"),
        ("staff_offers", "notified_at", "ALTER TABLE staff_offers ADD COLUMN IF NOT EXISTS notified_at TIMESTAMPTZ"),
        ("staff_offers", "seen_at", "ALTER TABLE staff_offers ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ"),
        ("extra_care_payments", "refunded_at", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ"),
        ("extra_care_payments", "gateway_refund_id", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS gateway_refund_id VARCHAR(128) NOT NULL DEFAULT ''"),
        ("extra_care_payments", "refund_amount_paise", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS refund_amount_paise INTEGER"),
        ("extra_care_payments", "refund_reason", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS refund_reason TEXT NOT NULL DEFAULT ''"),
        ("extra_care_matching_configs", "arrive_distance_threshold_m", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS arrive_distance_threshold_m INTEGER NOT NULL DEFAULT 300"),
        ("visit_events", "arrive_lat", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_lat DOUBLE PRECISION"),
        ("visit_events", "arrive_lng", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_lng DOUBLE PRECISION"),
        ("visit_events", "arrive_accuracy_m", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_accuracy_m DOUBLE PRECISION"),
        ("visit_events", "arrive_distance_m", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_distance_m DOUBLE PRECISION"),
        ("visit_events", "arrive_location_status", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_location_status VARCHAR(24) NOT NULL DEFAULT 'ok'"),
        ("visit_events", "arrive_distance_flagged", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS arrive_distance_flagged BOOLEAN NOT NULL DEFAULT FALSE"),
        ("visit_events", "finish_lat", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS finish_lat DOUBLE PRECISION"),
        ("visit_events", "finish_lng", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS finish_lng DOUBLE PRECISION"),
        ("visit_events", "finish_accuracy_m", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS finish_accuracy_m DOUBLE PRECISION"),
        ("visit_events", "finish_location_status", "ALTER TABLE visit_events ADD COLUMN IF NOT EXISTS finish_location_status VARCHAR(24) NOT NULL DEFAULT 'ok'"),
        ("visits", "proposed_by_role", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS proposed_by_role VARCHAR(16)"),
        ("visits", "previous_visit_date", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS previous_visit_date VARCHAR(16)"),
        ("visits", "previous_visit_time", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS previous_visit_time VARCHAR(16)"),
        ("visits", "proposal_version", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS proposal_version INTEGER NOT NULL DEFAULT 0"),
        ("extra_care_payments", "qr_id", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS qr_id VARCHAR(128) NOT NULL DEFAULT ''"),
        ("extra_care_payments", "qr_image_url", "ALTER TABLE extra_care_payments ADD COLUMN IF NOT EXISTS qr_image_url TEXT NOT NULL DEFAULT ''"),
        ("patient_messages", "edited_at", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ"),
        ("patient_messages", "edit_count", "ALTER TABLE patient_messages ADD COLUMN IF NOT EXISTS edit_count INTEGER NOT NULL DEFAULT 0"),
        ("notification_preferences", "chat_muted", "ALTER TABLE notification_preferences ADD COLUMN IF NOT EXISTS chat_muted BOOLEAN NOT NULL DEFAULT FALSE"),
        ("care_requests", "assigned_nurse_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS assigned_nurse_at TIMESTAMPTZ"),
        ("care_requests", "assignment_expires_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS assignment_expires_at TIMESTAMPTZ"),
        ("care_requests", "accepted_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ"),
        ("care_requests", "started_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ"),
        ("care_requests", "completed_at", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ"),
        ("care_requests", "staff_care_notes", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS staff_care_notes TEXT NOT NULL DEFAULT ''"),
        ("care_requests", "start_photo_data_url", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS start_photo_data_url TEXT"),
        ("care_requests", "completion_photo_data_url", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS completion_photo_data_url TEXT"),
        ("care_requests", "visit_summary_json", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS visit_summary_json TEXT NOT NULL DEFAULT '{}'"),
        ("care_requests", "service_area", "ALTER TABLE care_requests ADD COLUMN IF NOT EXISTS service_area VARCHAR(64) NOT NULL DEFAULT 'Mumbai'"),
        ("extra_care_matching_configs", "staff_response_timeout_minutes", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS staff_response_timeout_minutes INTEGER NOT NULL DEFAULT 30"),
        ("extra_care_matching_configs", "max_hours_per_request", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS max_hours_per_request INTEGER NOT NULL DEFAULT 24"),
        ("extra_care_matching_configs", "max_days_per_request", "ALTER TABLE extra_care_matching_configs ADD COLUMN IF NOT EXISTS max_days_per_request INTEGER NOT NULL DEFAULT 30"),
        ("patients", "state", "ALTER TABLE patients ADD COLUMN IF NOT EXISTS state VARCHAR(64) NOT NULL DEFAULT 'Maharashtra'"),
        ("care_plans", "uploaded_by_user_id", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS uploaded_by_user_id INTEGER REFERENCES users(id)"),
        ("care_plans", "visit_count", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS visit_count INTEGER NOT NULL DEFAULT 1"),
        ("care_plans", "visit_pattern", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS visit_pattern VARCHAR(128) NOT NULL DEFAULT 'Once a day'"),
        ("care_plans", "admin_notes", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS admin_notes TEXT NOT NULL DEFAULT ''"),
        ("care_plans", "proposed_schedule_json", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS proposed_schedule_json TEXT NOT NULL DEFAULT '[]'"),
        ("care_plans", "service_state", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS service_state VARCHAR(64) NOT NULL DEFAULT 'Maharashtra'"),
        ("care_plans", "service_city", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS service_city VARCHAR(64) NOT NULL DEFAULT 'Mumbai'"),
        ("care_plans", "service_area", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS service_area VARCHAR(64) NOT NULL DEFAULT 'Andheri West'"),
        ("care_plans", "scheduled_at", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ"),
        ("care_plans", "cancelled_reason", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS cancelled_reason TEXT NOT NULL DEFAULT ''"),
        ("care_plans", "consent_accepted_at", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS consent_accepted_at TIMESTAMPTZ"),
        ("care_plans", "retention_days", "ALTER TABLE care_plans ADD COLUMN IF NOT EXISTS retention_days INTEGER NOT NULL DEFAULT 365"),
        ("visits", "visit_number", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS visit_number INTEGER"),
        ("visits", "visit_total", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS visit_total INTEGER"),
        ("visits", "service_state", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS service_state VARCHAR(64) NOT NULL DEFAULT 'Maharashtra'"),
        ("visits", "service_city", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS service_city VARCHAR(64) NOT NULL DEFAULT 'Mumbai'"),
        ("visits", "service_area", "ALTER TABLE visits ADD COLUMN IF NOT EXISTS service_area VARCHAR(64) NOT NULL DEFAULT ''"),
    ]
    index_stmts = [
        "CREATE INDEX IF NOT EXISTS ix_extra_care_payments_qr_id ON extra_care_payments (qr_id)",
        "CREATE INDEX IF NOT EXISTS ix_patient_messages_conversation_id ON patient_messages (conversation_id)",
        "CREATE INDEX IF NOT EXISTS ix_patients_patient_user_id ON patients (patient_user_id)",
        "CREATE INDEX IF NOT EXISTS ix_visits_main_nurse_id ON visits (main_nurse_id)",
        "CREATE INDEX IF NOT EXISTS ix_visits_care_episode_id ON visits (care_episode_id)",
        "CREATE INDEX IF NOT EXISTS ix_visits_care_request_id ON visits (care_request_id)",
        "CREATE INDEX IF NOT EXISTS ix_visits_visit_date ON visits (visit_date)",
        "CREATE INDEX IF NOT EXISTS ix_visits_service_city ON visits (service_city)",
        "CREATE INDEX IF NOT EXISTS ix_visits_plan_id ON visits (plan_id)",
        "CREATE INDEX IF NOT EXISTS ix_visits_status ON visits (status)",
        "CREATE INDEX IF NOT EXISTS ix_visits_nurse_id ON visits (nurse_id)",
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='extra_care_matching_configs' AND column_name='offer_expiry_minutes') THEN ALTER TABLE extra_care_matching_configs ALTER COLUMN offer_expiry_minutes SET DEFAULT 30; ALTER TABLE extra_care_matching_configs ALTER COLUMN offer_expiry_minutes DROP NOT NULL; END IF; END $$;",
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='extra_care_matching_configs' AND column_name='max_offers_per_request') THEN ALTER TABLE extra_care_matching_configs ALTER COLUMN max_offers_per_request SET DEFAULT 10; ALTER TABLE extra_care_matching_configs ALTER COLUMN max_offers_per_request DROP NOT NULL; END IF; END $$;",
        "CREATE INDEX IF NOT EXISTS ix_audit_log_action ON audit_log (action)",
        "CREATE INDEX IF NOT EXISTS ix_audit_log_user_id ON audit_log (user_id)",
        "CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS TRIGGER AS $$ BEGIN RAISE EXCEPTION 'audit_log is append-only'; END; $$ LANGUAGE plpgsql;",
        "DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_log_readonly') THEN CREATE TRIGGER trg_audit_log_readonly BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation(); END IF; END $$;",
        "CREATE INDEX IF NOT EXISTS ix_audit_log_created_at ON audit_log (created_at)",
        "CREATE INDEX IF NOT EXISTS ix_visits_nurse_status_date ON visits (nurse_id, status, visit_date)",
    ]
    with engine.begin() as conn:
        existing_cols = {
            (row[0], row[1])
            for row in conn.execute(
                text(
                    "SELECT table_name, column_name FROM information_schema.columns "
                    "WHERE table_schema = current_schema()"
                )
            )
        }
        missing = [stmt for tbl, col, stmt in col_checks if (tbl, col) not in existing_cols]
        for stmt in missing:
            conn.execute(text(stmt))
        for idx_stmt in index_stmts:
            conn.execute(text(idx_stmt))
        if missing:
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
        conn.execute(text("UPDATE visits SET main_nurse_id = nurse_id WHERE main_nurse_id IS NULL AND nurse_id IS NOT NULL"))
        conn.execute(
            text(
                """
                DO $$
                BEGIN
                    CREATE EXTENSION IF NOT EXISTS btree_gist;
                    ALTER TABLE visits ADD CONSTRAINT uq_nurse_no_double_booking
                    EXCLUDE USING gist (
                        nurse_id WITH =,
                        tstzrange(scheduled_start_utc, scheduled_end_utc, '[)') WITH &&
                    )
                    WHERE (
                        nurse_id IS NOT NULL
                        AND scheduled_start_utc IS NOT NULL
                        AND scheduled_end_utc IS NOT NULL
                        AND status NOT IN ('COMPLETED', 'CANCELLED')
                    );
                EXCEPTION
                    WHEN duplicate_table OR duplicate_object OR exclusion_violation OR insufficient_privilege THEN NULL;
                END $$;
                """
            )
        )


def _backfill_visit_episodes(db: Session) -> None:
    """Group any legacy visits without care_episode_id into CareEpisode rows by (patient_id, plan_id)."""
    unlinked = (
        db.query(Visit)
        .filter(Visit.care_episode_id.is_(None))
        .order_by(Visit.patient_id.asc(), Visit.plan_id.asc(), Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    if not unlinked:
        return
    grouped: dict[tuple[int, int], list[Visit]] = {}
    for v in unlinked:
        grouped.setdefault((v.patient_id, v.plan_id), []).append(v)
    for (pid, _plid), vlist in grouped.items():
        all_terminal = all(v.status in ("COMPLETED", "CANCELLED") for v in vlist)
        has_completed = any(v.status == "COMPLETED" for v in vlist)
        started_at = min((v.created_at for v in vlist if v.created_at), default=datetime.now(timezone.utc))
        closed_at = (
            max((v.completed_at or v.updated_at or datetime.now(timezone.utc) for v in vlist if v.status in ("COMPLETED", "CANCELLED")), default=datetime.now(timezone.utc))
            if (all_terminal and has_completed)
            else None
        )
        ep = CareEpisode(patient_id=pid, started_at=started_at, closed_at=closed_at)
        db.add(ep)
        db.flush()
        for v in vlist:
            v.care_episode_id = ep.id
    db.commit()


def _backfill_visit_windows(db: Session) -> None:
    """Populate scheduled_start_utc and scheduled_end_utc for any visits missing them."""
    rows = db.query(Visit).filter(Visit.scheduled_start_utc.is_(None)).all()
    if not rows:
        return
    for v in rows:
        try:
            s_utc, _, e_buf_utc = compute_visit_window_utc(
                v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
            )
            v.scheduled_start_utc = s_utc
            v.scheduled_end_utc = e_buf_utc
        except ValueError:
            continue
    db.commit()


def _get_or_create_open_episode(db: Session, patient_id: int) -> CareEpisode:
    ep = (
        db.query(CareEpisode)
        .filter(CareEpisode.patient_id == patient_id, CareEpisode.closed_at.is_(None))
        .order_by(CareEpisode.id.desc())
        .first()
    )
    if ep:
        return ep
    ep = CareEpisode(patient_id=patient_id, started_at=datetime.now(timezone.utc), closed_at=None)
    db.add(ep)
    db.flush()
    return ep


def _maybe_close_episode(db: Session, episode_id: int | None) -> None:
    if not episode_id:
        return
    ep = db.query(CareEpisode).filter(CareEpisode.id == episode_id).first()
    if not ep or ep.closed_at is not None:
        return
    ep_visits = db.query(Visit).filter(Visit.care_episode_id == episode_id).all()
    if not ep_visits:
        return
    if all(v.status in ("COMPLETED", "CANCELLED") for v in ep_visits) and any(v.status == "COMPLETED" for v in ep_visits):
        ep.closed_at = datetime.now(timezone.utc)
        db.flush()


def _seed_extra_test_catalog(db: Session) -> None:
    """Seed inactive draft extra test catalog items marked needs_clinical_review."""
    defaults = [
        ("Blood glucose random", "mg/dL"),
        ("Blood glucose fasting", "mg/dL"),
        ("HbA1c", "%"),
        ("Urine dipstick", "qualitative"),
        ("Hemoglobin", "g/dL"),
        ("INR", "ratio"),
        ("ECG", "finding"),
    ]
    existing = {r.name.lower() for r in db.query(ExtraTestCatalog).all()}
    added = False
    for name, unit in defaults:
        if name.lower() not in existing:
            db.add(
                ExtraTestCatalog(
                    name=name,
                    unit=unit,
                    normal_low=None,
                    normal_high=None,
                    default_price=None,
                    is_active=False,
                    needs_clinical_review=True,
                )
            )
            added = True
    if added:
        db.commit()


def _seed_phase_a_defaults(db: Session) -> None:
    """Seed non_nursing platform fee (40%) and default ID document types; leave nursing fee unset."""
    changed = False
    has_non_nursing = (
        db.query(PlatformFeeConfig)
        .filter(PlatformFeeConfig.staff_type == "non_nursing")
        .first()
    )
    if not has_non_nursing:
        db.add(
            PlatformFeeConfig(
                staff_type="non_nursing",
                fee_percent=40,
                note="Initial non-nursing platform fee (40%)",
            )
        )
        changed = True
    if db.query(IdDocumentType).count() == 0:
        db.add(
            IdDocumentType(
                code="government_photo_id",
                label="Government Photo ID",
                requires_last4=True,
                is_optional=False,
                is_active=True,
            )
        )
        db.add(
            IdDocumentType(
                code="police_verification",
                label="Police Verification",
                requires_last4=False,
                is_optional=True,
                is_active=True,
            )
        )
        changed = True
    if db.query(RefundPolicyTier).count() == 0:
        db.add(
            RefundPolicyTier(
                min_hours_before_start=24,
                refund_percent=100,
                deduction_paise=0,
                label="At least 24 hours before start: 100% refund",
                version=1,
                is_active=True,
            )
        )
        changed = True
    if changed:
        db.commit()


def _assert_prod_secrets() -> None:
    env_name = (settings.env or "development").strip().lower()
    bad = []
    if env_name != "development":
        if not settings.jwt_secret or settings.jwt_secret.startswith("dev-") or "change-me" in settings.jwt_secret:
            bad.append("JWT_SECRET")
        if not settings.payout_encryption_key or settings.payout_encryption_key.startswith("dev-"):
            bad.append("PAYOUT_ENCRYPTION_KEY")
        if not settings.id_doc_signing_key or settings.id_doc_signing_key.startswith("dev-"):
            bad.append("ID_DOC_SIGNING_KEY")
    if env_name != "development" and (settings.payment_provider or "mock").strip().lower() == "mock":
        raise RuntimeError("Refusing to start in non-development with PAYMENT_PROVIDER=mock.")
    if (settings.payment_provider or "").strip().lower() == "razorpay":
        if not settings.razorpay_key_id or settings.razorpay_key_id.startswith("dev-") or "change-me" in settings.razorpay_key_id:
            bad.append("RAZORPAY_KEY_ID")
        if env_name == "production" and settings.razorpay_key_id.startswith("rzp_test_"):
            raise RuntimeError("Refusing to start in production with rzp_test_ Razorpay key.")
        if not settings.razorpay_key_secret or settings.razorpay_key_secret.startswith("dev-") or "change-me" in settings.razorpay_key_secret:
            bad.append("RAZORPAY_KEY_SECRET")
        if not settings.razorpay_webhook_secret or settings.razorpay_webhook_secret.startswith("dev-") or "change-me" in settings.razorpay_webhook_secret:
            bad.append("RAZORPAY_WEBHOOK_SECRET")
    if env_name != "development":
        pub_url = (settings.public_web_url or "").strip().lower()
        if not pub_url or not pub_url.startswith("https://") or "localhost" in pub_url or "127.0.0.1" in pub_url:
            raise RuntimeError(
                f"Refusing to start in env={env_name}: PUBLIC_WEB_URL must be non-empty, use https://, and not contain localhost."
            )
    if bad:
        raise RuntimeError(f"Missing or dev-default secrets for env={env_name}, payment_provider={settings.payment_provider}: {', '.join(bad)}")


def _assert_no_default_admin_outside_dev(db: Session) -> None:
    """Refuse to start outside development if the seeded default admin password is still active."""
    env_name = (settings.env or "development").strip().lower()
    if env_name == "development":
        return
    adm = db.query(User).filter(User.email == "admin@vivoquest.com").first()
    if adm and verify_password("Admin123!", adm.password_hash):
        raise RuntimeError(
            f"Refusing to start in env={env_name} with default admin@vivoquest.com password."
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _assert_prod_secrets()
    Base.metadata.create_all(bind=engine)
    _ensure_patient_columns()
    db = SessionLocal()
    try:
        _merge_duplicate_nurse_threads(db)
        seed_roles_and_admin(db, hash_password)
        _assert_no_default_admin_outside_dev(db)
        seed_care_templates(db)
        _seed_extra_test_catalog(db)
        _seed_phase_a_defaults(db)
        backfill_approved_plan_reminders(db)
        _backfill_visit_episodes(db)
        _backfill_visit_windows(db)
        seed_store_products(db)
        try:
            _backfill_patient_nurse_conversations(db)
        except Exception:
            pass
        try:
            run_access_cleanup_engine(db)
        except Exception:
            pass
    finally:
        db.close()

    async def _cleanup_loop():
        tick = 0
        while True:
            await asyncio.sleep(60)
            tick += 1
            s = SessionLocal()
            try:
                got_lock = True
                if s.bind and s.bind.dialect.name == "postgresql":
                    got_lock = bool(s.execute(text("SELECT pg_try_advisory_lock(998877)")).scalar())
                if got_lock:
                    try:
                        run_access_cleanup_engine(s)
                    except Exception:
                        pass
                    try:
                        run_extra_care_matching_sweep(s)
                    except Exception:
                        pass
                    try:
                        expire_unanswered_nurse_visits(s)
                    except Exception:
                        pass
                    if tick % 5 == 0:
                        try:
                            reconcile_unpaid_care_case_links(s)
                        except Exception:
                            pass
                    if tick % 60 == 0:
                        try:
                            cleanup_expired_care_case_documents(s)
                        except Exception:
                            pass
                    if s.bind and s.bind.dialect.name == "postgresql":
                        s.execute(text("SELECT pg_advisory_unlock(998877)"))
                        s.commit()
            finally:
                s.close()

    task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(title="VivoQuest Backend", version="0.1.0", lifespan=lifespan)
app.include_router(service_leads_router)
app.include_router(care_cases_router)

_cors_list = [o.strip() for o in (settings.cors_origins or "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_list if _cors_list else ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str
    client: str = "app"


class CreateUserRequest(BaseModel):
    email: EmailStr
    full_name: str
    password: str | None = None
    role: str
    work_phone: str | None = None
    phone: str | None = None
    staff_type: str = "nursing"
    city: str = "Mumbai"
    send_invite: bool = True


@app.exception_handler(Exception)
async def safe_unhandled_exception_handler(request: Request, exc: Exception):
    """Log full error on server only; never expose SQL or internal column names to clients."""
    logging.getLogger("vivoquest").exception("Unhandled server error on %s %s", request.method, request.url.path)
    from fastapi.responses import JSONResponse
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected server error occurred. Please try again."},
    )


_SIDEBAR_BADGES_CACHE: tuple[float, dict] | None = None


@app.get("/admin/sidebar-badges")
def admin_sidebar_badges(
    fresh: bool = Query(False),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: integer counts for sidebar action badges (5s cache, bypassable with fresh=true)."""
    global _SIDEBAR_BADGES_CACHE
    now_mono = time.monotonic()
    if not fresh and _SIDEBAR_BADGES_CACHE and (now_mono - _SIDEBAR_BADGES_CACHE[0]) < 5.0:
        return _SIDEBAR_BADGES_CACHE[1]

    unread_notifs = (
        db.query(Notification)
        .filter(
            Notification.user_id == _admin.id,
            Notification.is_read.is_(False),
            Notification.is_dismissed.is_(False),
        )
        .count()
    )
    payload = {
        "support_queue": db.query(SupportRequest).filter(SupportRequest.status == "OPEN").count(),
        "extra_care_requests": db.query(CareRequest)
        .filter(CareRequest.status.in_(("paid", "matching", "unmatched")))
        .count(),
        "care_cases": db.query(CareCase)
        .filter(CareCase.status.in_(("inquiry", "paid")))
        .count(),
        "cover_requests": db.query(CoverRequest).filter(CoverRequest.status == "PENDING").count(),
        "patient_support": db.query(SupportThread).filter(SupportThread.status == "OPEN").count(),
        "concerns": db.query(ConcernReport).filter(func.lower(ConcernReport.status) == "open").count(),
        "service_leads": db.query(ServiceLead).filter(ServiceLead.status == "new").count(),
        "unread_notifications": unread_notifs,
    }
    _SIDEBAR_BADGES_CACHE = (now_mono, payload)
    return payload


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

    if user.role.name == "family":
        any_consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id)
            .first()
        )
        if any_consent:
            has_active_consent = (
                db.query(FamilyConsent)
                .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
                .first()
            )
            if not has_active_consent:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Your access was ended by the patient",
                )

    db.add(LoginAttempt(email=email_key, success=True))
    db.commit()
    token_scope = "mobile" if (body.client or "").strip().lower() == "mobile" else "web"
    token = create_access_token(user.id, user.role.name, user.token_version, scope=token_scope)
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
def get_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Return the currently authenticated user."""
    out = {
        "id": current_user.id,
        "email": current_user.email,
        "full_name": current_user.full_name,
        "role": current_user.role.name,
    }
    if current_user.role.name == "nurse":
        prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == current_user.id).first()
        out["staff_type"] = (getattr(prof, "staff_type", None) or "nursing") if prof else "nursing"
    return out


@app.post("/admin/users", status_code=status.HTTP_201_CREATED)
def create_user(
    body: CreateUserRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create a user and send a welcome email (no OTP generated by admin)."""
    from .email_service import send_account_created_email

    role = db.query(Role).filter(Role.name == body.role).first()
    if not role:
        raise HTTPException(status_code=400, detail=f"Unknown role: {body.role}")

    email_norm = str(body.email).strip().lower()
    if db.query(User).filter(User.email == email_norm).first():
        raise HTTPException(status_code=400, detail="Email already registered")

    normalized_nurse_phone: str | None = None
    if role.name == "nurse":
        normalized_nurse_phone = _normalize_india_mobile(body.work_phone or body.phone, required=True)

    raw_pw = (body.password or "").strip() or secrets.token_urlsafe(16)
    phone_clean = (body.phone or "").strip() or normalized_nurse_phone
    staff_type_clean = body.staff_type if body.staff_type in ("nursing", "non_nursing") else "nursing"
    city_clean = (body.city or "Mumbai").strip() or "Mumbai"

    new_user = User(
        email=email_norm,
        full_name=body.full_name.strip(),
        password_hash=hash_password(raw_pw),
        role_id=role.id,
        phone=phone_clean,
    )
    db.add(new_user)
    db.flush()
    if role.name == "nurse":
        db.add(
            NurseProfile(
                nurse_id=new_user.id,
                work_phone=normalized_nurse_phone,
                staff_type=staff_type_clean,
                city=city_clean,
                service_zones=[city_clean],
                share_phone_with_colleagues=True,
            )
        )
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
    if role.name == "nurse":
        display_role = "Non-Nursing Staff" if staff_type_clean == "non_nursing" else "Nurse"
    else:
        display_role = role.name.replace("_", " ").title()

    portal_url = f"{(settings.public_web_url or 'http://localhost:3000').rstrip('/')}/login"
    email_sent = False
    if body.send_invite:
        email_sent = send_account_created_email(
            to_email=new_user.email,
            full_name=new_user.full_name,
            role_label=display_role,
            is_doctor=(role.name == "doctor"),
            portal_url=portal_url,
            app_download_url=settings.app_download_url,
        )

    res: dict = {
        "id": new_user.id,
        "email": new_user.email,
        "full_name": new_user.full_name,
        "role": role.name,
        "staff_type": staff_type_clean if role.name == "nurse" else None,
        "display_role": display_role,
        "email_sent": email_sent,
    }
    if role.name == "nurse":
        res["work_phone"] = normalized_nurse_phone
    return res


class AdminUpdateUserBody(BaseModel):
    full_name: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    is_active: bool | None = None
    staff_type: str | None = None
    city: str | None = None
    work_phone: str | None = None


def _serialize_admin_user_row(
    u: User,
    role_name: str,
    prof: NurseProfile | None,
    pat: Patient | None,
) -> dict:
    staff_type = (getattr(prof, "staff_type", None) or "nursing") if (role_name == "nurse" and prof) else ("nursing" if role_name == "nurse" else None)
    if role_name == "nurse":
        display_role = "Non-Nursing Staff" if staff_type == "non_nursing" else "Nurse"
    else:
        display_role = role_name.replace("_", " ").title()
    return {
        "id": u.id,
        "full_name": u.full_name,
        "email": u.email,
        "phone": u.phone or "",
        "work_phone": (prof.work_phone or "") if prof else "",
        "role": role_name,
        "staff_type": staff_type,
        "display_role": display_role,
        "is_active": bool(u.is_active),
        "city": (prof.city if prof else (pat.city if pat else "")) or "",
        "service_zones": (prof.service_zones if prof else ([pat.service_zone] if pat and pat.service_zone else [])) or [],
        "id_verification_status": (getattr(prof, "id_verification_status", None) or "UNVERIFIED") if prof else None,
        "patient_id": pat.id if pat else None,
        "created_at": u.created_at.isoformat() if u.created_at else None,
    }


@app.get("/admin/users")
def admin_list_users(
    role: str = Query("all"),
    q: str = Query(""),
    sort: str = Query("newest"),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all accounts role-wise (patients, nurses, non-nursing staff, doctors, family, admins)."""
    roles_by_id = {r.id: r.name for r in db.query(Role).all()}
    users = db.query(User).order_by(User.created_at.desc(), User.id.desc()).all()
    profiles_by_uid = {p.nurse_id: p for p in db.query(NurseProfile).all()}
    patients_by_uid = {
        p.patient_user_id: p
        for p in db.query(Patient).filter(Patient.patient_user_id.isnot(None)).all()
    }

    counts = {
        "all": 0,
        "patient": 0,
        "nurse": 0,
        "non_nursing": 0,
        "doctor": 0,
        "family": 0,
        "admin": 0,
    }
    all_items: list[dict] = []
    for u in users:
        rname = roles_by_id.get(u.role_id, "unknown")
        prof = profiles_by_uid.get(u.id)
        pat = patients_by_uid.get(u.id)
        item = _serialize_admin_user_row(u, rname, prof, pat)
        all_items.append(item)
        counts["all"] += 1
        if rname == "nurse":
            if item["staff_type"] == "non_nursing":
                counts["non_nursing"] += 1
            else:
                counts["nurse"] += 1
        elif rname in counts:
            counts[rname] += 1

    role_filter = (role or "all").strip().lower()
    if role_filter != "all":
        if role_filter == "non_nursing":
            all_items = [x for x in all_items if x["role"] == "nurse" and x["staff_type"] == "non_nursing"]
        elif role_filter == "nurse":
            all_items = [x for x in all_items if x["role"] == "nurse" and x["staff_type"] != "non_nursing"]
        else:
            all_items = [x for x in all_items if x["role"] == role_filter]

    q_low = (q or "").strip().lower()
    if q_low:
        all_items = [
            x
            for x in all_items
            if q_low in f"{x['id']} {x['full_name']} {x['email']} {x['phone']} {x['work_phone']} {x['city']} {x['display_role']}".lower()
        ]

    sort_key = (sort or "newest").strip().lower()
    if sort_key == "oldest":
        all_items.sort(key=lambda x: (x["created_at"] or "", x["id"]))
    elif sort_key == "name_asc":
        all_items.sort(key=lambda x: ((x["full_name"] or "").lower(), x["id"]))
    elif sort_key == "name_desc":
        all_items.sort(key=lambda x: ((x["full_name"] or "").lower(), x["id"]), reverse=True)
    else:
        all_items.sort(key=lambda x: (x["created_at"] or "", x["id"]), reverse=True)

    return {"counts": counts, "items": all_items}


@app.patch("/admin/users/{user_id}")
def admin_update_user(
    user_id: int,
    body: AdminUpdateUserBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit account details or stop/reactivate an account."""
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id and body.is_active is False:
        raise HTTPException(status_code=400, detail="You cannot stop your own admin account")

    if body.email is not None:
        new_email = str(body.email).strip().lower()
        clash = db.query(User).filter(User.email == new_email, User.id != target.id).first()
        if clash:
            raise HTTPException(status_code=409, detail="Email is already in use by another account")
        target.email = new_email
    if body.full_name is not None and body.full_name.strip():
        target.full_name = body.full_name.strip()
    if body.phone is not None:
        target.phone = body.phone.strip() or None
    if body.is_active is not None:
        target.is_active = bool(body.is_active)
        if not target.is_active:
            target.token_version = int(getattr(target, "token_version", 0) or 0) + 1

    rname = target.role.name if target.role else ""
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == target.id).first() if rname == "nurse" else None
    if rname == "nurse":
        if not prof:
            prof = NurseProfile(nurse_id=target.id, share_phone_with_colleagues=True)
            db.add(prof)
            db.flush()
        if body.staff_type is not None and body.staff_type in ("nursing", "non_nursing"):
            prof.staff_type = body.staff_type
        if body.city is not None and body.city.strip():
            prof.city = body.city.strip()
        if body.work_phone is not None:
            prof.work_phone = body.work_phone.strip() or None
        if body.is_active is not None:
            prof.is_active = bool(body.is_active)

    db.commit()
    db.refresh(target)
    pat = db.query(Patient).filter(Patient.patient_user_id == target.id).first()
    log_audit(
        db,
        action="admin_user_updated",
        user_id=admin.id,
        resource=f"user:{target.id}",
        details=f"is_active={target.is_active}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_admin_user_row(target, rname, prof, pat)


@app.delete("/admin/users/{user_id}")
def admin_delete_user_permanently(
    user_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: permanently delete an account, nullifying/cleaning all linked FK references."""
    from sqlalchemy import delete, update
    from app.database import Base

    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own admin account")

    email_copy = target.email
    for table in reversed(Base.metadata.sorted_tables):
        if table.name == "users":
            continue
        fk_cols = [
            col
            for col in table.columns
            if any(fk.column.table.name == "users" and fk.column.name == "id" for fk in col.foreign_keys)
        ]
        if not fk_cols:
            continue
        for col in fk_cols:
            if col.nullable:
                db.execute(update(table).where(col == target.id).values({col.name: None}))
            else:
                db.execute(delete(table).where(col == target.id))

    db.delete(target)
    db.commit()

    log_audit(
        db,
        action="admin_user_deleted",
        user_id=admin.id,
        resource=f"user:{user_id}",
        details=f"email={email_copy}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "deleted_user_id": user_id}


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
    emergency_contact_name: str = ""
    emergency_contact_phone: str = ""
    emergency_contact_email: EmailStr | None = None
    emergency_contact_relation: str = ""
    emergency_contact_consent: bool = False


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

    has_emg_info = bool(
        (body.emergency_contact_name or "").strip()
        or (body.emergency_contact_phone or "").strip()
        or body.emergency_contact_email
    )
    if has_emg_info and not body.emergency_contact_consent:
        raise HTTPException(
            status_code=422,
            detail="Patient consent is required to store an emergency contact",
        )

    patient_row = Patient(
        care_patient_id=str(care_patient["id"]),
        created_by=admin.id,
        emergency_contact_name=(body.emergency_contact_name or "").strip(),
        emergency_contact_phone=(body.emergency_contact_phone or "").strip(),
        emergency_contact_email=body.emergency_contact_email.lower() if body.emergency_contact_email else "",
        emergency_contact_relation=(body.emergency_contact_relation or "").strip(),
        emergency_contact_consent=bool(body.emergency_contact_consent),
    )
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
        "emergency_contact_name": patient_row.emergency_contact_name,
        "emergency_contact_phone": patient_row.emergency_contact_phone,
        "emergency_contact_email": patient_row.emergency_contact_email,
        "emergency_contact_relation": patient_row.emergency_contact_relation,
        "emergency_contact_consent": patient_row.emergency_contact_consent,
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
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == row.id).first()
    phone_val = (
        care_data.get("phone_number")
        or (linked_user.phone if linked_user and linked_user.phone else "")
        or (getattr(row, "emergency_contact_phone", "") or "")
    )
    raw_care_name = (care_data.get("name") or "").strip()
    resolved_name = (
        raw_care_name
        if raw_care_name and raw_care_name != "(CARE unavailable)"
        else (linked_user.full_name if linked_user and linked_user.full_name else f"Patient #{row.id}")
    )
    loc_parts = [
        p.strip()
        for p in [
            pat_loc.label if pat_loc and pat_loc.label else "",
            getattr(row, "service_zone", "") or "",
            getattr(row, "city", "") or "",
            getattr(row, "state", "") or "",
        ]
        if p and p.strip()
    ]
    resolved_addr = (care_data.get("address") or "").strip() or ", ".join(dict.fromkeys(loc_parts))
    assigned_nurse_u = _resolve_assigned_nurse_for_patient(db, row)
    return {
        "id": row.id,
        "care_patient_id": row.care_patient_id,
        "created_by": row.created_by,
        "created_at": row.created_at.isoformat(),
        "patient_user_id": row.patient_user_id,
        "patient_user_email": linked_user.email if linked_user else None,
        "patient_user_name": linked_user.full_name if linked_user else None,
        "assigned_nurse_id": assigned_nurse_u.id if assigned_nurse_u else row.assigned_nurse_id,
        "assigned_nurse_name": assigned_nurse_u.full_name if assigned_nurse_u else None,
        "assigned_nurse_phone": assigned_nurse_u.phone if assigned_nurse_u else None,
        "price_per_visit": row.price_per_visit,
        "total_price": row.total_price,
        "visit_count": visit_count,
        "template_ids": json.loads(row.template_ids_json or "[]"),
        "name": resolved_name,
        "sex": care_data.get("gender", ""),
        "year_of_birth": care_data.get("year_of_birth"),
        "phone": phone_val,
        "address": resolved_addr,
        "city": getattr(row, "city", "Mumbai") or "Mumbai",
        "state": getattr(row, "state", "Maharashtra") or "Maharashtra",
        "service_zone": getattr(row, "service_zone", "") or "",
        "emergency_contact_name": getattr(row, "emergency_contact_name", "") or "",
        "emergency_contact_phone": getattr(row, "emergency_contact_phone", "") or "",
        "emergency_contact_relation": getattr(row, "emergency_contact_relation", "") or "",
        "location": (
            {
                "home_lat": pat_loc.home_lat,
                "home_lng": pat_loc.home_lng,
                "label": pat_loc.label,
            }
            if pat_loc
            else None
        ),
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


def _nurse_has_active_patient_access(db: Session, nurse_id: int, patient_id: int) -> bool:
    """Single source of truth for nurse access: active visits OR within last report edit window."""
    ends_at = _compute_nurse_patient_access_ends_at(db, nurse_id, patient_id)
    if ends_at is None:
        return True
    return datetime.now(timezone.utc) < ends_at


def _require_patient_unlocked(db: Session, user: User, patient: Patient | None = None) -> None:
    """Block visits, documents, and plan endpoints for pending_payment patients."""
    if user.role.name != "patient":
        return
    pat = patient or db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if pat and getattr(pat, "account_status", "active") == "pending_payment":
        raise HTTPException(status_code=403, detail="Your plan is waiting for payment")


@app.get("/patients/{patient_id}/files")
def list_patient_files(
    patient_id: int,
    request: Request,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient")),
    db: Session = Depends(get_db),
):
    """List uploaded discharge summary metadata for a patient (family excluded)."""
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _require_patient_unlocked(db, user, patient)
    if user.role.name == "nurse" and not _nurse_has_active_patient_access(db, user.id, patient.id):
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
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _require_patient_unlocked(db, user, patient)
    if user.role.name == "nurse" and not _nurse_has_active_patient_access(db, user.id, patient.id):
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
    tests: list[dict] = Field(default_factory=list)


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
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _require_patient_unlocked(db, user, patient)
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
        if not consent or not (consent.can_view_care_plan or consent.can_view_plan):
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
        send_push_to_user(db, user_id, "VivoQuest", text_msg, data={"type": "notification"})


def _sign_media_token(care_file_id: str, visit_id: int, user_id: int, ttl_seconds: int = 600) -> str:
    exp = int((datetime.now(timezone.utc) + timedelta(seconds=ttl_seconds)).timestamp())
    payload = f"{care_file_id}|{visit_id}|{user_id}|{exp}"
    sig = hmac.new(settings.jwt_secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    raw = f"{payload}|{sig}"
    return base64.urlsafe_b64encode(raw.encode("utf-8")).decode("ascii")


def _verify_media_token(token: str) -> tuple[str, int, int] | None:
    try:
        raw = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        care_file_id, visit_id_s, user_id_s, exp_s, sig = raw.split("|", 4)
        if int(exp_s) < int(datetime.now(timezone.utc).timestamp()):
            return None
        payload = f"{care_file_id}|{visit_id_s}|{user_id_s}|{exp_s}"
        expected = hmac.new(settings.jwt_secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        return care_file_id, int(visit_id_s), int(user_id_s)
    except Exception:
        return None


def _compute_nurse_patient_access_ends_at(db: Session, nurse_id: int, patient_id: int) -> datetime | None:
    """Return when nurse's access to patient ends: None if active visits/episode exist, else last edit deadline."""
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    is_primary = bool(
        (pat and pat.assigned_nurse_id == nurse_id)
        or db.query(Visit.id).filter(Visit.patient_id == patient_id, Visit.main_nurse_id == nurse_id).first() is not None
    )

    if is_primary:
        # Primary nurse retains access until ALL visits for the patient (including covered ones)
        # and any active CareEpisode are completed/closed, then starts the 24h cleanup window.
        active_episode = (
            db.query(CareEpisode.id)
            .filter(CareEpisode.patient_id == patient_id, CareEpisode.closed_at.is_(None))
            .first()
            is not None
        )
        all_visits = db.query(Visit).filter(Visit.patient_id == patient_id).all()
        if active_episode or not all_visits:
            return None
        if any(v.status not in ("COMPLETED", "CANCELLED") for v in all_visits):
            return None
        vids = [v.id for v in all_visits]
        reports = db.query(VisitReport).filter(VisitReport.visit_id.in_(vids)).all()
        if not reports:
            latest = max(
                (
                    (v.completed_at or v.updated_at).replace(tzinfo=timezone.utc)
                    if (v.completed_at or v.updated_at).tzinfo is None
                    else (v.completed_at or v.updated_at)
                    for v in all_visits
                ),
                default=datetime.now(timezone.utc),
            )
            return latest + timedelta(hours=settings.report_edit_window_hours)
        deadlines = []
        for r in reports:
            ca = r.created_at if r.created_at.tzinfo else r.created_at.replace(tzinfo=timezone.utc)
            deadlines.append(ca + timedelta(hours=settings.report_edit_window_hours))
        return max(deadlines)

    # Cover / non-primary nurse: access scoped to her own visits + 24h handover window
    visits = db.query(Visit).filter(Visit.patient_id == patient_id, Visit.nurse_id == nurse_id).all()
    if not visits:
        return datetime.now(timezone.utc)
    if any(v.status not in ("COMPLETED", "CANCELLED") for v in visits):
        return None
    vids = [v.id for v in visits]
    reports = db.query(VisitReport).filter(VisitReport.visit_id.in_(vids)).all()
    if not reports:
        latest = max(
            (
                (v.completed_at or v.updated_at).replace(tzinfo=timezone.utc)
                if (v.completed_at or v.updated_at).tzinfo is None
                else (v.completed_at or v.updated_at)
                for v in visits
            ),
            default=datetime.now(timezone.utc),
        )
        return latest + timedelta(hours=settings.report_edit_window_hours)
    deadlines = []
    for r in reports:
        ca = r.created_at if r.created_at.tzinfo else r.created_at.replace(tzinfo=timezone.utc)
        deadlines.append(ca + timedelta(hours=settings.report_edit_window_hours))
    return max(deadlines)


def run_access_cleanup_engine(db: Session) -> dict[str, int]:
    """Idempotent server-side cleanup: expires cover requests, cleans location shares, and logs expired nurse access."""
    expired_reqs = expire_stale_cover_requests(db)
    cleaned_locs = cleanup_expired_location_shares(db)
    now = datetime.now(timezone.utc)
    revoked = 0

    pairs: set[tuple[int, int]] = set()
    for nid, pid in db.query(Visit.nurse_id, Visit.patient_id).filter(Visit.nurse_id.is_not(None)).distinct().all():
        if nid and pid:
            pairs.add((nid, pid))
    for pat in db.query(Patient).filter(Patient.assigned_nurse_id.is_not(None)).all():
        if pat.assigned_nurse_id:
            pairs.add((pat.assigned_nurse_id, pat.id))

    for nid, pid in sorted(pairs):
        ends_at = _compute_nurse_patient_access_ends_at(db, nid, pid)
        if ends_at is None or ends_at > now:
            continue
        res_key = f"patient:{pid}:nurse:{nid}"
        last_rev = (
            db.query(AuditLog)
            .filter(AuditLog.action == "nurse_access_revoked", AuditLog.resource == res_key)
            .order_by(AuditLog.id.desc())
            .first()
        )
        if last_rev:
            rev_at = last_rev.created_at if last_rev.created_at.tzinfo else last_rev.created_at.replace(tzinfo=timezone.utc)
            if rev_at >= ends_at:
                continue
        log_audit(
            db,
            action="nurse_access_revoked",
            user_id=None,
            resource=res_key,
            details=f"ended_at={ends_at.isoformat()}",
        )
        conv = (
            db.query(PatientNurseConversation)
            .filter(
                PatientNurseConversation.patient_id == pid,
                PatientNurseConversation.nurse_id == nid,
                PatientNurseConversation.status == "ACTIVE",
            )
            .first()
        )
        if conv:
            conv.status = "ARCHIVED"
            db.commit()
        revoked += 1

    return {
        "expired_cover_requests": expired_reqs,
        "cleaned_location_shares": cleaned_locs,
        "revoked_nurse_access": revoked,
    }


def _get_nurse_wipe_local_ids(db: Session, nurse_id: int) -> list[int]:
    """Return patient IDs where nurse previously had visits/reports but access has now ended."""
    now = datetime.now(timezone.utc)
    past_pids = {
        row[0]
        for row in db.query(Visit.patient_id).filter(Visit.nurse_id == nurse_id).distinct().all()
    }
    for row in db.query(Patient.id).filter(Patient.assigned_nurse_id == nurse_id).all():
        past_pids.add(row[0])
    sub_vids = [
        row[0]
        for row in db.query(VisitReport.visit_id).filter(VisitReport.submitted_by == nurse_id).all()
    ]
    if sub_vids:
        for row in db.query(Visit.patient_id).filter(Visit.id.in_(sub_vids)).distinct().all():
            past_pids.add(row[0])
    wipe: list[int] = []
    for pid in sorted(past_pids):
        ends_at = _compute_nurse_patient_access_ends_at(db, nurse_id, pid)
        if ends_at is not None and ends_at <= now:
            wipe.append(pid)
    return wipe


def check_overdue_reports(db: Session) -> dict[str, int]:
    """Send one-time overdue report reminders at REPORT_OVERDUE_HOURS (2h) to nurse and 6h to admin."""
    now = datetime.now(timezone.utc)
    nurse_cutoff = timedelta(hours=settings.report_overdue_hours)
    admin_cutoff = timedelta(hours=6)
    visits = (
        db.query(Visit)
        .filter(Visit.status.notin_(("CANCELLED", "UNASSIGNED")), Visit.nurse_id.is_not(None))
        .all()
    )
    reported_vids = {row[0] for row in db.query(VisitReport.visit_id).all()}
    nurse_sent = 0
    admin_sent = 0
    for v in visits:
        if v.id in reported_vids:
            continue
        ev = db.query(VisitEvent).filter(VisitEvent.visit_id == v.id).first()
        ref_end: datetime | None = None
        if ev and ev.finished_at:
            ref_end = ev.finished_at if ev.finished_at.tzinfo else ev.finished_at.replace(tzinfo=timezone.utc)
        else:
            try:
                _, v_end, _ = compute_visit_window_utc(v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60))
                ref_end = v_end
            except ValueError:
                continue
        elapsed = now - ref_end
        if elapsed < nurse_cutoff:
            continue
        if not ev:
            ev = VisitEvent(visit_id=v.id, nurse_id=v.nurse_id)
            db.add(ev)
            db.flush()
        if ev.nurse_overdue_reminded_at is None and v.nurse_id:
            _notify(
                db,
                v.nurse_id,
                f"Reminder: please submit the visit report for visit #{v.id} ({v.visit_date} {v.visit_time}).",
            )
            ev.nurse_overdue_reminded_at = now
            nurse_sent += 1
        if elapsed >= admin_cutoff and ev.admin_overdue_notified_at is None:
            notify_admins(
                db,
                f"Overdue report (>6h): visit #{v.id} on {v.visit_date} {v.visit_time} is still missing its report.",
            )
            ev.admin_overdue_notified_at = now
            admin_sent += 1
    if nurse_sent or admin_sent:
        db.commit()
    return {"nurse_reminders": nurse_sent, "admin_alerts": admin_sent}


def _serialize_extra_test(et: ExtraTest) -> dict:
    return {
        "id": et.id,
        "visit_id": et.visit_id,
        "patient_id": et.patient_id,
        "nurse_id": et.nurse_id,
        "catalog_id": et.catalog_id,
        "test_name": et.test_name,
        "result_value": et.result_value,
        "unit": et.unit,
        "result_text": et.result_text,
        "status": et.status,
        "source": et.source,
        "advised_by_name": et.advised_by_name,
        "source_note": et.source_note,
        "doctor_confirmation": et.doctor_confirmation,
        "doctor_note": et.doctor_note,
        "photos": json.loads(et.photos_json or "[]"),
        "note": et.note,
        "original_text": et.original_text,
        "language": et.language,
        "flag": et.flag,
        "interpretation": "recorded, not interpreted" if et.catalog_id is None else et.flag,
        "version": et.version,
        "edited_at": et.edited_at.isoformat() if et.edited_at else None,
        "edit_reason": et.edit_reason,
        "performed_at": et.performed_at.isoformat() if et.performed_at else None,
        "created_at": et.created_at.isoformat(),
    }


EXTRA_PENDING_STATUSES = ("PENDING_REVIEW", "PENDING")
EXTRA_CONFIRMED_STATUSES = ("CONFIRMED", "ADJUSTED", "APPROVED", "SETTLED")


def _serialize_extra_item(it: VisitExtraItem, include_admin_note: bool = False) -> dict:
    d = {
        "id": it.id,
        "visit_id": it.visit_id,
        "nurse_id": it.nurse_id,
        "catalog_id": it.catalog_id,
        "name": it.name,
        "quantity": it.quantity,
        "unit_price": it.unit_price,
        "total": it.total,
        "original_total": getattr(it, "original_total", None),
        "reason": it.reason,
        "receipt_photo": it.receipt_photo,
        "is_reimbursable": it.is_reimbursable,
        "status": it.status,
        "is_pending": it.status in EXTRA_PENDING_STATUSES,
        "patient_ack": it.patient_ack,
        "patient_visible": it.patient_visible,
        "updated_by_vivoquest": bool(getattr(it, "updated_by_vivoquest", False)),
        "patient_update_note": getattr(it, "patient_update_note", "") or "",
        "created_at": it.created_at.isoformat(),
    }
    if include_admin_note:
        d["admin_note"] = it.admin_note
        d["decided_by"] = it.decided_by
        d["decided_at"] = it.decided_at.isoformat() if it.decided_at else None
    return d


def compute_canonical_visit_status(v: Visit) -> str:
    """Single source-of-truth visit status enum shared by backend, Patient app, and Nurse app."""
    st = (v.status or "").upper().strip()
    if st == "COMPLETED":
        return "completed"
    if st == "CANCELLED":
        return "cancelled"
    if st == "CONFIRMED" or (bool(v.nurse_accepted) and bool(v.patient_accepted)):
        return "confirmed"
    if bool(v.nurse_accepted) and not bool(v.patient_accepted):
        return "patient_pending"
    if bool(v.patient_accepted) and not bool(v.nurse_accepted):
        return "patient_proposed"
    return "nurse_pending"


def compute_visit_numbering(db: Session, visit: Visit) -> tuple[int, int]:
    """Return (visit_number, visit_total) among this patient's non-cancelled visits ordered by date, id."""
    rows = (
        db.query(Visit.id)
        .filter(Visit.patient_id == visit.patient_id, Visit.status != "CANCELLED")
        .order_by(Visit.visit_date.asc(), Visit.scheduled_start_utc.asc(), Visit.id.asc())
        .all()
    )
    total = len(rows)
    for idx, row in enumerate(rows, start=1):
        if row.id == visit.id:
            return idx, total
    return 1, max(1, total)


def ensure_visit_report_numbering(db: Session, visit: Visit, report: VisitReport) -> tuple[int, int]:
    """Return saved (visit_number, visit_total) on report, computing & persisting once for legacy reports."""
    if report.visit_number is not None and report.visit_total is not None:
        return int(report.visit_number), int(report.visit_total)
    v_num, v_tot = compute_visit_numbering(db, visit)
    report.visit_number = v_num
    report.visit_total = v_tot
    db.commit()
    db.refresh(report)
    return v_num, v_tot


def _is_non_nursing_staff(db: Session, user: User) -> bool:
    if not user or user.role.name != "nurse":
        return False
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    return bool(prof and (getattr(prof, "staff_type", "nursing") or "nursing") == "non_nursing")


def _require_nursing_staff(db: Session, user: User) -> None:
    if _is_non_nursing_staff(db, user):
        raise HTTPException(status_code=403, detail="Non-nursing staff cannot access clinical records")


def _serialize_visit(db: Session, v: Visit, include_pricing: bool = True, include_gps: bool = False) -> dict:
    patient = db.query(Patient).filter(Patient.id == v.patient_id).first()
    nurse = db.query(User).filter(User.id == v.nurse_id).first() if v.nurse_id else None
    nurse_prof = (
        db.query(NurseProfile).filter(NurseProfile.nurse_id == v.nurse_id).first()
        if v.nurse_id
        else None
    )
    nurse_phone = (
        (nurse_prof.work_phone if nurse_prof and nurse_prof.work_phone else None)
        or (nurse.phone if nurse and nurse.phone else None)
    )
    patient_name = f"Patient #{v.patient_id}"
    if patient:
        try:
            patient_name = care_client.get_patient(patient.care_patient_id).get("name", patient_name)
        except httpx.HTTPError:
            pass
    ev = db.query(VisitEvent).filter(VisitEvent.visit_id == v.id).first()
    arrived_iso = ev.arrived_at.isoformat() if ev and ev.arrived_at else None
    finished_iso = ev.finished_at.isoformat() if ev and ev.finished_at else None
    actual_dur: int | None = None
    if ev and ev.arrived_at and ev.finished_at:
        a = ev.arrived_at if ev.arrived_at.tzinfo else ev.arrived_at.replace(tzinfo=timezone.utc)
        f = ev.finished_at if ev.finished_at.tzinfo else ev.finished_at.replace(tzinfo=timezone.utc)
        actual_dur = max(0, int((f - a).total_seconds() // 60))
    non_cancelled = (
        db.query(Visit.id)
        .filter(Visit.patient_id == v.patient_id, Visit.status != "CANCELLED")
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    nc_ids = [row[0] for row in non_cancelled]
    visit_total = len(nc_ids) if nc_ids else 1
    visit_number = (nc_ids.index(v.id) + 1) if v.id in nc_ids else 1
    out = {
        "id": v.id,
        "patient_id": v.patient_id,
        "visit_number": visit_number,
        "visits_in_plan": visit_total,
        "patient_name": patient_name,
        "plan_id": v.plan_id,
        "nurse_id": v.nurse_id,
        "nurse_name": nurse.full_name if nurse else "",
        "nurse_phone": nurse_phone,
        "patient_user_id": patient.patient_user_id if patient else None,
        "visit_date": v.visit_date,
        "original_visit_date": getattr(v, "original_visit_date", None),
        "visit_time": v.visit_time,
        "status": v.status,
        "canonical_status": compute_canonical_visit_status(v),
        "nurse_accepted": v.nurse_accepted,
        "patient_accepted": v.patient_accepted,
        "accepted_by_user_id": getattr(v, "accepted_by_user_id", None),
        "accepted_by_name": getattr(v, "accepted_by_name", None),
        "change_reason": v.change_reason,
        "proposed_by_role": getattr(v, "proposed_by_role", None),
        "previous_visit_date": getattr(v, "previous_visit_date", None),
        "previous_visit_time": getattr(v, "previous_visit_time", None),
        "proposal_version": int(getattr(v, "proposal_version", 0) or 0),
        "arrived_at": arrived_iso,
        "finished_at": finished_iso,
        "actual_duration_minutes": actual_dur,
        "care_encounter_id": v.care_encounter_id,
        "priority": getattr(v, "priority", "NORMAL") or "NORMAL",
        "cover_needed": bool(getattr(v, "cover_needed", False)),
        "needs_nurse": bool(getattr(v, "needs_nurse", False)),
        "in_progress": bool(getattr(v, "in_progress", False)),
        "assigned_at": v.assigned_at.isoformat() if getattr(v, "assigned_at", None) else None,
        "last_patient_reminder_at": v.last_patient_reminder_at.isoformat() if getattr(v, "last_patient_reminder_at", None) else None,
        "first_visit_done": first_visit_done_for_patient(db, v.patient_id),
        "staff_type": getattr(v, "staff_type", "nursing") or "nursing",
        "care_request_id": getattr(v, "care_request_id", None),
        "staff_amount_paise": getattr(v, "staff_amount_paise", None),
        "created_at": v.created_at.isoformat(),
        "updated_at": v.updated_at.isoformat(),
    }
    if include_gps:
        out["arrive_lat"] = getattr(ev, "arrive_lat", None) if ev else None
        out["arrive_lng"] = getattr(ev, "arrive_lng", None) if ev else None
        out["arrive_accuracy_m"] = getattr(ev, "arrive_accuracy_m", None) if ev else None
        out["arrive_distance_m"] = getattr(ev, "arrive_distance_m", None) if ev else None
        out["arrive_location_status"] = getattr(ev, "arrive_location_status", "ok") if ev else None
        out["arrive_distance_flagged"] = bool(getattr(ev, "arrive_distance_flagged", False)) if ev else False
        out["finish_lat"] = getattr(ev, "finish_lat", None) if ev else None
        out["finish_lng"] = getattr(ev, "finish_lng", None) if ev else None
        out["finish_accuracy_m"] = getattr(ev, "finish_accuracy_m", None) if ev else None
        out["finish_location_status"] = getattr(ev, "finish_location_status", "ok") if ev else None
    if v.status == "COMPLETED":
        rep_row = db.query(VisitReport).filter(VisitReport.visit_id == v.id).first()
        if rep_row:
            v_num, v_tot = ensure_visit_report_numbering(db, v, rep_row)
            out["visit_number"] = v_num
            out["visits_in_plan"] = v_tot
    if include_pricing:
        all_extras = (
            db.query(VisitExtraItem)
            .filter(VisitExtraItem.visit_id == v.id, VisitExtraItem.status != "REJECTED")
            .all()
        )
        extras_total = sum(it.total for it in all_extras if it.status in EXTRA_CONFIRMED_STATUSES)
        has_extra = len(all_extras) > 0
        has_pending = any(it.status in EXTRA_PENDING_STATUSES for it in all_extras)
        visit_total = (v.price or 0) + extras_total
        out["price"] = v.price
        out["has_extra_charges"] = has_extra
        out["extra_charges_pending"] = has_pending
        out["extra_charges_total"] = extras_total
        out["visit_total"] = visit_total
        out["charges_status"] = getattr(v, "charges_status", "OPEN") or "OPEN"
        out["charges_settled_at"] = (
            v.charges_settled_at.isoformat() if getattr(v, "charges_settled_at", None) else None
        )
    return out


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


PRIVATE_ID_DOCS_DIR = Path(__file__).resolve().parent.parent / "private_uploads" / "id_docs"


def _payout_key() -> bytes:
    raw = (settings.payout_encryption_key or "").strip()
    if not raw:
        if settings.env != "development":
            raise RuntimeError("PAYOUT_ENCRYPTION_KEY must be set in non-development environments")
        raw = f"dev-payout:{settings.jwt_secret}"
    return hashlib.sha256(raw.encode("utf-8")).digest()


def _id_doc_signing_key() -> bytes:
    raw = (settings.id_doc_signing_key or "").strip()
    if not raw:
        if settings.env != "development":
            raise RuntimeError("ID_DOC_SIGNING_KEY must be set in non-development environments")
        raw = f"dev-iddoc:{settings.jwt_secret}"
    return hashlib.sha256(raw.encode("utf-8")).digest()


def _encrypt_secret(plaintext: str) -> str:
    raw = (plaintext or "").strip()
    if not raw:
        return ""
    nonce = secrets.token_bytes(12)
    key = _payout_key()
    data = raw.encode("utf-8")
    stream = bytearray()
    counter = 0
    while len(stream) < len(data):
        stream.extend(hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest())
        counter += 1
    cipher = bytes(a ^ b for a, b in zip(data, stream[: len(data)]))
    tag = hmac.new(key, nonce + cipher, hashlib.sha256).digest()[:16]
    return base64.urlsafe_b64encode(nonce + tag + cipher).decode("ascii")


def _decrypt_secret(token: str) -> str:
    if not token:
        return ""
    try:
        blob = base64.urlsafe_b64decode(token.encode("ascii"))
        nonce, tag, cipher = blob[:12], blob[12:28], blob[28:]
        key = _payout_key()
        expected = hmac.new(key, nonce + cipher, hashlib.sha256).digest()[:16]
        if not hmac.compare_digest(tag, expected):
            return ""
        stream = bytearray()
        counter = 0
        while len(stream) < len(cipher):
            stream.extend(hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest())
            counter += 1
        return bytes(a ^ b for a, b in zip(cipher, stream[: len(cipher)])).decode("utf-8")
    except Exception:
        return ""


def _mask_upi(upi: str) -> str:
    u = (upi or "").strip()
    if "@" not in u:
        return ""
    local, domain = u.split("@", 1)
    prefix = local[:2] if len(local) > 2 else local[:1]
    return f"{prefix}***@{domain}"


def _sign_id_doc_token(nurse_id: int, file_key: str, ttl_seconds: int = 300) -> str:
    exp = int(datetime.now(timezone.utc).timestamp()) + ttl_seconds
    payload = f"{nurse_id}:{file_key}:{exp}".encode("utf-8")
    sig = hmac.new(_id_doc_signing_key(), b"iddoc:" + payload, hashlib.sha256).hexdigest()
    raw = f"{nurse_id}:{file_key}:{exp}:{sig}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def _verify_id_doc_token(token: str) -> tuple[int, str] | None:
    try:
        decoded = base64.urlsafe_b64decode(token.encode("ascii")).decode("utf-8")
        nurse_id_s, file_key, exp_s, sig = decoded.split(":", 3)
        if int(exp_s) < int(datetime.now(timezone.utc).timestamp()):
            return None
        payload = f"{nurse_id_s}:{file_key}:{exp_s}".encode("utf-8")
        expected = hmac.new(_id_doc_signing_key(), b"iddoc:" + payload, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        if "/" in file_key or "\\" in file_key or ".." in file_key:
            return None
        return int(nurse_id_s), file_key
    except Exception:
        return None


def _serialize_id_docs(nurse_id: int, raw_json: str | None) -> list[dict]:
    try:
        items = json.loads(raw_json or "[]")
        if not isinstance(items, list):
            return []
    except Exception:
        return []
    out = []
    for it in items:
        if not isinstance(it, dict):
            continue
        fk = str(it.get("file_key") or "")
        view_url = f"/files/signed-id-doc?token={_sign_id_doc_token(nurse_id, fk)}" if fk else None
        out.append({
            "id": it.get("id"),
            "doc_type": it.get("doc_type"),
            "doc_label": it.get("doc_label") or it.get("doc_type"),
            "last4": it.get("last4") or "",
            "uploaded_at": it.get("uploaded_at"),
            "uploaded_by_role": it.get("uploaded_by_role") or "staff",
            "view_url": view_url,
        })
    return out


def _has_payout_details(prof: NurseProfile | None) -> bool:
    if not prof:
        return False
    has_upi = bool(getattr(prof, "payout_upi_id_enc", ""))
    has_bank = bool(getattr(prof, "payout_bank_account_enc", "")) and bool(getattr(prof, "payout_ifsc", ""))
    return has_upi or has_bank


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
    profiles = {
        p.nurse_id: p
        for p in db.query(NurseProfile).filter(NurseProfile.nurse_id.in_([n.id for n in nurses])).all()
    } if nurses else {}
    out = []
    for n in nurses:
        v_today = db.query(Visit).filter(Visit.nurse_id == n.id, Visit.visit_date == today_s, Visit.status != "CANCELLED").count()
        v_week = db.query(Visit).filter(
            Visit.nurse_id == n.id,
            Visit.visit_date >= week_start,
            Visit.visit_date <= week_end,
            Visit.status != "CANCELLED",
        ).count()
        prof = profiles.get(n.id)
        staff_type = (getattr(prof, "staff_type", None) or "nursing") if prof else "nursing"
        id_status = (getattr(prof, "id_verification_status", None) or "UNVERIFIED") if prof else "UNVERIFIED"
        has_payout = _has_payout_details(prof)
        id_docs = _serialize_id_docs(n.id, getattr(prof, "id_documents_json", "[]")) if prof else []
        out.append({
            "id": n.id,
            "email": n.email,
            "full_name": n.full_name,
            "visits_today": v_today,
            "visits_this_week": v_week,
            "profile": {
                "staff_type": staff_type,
                "service_zones": prof.service_zones if prof else [],
                "city": prof.city if prof else "Mumbai",
                "home_lat": prof.home_lat if prof else None,
                "home_lng": prof.home_lng if prof else None,
                "skills": prof.skills if prof else [],
                "languages": prof.languages if prof else [],
                "gender": prof.gender if prof else "",
                "max_visits_per_day": prof.max_visits_per_day if prof else 6,
                "is_active": prof.is_active if prof else True,
                "work_phone": prof.work_phone if prof else None,
                "share_phone_with_colleagues": True,
                "profile_complete": bool(prof and prof.work_phone),
                "phone_shared_consent_at": (
                    prof.phone_shared_consent_at.isoformat()
                    if prof and prof.phone_shared_consent_at
                    else None
                ),
                "organization_id": prof.organization_id if prof else "default",
                "id_verification_status": id_status,
                "id_verified_at": (
                    prof.id_verified_at.isoformat()
                    if prof and getattr(prof, "id_verified_at", None)
                    else None
                ),
                "id_rejection_reason": getattr(prof, "id_rejection_reason", "") if prof else "",
                "id_documents": id_docs,
                "has_payout_details": has_payout,
                "payout_upi_masked": getattr(prof, "payout_upi_masked", "") if prof else "",
                "payout_bank_last4": getattr(prof, "payout_bank_last4", "") if prof else "",
                "payout_ifsc": getattr(prof, "payout_ifsc", "") if prof else "",
                "payout_account_name": getattr(prof, "payout_account_name", "") if prof else "",
                "warnings": {
                    "unverified_id": id_status != "VERIFIED",
                    "missing_payout_details": not has_payout,
                },
            },
        })
    return out


_INDIA_MOBILE_RE = re.compile(r"^[6-9]\d{9}$")


def _normalize_india_mobile(raw: str | None, *, required: bool = False) -> str | None:
    """Validate an Indian 10-digit mobile number (optional +91/91/0 prefix) and normalize to +91XXXXXXXXXX."""
    if raw is None:
        if required:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Work phone is required for nurses.",
            )
        return None
    cleaned = raw.strip()
    if not cleaned:
        if required:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Work phone is required for nurses.",
            )
        return None
    # Reject letters or unexpected symbols
    if re.search(r"[^0-9+\-\s()]", cleaned):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid Indian mobile number. Enter 10 digits (optional +91 prefix).",
        )
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if not _INDIA_MOBILE_RE.match(digits):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid Indian mobile number. Must be 10 digits starting with 6-9 (optional +91).",
        )
    return f"+91{digits}"


def _mask_phone(phone: str | None) -> str:
    if not phone:
        return "(none)"
    digits = re.sub(r"\D", "", phone)
    if len(digits) < 4:
        return "****"
    return f"+91******{digits[-4:]}"


class NurseProfileUpdateRequest(BaseModel):
    service_zones: list[str] = []
    city: str = "Mumbai"
    home_lat: float | None = None
    home_lng: float | None = None
    skills: list[str] = []
    languages: list[str] = []
    gender: str = ""
    max_visits_per_day: int = 6
    is_active: bool = True
    work_phone: str | None = None
    share_phone_with_colleagues: bool | None = None
    organization_id: str | None = None
    staff_type: str | None = None


@app.put("/admin/nurses/{nurse_id}/profile")
def admin_upsert_nurse_profile(
    nurse_id: int,
    body: NurseProfileUpdateRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: create or update a nurse's service zones, skills, languages, gender, capacity, and mandatory work phone."""
    nurse = db.query(User).options(joinedload(User.role)).filter(User.id == nurse_id).first()
    if not nurse or nurse.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Nurse not found")
    normalized_phone = _normalize_india_mobile(body.work_phone, required=True)
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    if not prof:
        prof = NurseProfile(nurse_id=nurse_id)
        db.add(prof)
    old_phone = prof.work_phone
    prof.service_zones = [z.strip() for z in body.service_zones if z.strip()]
    prof.city = (body.city or "Mumbai").strip()
    prof.home_lat = body.home_lat
    prof.home_lng = body.home_lng
    prof.skills = [s.strip().lower() for s in body.skills if s.strip()]
    prof.languages = [l.strip().lower() for l in body.languages if l.strip()]
    prof.gender = (body.gender or "").strip().lower()
    prof.max_visits_per_day = max(1, body.max_visits_per_day)
    prof.is_active = body.is_active
    prof.work_phone = normalized_phone
    prof.share_phone_with_colleagues = True
    if body.organization_id is not None and body.organization_id.strip():
        prof.organization_id = body.organization_id.strip()
    if body.staff_type is not None:
        st = body.staff_type.strip().lower()
        if st not in ("nursing", "non_nursing"):
            raise HTTPException(status_code=400, detail="staff_type must be 'nursing' or 'non_nursing'")
        prof.staff_type = st
    if old_phone != prof.work_phone:
        notify_admins(
            db,
            f"Work phone updated for {nurse.full_name}: {_mask_phone(old_phone)} -> {_mask_phone(prof.work_phone)}.",
        )
    db.commit()
    db.refresh(prof)
    ip = request.client.host if request.client else ""
    log_audit(
        db,
        action="nurse_profile_updated",
        user_id=admin.id,
        resource=f"nurse:{nurse_id}",
        details=f"city={prof.city}, zones={prof.service_zones}, skills={prof.skills}",
        ip_address=ip,
    )
    if old_phone != prof.work_phone:
        log_audit(
            db,
            action="nurse_phone_changed",
            user_id=admin.id,
            resource=f"nurse:{nurse_id}",
            details=f"old={_mask_phone(old_phone)}, new={_mask_phone(prof.work_phone)}",
            ip_address=ip,
        )
    return {
        "nurse_id": nurse_id,
        "service_zones": prof.service_zones,
        "city": prof.city,
        "home_lat": prof.home_lat,
        "home_lng": prof.home_lng,
        "skills": prof.skills,
        "languages": prof.languages,
        "gender": prof.gender,
        "max_visits_per_day": prof.max_visits_per_day,
        "is_active": prof.is_active,
        "work_phone": prof.work_phone,
        "share_phone_with_colleagues": True,
        "profile_complete": bool(prof.work_phone),
        "phone_shared_consent_at": (
            prof.phone_shared_consent_at.isoformat() if prof.phone_shared_consent_at else None
        ),
        "organization_id": prof.organization_id,
    }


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

    ep = _get_or_create_open_episode(db, plan.patient_id)
    acquire_patient_lock(db, plan.patient_id)
    pat_obj = db.query(Patient).filter(Patient.id == plan.patient_id).first()
    preassigned_nurse_id: int | None = None
    if pat_obj and pat_obj.assigned_nurse_id:
        active_n = (
            db.query(User.id)
            .join(Role)
            .filter(User.id == pat_obj.assigned_nurse_id, Role.name == "nurse", User.is_active.is_(True))
            .first()
        )
        if active_n:
            preassigned_nurse_id = pat_obj.assigned_nurse_id
    created = []
    for d in dates:
        d_str = str(d)
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            d_str, "10:00 AM", settings.default_visit_duration_minutes
        )
        p_conflict = find_patient_conflict(db, plan.patient_id, s_utc, e_buf_utc)
        if p_conflict:
            raise_patient_conflict_409(db, "admin", p_conflict)
        v = Visit(
            patient_id=plan.patient_id,
            plan_id=plan.id,
            care_episode_id=ep.id,
            nurse_id=preassigned_nurse_id,
            visit_date=d_str,
            visit_time="10:00 AM",
            duration_minutes=settings.default_visit_duration_minutes,
            scheduled_start_utc=s_utc,
            scheduled_end_utc=e_buf_utc,
            status="PROPOSED" if preassigned_nurse_id else "UNASSIGNED",
            needs_nurse=False if preassigned_nurse_id else False,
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

    acquire_nurse_lock(db, nurse.id)
    acquire_patient_lock(db, patient.id)

    if patient.assigned_nurse_id != nurse.id:
        patient.assigned_nurse_at = datetime.now(timezone.utc)
    patient.assigned_nurse_id = nurse.id
    _sync_live_location_shares(db, patient)
    now = datetime.now(timezone.utc)
    for v in unassigned:
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
        )
        cv, cr = find_nurse_conflict(db, nurse.id, s_utc, e_buf_utc, exclude_visit_id=v.id)
        if cv or cr:
            raise_nurse_conflict_409(
                db,
                "admin",
                nurse.id,
                v.visit_date,
                getattr(v, "duration_minutes", 60),
                conflict_visit=cv,
                conflict_care_req=cr,
                exclude_visit_id=v.id,
            )
        raise_if_nurse_unavailable(
            db, nurse.id, s_utc, e_buf_utc, "admin", v.visit_date, getattr(v, "duration_minutes", 60)
        )
        pv = find_patient_conflict(db, patient.id, s_utc, e_buf_utc, exclude_visit_id=v.id)
        if pv:
            raise_patient_conflict_409(db, "admin", pv)

        old_nid = v.nurse_id
        v.nurse_id = nurse.id
        v.needs_nurse = False
        v.assigned_at = now
        v.scheduled_start_utc = s_utc
        v.scheduled_end_utc = e_buf_utc
        v.status = "PROPOSED"
        v.nurse_accepted = False
        v.patient_accepted = False
        v.updated_at = now
        db.add(VisitAssignmentHistory(visit_id=v.id, from_nurse=old_nid, to_nurse=nurse.id, reason="Admin assigned nurse", mode="ADMIN"))
        _notify(db, nurse.id, f"New visit proposed on {v.visit_date} at {v.visit_time} (Patient #{patient.id}).")
        _notify(db, patient.patient_user_id, f"New visit proposed with {nurse.full_name} on {v.visit_date} at {v.visit_time}.")
    _sync_patient_nurse_conversations_for_patient(db, patient)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "Nurse schedule conflict detected."},
        )
    log_audit(
        db,
        action="nurse_assigned",
        user_id=admin.id,
        resource=f"patient:{patient.id}",
        details=f"nurse_id={nurse.id}, proposed_visits={len(unassigned)}",
        ip_address=request.client.host if request.client else "",
    )
    return {"patient_id": patient.id, "nurse_id": nurse.id, "proposed_count": len(unassigned)}


class BulkAssignVisitsRequest(BaseModel):
    nurse_id: int
    visit_ids: list[int]


@app.post("/admin/visits/bulk-assign")
def admin_bulk_assign_visits(
    body: BulkAssignVisitsRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: bulk assign/reassign a nurse to a list of non-terminal visits with double-booking checks."""
    nurse = db.query(User).options(joinedload(User.role)).filter(User.id == body.nurse_id).first()
    if not nurse or nurse.role.name != "nurse":
        raise HTTPException(status_code=400, detail="Selected user is not a nurse")
    if not body.visit_ids:
        return {"nurse_id": nurse.id, "assigned_count": 0}

    acquire_nurse_lock(db, nurse.id)
    visits = (
        db.query(Visit)
        .filter(Visit.id.in_(body.visit_ids))
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .with_for_update()
        .all()
    )
    if len(visits) != len(set(body.visit_ids)):
        raise HTTPException(status_code=404, detail="One or more visits not found")

    now = datetime.now(timezone.utc)
    for v in visits:
        if v.status in ("COMPLETED", "CANCELLED"):
            raise HTTPException(status_code=409, detail=f"Visit #{v.id} is {v.status} and cannot be reassigned")
        acquire_patient_lock(db, v.patient_id)
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
        )
        cv, cr = find_nurse_conflict(db, nurse.id, s_utc, e_buf_utc, exclude_visit_id=v.id)
        if cv or cr:
            raise_nurse_conflict_409(
                db,
                "admin",
                nurse.id,
                v.visit_date,
                getattr(v, "duration_minutes", 60),
                conflict_visit=cv,
                conflict_care_req=cr,
                exclude_visit_id=v.id,
            )
        raise_if_nurse_unavailable(
            db, nurse.id, s_utc, e_buf_utc, "admin", v.visit_date, getattr(v, "duration_minutes", 60)
        )
        pv = find_patient_conflict(db, v.patient_id, s_utc, e_buf_utc, exclude_visit_id=v.id)
        if pv:
            raise_patient_conflict_409(db, "admin", pv)
        old_nid = v.nurse_id
        v.nurse_id = nurse.id
        v.needs_nurse = False
        v.assigned_at = now
        v.scheduled_start_utc = s_utc
        v.scheduled_end_utc = e_buf_utc
        v.status = "PROPOSED"
        v.nurse_accepted = False
        v.patient_accepted = False
        v.updated_at = now
        db.add(VisitAssignmentHistory(visit_id=v.id, from_nurse=old_nid, to_nurse=nurse.id, reason="Admin bulk assigned", mode="ADMIN"))

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "Nurse schedule conflict detected."},
        )

    log_audit(
        db,
        action="visits_bulk_assigned",
        user_id=admin.id,
        resource=f"nurse:{nurse.id}",
        details=f"visit_ids={body.visit_ids}",
        ip_address=request.client.host if request.client else "",
    )
    return {"nurse_id": nurse.id, "assigned_count": len(visits)}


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
        _require_patient_unlocked(db, user)
        patient_ids = [
            p.id for p in db.query(Patient.id).filter(Patient.patient_user_id == user.id).all()
        ]
        if not patient_ids:
            return []
        query = query.filter(Visit.patient_id.in_(patient_ids))
    elif user.role.name == "family":
        consents = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .all()
        )
        if not consents:
            raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
        allowed_pids = [c.patient_id for c in consents if c.can_view_visits]
        if not allowed_pids:
            raise HTTPException(status_code=403, detail="Family member does not have permission to view visits")
        query = query.filter(Visit.patient_id.in_(allowed_pids))
    elif patient_id is not None:
        query = query.filter(Visit.patient_id == patient_id)

    if status_filter and status_filter.upper() != "ALL":
        query = query.filter(Visit.status == status_filter.upper())

    rows = query.order_by(Visit.visit_date.asc(), Visit.id.asc()).all()
    return [_serialize_visit(db, v, include_gps=(user.role.name == "admin")) for v in rows]


def _check_visit_actor(db: Session, visit: Visit, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if user.role.name == "nurse":
        if visit.nurse_id != user.id:
            raise HTTPException(status_code=403, detail="You can only act on your own visits")
    elif user.role.name == "patient":
        if not patient or patient.patient_user_id != user.id:
            raise HTTPException(status_code=403, detail="You can only act on your own visits")
    elif user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == visit.patient_id,
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not consent or not consent.can_view_visits:
            raise HTTPException(status_code=403, detail="Family member does not have permission for visits")
    else:
        raise HTTPException(status_code=403, detail="Only nurse, patient, or permitted family can perform handshake actions")
    return patient


class AcceptVisitBody(BaseModel):
    proposal_version: int | None = None


@app.post("/visits/{visit_id}/accept")
def accept_visit(
    visit_id: int,
    request: Request,
    body: AcceptVisitBody | None = None,
    user: User = Depends(require_roles("nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Nurse, patient, or permitted family accepts the proposed visit date/time (first accept wins, latest proposal only)."""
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
    if body and body.proposal_version is not None and int(getattr(visit, "proposal_version", 0) or 0) != body.proposal_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A newer time proposal exists. Please review the latest proposal.",
        )

    if user.role.name == "nurse" and visit.nurse_accepted:
        return _serialize_visit(db, visit)
    if user.role.name in ("patient", "family") and visit.patient_accepted:
        if getattr(visit, "accepted_by_user_id", None) and visit.accepted_by_user_id != user.id:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Already accepted by {visit.accepted_by_name or 'another Care Circle member'}",
            )
        return _serialize_visit(db, visit)

    acquire_nurse_lock(db, visit.nurse_id)
    acquire_patient_lock(db, visit.patient_id)
    s_utc, _, e_buf_utc = compute_visit_window_utc(
        visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
    )
    if visit.nurse_id:
        cv, cr = find_nurse_conflict(db, visit.nurse_id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
        if cv or cr:
            raise_nurse_conflict_409(
                db,
                user.role.name,
                visit.nurse_id,
                visit.visit_date,
                getattr(visit, "duration_minutes", 60),
                conflict_visit=cv,
                conflict_care_req=cr,
                exclude_visit_id=visit.id,
            )
        raise_if_nurse_unavailable(
            db, visit.nurse_id, s_utc, e_buf_utc, user.role.name, visit.visit_date, getattr(visit, "duration_minutes", 60)
        )
    pv = find_patient_conflict(db, visit.patient_id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
    if pv:
        raise_patient_conflict_409(db, user.role.name, pv)
    visit.scheduled_start_utc = s_utc
    visit.scheduled_end_utc = e_buf_utc

    if user.role.name == "nurse":
        visit.nurse_accepted = True
        other_user_id = patient.patient_user_id
    else:
        visit.patient_accepted = True
        visit.accepted_by_user_id = user.id
        visit.accepted_by_name = user.full_name
        other_user_id = visit.nurse_id

    if visit.nurse_accepted and visit.patient_accepted:
        visit.status = "CONFIRMED"
        visit.proposed_by_role = None
        try:
            _dt = datetime.strptime(visit.visit_date[:10], "%Y-%m-%d")
            _friendly_date = f"{_dt.strftime('%a')} {_dt.day} {_dt.strftime('%b')}"
        except ValueError:
            _friendly_date = visit.visit_date
        if user.role.name in ("patient", "family"):
            _pat_name = f"Patient #{patient.id}"
            try:
                _pat_name = care_client.get_patient(patient.care_patient_id).get("name", _pat_name)
            except httpx.HTTPError:
                pass
            _notify(
                db,
                visit.nurse_id,
                f"Visit #{visit.id}: Patient {_pat_name} confirmed {_friendly_date} · {visit.visit_time}.",
            )
            send_push_to_user(
                db,
                visit.nurse_id,
                "Visit Confirmed",
                f"Patient {_pat_name} confirmed {_friendly_date} · {visit.visit_time}.",
                data={"type": "visit_confirmed", "visit_id": visit.id},
            )
            _notify(db, patient.patient_user_id, f"Visit #{visit.id} on {_friendly_date} · {visit.visit_time} is Confirmed.")
        else:
            _notify(db, visit.nurse_id, f"Visit #{visit.id} on {_friendly_date} · {visit.visit_time} is Confirmed.")
            _notify(db, patient.patient_user_id, f"Visit #{visit.id} on {_friendly_date} · {visit.visit_time} is Confirmed.")
            send_push_to_user(
                db,
                patient.patient_user_id,
                "Visit Confirmed",
                f"Your visit on {_friendly_date} · {visit.visit_time} is Confirmed.",
                data={"type": "visit_confirmed", "visit_id": visit.id},
            )
    else:
        visit.status = "NURSE_ACCEPTED" if user.role.name == "nurse" else "PATIENT_ACCEPTED"
        _notify(db, other_user_id, f"{user.role.name.title()} accepted visit on {visit.visit_date} at {visit.visit_time}.")

    visit.updated_at = datetime.now(timezone.utc)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "Nurse schedule conflict detected."},
        )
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
    user: User = Depends(require_roles("nurse", "patient", "family")),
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

    acquire_nurse_lock(db, visit.nurse_id)
    acquire_patient_lock(db, visit.patient_id)
    try:
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            new_date, new_time, getattr(visit, "duration_minutes", 60)
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    if visit.nurse_id:
        cv, cr = find_nurse_conflict(db, visit.nurse_id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
        if cv or cr:
            raise_nurse_conflict_409(
                db,
                user.role.name,
                visit.nurse_id,
                new_date,
                getattr(visit, "duration_minutes", 60),
                conflict_visit=cv,
                conflict_care_req=cr,
                exclude_visit_id=visit.id,
            )
        raise_if_nurse_unavailable(
            db, visit.nurse_id, s_utc, e_buf_utc, user.role.name, new_date, getattr(visit, "duration_minutes", 60)
        )
    pv = find_patient_conflict(db, visit.patient_id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
    if pv:
        raise_patient_conflict_409(db, user.role.name, pv)

    if new_date != visit.visit_date and not getattr(visit, "original_visit_date", None):
        visit.original_visit_date = visit.visit_date
    visit.previous_visit_date = visit.visit_date
    visit.previous_visit_time = visit.visit_time
    visit.visit_date = new_date
    visit.visit_time = new_time
    visit.scheduled_start_utc = s_utc
    visit.scheduled_end_utc = e_buf_utc
    visit.change_reason = new_reason
    visit.proposed_by_role = user.role.name
    visit.proposal_version = int(getattr(visit, "proposal_version", 0) or 0) + 1
    visit.nurse_accepted = user.role.name == "nurse"
    visit.patient_accepted = user.role.name in ("patient", "family")
    if user.role.name in ("patient", "family"):
        visit.accepted_by_user_id = user.id
        visit.accepted_by_name = user.full_name
    else:
        visit.accepted_by_user_id = None
        visit.accepted_by_name = None
    visit.status = "PROPOSED"
    visit.updated_at = datetime.now(timezone.utc)

    other_user_id = patient.patient_user_id if user.role.name == "nurse" else visit.nurse_id
    try:
        _pdt = datetime.strptime(visit.visit_date[:10], "%Y-%m-%d")
        _p_friendly = f"{_pdt.strftime('%a')} {_pdt.day} {_pdt.strftime('%b')}"
    except ValueError:
        _p_friendly = visit.visit_date
    if user.role.name == "nurse":
        _n_msg = f"Visit #{visit.id}: {user.full_name} proposed a new time {_p_friendly} · {visit.visit_time} ({visit.change_reason}). Please confirm."
        _notify(db, other_user_id, _n_msg)
        send_push_to_user(
            db,
            other_user_id,
            "New visit time proposed",
            _n_msg,
            data={"type": "visit_reschedule", "visit_id": visit.id},
        )
    else:
        _p_msg = f"Visit #{visit.id}: Patient proposed a new time {_p_friendly} · {visit.visit_time} ({visit.change_reason}). Please confirm."
        _notify(db, other_user_id, _p_msg)
        send_push_to_user(
            db,
            other_user_id,
            "Patient proposed a new visit time",
            _p_msg,
            data={"type": "visit_reschedule", "visit_id": visit.id},
        )
    if user.role.name == "nurse":
        notify_admins(
            db,
            f"FYI: {user.full_name} moved Visit #{visit.id} to {visit.visit_date} at {visit.visit_time} (awaiting patient confirmation).",
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "Nurse schedule conflict detected."},
        )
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


def _run_schedule_check(
    db: Session,
    nurse_id: int,
    start_iso: str,
    duration_minutes: int,
    caller_role: str,
) -> dict:
    try:
        s_dt = datetime.fromisoformat(start_iso.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail="start must be an ISO datetime string")
    if s_dt.tzinfo is None:
        from app.schedule_util import IST
        s_dt = s_dt.replace(tzinfo=IST)
    s_utc = s_dt.astimezone(timezone.utc)
    e_buf_utc = s_utc + timedelta(minutes=duration_minutes + settings.travel_buffer_minutes)
    visit_date = s_dt.date().isoformat()
    cv, cr = find_nurse_conflict(db, nurse_id, s_utc, e_buf_utc)
    suggested = compute_suggested_slots(db, nurse_id, visit_date, duration_minutes)
    if not cv and not cr:
        return {"available": True, "conflict": None, "suggested_slots": suggested}
    conflict_info: dict = {"code": "NURSE_TIME_CONFLICT"}
    if caller_role in ("nurse", "admin"):
        if cv:
            conflict_info.update(
                {"conflicting_visit_id": cv.id, "visit_date": cv.visit_date, "visit_time": cv.visit_time}
            )
        elif cr:
            conflict_info.update(
                {"conflicting_care_request_id": cr.id, "start_date": cr.start_date, "care_type": cr.care_type}
            )
    return {"available": False, "conflict": conflict_info, "suggested_slots": suggested}


@app.get("/nurse/schedule-check")
def nurse_schedule_check(
    start: str,
    duration: int = 60,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only pre-check for schedule conflicts."""
    return _run_schedule_check(db, user.id, start, duration, "nurse")


@app.get("/admin/schedule-check")
def admin_schedule_check(
    nurse_id: int,
    start: str,
    duration: int = 60,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only pre-check for nurse schedule conflicts."""
    return _run_schedule_check(db, nurse_id, start, duration, "admin")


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
        .limit(200)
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
    global _SIDEBAR_BADGES_CACHE
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_read = True
    db.commit()
    _SIDEBAR_BADGES_CACHE = None
    return {"id": n.id, "is_read": n.is_read}


@app.post("/notifications/read-all")
def mark_all_notifications_read(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Mark all active notifications for the logged-in user as read."""
    global _SIDEBAR_BADGES_CACHE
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
    _SIDEBAR_BADGES_CACHE = None
    return {"marked_read": updated}


@app.post("/notifications/{notif_id}/dismiss")
def dismiss_notification(
    notif_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Dismiss a notification from the active notification list."""
    global _SIDEBAR_BADGES_CACHE
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found")
    n.is_dismissed = True
    n.is_read = True
    db.commit()
    _SIDEBAR_BADGES_CACHE = None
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


def _persist_visit_report_submission(
    db: Session,
    visit: Visit,
    patient: Patient,
    user: User,
    request: Request,
    cleaned: dict,
    temp_unit: str,
    notes: str,
    internal_notes: str,
    photo_payloads: list[tuple[str, bytes]],
    note_lines: list[str],
    notes_meta: dict | None = None,
) -> dict:
    now = datetime.now(timezone.utc)
    v_num, v_tot = compute_visit_numbering(db, visit)
    snapshot = build_snapshot_payload(db, visit, patient, cleaned, temp_unit, notes, internal_notes)
    if notes_meta:
        snapshot.update(notes_meta)
    pdf_bytes = generate_snapshot_pdf_bytes(
        visit, patient, user.full_name, snapshot, visit_number=v_num, visit_total=v_tot
    )

    sync_status = "SYNCED"
    sync_attempts = 1
    last_sync_error = ""
    obs_ids: list[str] = []
    photo_ids: list[str] = []
    note_id: str | None = None
    pdf_id: str | None = None

    try:
        enc_id, obs_ids, photo_ids, note_id, pdf_id = push_report_to_care_with_retry(
            patient=patient,
            visit=visit,
            cleaned=cleaned,
            temp_unit=temp_unit,
            photo_payloads=photo_payloads,
            note_lines=note_lines,
            pdf_bytes=pdf_bytes,
            version=1,
            create_observations=True,
        )
        visit.care_encounter_id = enc_id
    except httpx.HTTPError as exc:
        sync_status = "PENDING"
        last_sync_error = str(exc)[:500]

    report = VisitReport(
        visit_id=visit.id,
        care_encounter_id=visit.care_encounter_id or "",
        care_observation_ids=json.dumps(obs_ids),
        care_photo_ids=json.dumps(photo_ids),
        care_note_id=note_id,
        care_pdf_id=pdf_id,
        submitted_by=user.id,
        version=1,
        visit_number=v_num,
        visit_total=v_tot,
        sync_status=sync_status,
        sync_attempts=sync_attempts,
        last_sync_error=last_sync_error,
        report_json=json.dumps(snapshot),
    )
    db.add(report)
    db.flush()

    ver = VisitReportVersion(
        visit_report_id=report.id,
        visit_id=visit.id,
        version=1,
        snapshot_json=json.dumps(snapshot),
        care_encounter_id=report.care_encounter_id,
        care_observation_ids=report.care_observation_ids,
        care_photo_ids=report.care_photo_ids,
        care_note_id=note_id,
        care_pdf_id=pdf_id,
        submitted_by=user.id,
        edit_reason="",
    )
    db.add(ver)

    visit.status = "COMPLETED"
    visit.completed_at = now
    visit.updated_at = now
    _maybe_close_episode(db, visit.care_episode_id)
    notify_report_distribution(db, patient, visit, is_edit=False)
    if patient.assigned_nurse_id and user.id != patient.assigned_nurse_id:
        notify_admins(
            db,
            f"FYI: Covered visit #{visit.id} on {visit.visit_date} at {visit.visit_time} was completed by {user.full_name}.",
        )
    db.commit()
    db.refresh(report)

    try:
        curr_payload = _build_report_from_care(db, visit, patient, report)
        prev_payload = _get_previous_report_for_visit(db, visit, patient)
        evaluate_visit_report_alerts(db, visit=visit, current_report=curr_payload, previous_report=prev_payload)
    except Exception:
        pass

    # Notify patient and approved family of any extra tests / items with cost on this visit
    try:
        extra_tests_rows = (
            db.query(ExtraTest)
            .filter(ExtraTest.visit_id == visit.id, ExtraTest.price.isnot(None), ExtraTest.price > 0)
            .all()
        )
        extra_items_rows = (
            db.query(VisitExtraItem)
            .filter(VisitExtraItem.visit_id == visit.id)
            .all()
        )
        cost_parts: list[str] = []
        for et in extra_tests_rows:
            cost_parts.append(f"{et.test_name}: Rs {int(et.price or 0)}")
        for ei in extra_items_rows:
            cost_parts.append(f"{ei.name} x{ei.quantity}: Rs {int(ei.total or 0)}")
        if cost_parts:
            msg_body = "Extra visit charges recorded: " + ", ".join(cost_parts)
            recipient_uids: list[int] = []
            if patient.patient_user_id:
                recipient_uids.append(patient.patient_user_id)
            fam_consents = (
                db.query(FamilyConsent)
                .filter(FamilyConsent.patient_id == patient.id, FamilyConsent.revoked_at.is_(None))
                .all()
            )
            for fc in fam_consents:
                if fc.family_user_id and fc.family_user_id not in recipient_uids:
                    recipient_uids.append(fc.family_user_id)
            for uid in recipient_uids:
                db.add(
                    Notification(
                        user_id=uid,
                        text=msg_body,
                    )
                )
            db.commit()
    except Exception:
        pass

    try:
        if patient.assigned_nurse_id and patient.assigned_nurse_id != user.id:
            pat_name, _ = get_patient_meta(patient)
            _notify(
                db,
                patient.assigned_nurse_id,
                f"Cover completed: {user.full_name} submitted the visit report for {pat_name} ({visit.visit_date}).",
            )
            notify_admins(
                db,
                f"Cover visit #{visit.id} ({visit.visit_date}) for {pat_name} completed by {user.full_name}.",
            )
            db.commit()
    except Exception:
        pass

    log_audit(
        db,
        action="visit_report_submitted",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"version=1, fields={','.join(sorted(cleaned.keys()))}, sync_status={sync_status}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": report.id,
        "visit_id": visit.id,
        "status": visit.status,
        "version": report.version,
        "sync_status": report.sync_status,
        "care_encounter_id": report.care_encounter_id,
        "care_observation_ids": obs_ids,
        "care_photo_ids": photo_ids,
        "care_note_id": note_id,
        "care_pdf_id": pdf_id,
    }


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
    internal_notes: str = "",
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

    cleaned = {
        "bp_systolic": bp_systolic,
        "bp_diastolic": bp_diastolic,
        "pulse": pulse,
        "weight": weight,
        "blood_sugar": blood_sugar,
        "spo2": spo2,
        "temperature": temperature,
    }
    note_lines = [notes.strip()] if notes.strip() else []
    return _persist_visit_report_submission(
        db=db,
        visit=visit,
        patient=patient,
        user=user,
        request=request,
        cleaned=cleaned,
        temp_unit=temp_unit,
        notes=notes,
        internal_notes=internal_notes,
        photo_payloads=photo_payloads,
        note_lines=note_lines,
        notes_meta=None,
    )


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
    internal_notes: str = ""
    answers: dict | None = None
    photos: list[PhotoBase64Item] = []
    notes_lang: str = "en"
    notes_translated_text: str | None = None
    notes_translated_lang: str | None = None
    skipped_reasons: dict[str, str] | None = None


class EditReportRequest(BaseModel):
    edit_reason: str
    bp_systolic: int | None = None
    bp_diastolic: int | None = None
    pulse: int | None = None
    weight: float | None = None
    blood_sugar: float | None = None
    spo2: int | None = None
    temperature: float | None = None
    temperature_unit: str = "F"
    notes: str | None = None
    internal_notes: str | None = None
    answers: dict | None = None
    photos: list[PhotoBase64Item] = []


def _validate_dynamic_answers(
    db: Session, patient: Patient, answers: dict, temperature_unit: str
) -> tuple[dict, str, list[dict]]:
    _, fields = get_combined_fields_for_patient(db, patient)
    temp_unit = (temperature_unit or "F").strip().upper().lstrip("°")
    if temp_unit not in ("F", "C"):
        raise HTTPException(status_code=400, detail="Temperature unit must be F or C")

    def _condition_met(f: dict, cur: dict) -> bool:
        cond = f.get("show_if")
        if not cond:
            return True
        target_val = cur.get(cond.get("key"), answers.get(cond.get("key")))
        op = cond.get("op", "eq")
        if op == "eq":
            return str(target_val).strip().lower() == str(cond.get("value")).strip().lower()
        return True

    cleaned: dict = {}
    for f in fields:
        key = f["key"]
        label = f["label"]
        ftype = f["type"]
        if not _condition_met(f, cleaned):
            continue
        val = answers.get(key)
        is_empty = val is None or (isinstance(val, list) and len(val) == 0) or (not isinstance(val, list) and str(val).strip() == "")
        if is_empty:
            continue

        if ftype in ("number", "scale"):
            try:
                num = float(val)
            except (TypeError, ValueError):
                raise HTTPException(status_code=400, detail=f"{label} must be a number")
            cleaned[key] = int(num) if ftype == "scale" or key in ("bp_systolic", "bp_diastolic", "pulse", "spo2") else num
        elif ftype in ("yes_no", "yes_no_unknown"):
            sval = str(val).strip().lower()
            if sval == "not_checked":
                sval = "unknown"
            if sval not in ("yes", "no", "unknown"):
                raise HTTPException(status_code=400, detail=f"{label} must be yes, no, or unknown")
            cleaned[key] = sval
        elif ftype == "checklist":
            if isinstance(val, bool):
                cleaned[key] = "yes" if val else "no"
            else:
                sval = str(val).strip().lower()
                if sval not in ("yes", "no", "true", "false", "unknown"):
                    raise HTTPException(status_code=400, detail=f"{label} must be yes/no or true/false")
                cleaned[key] = "yes" if sval in ("yes", "true") else ("unknown" if sval == "unknown" else "no")
        elif ftype in ("choice", "single_select"):
            sval = str(val).strip()
            choices = f.get("choices") or []
            matched = next((c for c in choices if str(c).strip().lower() == sval.lower()), None)
            if choices and matched is None:
                raise HTTPException(status_code=400, detail=f"{label} must be one of: {', '.join(choices)}")
            cleaned[key] = matched if matched is not None else sval
        elif ftype == "multi_select":
            vals = val if isinstance(val, list) else [x.strip() for x in str(val).split(",") if x.strip()]
            choices = set(f.get("choices") or [])
            for item in vals:
                if choices and str(item) not in choices:
                    raise HTTPException(status_code=400, detail=f"{label} has invalid choice: {item}")
            cleaned[key] = [str(x) for x in vals]
        else:
            cleaned[key] = str(val).strip()

    if "bp_systolic" in cleaned and "bp_diastolic" in cleaned:
        if cleaned["bp_diastolic"] >= cleaned["bp_systolic"]:
            raise HTTPException(status_code=400, detail="BP diastolic must be lower than BP systolic")
    return cleaned, temp_unit, fields


def _validate_and_save_dynamic_report(
    db: Session,
    visit_id: int,
    user: User,
    request: Request,
    answers: dict,
    temperature_unit: str,
    notes: str,
    photo_payloads: list[tuple[str, bytes]],
    internal_notes: str = "",
    notes_meta: dict | None = None,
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

    cleaned, temp_unit, fields = _validate_dynamic_answers(db, patient, answers, temperature_unit)
    standard_keys = {"bp_systolic", "bp_diastolic", "pulse", "temperature", "spo2", "weight", "blood_sugar"}
    note_lines = []
    for f in fields:
        k = f["key"]
        if k not in standard_keys and k in cleaned and f.get("visibility", "shared") != "internal":
            note_lines.append(f"ANS|{k}|{f['label']}: {cleaned[k]}")
    if notes.strip():
        note_lines.append(f"NOTE: {notes.strip()}")

    return _persist_visit_report_submission(
        db=db,
        visit=visit,
        patient=patient,
        user=user,
        request=request,
        cleaned=cleaned,
        temp_unit=temp_unit,
        notes=notes,
        internal_notes=internal_notes,
        photo_payloads=photo_payloads,
        note_lines=note_lines,
        notes_meta=None,
    )


@app.post("/visits/{visit_id}/report-json", status_code=status.HTTP_201_CREATED)
def submit_visit_report_json(
    visit_id: int,
    body: SubmitReportJsonRequest,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only JSON report submission (supports base64 photos and dynamic template answers)."""
    _require_nursing_staff(db, user)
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
        notes_meta = {
            "notes_lang": body.notes_lang or "en",
            "notes_translated_text": body.notes_translated_text,
            "notes_translated_lang": body.notes_translated_lang,
            "skipped_reasons": body.skipped_reasons or {},
        }
        return _validate_and_save_dynamic_report(
            db=db,
            visit_id=visit_id,
            user=user,
            request=request,
            answers=body.answers,
            temperature_unit=body.temperature_unit,
            notes=body.notes,
            photo_payloads=photo_payloads,
            internal_notes=body.internal_notes,
            notes_meta=notes_meta,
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
        internal_notes=body.internal_notes,
    )


def _edit_existing_visit_report(
    db: Session,
    visit_id: int,
    body: EditReportRequest,
    user: User,
    request: Request,
    is_admin: bool,
) -> dict:
    reason = (body.edit_reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="edit_reason is required when editing a report")

    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if not is_admin and visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned nurse can edit this visit report")
    if visit.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Only COMPLETED visit reports can be edited")

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).with_for_update().first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")

    now = datetime.now(timezone.utc)
    if not is_admin:
        created_at = report.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        deadline = created_at + timedelta(hours=settings.report_edit_window_hours)
        if now > deadline:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "code": "EDIT_WINDOW_CLOSED",
                    "message": f"Report edit window ({settings.report_edit_window_hours}h) has closed. Contact admin to edit.",
                },
            )

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    prev_snapshot = {}
    try:
        prev_snapshot = json.loads(report.report_json or "{}")
    except json.JSONDecodeError:
        prev_snapshot = {}
    prev_cleaned = dict(prev_snapshot.get("cleaned") or {})

    if body.answers is not None:
        merged_answers = {**prev_cleaned, **body.answers}
        cleaned, temp_unit, fields = _validate_dynamic_answers(
            db, patient, merged_answers, body.temperature_unit or prev_snapshot.get("temperature_unit", "F")
        )
    else:
        bp_sys = body.bp_systolic if body.bp_systolic is not None else prev_cleaned.get("bp_systolic")
        bp_dia = body.bp_diastolic if body.bp_diastolic is not None else prev_cleaned.get("bp_diastolic")
        pulse = body.pulse if body.pulse is not None else prev_cleaned.get("pulse")
        weight = body.weight if body.weight is not None else prev_cleaned.get("weight")
        blood_sugar = body.blood_sugar if body.blood_sugar is not None else prev_cleaned.get("blood_sugar")
        spo2 = body.spo2 if body.spo2 is not None else prev_cleaned.get("spo2")
        temperature = body.temperature if body.temperature is not None else prev_cleaned.get("temperature")
        temp_unit = body.temperature_unit or prev_snapshot.get("temperature_unit", "F")
        if None in (bp_sys, bp_dia, pulse, weight, blood_sugar, spo2, temperature):
            raise HTTPException(status_code=400, detail="All vital signs are required")
        temp_unit = _validate_vitals(bp_sys, bp_dia, pulse, weight, blood_sugar, spo2, temperature, temp_unit)
        cleaned = {
            "bp_systolic": bp_sys,
            "bp_diastolic": bp_dia,
            "pulse": pulse,
            "weight": weight,
            "blood_sugar": blood_sugar,
            "spo2": spo2,
            "temperature": temperature,
        }
        _, fields = get_combined_fields_for_patient(db, patient)

    notes = body.notes if body.notes is not None else prev_snapshot.get("notes", "")
    internal_notes = (
        body.internal_notes if body.internal_notes is not None else prev_snapshot.get("internal_notes", "")
    )
    new_snapshot = build_snapshot_payload(db, visit, patient, cleaned, temp_unit, notes, internal_notes)

    photo_payloads: list[tuple[str, bytes]] = []
    for p in body.photos:
        mime = (p.content_type or "").lower()
        if mime not in ALLOWED_PHOTO_MIME:
            raise HTTPException(status_code=400, detail="Photos must be JPG, PNG, or WEBP")
        raw = base64.b64decode(p.data_base64)
        if len(raw) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=413, detail="Each photo must be 5 MB or less")
        if raw:
            photo_payloads.append((Path(p.file_name or "photo.jpg").name, raw))

    new_version = (report.version or 1) + 1
    pdf_bytes = generate_snapshot_pdf_bytes(visit, patient, user.full_name, new_snapshot)

    standard_keys = {"bp_systolic", "bp_diastolic", "pulse", "temperature", "spo2", "weight", "blood_sugar"}
    note_lines = []
    for f in fields:
        k = f["key"]
        if k not in standard_keys and k in cleaned and f.get("visibility", "shared") != "internal":
            note_lines.append(f"ANS|{k}|{f['label']}: {cleaned[k]}")
    if notes.strip():
        note_lines.append(f"NOTE: {notes.strip()}")

    sync_status = "SYNCED"
    last_sync_error = ""
    new_photo_ids = json.loads(report.care_photo_ids or "[]")
    new_note_id = report.care_note_id
    new_pdf_id = report.care_pdf_id
    try:
        # CARE EMR does not support amending existing observations in-place; upload updated PDF/note/photos only.
        enc_id, _, added_photo_ids, uploaded_note_id, uploaded_pdf_id = push_report_to_care_with_retry(
            patient=patient,
            visit=visit,
            cleaned=cleaned,
            temp_unit=temp_unit,
            photo_payloads=photo_payloads,
            note_lines=note_lines,
            pdf_bytes=pdf_bytes,
            version=new_version,
            create_observations=False,
        )
        visit.care_encounter_id = enc_id
        if added_photo_ids:
            new_photo_ids = (new_photo_ids + added_photo_ids)[:3]
        if uploaded_note_id:
            new_note_id = uploaded_note_id
        if uploaded_pdf_id:
            new_pdf_id = uploaded_pdf_id
    except httpx.HTTPError as exc:
        sync_status = "PENDING"
        last_sync_error = str(exc)[:500]

    # Mark older versions superseded
    db.query(VisitReportVersion).filter(
        VisitReportVersion.visit_report_id == report.id,
        VisitReportVersion.superseded_at.is_(None),
    ).update({"superseded_at": now})

    report.version = new_version
    report.edited_at = now
    report.edited_by = user.id
    report.edit_reason = reason
    report.care_photo_ids = json.dumps(new_photo_ids)
    report.care_note_id = new_note_id
    report.care_pdf_id = new_pdf_id
    report.sync_status = sync_status
    report.sync_attempts = (report.sync_attempts or 0) + 1
    report.last_sync_error = last_sync_error
    report.report_json = json.dumps(new_snapshot)

    ver = VisitReportVersion(
        visit_report_id=report.id,
        visit_id=visit.id,
        version=new_version,
        snapshot_json=json.dumps(new_snapshot),
        care_encounter_id=report.care_encounter_id,
        care_observation_ids=report.care_observation_ids,
        care_photo_ids=report.care_photo_ids,
        care_note_id=new_note_id,
        care_pdf_id=new_pdf_id,
        submitted_by=user.id,
        edit_reason=reason,
    )
    db.add(ver)
    notify_report_distribution(db, patient, visit, is_edit=True)
    db.commit()
    db.refresh(report)

    changed_fields = sorted(
        k for k in set(cleaned.keys()) | set(prev_cleaned.keys()) if cleaned.get(k) != prev_cleaned.get(k)
    )
    if body.notes is not None and body.notes != prev_snapshot.get("notes"):
        changed_fields.append("notes")
    if body.internal_notes is not None and body.internal_notes != prev_snapshot.get("internal_notes"):
        changed_fields.append("internal_notes")

    log_audit(
        db,
        action="visit_report_edited",
        user_id=user.id,
        resource=f"visit:{visit.id}:report:{report.id}",
        details=f"version={new_version}, fields={','.join(changed_fields)}, sync_status={sync_status}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": report.id,
        "visit_id": visit.id,
        "status": visit.status,
        "version": report.version,
        "edited_at": report.edited_at.isoformat() if report.edited_at else None,
        "edit_reason": report.edit_reason,
        "sync_status": report.sync_status,
    }


@app.put("/nurse/visits/{visit_id}/report")
def nurse_edit_visit_report(
    visit_id: int,
    body: EditReportRequest,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only: edit a submitted report within REPORT_EDIT_WINDOW_HOURS (requires edit_reason)."""
    _require_nursing_staff(db, user)
    return _edit_existing_visit_report(db, visit_id, body, user, request, is_admin=False)


@app.put("/admin/visits/{visit_id}/report")
def admin_edit_visit_report(
    visit_id: int,
    body: EditReportRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: edit a submitted report at any time (requires edit_reason)."""
    return _edit_existing_visit_report(db, visit_id, body, admin, request, is_admin=True)


@app.get("/admin/reports/pending-sync")
def admin_list_pending_sync_reports(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list visit reports with PENDING or FAILED CARE sync status."""
    rows = (
        db.query(VisitReport)
        .filter(VisitReport.sync_status != "SYNCED")
        .order_by(VisitReport.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "visit_id": r.visit_id,
            "version": r.version,
            "sync_status": r.sync_status,
            "sync_attempts": r.sync_attempts,
            "last_sync_error": r.last_sync_error,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.post("/admin/reports/{visit_id}/retry-sync")
def admin_retry_report_sync(
    visit_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: retry pushing a PENDING visit report to CARE EMR."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    report = db.query(VisitReport).filter(VisitReport.visit_id == visit_id).first()
    if not visit or not report:
        raise HTTPException(status_code=404, detail="Visit report not found")
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    snap = json.loads(report.report_json or "{}")
    cleaned = snap.get("cleaned") or {}
    temp_unit = snap.get("temperature_unit", "F")
    notes = snap.get("notes", "")
    note_lines = [notes] if notes else []
    pdf_bytes = generate_snapshot_pdf_bytes(visit, patient, admin.full_name, snap)

    try:
        enc_id, obs_ids, _, note_id, pdf_id = push_report_to_care_with_retry(
            patient=patient,
            visit=visit,
            cleaned=cleaned,
            temp_unit=temp_unit,
            photo_payloads=[],
            note_lines=note_lines,
            pdf_bytes=pdf_bytes,
            version=report.version,
            create_observations=(len(json.loads(report.care_observation_ids or "[]")) == 0),
        )
        visit.care_encounter_id = enc_id
        report.care_encounter_id = enc_id
        if obs_ids:
            report.care_observation_ids = json.dumps(obs_ids)
        if note_id:
            report.care_note_id = note_id
        if pdf_id:
            report.care_pdf_id = pdf_id
        report.sync_status = "SYNCED"
        report.last_sync_error = ""
        report.sync_attempts = (report.sync_attempts or 0) + 1
        db.commit()
    except httpx.HTTPError as exc:
        report.sync_attempts = (report.sync_attempts or 0) + 1
        report.last_sync_error = str(exc)[:500]
        db.commit()
        raise HTTPException(status_code=502, detail=f"CARE retry failed: {exc}")

    return {"visit_id": visit.id, "sync_status": report.sync_status, "version": report.version}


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
    _require_nursing_staff(db, user)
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
        if patient.assigned_nurse_id == user.id:
            return patient
        if not _nurse_has_active_patient_access(db, user.id, patient.id):
            raise HTTPException(status_code=403, detail="Access denied")
        if visit.nurse_id == user.id:
            return patient
        # Cover nurse may read earlier completed reports before her covered visit
        cover_visits = (
            db.query(Visit)
            .filter(Visit.patient_id == patient.id, Visit.nurse_id == user.id)
            .all()
        )
        max_cover_date = max((cv.visit_date for cv in cover_visits), default="")
        if visit.status == "COMPLETED" and max_cover_date and visit.visit_date < max_cover_date:
            return patient
        raise HTTPException(status_code=403, detail="Access denied")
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
        if not consent.can_view_reports:
            raise HTTPException(status_code=403, detail="Family member does not have permission to view reports")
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
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    patient = _check_report_access(db, visit, user)

    if visit.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Report is only available for COMPLETED visits")
    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")
    if user.role.name in ("patient", "family") and report.patient_hidden_at is not None:
        raise HTTPException(status_code=404, detail="Visit report not found")

    # Prefer VivoQuest snapshot when report was edited or CARE sync is PENDING, else read CARE
    payload: dict | None = None
    snap = {}
    try:
        snap = json.loads(report.report_json or "{}")
    except json.JSONDecodeError:
        snap = {}

    if report.sync_status != "SYNCED" or (report.version or 1) > 1 or not report.care_encounter_id:
        if snap:
            nurse = db.query(User).filter(User.id == visit.nurse_id).first() if visit.nurse_id else None
            photo_ids = json.loads(report.care_photo_ids or "[]")
            payload = {
                "visit_id": visit.id,
                "patient_id": patient.id,
                "visit_date": visit.visit_date,
                "visit_time": visit.visit_time,
                "nurse_name": nurse.full_name if nurse else "",
                "vitals": snap.get("vitals", []),
                "answers": snap.get("answers", []),
                "notes": snap.get("notes", ""),
                "internal_notes": snap.get("internal_notes", ""),
                "photo_urls": [f"/visits/{visit.id}/report/photos/{pid}" for pid in photo_ids],
            }

    if payload is None:
        try:
            payload = _build_report_from_care(db, visit, patient, report)
            if snap:
                payload["internal_notes"] = snap.get("internal_notes", "")
                vis_by_key = {a.get("key"): a.get("visibility", "shared") for a in (snap.get("answers") or [])}
                for a in payload.get("answers") or []:
                    if a.get("key") in vis_by_key:
                        a["visibility"] = vis_by_key[a["key"]]
        except httpx.HTTPError:
            if snap:
                nurse = db.query(User).filter(User.id == visit.nurse_id).first() if visit.nurse_id else None
                payload = {
                    "visit_id": visit.id,
                    "patient_id": patient.id,
                    "visit_date": visit.visit_date,
                    "visit_time": visit.visit_time,
                    "nurse_name": nurse.full_name if nurse else "",
                    "vitals": snap.get("vitals", []),
                    "answers": snap.get("answers", []),
                    "notes": snap.get("notes", ""),
                    "internal_notes": snap.get("internal_notes", ""),
                    "photo_urls": [],
                }
            else:
                raise HTTPException(
                    status_code=502,
                    detail="The medical report could not be retrieved from the clinical record system right now. Please try again shortly.",
                )

    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_pat = {}

    prev_payload = _get_previous_report_for_visit(db, visit, patient)
    comparisons = build_vital_comparisons(db, payload, prev_payload, patient=patient)
    from app.metrics_service import build_visit_metrics
    metrics = build_visit_metrics(db, patient, payload, prev_payload)
    submitter = db.query(User).filter(User.id == report.submitted_by).first() if report.submitted_by else None
    if submitter:
        payload["nurse_name"] = submitter.full_name
        payload["submitted_by"] = submitter.id
        if patient.assigned_nurse_id and submitter.id != patient.assigned_nurse_id:
            payload["covered_by"] = submitter.full_name
            payload["covered_by_note"] = f"covered by {submitter.full_name}"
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
    extra_tests = [
        _serialize_extra_test(et)
        for et in db.query(ExtraTest).filter(ExtraTest.visit_id == visit.id).order_by(ExtraTest.id.asc()).all()
    ]

    v_num, v_tot = ensure_visit_report_numbering(db, visit, report)

    return filter_report_for_role(
        {
            **payload,
            "visit_number": v_num,
            "visits_in_plan": v_tot,
            "version": report.version,
            "edited_at": report.edited_at.isoformat() if report.edited_at else None,
            "edit_reason": report.edit_reason,
            "sync_status": report.sync_status,
            "patient_name": care_pat.get("name") or f"Patient #{patient.id}",
            "patient_age": age,
            "patient_sex": care_pat.get("gender", ""),
            "treating_doctor": treating_doctor,
            "doctor_review_status": review_status,
            "extra_tests": extra_tests,
            "follow_up_date": fu_date,
            "comparisons": comparisons,
            "metrics": metrics,
        },
        user.role.name,
    )


@app.get("/visits/{visit_id}/report/photos/{care_file_id}")
def get_visit_report_photo(
    visit_id: int,
    care_file_id: str,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    """Proxy a visit report photo through our backend (never expose CARE URLs)."""
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    _check_report_access(db, visit, user)

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report or care_file_id not in json.loads(report.care_photo_ids or "[]"):
        raise HTTPException(status_code=404, detail="Photo not found")
    if user.role.name in ("patient", "family") and report.patient_hidden_at is not None:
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
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    patient = _check_report_access(db, visit, user)
    if visit.status != "COMPLETED":
        raise HTTPException(status_code=400, detail="Report is only available for completed visits")

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")
    if user.role.name in ("patient", "family") and report.patient_hidden_at is not None:
        raise HTTPException(status_code=404, detail="Visit report not found")

    snap = {}
    try:
        snap = json.loads(report.report_json or "{}")
    except json.JSONDecodeError:
        snap = {}
    try:
        payload = _build_report_from_care(db, visit, patient, report)
    except httpx.HTTPError:
        if not snap:
            raise HTTPException(
                status_code=502,
                detail="The medical report PDF could not be generated because clinical records are temporarily unavailable. Please try again.",
            )
        nurse = db.query(User).filter(User.id == visit.nurse_id).first() if visit.nurse_id else None
        photo_ids = json.loads(report.care_photo_ids or "[]")
        payload = {
            "visit_id": visit.id,
            "patient_id": patient.id,
            "visit_date": visit.visit_date,
            "visit_time": visit.visit_time,
            "nurse_name": nurse.full_name if nurse else "",
            "vitals": snap.get("vitals", []),
            "answers": snap.get("answers", []),
            "notes": snap.get("notes", ""),
            "internal_notes": snap.get("internal_notes", ""),
            "photo_urls": [f"/visits/{visit.id}/report/photos/{pid}" for pid in photo_ids],
        }

    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_pat = {}

    prev_payload = _get_previous_report_for_visit(db, visit, patient)
    comparisons = build_vital_comparisons(db, payload, prev_payload, patient=patient)
    from app.metrics_service import build_visit_metrics
    metrics = build_visit_metrics(db, patient, payload, prev_payload)
    submitter = db.query(User).filter(User.id == report.submitted_by).first() if report.submitted_by else None
    if submitter:
        payload["nurse_name"] = submitter.full_name
        payload["submitted_by"] = submitter.id
        if patient.assigned_nurse_id and submitter.id != patient.assigned_nurse_id:
            payload["covered_by"] = submitter.full_name
            payload["covered_by_note"] = f"covered by {submitter.full_name}"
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

    extra_tests = [
        _serialize_extra_test(et)
        for et in db.query(ExtraTest).filter(ExtraTest.visit_id == visit.id).order_by(ExtraTest.id.asc()).all()
    ]
    v_num, v_tot = ensure_visit_report_numbering(db, visit, report)
    pdf_bytes = build_visit_report_pdf(
        visit_id=visit.id,
        visit_number=v_num,
        visit_total=v_tot,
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
        extra_tests=extra_tests,
        metrics=metrics,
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
    can_view_visits: bool = True
    can_view_care_plan: bool | None = None
    can_view_medication_records: bool | None = None
    can_view_reports: bool = True
    can_view_checkins: bool = False
    can_view_charges: bool = False


class UpdateFamilyPermissionsRequest(BaseModel):
    can_view_plan: bool | None = None
    can_tick_reminders: bool | None = None
    can_view_visits: bool | None = None
    can_view_care_plan: bool | None = None
    can_view_medication_records: bool | None = None
    can_view_reports: bool | None = None
    can_view_checkins: bool | None = None
    can_view_charges: bool | None = None
    relation: str | None = None
    is_emergency_contact: bool | None = None
    emergency_contact_consent: bool | None = None


ALLOWED_FAMILY_RELATIONS = ("Son", "Daughter", "Spouse", "Parent", "Sibling", "Other")


def _normalize_family_relation(raw: str | None) -> str:
    val = (raw or "Other").strip()
    for rel in ALLOWED_FAMILY_RELATIONS:
        if rel.lower() == val.lower():
            return rel
    raise HTTPException(
        status_code=422,
        detail=f"Relation must be one of: {', '.join(ALLOWED_FAMILY_RELATIONS)}",
    )


def _require_patient_or_admin(db: Session, patient_id: int, user: User) -> Patient:
    patient = db.query(Patient).filter(Patient.id == patient_id).with_for_update().first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _require_patient_unlocked(db, user, patient)
    if user.role.name == "nurse" and not _nurse_has_active_patient_access(db, user.id, patient.id):
        raise HTTPException(status_code=403, detail="Access denied")
    return patient


def _resolve_active_visit_nurse(db: Session, patient: Patient) -> User | None:
    """Resolve the nurse for the patient's next upcoming non-terminal visit, falling back to primary assigned_nurse_id."""
    today_ist = datetime.now(IST).date().isoformat()
    next_visit = (
        db.query(Visit)
        .filter(
            Visit.patient_id == patient.id,
            Visit.status.notin_(("COMPLETED", "CANCELLED")),
            Visit.visit_date >= today_ist,
            Visit.nurse_id.is_not(None),
        )
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .first()
    )
    target_nid = next_visit.nurse_id if next_visit and next_visit.nurse_id else patient.assigned_nurse_id
    return db.query(User).filter(User.id == target_nid).first() if target_nid else None


@app.get("/patient/me")
def get_my_patient_record(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Return the patient record and assigned care team linked to the logged-in patient user."""
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="No patient record linked to this login")
    nurse = _resolve_active_visit_nurse(db, patient)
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
        "assigned_nurse_id": nurse.id if nurse else patient.assigned_nurse_id,
        "assigned_nurse_name": nurse.full_name if nurse else "",
        "treating_doctor_name": doctor_name,
        "preferred_language": user.preferred_language or "en",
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
        if not consent.can_view_reports:
            raise HTTPException(status_code=403, detail="Family member does not have permission to view reports")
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
    thresholds = ensure_default_thresholds(db)
    completed_reports: list[dict] = []
    report_times: list[datetime | None] = []
    for v in visits:
        rep = db.query(VisitReport).filter(VisitReport.visit_id == v.id).first()
        if not rep:
            continue
        snap = {}
        try:
            snap = json.loads(rep.report_json or "{}")
        except json.JSONDecodeError:
            snap = {}

        rep_dict: dict | None = None
        if (rep.sync_status != "SYNCED" or (rep.version or 1) > 1 or not rep.care_encounter_id) and (
            snap.get("vitals") or snap.get("cleaned") or snap.get("answers")
        ):
            rep_dict = {
                "visit_id": v.id,
                "patient_id": patient.id,
                "visit_date": v.visit_date,
                "visit_time": v.visit_time,
                "vitals": snap.get("vitals", []),
                "answers": snap.get("answers", []),
                "notes": snap.get("notes", ""),
            }
        else:
            try:
                rep_dict = _build_report_from_care(db, v, patient, rep)
            except httpx.HTTPError:
                if snap.get("vitals") or snap.get("cleaned") or snap.get("answers"):
                    rep_dict = {
                        "visit_id": v.id,
                        "patient_id": patient.id,
                        "visit_date": v.visit_date,
                        "visit_time": v.visit_time,
                        "vitals": snap.get("vitals", []),
                        "answers": snap.get("answers", []),
                        "notes": snap.get("notes", ""),
                    }
        if not rep_dict:
            continue
        if not rep_dict.get("vitals") and isinstance(snap.get("cleaned"), dict):
            cleaned = snap["cleaned"]
            fallback_vitals = []
            if cleaned.get("bp_systolic") is not None and cleaned.get("bp_diastolic") is not None:
                fallback_vitals.append({"key": "bp", "name": "Blood pressure", "value": f"{cleaned['bp_systolic']}/{cleaned['bp_diastolic']}", "unit": "mmHg"})
            if cleaned.get("pulse") is not None:
                fallback_vitals.append({"key": "pulse", "name": "Pulse", "value": str(cleaned["pulse"]), "unit": "bpm"})
            if cleaned.get("spo2") is not None:
                fallback_vitals.append({"key": "spo2", "name": "Oxygen level (SpO2)", "value": str(cleaned["spo2"]), "unit": "%"})
            if cleaned.get("temperature") is not None:
                t_unit = "°C" if str(snap.get("temperature_unit", "F")).upper() == "C" else "°F"
                fallback_vitals.append({"key": "temperature", "name": "Body temperature", "value": str(cleaned["temperature"]), "unit": t_unit})
            if cleaned.get("blood_sugar") is not None:
                fallback_vitals.append({"key": "blood_sugar", "name": "Blood sugar", "value": str(cleaned["blood_sugar"]), "unit": "mg/dL"})
            if cleaned.get("weight") is not None:
                fallback_vitals.append({"key": "weight", "name": "Weight", "value": str(cleaned["weight"]), "unit": "kg"})
            rep_dict["vitals"] = fallback_vitals
        ts = rep.created_at or v.completed_at or v.scheduled_start_utc
        if ts:
            rep_dict["recorded_at"] = ts.isoformat()
        completed_reports.append(rep_dict)
        report_times.append(ts)

    points = [_extract_trend_point(r, measured_at=ts) for r, ts in zip(completed_reports, report_times)]
    temp_uses_c = any(
        isinstance(p.get("temperature"), str) and ("°c" in p["temperature"].lower() or p["temperature"].lower().endswith(" c"))
        for p in points
    )
    temp_cfg_key = "temperature_c" if temp_uses_c else "temperature_f"
    threshold_to_point_key = [
        ("bp_systolic", "bp_systolic"),
        ("bp_diastolic", "bp_diastolic"),
        ("pulse", "pulse_num"),
        ("blood_sugar", "sugar_num"),
        ("spo2", "spo2_num"),
        (temp_cfg_key, "temp_num"),
    ]
    normal_ranges: dict[str, dict] = {}
    for cfg_key, pt_key in threshold_to_point_key:
        cfg = thresholds.get(cfg_key)
        if cfg is not None:
            normal_ranges[pt_key] = {
                "min": cfg.min_value,
                "max": cfg.max_value,
                "unit": cfg.unit,
            }

    from app.metrics_service import build_trends_metrics
    curr_rep = completed_reports[-1] if completed_reports else None
    prev_rep = completed_reports[-2] if len(completed_reports) >= 2 else None
    comparisons = build_vital_comparisons(db, curr_rep, prev_rep, patient=patient) if curr_rep else []
    trends_metrics = build_trends_metrics(db, patient, completed_reports)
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
        "normal_ranges": normal_ranges,
        "comparisons": comparisons,
        "metrics": trends_metrics,
        "summary_status": summary_status,
        "summary_text": summary_text,
    }


def _find_active_cover_for_nurse_patient(db: Session, nurse_id: int, patient_id: int) -> CoverRequest | None:
    """Return active ACCEPTED CoverRequest for this nurse & patient whose covered visit is still open (not finished/completed/cancelled)."""
    rows = (
        db.query(CoverRequest, Visit)
        .join(Visit, CoverRequest.visit_id == Visit.id)
        .filter(
            CoverRequest.to_nurse == nurse_id,
            CoverRequest.status == "ACCEPTED",
            Visit.patient_id == patient_id,
            Visit.nurse_id == nurse_id,
            Visit.status.notin_(("COMPLETED", "CANCELLED")),
        )
        .order_by(CoverRequest.decided_at.desc())
        .all()
    )
    for cr, v in rows:
        ev = db.query(VisitEvent).filter(VisitEvent.visit_id == v.id).first()
        if ev and ev.finished_at is not None:
            continue
        return cr
    return None


def _resolve_assigned_nurse_for_patient(db: Session, patient: Patient) -> User | None:
    """Return the patient's primary assigned nurse, or the nurse from an active Extra Care request."""
    assigned_nurse = (
        db.query(User).filter(User.id == patient.assigned_nurse_id).first()
        if patient.assigned_nurse_id
        else None
    )
    if not assigned_nurse:
        active_cr = (
            db.query(CareRequest)
            .filter(
                CareRequest.patient_id == patient.id,
                CareRequest.assigned_nurse_id.isnot(None),
                CareRequest.status.in_(("accepted", "in_progress", "completed")),
            )
            .order_by(CareRequest.id.desc())
            .first()
        )
        if active_cr and active_cr.assigned_nurse_id:
            assigned_nurse = db.query(User).filter(User.id == active_cr.assigned_nurse_id).first()
    return assigned_nurse


def _resolve_care_circle_chat_access(
    db: Session,
    user: User,
    patient_id: int | None = None,
) -> tuple[Patient, User | None, User | None, datetime | None, User | None]:
    """Return (patient, pat_user, assigned_nurse, visible_since_utc, active_cover_nurse) for Care Circle chat."""
    role = user.role.name
    if role == "patient":
        patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not patient:
            raise HTTPException(status_code=403, detail="No linked patient record")
        assigned_nurse = _resolve_assigned_nurse_for_patient(db, patient)
        return patient, user, assigned_nurse, None, None

    if role == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Your access was ended by the patient")
        if patient_id is not None and consent.patient_id != patient_id:
            raise HTTPException(status_code=403, detail="Access denied")
        patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient not found")
        pat_user = db.query(User).filter(User.id == patient.patient_user_id).first() if patient.patient_user_id else None
        assigned_nurse = _resolve_assigned_nurse_for_patient(db, patient)
        since = getattr(consent, "chat_joined_at", None) or consent.created_at
        return patient, pat_user, assigned_nurse, since, None

    if role == "nurse":
        if not patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required for nurse messages")
        patient = db.query(Patient).filter(Patient.id == patient_id).first()
        if not patient:
            raise HTTPException(status_code=403, detail="Access denied")
        pat_user = db.query(User).filter(User.id == patient.patient_user_id).first() if patient.patient_user_id else None
        if patient.assigned_nurse_id == user.id:
            since = getattr(patient, "assigned_nurse_at", None)
            return patient, pat_user, user, since, None
        cover_req = _find_active_cover_for_nurse_patient(db, user.id, patient.id)
        if cover_req:
            assigned_nurse = db.query(User).filter(User.id == patient.assigned_nurse_id).first() if patient.assigned_nurse_id else None
            since = cover_req.decided_at or cover_req.created_at
            return patient, pat_user, assigned_nurse, since, user
        active_cr = (
            db.query(CareRequest)
            .filter(
                CareRequest.patient_id == patient.id,
                CareRequest.assigned_nurse_id == user.id,
                CareRequest.status.in_(("accepted", "in_progress", "completed")),
            )
            .order_by(CareRequest.id.desc())
            .first()
        )
        if active_cr:
            since = active_cr.accepted_at or active_cr.assigned_nurse_at or active_cr.created_at
            return patient, pat_user, user, since, None
        active_visit = (
            db.query(Visit)
            .filter(
                Visit.patient_id == patient.id,
                Visit.nurse_id == user.id,
                Visit.status != "CANCELLED",
            )
            .order_by(Visit.id.desc())
            .first()
        )
        if active_visit:
            return patient, pat_user, user, None, None
        raise HTTPException(status_code=403, detail="Access denied")

    raise HTTPException(status_code=403, detail="Only Care Circle members can access messages")


def _build_nurse_public_profile(db: Session, nurse_user: User) -> dict:
    """Public, non-sensitive Care Circle profile fields for a nurse (no phone/email/home_address)."""
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_user.id).first()
    if not prof:
        return {}
    return {
        "city": (prof.city or "").strip(),
        "gender": (prof.gender or "").strip().capitalize(),
        "skills": list(prof.skills or []),
        "languages": list(prof.languages or []),
        "service_zones": list(prof.service_zones or []),
        "staff_type": (prof.staff_type or "nursing").strip(),
        "verified": (prof.id_verification_status or "").upper() == "VERIFIED",
    }


def _build_care_circle_members(
    db: Session,
    patient: Patient,
    pat_user: User | None,
    assigned_nurse: User | None,
    active_cover_nurse: User | None = None,
) -> list[dict]:
    """Return Care Circle members with non-private profile details (never email or phone)."""
    members: list[dict] = []
    if pat_user:
        pat_age: int | None = None
        pat_gender = ""
        pat_condition = ""
        try:
            care_pat = care_client.get_patient(patient.care_patient_id)
            raw_g = str(care_pat.get("gender") or "").strip()
            if raw_g:
                pat_gender = raw_g.capitalize()
            yob = care_pat.get("year_of_birth")
            if yob is not None and str(yob).strip().isdigit():
                calc = datetime.now(CLINIC_TZ).year - int(str(yob).strip())
                if 0 < calc < 130:
                    pat_age = calc
        except httpx.HTTPError:
            pass
        try:
            t_ids = json.loads(patient.template_ids_json or "[]")
            if isinstance(t_ids, list) and t_ids:
                tmpl = db.query(CareTemplate).filter(CareTemplate.id == int(t_ids[0])).first()
                if tmpl and tmpl.name:
                    pat_condition = tmpl.name.strip()
        except (ValueError, TypeError, json.JSONDecodeError):
            pass
        members.append({
            "id": pat_user.id,
            "full_name": pat_user.full_name,
            "role": "patient",
            "profile": {
                "age": pat_age,
                "gender": pat_gender,
                "city": (patient.city or "").strip(),
                "condition": pat_condition,
                "service_zone": (patient.service_zone or "").strip(),
            },
        })
    if assigned_nurse:
        members.append({
            "id": assigned_nurse.id,
            "full_name": assigned_nurse.full_name,
            "role": "nurse",
            "profile": _build_nurse_public_profile(db, assigned_nurse),
        })
    if active_cover_nurse and (not assigned_nurse or active_cover_nurse.id != assigned_nurse.id):
        members.append({
            "id": active_cover_nurse.id,
            "full_name": f"{active_cover_nurse.full_name} (Cover)",
            "role": "nurse",
            "profile": _build_nurse_public_profile(db, active_cover_nurse),
        })
    fam_rows = (
        db.query(FamilyConsent, User)
        .join(User, FamilyConsent.family_user_id == User.id)
        .filter(
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.invite_status == "ACCEPTED",
        )
        .order_by(FamilyConsent.id.asc())
        .all()
    )
    for c, u in fam_rows:
        j_dt = c.chat_joined_at or c.created_at
        members.append({
            "id": u.id,
            "full_name": u.full_name,
            "role": "family",
            "relation": getattr(c, "relation", "Other") or "Other",
            "profile": {
                "relation": getattr(c, "relation", "Other") or "Other",
                "is_emergency_contact": bool(getattr(c, "is_emergency_contact", False)),
                "is_legal_guardian": bool(getattr(c, "is_legal_guardian", False)),
                "joined_at": j_dt.isoformat() if j_dt else None,
            },
        })
    return members


import os as _os

DELETE_FOR_EVERYONE_WINDOW_MINUTES = int(_os.getenv("DELETE_FOR_EVERYONE_WINDOW_MINUTES", "60"))
MESSAGE_EDIT_WINDOW_MINUTES = int(_os.getenv("MESSAGE_EDIT_WINDOW_MINUTES", "15"))


def _serialize_chat_message(m: PatientMessage, current_user_id: int, sender_user: User | None = None) -> dict:
    is_deleted_all = bool(getattr(m, "deleted_for_everyone", False))
    sender_name = sender_user.full_name if sender_user else "Care Member"
    sender_role = sender_user.role.name if sender_user and sender_user.role else "member"
    created_utc = (
        m.created_at.replace(tzinfo=timezone.utc)
        if m.created_at and m.created_at.tzinfo is None
        else m.created_at
    )
    now = datetime.now(timezone.utc)
    can_delete_all = (
        not is_deleted_all
        and m.sender_user_id == current_user_id
        and created_utc is not None
        and (now - created_utc) <= timedelta(minutes=DELETE_FOR_EVERYONE_WINDOW_MINUTES)
    )
    msg_type = getattr(m, "message_type", "TEXT") or "TEXT"
    can_edit = (
        not is_deleted_all
        and msg_type == "TEXT"
        and m.sender_user_id == current_user_id
        and created_utc is not None
        and (now - created_utc) <= timedelta(minutes=MESSAGE_EDIT_WINDOW_MINUTES)
    )
    edited_at_dt = getattr(m, "edited_at", None)
    if is_deleted_all:
        return {
            "id": m.id,
            "patient_id": m.patient_id,
            "sender_user_id": m.sender_user_id,
            "sender_name": sender_name,
            "sender_role": sender_role,
            "recipient_user_id": m.recipient_user_id,
            "is_mine": m.sender_user_id == current_user_id,
            "body": "This message was deleted",
            "message_type": "TEXT",
            "lat": None,
            "lng": None,
            "live_is_active": False,
            "live_expires_at": None,
            "live_ended_at": None,
            "live_duration_label": None,
            "deleted_for_everyone": True,
            "can_delete_for_everyone": False,
            "is_edited": False,
            "edited_at": None,
            "can_edit": False,
            "is_read": m.is_read,
            "read_at": m.read_at.isoformat() if m.read_at else None,
            "created_at": m.created_at.isoformat(),
        }
    return {
        "id": m.id,
        "patient_id": m.patient_id,
        "sender_user_id": m.sender_user_id,
        "sender_name": sender_name,
        "sender_role": sender_role,
        "recipient_user_id": m.recipient_user_id,
        "is_mine": m.sender_user_id == current_user_id,
        "body": m.body,
        "message_type": msg_type,
        "lat": getattr(m, "lat", None),
        "lng": getattr(m, "lng", None),
        "live_is_active": bool(getattr(m, "live_is_active", False)),
        "live_expires_at": m.live_expires_at.isoformat() if getattr(m, "live_expires_at", None) else None,
        "live_ended_at": m.live_ended_at.isoformat() if getattr(m, "live_ended_at", None) else None,
        "live_duration_label": getattr(m, "live_duration_label", None),
        "deleted_for_everyone": False,
        "can_delete_for_everyone": can_delete_all,
        "is_edited": edited_at_dt is not None,
        "edited_at": edited_at_dt.isoformat() if edited_at_dt else None,
        "can_edit": can_edit,
        "is_read": m.is_read,
        "read_at": m.read_at.isoformat() if m.read_at else None,
        "created_at": m.created_at.isoformat(),
    }


def _sync_live_location_shares(db: Session, patient: Patient) -> None:
    """Stop any live location shares that have expired or whose recipient is no longer the assigned nurse."""
    now = datetime.now(timezone.utc)
    active_rows = (
        db.query(PatientMessage)
        .filter(
            PatientMessage.patient_id == patient.id,
            PatientMessage.message_type == "LIVE_LOCATION",
            PatientMessage.live_is_active.is_(True),
        )
        .all()
    )
    changed = False
    for m in active_rows:
        exp = m.live_expires_at
        if exp and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        nurse_changed = patient.assigned_nurse_id != m.recipient_user_id
        if nurse_changed or (exp is not None and now >= exp):
            m.live_is_active = False
            m.live_ended_at = now if nurse_changed else exp
            changed = True
    if changed:
        db.commit()


def _get_or_create_patient_nurse_conversation(
    db: Session,
    patient_id: int,
    nurse_id: int,
    activate: bool = True,
) -> PatientNurseConversation:
    """Return the unique persistent conversation for (patient_id, nurse_id), creating or reactivating if needed."""
    conv = (
        db.query(PatientNurseConversation)
        .filter(
            PatientNurseConversation.patient_id == patient_id,
            PatientNurseConversation.nurse_id == nurse_id,
        )
        .first()
    )
    if conv:
        if activate and conv.status != "ACTIVE":
            conv.status = "ACTIVE"
            db.flush()
            log_audit(
                db,
                action="patient_nurse_conversation_reactivated",
                user_id=nurse_id,
                resource=f"patient_nurse_conversation:{conv.id}",
                details=f"patient_id={patient_id}, nurse_id={nurse_id}",
            )
        return conv

    conv = PatientNurseConversation(
        patient_id=patient_id,
        nurse_id=nurse_id,
        status="ACTIVE" if activate else "ARCHIVED",
    )
    db.add(conv)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        conv = (
            db.query(PatientNurseConversation)
            .filter(
                PatientNurseConversation.patient_id == patient_id,
                PatientNurseConversation.nurse_id == nurse_id,
            )
            .first()
        )
        if not conv:
            raise
        if activate and conv.status != "ACTIVE":
            conv.status = "ACTIVE"
            db.flush()
        return conv
    log_audit(
        db,
        action="patient_nurse_conversation_created",
        user_id=nurse_id,
        resource=f"patient_nurse_conversation:{conv.id}",
        details=f"patient_id={patient_id}, nurse_id={nurse_id}",
    )
    return conv


def _sync_patient_nurse_conversations_for_patient(db: Session, patient: Patient) -> None:
    """Activate conversations for nurses with active assignments/visits and archive inactive ones."""
    today_ist = datetime.now(IST).date().isoformat()
    active_nurse_ids: set[int] = set()
    upcoming_visits = (
        db.query(Visit)
        .filter(
            Visit.patient_id == patient.id,
            Visit.status.notin_(("COMPLETED", "CANCELLED")),
            Visit.nurse_id.is_not(None),
        )
        .all()
    )
    for v in upcoming_visits:
        if v.nurse_id:
            active_nurse_ids.add(v.nurse_id)
    if patient.assigned_nurse_id and not upcoming_visits:
        # No visits scheduled yet; primary assigned nurse is active
        active_nurse_ids.add(patient.assigned_nurse_id)

    for nid in sorted(active_nurse_ids):
        _get_or_create_patient_nurse_conversation(db, patient.id, nid, activate=True)

    existing_convs = (
        db.query(PatientNurseConversation)
        .filter(PatientNurseConversation.patient_id == patient.id)
        .all()
    )
    for c in existing_convs:
        if c.nurse_id not in active_nurse_ids and c.status != "ARCHIVED":
            c.status = "ARCHIVED"


def _backfill_patient_nurse_conversations(db: Session) -> None:
    """Link any legacy PatientMessage rows without conversation_id to their (patient_id, nurse_id) conversation."""
    legacy = db.query(PatientMessage).filter(PatientMessage.conversation_id.is_(None)).all()
    if not legacy:
        return
    pats = {p.id: p for p in db.query(Patient).filter(Patient.id.in_({m.patient_id for m in legacy})).all()}
    for m in legacy:
        p = pats.get(m.patient_id)
        pat_uid = p.patient_user_id if p else None
        nurse_uid = m.recipient_user_id if m.sender_user_id == pat_uid else m.sender_user_id
        if not nurse_uid:
            continue
        conv = _get_or_create_patient_nurse_conversation(db, m.patient_id, nurse_uid, activate=False)
        m.conversation_id = conv.id
        if conv.last_message_at is None or (m.created_at and m.created_at > conv.last_message_at):
            conv.last_message_at = m.created_at
    db.commit()


@app.get("/messages")
def list_patient_nurse_messages(
    patient_id: int | None = None,
    user: User = Depends(require_roles("patient", "nurse", "family")),
    db: Session = Depends(get_db),
):
    """Fetch Care Circle group chat messages for a patient (patient + assigned/cover nurse + active family)."""
    patient, pat_user, assigned_nurse, visible_since, active_cover_nurse = _resolve_care_circle_chat_access(db, user, patient_id)
    _sync_live_location_shares(db, patient)

    conv_id: int | None = None
    conv_status: str | None = None
    if assigned_nurse:
        conv = _get_or_create_patient_nurse_conversation(db, patient.id, assigned_nurse.id, activate=True)
        conv_id = conv.id
        conv_status = conv.status

    now = datetime.now(timezone.utc)
    (
        db.query(PatientMessage)
        .filter(
            PatientMessage.patient_id == patient.id,
            PatientMessage.sender_user_id != user.id,
            PatientMessage.is_read.is_(False),
        )
        .update({"is_read": True, "read_at": now}, synchronize_session=False)
    )

    join_notices: list[str] = []
    if user.role.name == "patient":
        unseen_joins = (
            db.query(FamilyConsent, User)
            .join(User, FamilyConsent.family_user_id == User.id)
            .filter(
                FamilyConsent.patient_id == patient.id,
                FamilyConsent.is_active.is_(True),
                FamilyConsent.invite_status == "ACCEPTED",
                FamilyConsent.join_notice_shown_to_patient.is_(False),
            )
            .all()
        )
        for c, fam_u in unseen_joins:
            join_notices.append(f"{fam_u.full_name} can now see new messages in this chat.")
            c.join_notice_shown_to_patient = True

    db.commit()

    hidden_ids = [
        h[0]
        for h in db.query(PatientMessageHidden.message_id)
        .filter(PatientMessageHidden.user_id == user.id)
        .all()
    ]
    q = db.query(PatientMessage).filter(
        PatientMessage.patient_id == patient.id,
        ~((PatientMessage.sender_user_id == user.id) & PatientMessage.deleted_for_sender.is_(True)),
        ~((PatientMessage.recipient_user_id == user.id) & PatientMessage.deleted_for_recipient.is_(True)),
    )
    if hidden_ids:
        q = q.filter(~PatientMessage.id.in_(hidden_ids))
    if visible_since is not None:
        since_utc = visible_since.replace(tzinfo=timezone.utc) if visible_since.tzinfo is None else visible_since
        q = q.filter(PatientMessage.created_at >= since_utc)

    rows = q.order_by(PatientMessage.id.asc()).limit(150).all()
    sender_ids = {m.sender_user_id for m in rows}
    senders_by_id = (
        {
            u.id: u
            for u in db.query(User).options(joinedload(User.role)).filter(User.id.in_(sender_ids)).all()
        }
        if sender_ids
        else {}
    )
    members = _build_care_circle_members(db, patient, pat_user, assigned_nurse, active_cover_nurse)
    joined_events: list[dict] = []
    accepted_fams = (
        db.query(FamilyConsent, User)
        .join(User, FamilyConsent.family_user_id == User.id)
        .filter(
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.invite_status == "ACCEPTED",
        )
        .order_by(FamilyConsent.id.asc())
        .all()
    )
    for fc, fu in accepted_fams:
        j_dt = fc.chat_joined_at or fc.created_at
        if visible_since is not None and j_dt:
            s_utc = visible_since.replace(tzinfo=timezone.utc) if visible_since.tzinfo is None else visible_since
            j_utc = j_dt.replace(tzinfo=timezone.utc) if j_dt.tzinfo is None else j_dt
            if j_utc < s_utc:
                continue
        first = (fu.full_name or "").strip().split()[0] or fu.full_name
        joined_events.append({
            "id": f"join:{fc.id}",
            "text": f"{first} joined the care circle",
            "created_at": j_dt.isoformat() if j_dt else None,
        })
    return {
        "conversation_id": conv_id,
        "conversation_status": conv_status,
        "patient_id": patient.id,
        "patient_name": pat_user.full_name if pat_user else f"Patient #{patient.id}",
        "assigned_nurse": {"id": assigned_nurse.id, "full_name": assigned_nurse.full_name} if assigned_nurse else None,
        "members": members,
        "joined_events": joined_events,
        "join_notices": join_notices,
        "messages": [_serialize_chat_message(m, user.id, senders_by_id.get(m.sender_user_id)) for m in rows],
    }


class SendMessageRequest(BaseModel):
    body: str
    patient_id: int | None = None
    message_type: Literal["TEXT", "LOCATION", "LIVE_LOCATION"] = "TEXT"
    lat: float | None = None
    lng: float | None = None
    duration_minutes: int | None = None
    duration_label: str | None = None
    live_expires_at: str | None = None


class UpdateLiveLocationRequest(BaseModel):
    lat: float
    lng: float


@app.post("/messages", status_code=status.HTTP_201_CREATED)
def send_patient_nurse_message(
    req_body: SendMessageRequest,
    request: Request,
    user: User = Depends(require_roles("patient", "nurse", "family")),
    db: Session = Depends(get_db),
):
    """Send a message in the patient's Care Circle group chat."""
    text = (req_body.body or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(text) > 2000:
        raise HTTPException(status_code=400, detail="Message is too long (max 2000 characters)")
    if req_body.message_type != "TEXT" and user.role.name != "patient":
        raise HTTPException(status_code=403, detail="Only patients can share location")

    patient, pat_user, assigned_nurse, _since, active_cover_nurse = _resolve_care_circle_chat_access(db, user, req_body.patient_id)
    conv = (
        _get_or_create_patient_nurse_conversation(db, patient.id, assigned_nurse.id, activate=True)
        if assigned_nurse
        else None
    )
    recipient = assigned_nurse if user.role.name == "patient" else pat_user
    now = datetime.now(timezone.utc)
    is_live = req_body.message_type == "LIVE_LOCATION"
    expires_at: datetime | None = None
    if is_live:
        (
            db.query(PatientMessage)
            .filter(
                PatientMessage.patient_id == patient.id,
                PatientMessage.message_type == "LIVE_LOCATION",
                PatientMessage.live_is_active.is_(True),
            )
            .update({"live_is_active": False, "live_ended_at": now}, synchronize_session=False)
        )
        if req_body.live_expires_at:
            try:
                expires_at = datetime.fromisoformat(req_body.live_expires_at.replace("Z", "+00:00"))
                if expires_at.tzinfo is None:
                    expires_at = expires_at.replace(tzinfo=timezone.utc)
            except ValueError:
                expires_at = now + timedelta(minutes=60)
        else:
            mins = max(1, min(int(req_body.duration_minutes or 60), 24 * 60))
            expires_at = now + timedelta(minutes=mins)

    msg = PatientMessage(
        conversation_id=conv.id if conv else None,
        patient_id=patient.id,
        sender_user_id=user.id,
        recipient_user_id=recipient.id if recipient else None,
        body=text,
        message_type=req_body.message_type,
        lat=req_body.lat,
        lng=req_body.lng,
        live_is_active=is_live,
        live_expires_at=expires_at,
        live_duration_label=req_body.duration_label if is_live else None,
    )
    db.add(msg)
    if conv:
        conv.last_message_at = now

    # Notify all other active Care Circle members WITHOUT exposing message content on lock screen
    notify_title = "Care Circle Chat"
    notify_text = f"New message from {user.full_name} in your care chat"
    target_uids: set[int] = set()
    if pat_user and pat_user.id != user.id:
        target_uids.add(pat_user.id)
    if assigned_nurse and assigned_nurse.id != user.id:
        target_uids.add(assigned_nurse.id)
    if active_cover_nurse and active_cover_nurse.id != user.id:
        target_uids.add(active_cover_nurse.id)
    active_fams = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.invite_status == "ACCEPTED",
        )
        .all()
    )
    for fc in active_fams:
        if fc.family_user_id != user.id:
            target_uids.add(fc.family_user_id)

    muted_uids = {
        p.user_id
        for p in db.query(NotificationPreference)
        .filter(
            NotificationPreference.user_id.in_(target_uids),
            NotificationPreference.chat_muted.is_(True),
        )
        .all()
    } if target_uids else set()

    for uid in target_uids:
        if uid in muted_uids:
            continue
        _notify(db, uid, notify_text)
        send_push_to_user(
            db,
            uid,
            notify_title,
            notify_text,
            data={"type": "care_chat_message", "patient_id": patient.id},
        )

    db.commit()
    db.refresh(msg)

    log_audit(
        db,
        action="patient_message_sent",
        user_id=user.id,
        resource=f"patient:{patient.id}:message:{msg.id}",
        details=f"type={req_body.message_type}, recipients={len(target_uids)}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_chat_message(msg, user.id, user)


@app.patch("/messages/{message_id}/live-location")
def update_chat_live_location(
    message_id: int,
    body: UpdateLiveLocationRequest,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: overwrite the latest point on an active LIVE_LOCATION message (no history stored)."""
    patient = _get_patient_for_user(db, user)
    msg = db.query(PatientMessage).filter(PatientMessage.id == message_id).first()
    if not msg or msg.patient_id != patient.id or msg.sender_user_id != user.id:
        raise HTTPException(status_code=404, detail="Live location message not found")
    if msg.message_type != "LIVE_LOCATION":
        raise HTTPException(status_code=400, detail="Message is not a live location share")

    now = datetime.now(timezone.utc)
    exp = msg.live_expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if not msg.live_is_active or (exp is not None and now >= exp) or patient.assigned_nurse_id != msg.recipient_user_id:
        msg.live_is_active = False
        msg.live_ended_at = msg.live_ended_at or now
        db.commit()
        db.refresh(msg)
        return _serialize_chat_message(msg, user.id)

    msg.lat = body.lat
    msg.lng = body.lng
    db.commit()
    db.refresh(msg)
    return _serialize_chat_message(msg, user.id)


@app.post("/messages/{message_id}/stop-live")
def stop_chat_live_location(
    message_id: int,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: stop an active LIVE_LOCATION share immediately."""
    patient = _get_patient_for_user(db, user)
    msg = db.query(PatientMessage).filter(PatientMessage.id == message_id).first()
    if not msg or msg.patient_id != patient.id or msg.sender_user_id != user.id:
        raise HTTPException(status_code=404, detail="Live location message not found")
    if msg.message_type != "LIVE_LOCATION":
        raise HTTPException(status_code=400, detail="Message is not a live location share")

    if msg.live_is_active:
        msg.live_is_active = False
        msg.live_ended_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(msg)
    return _serialize_chat_message(msg, user.id)


class DeleteMessagesRequest(BaseModel):
    message_ids: list[int]
    scope: Literal["for_me", "for_everyone"]


class EditMessageRequest(BaseModel):
    body: str


@app.post("/messages/{message_id}/edit")
def edit_chat_message(
    message_id: int,
    req_body: EditMessageRequest,
    user: User = Depends(require_roles("patient", "nurse", "family")),
    db: Session = Depends(get_db),
):
    """Edit own TEXT message within MESSAGE_EDIT_WINDOW_MINUTES, preserving audit history."""
    new_text = (req_body.body or "").strip()
    if not new_text:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(new_text) > 2000:
        raise HTTPException(status_code=400, detail="Message is too long (max 2000 characters)")

    msg = db.query(PatientMessage).filter(PatientMessage.id == message_id).first()
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")

    patient, pat_user, assigned_nurse, _since, active_cover_nurse = _resolve_care_circle_chat_access(
        db, user, msg.patient_id
    )
    if msg.sender_user_id != user.id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")
    if getattr(msg, "deleted_for_everyone", False):
        raise HTTPException(status_code=400, detail="Deleted messages cannot be edited")
    if (getattr(msg, "message_type", "TEXT") or "TEXT") != "TEXT":
        raise HTTPException(status_code=400, detail="Only text messages can be edited")

    now = datetime.now(timezone.utc)
    created_utc = (
        msg.created_at.replace(tzinfo=timezone.utc)
        if msg.created_at and msg.created_at.tzinfo is None
        else msg.created_at
    )
    if created_utc is None or (now - created_utc) > timedelta(minutes=MESSAGE_EDIT_WINDOW_MINUTES):
        raise HTTPException(
            status_code=400,
            detail=f"Messages can only be edited within {MESSAGE_EDIT_WINDOW_MINUTES} minutes of sending",
        )

    old_body = msg.body
    if old_body != new_text:
        db.add(
            PatientMessageEditHistory(
                message_id=msg.id,
                edited_by_user_id=user.id,
                old_body=old_body,
                new_body=new_text,
                edited_at=now,
            )
        )
        msg.body = new_text
        msg.edited_at = now
        msg.edit_count = int(getattr(msg, "edit_count", 0) or 0) + 1

        # Privacy-safe edit notification: never include old text
        notify_text = f"{user.full_name} edited a message in your care chat"
        target_uids: set[int] = set()
        if pat_user and pat_user.id != user.id:
            target_uids.add(pat_user.id)
        if assigned_nurse and assigned_nurse.id != user.id:
            target_uids.add(assigned_nurse.id)
        if active_cover_nurse and active_cover_nurse.id != user.id:
            target_uids.add(active_cover_nurse.id)
        active_fams = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.patient_id == patient.id,
                FamilyConsent.is_active.is_(True),
                FamilyConsent.invite_status == "ACCEPTED",
            )
            .all()
        )
        for fc in active_fams:
            if fc.family_user_id != user.id:
                target_uids.add(fc.family_user_id)
        muted_uids = {
            p.user_id
            for p in db.query(NotificationPreference)
            .filter(
                NotificationPreference.user_id.in_(target_uids),
                NotificationPreference.chat_muted.is_(True),
            )
            .all()
        } if target_uids else set()
        for uid in target_uids:
            if uid in muted_uids:
                continue
            _notify(db, uid, notify_text)
            send_push_to_user(
                db,
                uid,
                "Care Circle Chat",
                notify_text,
                data={"type": "care_chat_edit", "patient_id": patient.id, "message_id": msg.id},
            )

    db.commit()
    db.refresh(msg)
    log_audit(
        db,
        action="patient_message_edited",
        user_id=user.id,
        resource=f"patient:{patient.id}:message:{msg.id}",
        details=f"edit_count={msg.edit_count}",
    )
    return _serialize_chat_message(msg, user.id, user)


class ClearChatRequest(BaseModel):
    patient_id: int | None = None


@app.post("/messages/delete")
def delete_chat_messages(
    req_body: DeleteMessagesRequest,
    user: User = Depends(require_roles("patient", "nurse", "family")),
    db: Session = Depends(get_db),
):
    """WhatsApp-style message deletion: for_me or for_everyone (sender only, within configured window)."""
    ids = list(dict.fromkeys(req_body.message_ids or []))
    if not ids:
        raise HTTPException(status_code=400, detail="No messages selected")

    msgs = db.query(PatientMessage).filter(PatientMessage.id.in_(ids)).all()
    if len(msgs) != len(ids):
        raise HTTPException(status_code=404, detail="One or more messages not found")

    for m in msgs:
        _patient, _pu, _an, visible_since, _cov = _resolve_care_circle_chat_access(db, user, m.patient_id)
        if visible_since is not None:
            since_utc = visible_since.replace(tzinfo=timezone.utc) if visible_since.tzinfo is None else visible_since
            m_utc = m.created_at.replace(tzinfo=timezone.utc) if m.created_at.tzinfo is None else m.created_at
            if m_utc < since_utc:
                raise HTTPException(status_code=403, detail="Not authorized for this message")

    now = datetime.now(timezone.utc)
    if req_body.scope == "for_me":
        existing_hidden = {
            h[0]
            for h in db.query(PatientMessageHidden.message_id)
            .filter(PatientMessageHidden.user_id == user.id, PatientMessageHidden.message_id.in_(ids))
            .all()
        }
        for m in msgs:
            if m.id not in existing_hidden:
                db.add(PatientMessageHidden(message_id=m.id, user_id=user.id))
            if m.sender_user_id == user.id:
                m.deleted_for_sender = True
            if m.recipient_user_id == user.id:
                m.deleted_for_recipient = True
        db.commit()
        return {"deleted_ids": ids, "scope": "for_me"}

    # scope == "for_everyone": only sender, within DELETE_FOR_EVERYONE_WINDOW_MINUTES
    cutoff = timedelta(minutes=DELETE_FOR_EVERYONE_WINDOW_MINUTES)
    for m in msgs:
        if m.sender_user_id != user.id:
            raise HTTPException(status_code=403, detail="You can only delete your own messages for everyone")
        created_utc = (
            m.created_at.replace(tzinfo=timezone.utc)
            if m.created_at and m.created_at.tzinfo is None
            else m.created_at
        )
        if created_utc is None or (now - created_utc) > cutoff:
            raise HTTPException(
                status_code=400,
                detail=f"Messages can only be deleted for everyone within {DELETE_FOR_EVERYONE_WINDOW_MINUTES} minutes of sending",
            )

    for m in msgs:
        m.deleted_for_everyone = True
        m.deleted_for_everyone_at = now
        m.deleted_by_user_id = user.id
        if m.message_type == "LIVE_LOCATION" and m.live_is_active:
            m.live_is_active = False
            m.live_ended_at = now
    db.commit()
    return {"deleted_ids": ids, "scope": "for_everyone"}


@app.post("/messages/clear")
def clear_chat_messages(
    req_body: ClearChatRequest,
    user: User = Depends(require_roles("patient", "nurse", "family")),
    db: Session = Depends(get_db),
):
    """Clear all existing messages in the Care Circle chat for the requesting user only."""
    patient, _pat_user, _an, visible_since, _cov = _resolve_care_circle_chat_access(db, user, req_body.patient_id)
    q = db.query(PatientMessage.id).filter(PatientMessage.patient_id == patient.id)
    if visible_since is not None:
        since_utc = visible_since.replace(tzinfo=timezone.utc) if visible_since.tzinfo is None else visible_since
        q = q.filter(PatientMessage.created_at >= since_utc)
    msg_ids = [row[0] for row in q.all()]
    if msg_ids:
        already = {
            h[0]
            for h in db.query(PatientMessageHidden.message_id)
            .filter(PatientMessageHidden.user_id == user.id, PatientMessageHidden.message_id.in_(msg_ids))
            .all()
        }
        for mid in msg_ids:
            if mid not in already:
                db.add(PatientMessageHidden(message_id=mid, user_id=user.id))
    db.commit()
    return {"cleared": True, "patient_id": patient.id}


@app.get("/admin/patients/{patient_id}/messages/audit")
def admin_audit_patient_messages(
    patient_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: inspect full message audit trail including messages deleted for everyone."""
    rows = (
        db.query(PatientMessage)
        .filter(PatientMessage.patient_id == patient_id)
        .order_by(PatientMessage.id.asc())
        .all()
    )
    return [
        {
            "id": m.id,
            "patient_id": m.patient_id,
            "sender_user_id": m.sender_user_id,
            "recipient_user_id": m.recipient_user_id,
            "body": m.body,
            "message_type": m.message_type,
            "lat": m.lat,
            "lng": m.lng,
            "deleted_for_sender": m.deleted_for_sender,
            "deleted_for_recipient": m.deleted_for_recipient,
            "deleted_for_everyone": m.deleted_for_everyone,
            "deleted_for_everyone_at": m.deleted_for_everyone_at.isoformat() if m.deleted_for_everyone_at else None,
            "deleted_by_user_id": m.deleted_by_user_id,
            "created_at": m.created_at.isoformat(),
        }
        for m in rows
    ]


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
        raise HTTPException(status_code=403, detail="Your access was ended by the patient")
    patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
    patient_name = f"Patient #{consent.patient_id}"
    if patient:
        try:
            patient_name = care_client.get_patient(patient.care_patient_id).get("name", patient_name)
        except httpx.HTTPError:
            pass
    return {
        "my_name": user.full_name,
        "patient_id": consent.patient_id,
        "patient_name": patient_name,
        "relation": getattr(consent, "relation", "Other") or "Other",
        "is_emergency_contact": bool(getattr(consent, "is_emergency_contact", False)),
        "is_legal_guardian": bool(getattr(consent, "is_legal_guardian", False)),
        "granted_at": consent.created_at.isoformat(),
        "can_view_plan": consent.can_view_plan,
        "can_tick_reminders": consent.can_tick_reminders,
        "can_view_visits": consent.can_view_visits,
        "can_view_care_plan": consent.can_view_care_plan or consent.can_view_plan,
        "can_view_medication_records": consent.can_view_medication_records or consent.can_tick_reminders,
        "can_view_reports": consent.can_view_reports,
        "can_view_checkins": consent.can_view_checkins,
    }


class FamilyNotificationPrefsBody(BaseModel):
    chat_muted: bool


@app.get("/family/notification-preferences")
def get_family_notification_preferences(
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Family-only: read notification preferences (only chat_muted can be toggled; clinical alerts stay locked on)."""
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    return {
        "chat_muted": bool(pref.chat_muted) if pref else False,
        "safety_alerts_always_on": True,
    }


@app.patch("/family/notification-preferences")
def update_family_notification_preferences(
    body: FamilyNotificationPrefsBody,
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Family-only: mute or unmute Care Circle chat notifications."""
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    if not pref:
        pref = NotificationPreference(user_id=user.id, chat_muted=bool(body.chat_muted))
        db.add(pref)
    else:
        pref.chat_muted = bool(body.chat_muted)
    db.commit()
    db.refresh(pref)
    return {
        "chat_muted": bool(pref.chat_muted),
        "safety_alerts_always_on": True,
    }


@app.post("/family/leave")
def family_leave_care_circle(
    request: Request,
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Family-only: leave the active Care Circle; notifies the patient."""
    consent = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
        .first()
    )
    if not consent:
        raise HTTPException(status_code=404, detail="No active Care Circle membership found")

    now = datetime.now(timezone.utc)
    consent.is_active = False
    consent.revoked_at = now
    db.query(DeviceToken).filter(DeviceToken.user_id == user.id).delete(synchronize_session=False)

    patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
    if patient and patient.patient_user_id:
        _notify(db, patient.patient_user_id, f"{user.full_name} left the care circle")

    db.commit()
    log_audit(
        db,
        action="family_left_care_circle",
        user_id=user.id,
        resource=f"patient:{consent.patient_id}:consent:{consent.id}",
        details=f"family_user_id={user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"left": True, "patient_id": consent.patient_id}


class ChangePasswordBody(BaseModel):
    current_password: str
    new_password: str


@app.post("/auth/change-password")
def auth_change_password(
    body: ChangePasswordBody,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Authenticated user changes their own password."""
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if len(body.new_password or "") < 8:
        raise HTTPException(status_code=422, detail="New password must be at least 8 characters")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    log_audit(
        db,
        action="password_changed",
        user_id=user.id,
        resource=f"user:{user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True}


def _check_db_rate_limit(db: Session, bucket_key: str, limit: int, window: timedelta, now: datetime) -> bool:
    cutoff = now - window
    cnt = (
        db.query(RateLimitEvent)
        .filter(RateLimitEvent.bucket_key == bucket_key, RateLimitEvent.created_at >= cutoff)
        .count()
    )
    if cnt >= limit:
        return False
    db.add(RateLimitEvent(bucket_key=bucket_key, created_at=now))
    db.flush()
    return True


def _otp_keyed_hmac(email_norm: str, otp_code: str) -> str:
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"{email_norm}:{otp_code}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


_RESET_MAX_ATTEMPTS = 5
_RESET_RATE_WINDOW = timedelta(minutes=15)
_RESET_MAX_PER_EMAIL = 5
_RESET_MAX_PER_IP = 10


class ForgotPasswordBody(BaseModel):
    email: EmailStr


class ResetPasswordBody(BaseModel):
    email: EmailStr
    otp_code: str
    new_password: str


@app.post("/auth/web-login")
def web_login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    """Web portal login: only doctor, admin, and care_coordinator accounts can start a web session."""
    ip = _get_real_client_ip(request)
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

    if user.role.name not in ("doctor", "admin", "care_coordinator"):
        log_audit(
            db,
            action="web_login_blocked_non_clinical",
            user_id=user.id,
            resource="auth",
            details=f"role={user.role.name}",
            ip_address=ip,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This portal is for doctors, administrators, and care coordinators. Please download the VivoQuest app.",
        )

    db.add(LoginAttempt(email=email_key, success=True))
    db.commit()
    token = create_access_token(user.id, user.role.name, user.token_version, scope="web")
    log_audit(
        db,
        action="login_success",
        user_id=user.id,
        resource="auth",
        details=f"role={user.role.name},scope=web",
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


@app.post("/auth/forgot-password")
def auth_forgot_password(
    body: ForgotPasswordBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Initiate password reset with DB-backed keyed-HMAC single-use 15-min OTP."""
    from .email_service import send_password_reset_email

    email_norm = body.email.strip().lower()
    ip_addr = request.client.host if request.client else "unknown"
    now = datetime.now(timezone.utc)

    if not _check_db_rate_limit(db, f"reset:ip:{ip_addr}", _RESET_MAX_PER_IP, _RESET_RATE_WINDOW, now):
        raise HTTPException(status_code=429, detail="Too many password reset requests. Please try again later.")
    if not _check_db_rate_limit(db, f"reset:email:{email_norm}", _RESET_MAX_PER_EMAIL, _RESET_RATE_WINDOW, now):
        raise HTTPException(status_code=429, detail="Too many reset requests for this email. Please try again later.")

    user = db.query(User).filter(User.email == email_norm, User.is_active.is_(True)).first()
    if user:
        otp_code = f"{secrets.randbelow(900000) + 100000}"
        otp_hmac = _otp_keyed_hmac(email_norm, otp_code)
        # Invalidate any previous unused OTPs for this email
        (
            db.query(PasswordResetOTP)
            .filter(PasswordResetOTP.email == email_norm, PasswordResetOTP.used_at.is_(None))
            .update({"used_at": now}, synchronize_session=False)
        )
        db.add(
            PasswordResetOTP(
                email=email_norm,
                otp_hmac=otp_hmac,
                expires_at=now + timedelta(minutes=15),
                attempts=0,
            )
        )
        db.commit()
        send_password_reset_email(to_email=email_norm, otp_code=otp_code, expires_minutes=15)
        log_audit(
            db,
            action="password_reset_requested",
            user_id=user.id,
            resource=f"user:{user.id}",
            ip_address=ip_addr,
        )
    else:
        db.commit()
    return {
        "ok": True,
        "message": "If an account exists for that email, a 6-digit reset code has been sent.",
    }


@app.post("/auth/reset-password")
def auth_reset_password(
    body: ResetPasswordBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Complete password reset using DB-backed keyed-HMAC single-use OTP (max 5 attempts)."""
    email_norm = body.email.strip().lower()
    if len(body.new_password or "") < 8:
        raise HTTPException(status_code=422, detail="New password must be at least 8 characters")
    now = datetime.now(timezone.utc)
    entry = (
        db.query(PasswordResetOTP)
        .filter(PasswordResetOTP.email == email_norm, PasswordResetOTP.used_at.is_(None))
        .order_by(PasswordResetOTP.id.desc())
        .first()
    )
    if not entry:
        raise HTTPException(status_code=400, detail="Invalid or expired reset code")
    exp = entry.expires_at if entry.expires_at.tzinfo else entry.expires_at.replace(tzinfo=timezone.utc)
    if now > exp:
        entry.used_at = now
        db.commit()
        raise HTTPException(status_code=400, detail="Reset code has expired. Please request a new one.")

    actual_hmac = _otp_keyed_hmac(email_norm, body.otp_code.strip())
    if not hmac.compare_digest(actual_hmac, entry.otp_hmac):
        entry.attempts = int(entry.attempts or 0) + 1
        if entry.attempts >= _RESET_MAX_ATTEMPTS:
            entry.used_at = now
            db.commit()
            raise HTTPException(status_code=400, detail="Too many wrong attempts. Please request a new reset code.")
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid reset code")

    user = db.query(User).filter(User.email == email_norm, User.is_active.is_(True)).first()
    if not user:
        entry.used_at = now
        db.commit()
        raise HTTPException(status_code=404, detail="Account not found")

    user.password_hash = hash_password(body.new_password)
    user.token_version = int(getattr(user, "token_version", 0)) + 1
    entry.used_at = now
    db.commit()
    log_audit(
        db,
        action="password_reset_completed",
        user_id=user.id,
        resource=f"user:{user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "message": "Password updated. You can now sign in."}


class EarlyAccessLeadBody(BaseModel):
    name: str
    email: EmailStr
    phone: str = ""
    message: str = ""
    website: str = ""  # honeypot spam trap (must stay empty)


@app.post("/public/early-access", status_code=status.HTTP_201_CREATED)
def submit_early_access_lead(
    body: EarlyAccessLeadBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Save public Early Access lead in our DB (no Firebase), with honeypot & DB rate limit."""
    if (body.website or "").strip():
        # Silent success for bots hitting honeypot
        return {"ok": True, "message": "Thank you! We will be in touch soon."}

    ip_addr = request.client.host if request.client else "unknown"
    now = datetime.now(timezone.utc)
    if not _check_db_rate_limit(db, f"early_access:ip:{ip_addr}", 5, timedelta(hours=1), now):
        raise HTTPException(status_code=429, detail="Too many submissions. Please try again later.")

    name_clean = (body.name or "").strip()
    if not name_clean:
        raise HTTPException(status_code=422, detail="Name is required")

    lead = EarlyAccessLead(
        name=name_clean[:160],
        email=body.email.strip().lower(),
        phone=(body.phone or "").strip()[:32],
        message=(body.message or "").strip()[:2000],
        ip_address=ip_addr[:64],
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return {"ok": True, "id": lead.id, "message": "Thank you! We will be in touch soon."}


class ConcernReportBody(BaseModel):
    reporter_name: str
    contact: str
    city: str = ""
    category: str
    description: str
    website: str = ""  # honeypot spam trap (must stay empty)


class ConcernStatusUpdateBody(BaseModel):
    status: str


@app.post("/public/concerns", status_code=status.HTTP_201_CREATED)
def submit_concern_report(
    body: ConcernReportBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Save a public Safety & Trust concern report with honeypot & DB rate limit."""
    if (body.website or "").strip():
        return {"ok": True, "reference_number": "VQ-CON-00000000-0000"}

    ip_addr = request.client.host if request.client else "unknown"
    now = datetime.now(timezone.utc)
    if not _check_db_rate_limit(db, f"concern_report:ip:{ip_addr}", 5, timedelta(hours=1), now):
        raise HTTPException(status_code=429, detail="Too many submissions. Please try again later.")

    name_clean = (body.reporter_name or "").strip()
    contact_clean = (body.contact or "").strip()
    category_clean = (body.category or "").strip()
    desc_clean = (body.description or "").strip()
    if not name_clean or not contact_clean or not category_clean or len(desc_clean) < 5:
        raise HTTPException(status_code=422, detail="Please complete all required fields.")

    ref_suffix = secrets.token_hex(2).upper()
    ref_number = f"VQ-CON-{now.strftime('%Y%m%d')}-{ref_suffix}"
    row = ConcernReport(
        reference_number=ref_number,
        reporter_name=name_clean[:160],
        contact=contact_clean[:255],
        city=(body.city or "").strip()[:100],
        category=category_clean[:100],
        description=desc_clean[:4000],
        status="open",
        ip_address=ip_addr[:64],
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {
        "ok": True,
        "id": row.id,
        "reference_number": row.reference_number,
    }


_CONCERN_RETENTION_DAYS = 365
_HEALTH_KEYWORDS = (
    "pain", "fever", "bleed", "breath", "bp", "blood", "sugar", "glucose",
    "medicine", "dose", "injection", "wound", "fracture", "hospital", "icu",
    "oxygen", "allergy", "infection", "doctor", "nurse", "symptom", "chest",
)


def _mentions_health_details(text_val: str) -> bool:
    low = (text_val or "").lower()
    return any(k in low for k in _HEALTH_KEYWORDS)


def _csv_safe_val(val: object) -> str:
    s = "" if val is None else str(val)
    return f"'{s}" if s[:1] in ("=", "+", "-", "@", "\t", "\r") else s


@app.get("/admin/concerns")
def admin_list_concerns(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list Safety & Trust concern reports."""
    rows = (
        db.query(ConcernReport)
        .order_by(ConcernReport.created_at.desc(), ConcernReport.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "reference_number": r.reference_number,
            "reporter_name": r.reporter_name,
            "contact": r.contact,
            "city": r.city,
            "category": r.category,
            "description": r.description,
            "status": r.status,
            "mentions_health_details": _mentions_health_details(f"{r.category} {r.description}"),
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.patch("/admin/concerns/{concern_id}")
def admin_update_concern_status(
    concern_id: int,
    body: ConcernStatusUpdateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: update a concern report status."""
    allowed = {"open", "in_review", "resolved"}
    next_status = (body.status or "").strip().lower()
    if next_status not in allowed:
        raise HTTPException(status_code=422, detail="Invalid status")
    row = db.query(ConcernReport).filter(ConcernReport.id == concern_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Concern report not found")
    old_status = row.status
    row.status = next_status
    db.commit()
    log_audit(
        db,
        action="concern_status_updated",
        user_id=admin.id,
        resource=f"concern:{row.id}",
        details=f"old_status={old_status} -> new_status={next_status}",
        ip_address=_get_real_client_ip(request),
    )
    return {"ok": True, "id": row.id, "status": row.status}


@app.get("/admin/early-access")
def admin_list_early_access_leads(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list Early Access leads submitted from the landing page."""
    rows = (
        db.query(EarlyAccessLead)
        .order_by(EarlyAccessLead.created_at.desc(), EarlyAccessLead.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "name": r.name,
            "email": r.email,
            "phone": r.phone,
            "message": r.message,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.get("/admin/early-access/export-csv")
def admin_export_early_access_csv(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: export Early Access leads as CSV."""
    import csv
    import io

    rows = db.query(EarlyAccessLead).order_by(EarlyAccessLead.created_at.desc(), EarlyAccessLead.id.desc()).all()
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Name", "Email", "Phone", "Message", "Date"])
    for r in rows:
        writer.writerow([
            r.id,
            _csv_safe_val(r.name),
            _csv_safe_val(r.email),
            _csv_safe_val(r.phone),
            _csv_safe_val(r.message),
            r.created_at.astimezone(CLINIC_TZ).isoformat() if r.created_at else "",
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=early_access_leads.csv"},
    )


@app.delete("/admin/early-access/{lead_id}")
def admin_delete_early_access_lead(
    lead_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: delete an Early Access lead on user request."""
    lead = db.query(EarlyAccessLead).filter(EarlyAccessLead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found")
    db.delete(lead)
    db.commit()
    log_audit(
        db,
        action="early_access_lead_deleted",
        user_id=admin.id,
        resource=f"early_access:{lead_id}",
        details=f"deleted lead #{lead_id}",
        ip_address=_get_real_client_ip(request),
    )
    return {"ok": True, "id": lead_id}


@app.get("/family/home")
def get_family_home(
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Family-only: single-patient Home summary strictly gated by FamilyConsent toggles."""
    consent = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
        .first()
    )
    if not consent:
        raise HTTPException(status_code=403, detail="Your access was ended by the patient")

    patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    now_local = datetime.now(CLINIC_TZ)
    today_str = now_local.date().isoformat()

    patient_name = f"Patient #{patient.id}"
    patient_phone = ""
    patient_gender = ""
    patient_age: int | None = None
    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
        patient_name = care_pat.get("name", patient_name)
        patient_phone = str(care_pat.get("phone_number") or "").strip()
        raw_gender = str(care_pat.get("gender") or "").strip()
        if raw_gender:
            patient_gender = raw_gender.capitalize()
        yob = care_pat.get("year_of_birth")
        if yob is not None and str(yob).strip().isdigit():
            calc_age = now_local.year - int(str(yob).strip())
            if 0 < calc_age < 130:
                patient_age = calc_age
    except httpx.HTTPError:
        pass
    if not patient_phone and patient.patient_user_id:
        pat_u = db.query(User).filter(User.id == patient.patient_user_id).first()
        if pat_u and pat_u.phone:
            patient_phone = pat_u.phone.strip()

    first_name = patient_name.strip().split()[0] if patient_name.strip() else "Patient"

    # Primary condition from assigned care template or approved care plan
    patient_condition = ""
    try:
        t_ids = json.loads(patient.template_ids_json or "[]")
        if isinstance(t_ids, list) and t_ids:
            tmpl = db.query(CareTemplate).filter(CareTemplate.id == int(t_ids[0])).first()
            if tmpl and tmpl.name:
                patient_condition = tmpl.name.strip()
    except (ValueError, TypeError, json.JSONDecodeError):
        pass

    approved_plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    approved_plan_data: dict = {}
    if approved_plan and approved_plan.plan_json:
        try:
            approved_plan_data = json.loads(approved_plan.plan_json or "{}")
        except json.JSONDecodeError:
            approved_plan_data = {}
    if not patient_condition:
        diag = str(approved_plan_data.get("diagnosis") or "").strip()
        if diag:
            patient_condition = diag

    assigned_nurse_name = ""
    nurse_u = _resolve_assigned_nurse_for_patient(db, patient)
    if nurse_u and nurse_u.full_name:
        assigned_nurse_name = nurse_u.full_name.strip()

    care_circle: list[str] = [first_name]
    if assigned_nurse_name:
        nurse_label = (
            assigned_nurse_name
            if assigned_nurse_name.lower().startswith("nurse ")
            else f"Nurse {assigned_nurse_name}"
        )
        care_circle.append(nurse_label)
    care_circle.append("You")

    # Locate latest completed visit + non-hidden report (shared by Needs Attention & Latest Readings)
    latest_comp = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id, Visit.status == "COMPLETED")
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .first()
    )
    latest_rep = (
        db.query(VisitReport)
        .filter(VisitReport.visit_id == latest_comp.id, VisitReport.patient_hidden_at.is_(None))
        .first()
        if latest_comp
        else None
    )
    latest_snap: dict = {}
    if latest_rep:
        try:
            latest_snap = json.loads(latest_rep.report_json or "{}")
        except json.JSONDecodeError:
            latest_snap = {}

    latest_comparisons = (
        build_vital_comparisons(db, latest_snap, None, patient=patient)
        if latest_rep and latest_snap
        else []
    )

    # 1. Needs Attention: built strictly from the LATEST completed report + active "not well" check-in
    urgent_alerts: list[dict] = []
    if latest_rep and latest_comp:
        rep_date = latest_comp.visit_date
        rep_ts = (
            latest_rep.created_at.isoformat()
            if latest_rep.created_at
            else now_local.isoformat()
        )
        bp_handled = False
        cleaned_snap = latest_snap.get("cleaned") if isinstance(latest_snap.get("cleaned"), dict) else {}
        temp_unit = str(latest_snap.get("temperature_unit") or "F").upper()

        for cmp_row in latest_comparisons:
            status = cmp_row.get("status")
            if status not in ("urgent", "review"):
                continue
            vkey = cmp_row.get("vital_key", "")
            val = cmp_row.get("current_value", "")
            unit = cmp_row.get("unit", "")
            if vkey in ("bp_systolic", "bp_diastolic"):
                if bp_handled:
                    continue
                bp_handled = True
                bp_sys = cleaned_snap.get("bp_systolic")
                bp_dia = cleaned_snap.get("bp_diastolic")
                bp_val = f"{bp_sys}/{bp_dia}" if bp_sys is not None and bp_dia is not None else str(val)
                title = f"{first_name}'s blood pressure is {bp_val} mmHg"
            elif vkey == "temperature":
                title = f"{first_name}'s body temperature is {val} °{temp_unit}"
            elif vkey == "pulse":
                title = f"{first_name}'s pulse is {val} bpm"
            elif vkey == "spo2":
                title = f"{first_name}'s oxygen level is {val}%"
            elif vkey == "blood_sugar":
                title = f"{first_name}'s blood sugar is {val} mg/dL"
            else:
                lbl = str(cmp_row.get("label") or vkey).lower()
                title = f"{first_name}'s {lbl} is {val} {unit}".strip()

            urgent_alerts.append(
                {
                    "id": f"report:{latest_comp.id}:{vkey}",
                    "title": title,
                    "message": (
                        f"Outside normal range ({cmp_row.get('configured_range') or 'clinical review'})."
                        if cmp_row.get("configured_range")
                        else "Outside normal range."
                    ),
                    "priority": status,
                    "is_critical": status == "urgent",
                    "report_date": rep_date,
                    "source_type": "report",
                    "created_at": rep_ts,
                }
            )

        # Include nurse observation alert if flagged on this latest report
        obs_alert = (
            db.query(HealthAlert)
            .filter(
                HealthAlert.patient_id == patient.id,
                HealthAlert.source_ref == f"visit:{latest_comp.id}:obs",
                HealthAlert.is_dismissed.is_(False),
            )
            .first()
        )
        if obs_alert:
            urgent_alerts.append(
                {
                    "id": f"obs:{latest_comp.id}",
                    "title": f"{first_name} has a nurse observation to review",
                    "message": obs_alert.message,
                    "priority": obs_alert.priority or "review",
                    "is_critical": bool(obs_alert.is_critical),
                    "report_date": rep_date,
                    "source_type": "report",
                    "created_at": rep_ts,
                }
            )

    # Patient's own "not well" check-in (clears when patient reports "well" or a newer report arrives)
    latest_checkin = (
        db.query(PatientCheckin)
        .filter(PatientCheckin.patient_id == patient.id)
        .order_by(PatientCheckin.checkin_date.desc(), PatientCheckin.id.desc())
        .first()
    )
    if latest_checkin and (latest_checkin.mood or "").upper() == "NOT_WELL":
        checkin_ts = latest_checkin.updated_at or latest_checkin.created_at
        if checkin_ts and checkin_ts.tzinfo is None:
            checkin_ts = checkin_ts.replace(tzinfo=timezone.utc)
        rep_ts_dt = latest_rep.created_at if latest_rep and latest_rep.created_at else None
        if rep_ts_dt and rep_ts_dt.tzinfo is None:
            rep_ts_dt = rep_ts_dt.replace(tzinfo=timezone.utc)

        is_newer_than_report = (rep_ts_dt is None) or (
            checkin_ts is not None and checkin_ts >= rep_ts_dt
        )
        if is_newer_than_report:
            syms = ", ".join(latest_checkin.symptoms or [])
            urgent_alerts.insert(
                0,
                {
                    "id": f"checkin:{latest_checkin.id}",
                    "title": f"{first_name} reported not feeling well",
                    "message": f"Reported symptoms: {syms}" if syms else "Patient checked in as not well.",
                    "priority": "urgent",
                    "is_critical": True,
                    "report_date": latest_checkin.checkin_date,
                    "source_type": "checkin",
                    "created_at": checkin_ts.isoformat() if checkin_ts else now_local.isoformat(),
                },
            )

    # Sort urgent before review
    urgent_alerts.sort(key=lambda a: (0 if a["priority"] == "urgent" else 1))

    # 2. Next visit (only if can_view_visits)
    next_visit = None
    if consent.can_view_visits:
        upcoming = (
            db.query(Visit)
            .filter(
                Visit.patient_id == patient.id,
                Visit.status != "CANCELLED",
                Visit.status != "COMPLETED",
                Visit.visit_date >= today_str,
            )
            .order_by(Visit.visit_date.asc(), Visit.id.asc())
            .first()
        )
        if upcoming:
            next_visit = _serialize_visit(db, upcoming, include_pricing=False)

    # 3. Reminders split cleanly into Medicines vs Care Plan (nutrition / daily tasks)
    can_meds = bool(consent.can_view_medication_records or consent.can_tick_reminders)
    can_plan = bool(consent.can_view_care_plan or consent.can_view_plan)

    all_active_rems = (
        db.query(Reminder)
        .filter(Reminder.patient_id == patient.id, Reminder.is_active.is_(True))
        .order_by(Reminder.id.asc())
        .all()
        if (can_meds or can_plan)
        else []
    )

    medicines_today = None
    if can_meds:
        medicines_today = []
        for r in all_active_rems:
            rtype = (r.reminder_type or "medicine").strip().lower()
            if rtype != "medicine":
                continue
            if r.end_date is not None and r.end_date < today_str:
                continue
            slot_l = (r.time_of_day or "").strip().lower()
            is_when_needed = slot_l in ("when needed", "as needed", "prn", "sos")
            done_today = r.last_done_date == today_str
            if done_today:
                med_status = "TAKEN"
            elif is_when_needed:
                med_status = "AS_NEEDED"
            else:
                is_missed = False
                if slot_l in MEDICINE_SLOT_SCHEDULE:
                    hr, mn, _ = MEDICINE_SLOT_SCHEDULE[slot_l]
                    slot_dt = datetime(now_local.year, now_local.month, now_local.day, hr, mn, tzinfo=CLINIC_TZ)
                    if now_local >= slot_dt + timedelta(minutes=30):
                        is_missed = True
                med_status = "MISSED" if is_missed else "PENDING"
            medicines_today.append({
                "id": r.id,
                "title": r.title,
                "dose": r.dose,
                "time_of_day": r.time_of_day,
                "reminder_type": r.reminder_type,
                "is_when_needed": is_when_needed,
                "status": med_status,
            })

    # 4. Care Plan Today (nutrition & daily tasks, deduplicated, no medical advice invented)
    care_plan_today = None
    if can_plan:
        plan_items: list[dict] = []
        seen_keys: set[str] = set()
        for r in all_active_rems:
            rtype = (r.reminder_type or "medicine").strip().lower()
            if rtype == "medicine":
                continue
            if r.end_date is not None and r.end_date < today_str:
                continue
            norm_key = f"{rtype}:{(r.title or '').strip().lower()}:{(r.time_of_day or 'daily').strip().lower()}"
            if norm_key in seen_keys:
                continue
            seen_keys.add(norm_key)
            done_today = r.last_done_date == today_str
            plan_items.append({
                "id": f"rem:{r.id}",
                "title": r.title,
                "category": rtype,
                "done_today": done_today,
                "completed_by": first_name if done_today else None,
            })

        # Add approved CarePlan nutrition/exercise/instructions if not already present as reminders
        for field_key, cat in [
            ("nutrition_advice", "nutrition"),
            ("exercises", "exercise"),
            ("exercise", "exercise"),
            ("instructions", "instruction"),
        ]:
            raw_list = approved_plan_data.get(field_key)
            if isinstance(raw_list, list):
                for idx, entry in enumerate(raw_list):
                    txt = str(entry or "").strip()
                    if not txt:
                        continue
                    norm_title = txt.lower()
                    if any(norm_title in k for k in seen_keys):
                        continue
                    seen_keys.add(f"{cat}:{norm_title}")
                    plan_items.append({
                        "id": f"plan:{field_key}:{idx}",
                        "title": txt,
                        "category": cat,
                        "done_today": False,
                        "completed_by": None,
                    })

        done_cnt = sum(1 for it in plan_items if it["done_today"])
        care_plan_today = {
            "done": done_cnt,
            "total": len(plan_items),
            "items": plan_items,
        }

    # 5. Latest readings (BP, pulse, sugar, SpO2, temperature) — gated by can_view_checkins or can_view_reports
    latest_readings = None
    if (consent.can_view_checkins or consent.can_view_reports) and latest_comp and latest_rep:
        cleaned = latest_snap.get("cleaned") if isinstance(latest_snap.get("cleaned"), dict) else {}
        vitals_list = latest_snap.get("vitals") if isinstance(latest_snap.get("vitals"), list) else []
        v_by_key = {
            v.get("key"): v for v in vitals_list if isinstance(v, dict) and v.get("key")
        }
        abnormal_keys = {
            c.get("vital_key")
            for c in latest_comparisons
            if c.get("status") in ("urgent", "review", "attention")
        }

        bp_sys = cleaned.get("bp_systolic") or latest_snap.get("bp_systolic")
        bp_dia = cleaned.get("bp_diastolic") or latest_snap.get("bp_diastolic")
        bp_str = (
            f"{bp_sys}/{bp_dia}"
            if bp_sys is not None and bp_dia is not None
            else (v_by_key.get("bp", {}).get("value") or None)
        )

        def _val(key: str):
            v = cleaned.get(key)
            if v is not None and str(v).strip() != "":
                return v
            lv = v_by_key.get(key, {}).get("value")
            if lv is not None and str(lv).strip() != "":
                return lv
            sv = latest_snap.get(key)
            return sv if sv is not None and str(sv).strip() != "" else None

        latest_readings = {
            "recorded_at": latest_comp.visit_date,
            "visit_id": latest_comp.id if consent.can_view_reports else None,
            "temperature_unit": str(latest_snap.get("temperature_unit") or "F").upper(),
            "bp": bp_str,
            "pulse": _val("pulse"),
            "blood_sugar": _val("blood_sugar"),
            "spo2": _val("spo2"),
            "temperature": _val("temperature"),
            "is_abnormal": {
                "bp": ("bp_systolic" in abnormal_keys)
                or ("bp_diastolic" in abnormal_keys)
                or bool(v_by_key.get("bp", {}).get("highlight")),
                "pulse": ("pulse" in abnormal_keys) or bool(v_by_key.get("pulse", {}).get("highlight")),
                "blood_sugar": ("blood_sugar" in abnormal_keys)
                or bool(v_by_key.get("blood_sugar", {}).get("highlight")),
                "spo2": ("spo2" in abnormal_keys) or bool(v_by_key.get("spo2", {}).get("highlight")),
                "temperature": ("temperature" in abnormal_keys)
                or bool(v_by_key.get("temperature", {}).get("highlight")),
            },
        }

    # 6. What happened today (live chronological timeline, gated by toggles)
    today_timeline: list[dict] = []

    def _fmt_local_time(dt_val: datetime | None) -> tuple[str, str]:
        if not dt_val:
            return "", ""
        if dt_val.tzinfo is None:
            dt_val = dt_val.replace(tzinfo=timezone.utc)
        loc = dt_val.astimezone(CLINIC_TZ)
        return loc.strftime("%H:%M"), loc.isoformat()

    if consent.can_view_visits:
        today_visits = (
            db.query(Visit)
            .filter(Visit.patient_id == patient.id, Visit.status != "CANCELLED")
            .order_by(Visit.id.desc())
            .limit(10)
            .all()
        )
        for v in today_visits:
            ev = db.query(VisitEvent).filter(VisitEvent.visit_id == v.id).first()
            v_nurse = db.query(User).filter(User.id == v.nurse_id).first() if v.nurse_id else None
            v_nurse_label = (
                (
                    v_nurse.full_name
                    if v_nurse.full_name.lower().startswith("nurse ")
                    else f"Nurse {v_nurse.full_name}"
                )
                if v_nurse and v_nurse.full_name
                else "Nurse"
            )
            if ev and ev.arrived_at:
                t_str, sort_iso = _fmt_local_time(ev.arrived_at)
                if sort_iso.startswith(today_str):
                    today_timeline.append({
                        "id": f"arrive:{v.id}",
                        "label": f"{v_nurse_label} arrived",
                        "time": t_str,
                        "sort_ts": sort_iso,
                        "kind": "visit",
                    })
            if ev and ev.finished_at:
                t_str, sort_iso = _fmt_local_time(ev.finished_at)
                if sort_iso.startswith(today_str):
                    today_timeline.append({
                        "id": f"finish:{v.id}",
                        "label": f"{v_nurse_label} finished visit",
                        "time": t_str,
                        "sort_ts": sort_iso,
                        "kind": "visit",
                    })
            if v.status == "CONFIRMED" and v.updated_at:
                t_str, sort_iso = _fmt_local_time(v.updated_at)
                if sort_iso.startswith(today_str):
                    who = f" by {v.accepted_by_name}" if getattr(v, "accepted_by_name", None) else ""
                    today_timeline.append({
                        "id": f"confirm:{v.id}",
                        "label": f"Visit confirmed{who}",
                        "time": t_str,
                        "sort_ts": sort_iso,
                        "kind": "visit",
                    })

    if consent.can_view_reports and latest_rep and latest_rep.created_at:
        t_str, sort_iso = _fmt_local_time(latest_rep.created_at)
        if sort_iso.startswith(today_str):
            today_timeline.append({
                "id": f"report:{latest_rep.id}",
                "label": "Visit report submitted",
                "time": t_str,
                "sort_ts": sort_iso,
                "kind": "report",
            })

    if medicines_today:
        for m in medicines_today:
            slot_l = (m.get("time_of_day") or "").strip().lower()
            if m["status"] == "MISSED" and slot_l in MEDICINE_SLOT_SCHEDULE:
                hr, mn, _ = MEDICINE_SLOT_SCHEDULE[slot_l]
                slot_dt = datetime(now_local.year, now_local.month, now_local.day, hr, mn, tzinfo=CLINIC_TZ)
                today_timeline.append({
                    "id": f"med_miss:{m['id']}",
                    "label": f"{m['title']} {slot_l} missed",
                    "time": slot_dt.strftime("%H:%M"),
                    "sort_ts": slot_dt.isoformat(),
                    "kind": "medicine_missed",
                })
            elif m["status"] == "TAKEN":
                hr, mn, _ = MEDICINE_SLOT_SCHEDULE.get(slot_l, (now_local.hour, now_local.minute, ""))
                slot_dt = datetime(now_local.year, now_local.month, now_local.day, hr, mn, tzinfo=CLINIC_TZ)
                today_timeline.append({
                    "id": f"med_take:{m['id']}",
                    "label": f"{m['title']} taken",
                    "time": slot_dt.strftime("%H:%M") if slot_l in MEDICINE_SLOT_SCHEDULE else "Today",
                    "sort_ts": slot_dt.isoformat(),
                    "kind": "medicine_taken",
                })

    today_timeline.sort(key=lambda x: x["sort_ts"], reverse=True)

    unread_notifications_count = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.is_read.is_(False))
        .count()
    )

    return {
        "patient_id": patient.id,
        "patient_name": patient_name,
        "patient_first_name": first_name,
        "patient_age": patient_age,
        "patient_gender": patient_gender,
        "patient_condition": patient_condition,
        "care_circle": care_circle,
        "patient_phone": patient_phone,
        "relation": getattr(consent, "relation", "Other") or "Other",
        "unread_notifications_count": unread_notifications_count,
        "permissions": {
            "can_view_visits": bool(consent.can_view_visits),
            "can_view_care_plan": can_plan,
            "can_view_medication_records": can_meds,
            "can_view_reports": bool(consent.can_view_reports),
            "can_view_checkins": bool(consent.can_view_checkins),
        },
        "urgent_alerts": urgent_alerts,
        "next_visit": next_visit,
        "medicines_today": medicines_today,
        "care_plan_today": care_plan_today,
        "today_timeline": today_timeline[:10],
        "latest_readings": latest_readings,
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
    _require_patient_unlocked(db, user, patient)
    if user.role.name == "nurse" and not _nurse_has_active_patient_access(db, user.id, patient.id):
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
            "phone": fam_user.phone,
            "can_view_plan": consent.can_view_plan,
            "can_tick_reminders": consent.can_tick_reminders,
            "can_view_visits": consent.can_view_visits,
            "can_view_care_plan": consent.can_view_care_plan or consent.can_view_plan,
            "can_view_medication_records": consent.can_view_medication_records or consent.can_tick_reminders,
            "can_view_reports": consent.can_view_reports,
            "can_view_checkins": consent.can_view_checkins,
            "can_view_charges": bool(getattr(consent, "can_view_charges", False)),
            "relation": getattr(consent, "relation", "Other") or "Other",
            "is_emergency_contact": bool(getattr(consent, "is_emergency_contact", False)),
            "emergency_contact_consent": bool(getattr(consent, "emergency_contact_consent", False)),
            "is_legal_guardian": bool(getattr(consent, "is_legal_guardian", False)),
            "guardian_document_ref": getattr(consent, "guardian_document_ref", "") or "",
            "guardian_verified_at": consent.guardian_verified_at.isoformat() if getattr(consent, "guardian_verified_at", None) else None,
            "invite_status": getattr(consent, "invite_status", "ACCEPTED") or "ACCEPTED",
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

    eff_care_plan = body.can_view_care_plan if body.can_view_care_plan is not None else body.can_view_plan
    eff_med_rec = body.can_view_medication_records if body.can_view_medication_records is not None else body.can_tick_reminders
    consent = FamilyConsent(
        patient_id=patient.id,
        family_user_id=fam_user.id,
        granted_by_user_id=user.id,
        can_view_plan=eff_care_plan,
        can_tick_reminders=body.can_tick_reminders,
        can_view_visits=body.can_view_visits,
        can_view_care_plan=eff_care_plan,
        can_view_medication_records=eff_med_rec,
        can_view_reports=body.can_view_reports,
        can_view_checkins=body.can_view_checkins,
        can_view_charges=body.can_view_charges,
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
        "can_view_charges": bool(getattr(consent, "can_view_charges", False)),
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
    if user.role.name == "patient" and getattr(consent, "is_legal_guardian", False):
        raise HTTPException(
            status_code=403,
            detail="Legal guardian / authorised representative can only be removed by an admin",
        )

    changed_perms: list[str] = []
    if body.can_view_care_plan is not None:
        consent.can_view_care_plan = body.can_view_care_plan
        consent.can_view_plan = body.can_view_care_plan
        changed_perms.append(f"can_view_care_plan={body.can_view_care_plan}")
    elif body.can_view_plan is not None:
        consent.can_view_plan = body.can_view_plan
        consent.can_view_care_plan = body.can_view_plan
        changed_perms.append(f"can_view_plan={body.can_view_plan}")
    if body.can_tick_reminders is not None:
        consent.can_tick_reminders = body.can_tick_reminders
        changed_perms.append(f"can_tick_reminders={body.can_tick_reminders}")
    if body.can_view_visits is not None:
        consent.can_view_visits = body.can_view_visits
        changed_perms.append(f"can_view_visits={body.can_view_visits}")
    if body.can_view_medication_records is not None:
        consent.can_view_medication_records = body.can_view_medication_records
        changed_perms.append(f"can_view_medication_records={body.can_view_medication_records}")
    if body.can_view_reports is not None:
        consent.can_view_reports = body.can_view_reports
        changed_perms.append(f"can_view_reports={body.can_view_reports}")
    if body.can_view_checkins is not None:
        consent.can_view_checkins = body.can_view_checkins
        changed_perms.append(f"can_view_checkins={body.can_view_checkins}")
    if body.can_view_charges is not None:
        consent.can_view_charges = body.can_view_charges
        changed_perms.append(f"can_view_charges={body.can_view_charges}")
    if body.relation is not None:
        consent.relation = _normalize_family_relation(body.relation)
        changed_perms.append(f"relation={consent.relation}")
    if body.is_emergency_contact is not None:
        if body.is_emergency_contact and not (
            body.emergency_contact_consent
            if body.emergency_contact_consent is not None
            else consent.emergency_contact_consent
        ):
            raise HTTPException(status_code=422, detail="Patient consent is required to designate an emergency contact")
        consent.is_emergency_contact = body.is_emergency_contact
        if body.emergency_contact_consent is not None:
            consent.emergency_contact_consent = body.emergency_contact_consent
        changed_perms.append(f"is_emergency_contact={consent.is_emergency_contact}")
    elif body.emergency_contact_consent is not None:
        consent.emergency_contact_consent = body.emergency_contact_consent
        if not body.emergency_contact_consent:
            consent.is_emergency_contact = False
        changed_perms.append(f"emergency_contact_consent={consent.emergency_contact_consent}")
    db.commit()

    log_audit(
        db,
        action="family_permissions_updated",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=", ".join(changed_perms) or "no_changes",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "can_view_plan": consent.can_view_plan,
        "can_tick_reminders": consent.can_tick_reminders,
        "can_view_visits": consent.can_view_visits,
        "can_view_care_plan": consent.can_view_care_plan,
        "can_view_medication_records": consent.can_view_medication_records,
        "can_view_reports": consent.can_view_reports,
        "can_view_checkins": consent.can_view_checkins,
        "can_view_charges": bool(getattr(consent, "can_view_charges", False)),
        "relation": getattr(consent, "relation", "Other") or "Other",
        "is_emergency_contact": bool(getattr(consent, "is_emergency_contact", False)),
        "emergency_contact_consent": bool(getattr(consent, "emergency_contact_consent", False)),
        "invite_status": getattr(consent, "invite_status", "ACCEPTED") or "ACCEPTED",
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
    if user.role.name == "patient" and getattr(consent, "is_legal_guardian", False):
        raise HTTPException(
            status_code=403,
            detail="Legal guardian / authorised representative can only be removed by an admin",
        )

    consent.is_active = False
    consent.revoked_at = datetime.now(timezone.utc)
    fam_user = db.query(User).filter(User.id == consent.family_user_id).first()
    if fam_user:
        fam_user.token_version = int(getattr(fam_user, "token_version", 0)) + 1
        db.query(DeviceToken).filter(DeviceToken.user_id == fam_user.id).delete(synchronize_session=False)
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
        if not consent or not (consent.can_view_medication_records or consent.can_tick_reminders):
            raise HTTPException(status_code=403, detail="Family member does not have permission for reminders")
        return consent.patient_id
    return None


def _reminder_tick_availability(reminder: Reminder, now_local: datetime) -> tuple[bool, str | None]:
    """Return (can_tick, available_from) using server clock in patient timezone (Asia/Kolkata)."""
    if (reminder.reminder_type or "medicine").lower() != "medicine":
        return True, None
    slot_l = (reminder.time_of_day or "").strip().lower()
    if slot_l in ("", "daily", "when needed", "as needed", "prn", "sos"):
        return True, None
    if slot_l not in MEDICINE_SLOT_SCHEDULE:
        return True, None
    hr, mn, label = MEDICINE_SLOT_SCHEDULE[slot_l]
    slot_dt = datetime(now_local.year, now_local.month, now_local.day, hr, mn, tzinfo=CLINIC_TZ)
    earliest_dt = slot_dt - timedelta(minutes=settings.early_tick_minutes)
    return now_local >= earliest_dt, label


@app.get("/reminders")
def list_today_reminders(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """List today's active reminders from the APPROVED plan (patient or permitted family)."""
    patient_id = _get_reminder_patient_id(db, user)
    if not patient_id:
        return []
    now_local = datetime.now(CLINIC_TZ)
    today_str = now_local.date().isoformat()
    rows = (
        db.query(Reminder)
        .filter(Reminder.patient_id == patient_id, Reminder.is_active.is_(True))
        .order_by(Reminder.id.asc())
        .all()
    )
    out = []
    for r in rows:
        if r.end_date is not None and r.end_date < today_str:
            continue
        can_tick, available_from = _reminder_tick_availability(r, now_local)
        out.append({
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
            "can_tick": can_tick,
            "available_from": available_from,
        })
    return out


@app.post("/reminders/{reminder_id}/done")
def mark_reminder_done(
    reminder_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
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

    now_local = datetime.now(CLINIC_TZ)
    can_tick, available_from = _reminder_tick_availability(reminder, now_local)
    if not can_tick:
        raise HTTPException(status_code=422, detail=f"Available from {available_from}")

    today_str = now_local.date().isoformat()
    now_utc = datetime.now(timezone.utc)
    reminder.last_done_date = today_str
    tick = (
        db.query(ReminderTick)
        .filter(ReminderTick.reminder_id == reminder.id, ReminderTick.tick_date == today_str)
        .first()
    )
    if tick:
        tick.taken_at = now_utc
    else:
        db.add(
            ReminderTick(
                reminder_id=reminder.id,
                patient_id=reminder.patient_id,
                tick_date=today_str,
                taken_at=now_utc,
            )
        )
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
    include_drafts: bool = False,
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List care templates (active by default; include_drafts=true returns DRAFT clinical-review templates too)."""
    q = db.query(CareTemplate)
    if not include_drafts:
        q = q.filter(CareTemplate.is_active.is_(True))
    rows = q.order_by(CareTemplate.id.asc()).all()
    return [
        {
            "id": t.id,
            "slug": t.slug,
            "name": t.name,
            "description": t.description,
            "status": getattr(t, "status", "ACTIVE" if t.is_active else "DRAFT"),
            "clinical_review_note": getattr(t, "clinical_review_note", ""),
            "supplies": json.loads(getattr(t, "supplies_json", "[]") or "[]"),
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
    """Return combined visit form fields and supplies for a patient (defaults to General)."""
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if user.role.name == "patient" and patient.patient_user_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _require_patient_unlocked(db, user, patient)
    if user.role.name == "nurse":
        any_visit = db.query(Visit.id).filter(Visit.patient_id == patient.id).first() is not None
        if any_visit and not _nurse_has_active_patient_access(db, user.id, patient.id):
            raise HTTPException(status_code=403, detail="Access denied")
    templates, fields, supplies = get_combined_form_for_patient(db, patient)

    # Enrich fields with patient/default normal ranges and previous visit reading
    prev_answers: dict = {}
    prev_temp_unit = "F"
    latest_rep = (
        db.query(VisitReport)
        .join(Visit, VisitReport.visit_id == Visit.id)
        .filter(Visit.patient_id == patient.id)
        .order_by(VisitReport.id.desc())
        .first()
    )
    rep_json = getattr(latest_rep, "report_json", None) if latest_rep else None
    if rep_json:
        try:
            snap = json.loads(rep_json)
            prev_answers = snap.get("answers") or {}
            prev_temp_unit = snap.get("temperature_unit") or "F"
        except Exception:
            pass

    from app.vitals_config import VITALS_SAFE_RANGES
    plan_ranges: dict[str, tuple[float | None, float | None]] = {}
    latest_plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )
    if latest_plan and latest_plan.plan_json:
        try:
            pdata = json.loads(latest_plan.plan_json)
            for pt in pdata.get("tests") or []:
                if isinstance(pt, dict) and pt.get("key"):
                    plan_ranges[str(pt["key"])] = (pt.get("normalMin"), pt.get("normalMax"))
        except Exception:
            pass

    enriched_fields: list[dict] = []
    for f in fields:
        ef = dict(f)
        k = ef.get("key", "")
        nmin, nmax = plan_ranges.get(k, (ef.get("normalMin"), ef.get("normalMax")))
        if nmin is None and nmax is None and k in VITALS_SAFE_RANGES:
            nmin = VITALS_SAFE_RANGES[k]["min"]
            nmax = VITALS_SAFE_RANGES[k]["max"]
        ef["normalMin"] = nmin
        ef["normalMax"] = nmax
        if k in prev_answers and prev_answers[k] is not None and str(prev_answers[k]).strip() != "":
            ef["last_value"] = str(prev_answers[k])
            ef["last_unit"] = f"°{prev_temp_unit}" if k == "temperature" else ef.get("unit", "")
        enriched_fields.append(ef)

    return {
        "patient_id": patient.id,
        "templates": [{"id": t.id, "slug": t.slug, "name": t.name} for t in templates],
        "fields": enriched_fields,
        "supplies": supplies,
    }


class TranslatePreviewRequest(BaseModel):
    text: str
    target_lang: str = "en"
    source_lang: str = "auto"


@app.post("/nurse/translate-preview")
def nurse_translate_preview(
    body: TranslatePreviewRequest,
    _user: User = Depends(require_roles("nurse", "doctor", "admin")),
):
    """Translate nurse visit notes into a target language for preview before saving."""
    raw = (body.text or "").strip()
    if not raw:
        return {"translated_text": "", "target_lang": body.target_lang, "source_lang": body.source_lang}
    tr = get_translator().translate_text(raw, body.source_lang or "auto", body.target_lang or "en")
    return {
        "translated_text": tr.translated_en or raw,
        "target_lang": body.target_lang,
        "source_lang": body.source_lang,
        "status": tr.status,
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

    thresholds = ensure_default_thresholds(db)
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
        outside_threshold = False
        flag: str | None = None
        normal_range: str | None = None

        def _fmt_num(x: float) -> str:
            return str(int(x)) if x == int(x) else str(round(x, 1))

        if rkey == "bp" and "/" in str(val_str):
            bp_parts = str(val_str).split()[0].split("/", 1)
            sys_num = _to_float_or_none(bp_parts[0])
            dia_num = _to_float_or_none(bp_parts[1])
            sys_cfg = thresholds.get("bp_systolic")
            dia_cfg = thresholds.get("bp_diastolic")
            s_min = sys_cfg.min_value if sys_cfg else VITALS_SAFE_RANGES["bp_systolic"]["min"]
            s_max = sys_cfg.max_value if sys_cfg else VITALS_SAFE_RANGES["bp_systolic"]["max"]
            d_min = dia_cfg.min_value if dia_cfg else VITALS_SAFE_RANGES["bp_diastolic"]["min"]
            d_max = dia_cfg.max_value if dia_cfg else VITALS_SAFE_RANGES["bp_diastolic"]["max"]
            normal_range = f"Normal {_fmt_num(s_min)}–{_fmt_num(s_max)} / {_fmt_num(d_min)}–{_fmt_num(d_max)}"
            if (sys_num is not None and sys_num > s_max) or (dia_num is not None and dia_num > d_max):
                outside_threshold = True
                flag = "HIGH"
            elif (sys_num is not None and sys_num < s_min) or (dia_num is not None and dia_num < d_min):
                outside_threshold = True
                flag = "LOW"
        elif rkey:
            num_val = _to_float_or_none(str(val_str))
            cfg_key = rkey
            if rkey == "temperature":
                cfg_key = "temperature_c" if ("c" in unit_str.lower() and "f" not in unit_str.lower()) else "temperature_f"
            cfg = thresholds.get(cfg_key)
            safe_cfg = VITALS_SAFE_RANGES.get(cfg_key)
            lo = cfg.min_value if cfg else (safe_cfg["min"] if safe_cfg else None)
            hi = cfg.max_value if cfg else (safe_cfg["max"] if safe_cfg else None)
            if lo is not None and hi is not None:
                normal_range = f"Normal {_fmt_num(lo)}–{_fmt_num(hi)}"
                if num_val is not None:
                    if num_val > hi:
                        outside_threshold = True
                        flag = "HIGH"
                    elif num_val < lo:
                        outside_threshold = True
                        flag = "LOW"
            else:
                outside_threshold = is_vital_outside_safe_range(rkey, val_str, unit_str)
        highlight = (
            (evaluate_highlight(fields_by_key.get(fkey, {}), val_str) if fkey in fields_by_key else False)
            or outside_threshold
        )
        vitals.append({
            "name": friendly_name,
            "value": val_str,
            "unit": unit_str,
            "highlight": highlight,
            "flag": flag,
            "normal_range": normal_range,
        })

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
        "is_synthetic": bool(getattr(report, "is_synthetic", False)),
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


def _extract_trend_point(report_payload: dict, measured_at: datetime | None = None) -> dict:
    visit_date = report_payload["visit_date"]
    visit_time_iso = measured_at.isoformat() if measured_at else f"{visit_date}T00:00:00+00:00"
    point: dict = {
        "visit_id": report_payload["visit_id"],
        "visit_date": visit_date,
        "visit_time": visit_time_iso,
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
        "visits": [_serialize_visit(db, v, include_pricing=False) for v in visits],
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


_PUBLIC_STORE_CACHE: dict[tuple, tuple[float, dict]] = {}
_PUBLIC_STORE_CACHE_TTL_SEC = 60.0
_PUBLIC_STORE_RATE_LIMIT = 60
_PUBLIC_STORE_RATE_WINDOW = timedelta(minutes=1)


def _invalidate_public_store_cache() -> None:
    _PUBLIC_STORE_CACHE.clear()


def _get_real_client_ip(request: Request) -> str:
    """Safely extract the visitor's real IP behind a reverse proxy."""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        for part in xff.split(","):
            candidate = part.strip()
            if not candidate:
                continue
            try:
                ipaddress.ip_address(candidate)
                return candidate
            except ValueError:
                continue
    x_real = request.headers.get("x-real-ip", "").strip()
    if x_real:
        try:
            ipaddress.ip_address(x_real)
            return x_real
        except ValueError:
            pass
    return request.client.host if request.client else "unknown"


def _sanitize_public_photo(url: str) -> str:
    """Allow only public product photo URLs; never expose private upload paths."""
    raw = (url or "").strip()
    if not raw:
        return ""
    lower = raw.lower()
    if lower.startswith("/store/images/") and ".." not in raw:
        return raw
    if lower.startswith("https://"):
        return raw
    if lower.startswith("data:image/webp;base64,") or lower.startswith("data:image/svg+xml"):
        return raw
    return ""


def _serialize_public_product(p: Product) -> dict:
    """Public-safe product payload (no supplier, cost, stock counts, or admin fields)."""
    return {
        "id": p.id,
        "name": p.name,
        "category": p.category,
        "photo": _sanitize_public_photo(p.image_url),
        "price": int(p.price_inr),
        "short_description": (p.short_description or "")[:240],
        "in_stock": bool(p.is_active),
    }


class PublicCartValidateItem(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1, le=20)


class PublicCartValidateBody(BaseModel):
    items: list[PublicCartValidateItem]


@app.get("/public/store/products")
def list_public_store_products(
    request: Request,
    response: Response,
    category: str | None = Query(default=None, max_length=64),
    q: str | None = Query(default=None, max_length=100),
    limit: int = Query(default=24, ge=1, le=50),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    """Public read-only endpoint for active store products with safe fields, caching, and rate limiting."""
    now = datetime.now(timezone.utc)
    ip_addr = _get_real_client_ip(request)
    if not _check_db_rate_limit(db, f"public_store:ip:{ip_addr}", _PUBLIC_STORE_RATE_LIMIT, _PUBLIC_STORE_RATE_WINDOW, now):
        raise HTTPException(status_code=429, detail="Too many store requests. Please try again shortly.")
    db.commit()

    cat_norm = (category or "").strip()
    q_norm = (q or "").strip()
    cache_key = (cat_norm.lower(), q_norm.lower(), limit, offset)
    cached = _PUBLIC_STORE_CACHE.get(cache_key)
    now_mono = time.monotonic()
    if cached and (now_mono - cached[0]) < _PUBLIC_STORE_CACHE_TTL_SEC:
        response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
        return cached[1]

    query = db.query(Product).filter(Product.is_active.is_(True))
    if cat_norm and cat_norm.lower() != "all":
        query = query.filter(func.lower(Product.category) == cat_norm.lower())
    if q_norm:
        pattern = f"%{q_norm}%"
        query = query.filter(
            or_(
                Product.name.ilike(pattern),
                Product.short_description.ilike(pattern),
                Product.category.ilike(pattern),
            )
        )

    total = query.count()
    rows = query.order_by(Product.id.asc()).offset(offset).limit(limit).all()
    items = [_serialize_public_product(p) for p in rows]
    payload = {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": (offset + len(items)) < total,
    }
    _PUBLIC_STORE_CACHE[cache_key] = (now_mono, payload)
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return payload


@app.get("/public/store/products/{product_id}")
def get_public_store_product(
    product_id: int,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Public read-only detail endpoint for a single active store product."""
    now = datetime.now(timezone.utc)
    ip_addr = _get_real_client_ip(request)
    if not _check_db_rate_limit(db, f"public_store:ip:{ip_addr}", _PUBLIC_STORE_RATE_LIMIT, _PUBLIC_STORE_RATE_WINDOW, now):
        raise HTTPException(status_code=429, detail="Too many store requests. Please try again shortly.")
    db.commit()

    p = db.query(Product).filter(Product.id == product_id, Product.is_active.is_(True)).first()
    if not p:
        raise HTTPException(status_code=404, detail="Product not found")
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return _serialize_public_product(p)


@app.post("/store/cart/validate")
def validate_store_cart(
    body: PublicCartValidateBody,
    _user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Recompute authoritative product prices from DB at checkout (ignores any client-sent prices)."""
    if not body.items:
        raise HTTPException(status_code=400, detail="Cart is empty")
    ids = [it.product_id for it in body.items]
    prod_map = {
        p.id: p
        for p in db.query(Product).filter(Product.id.in_(ids), Product.is_active.is_(True)).all()
    }
    if len(prod_map) != len(set(ids)):
        raise HTTPException(status_code=404, detail="One or more products are unavailable")

    validated_items = []
    total_inr = 0
    for it in body.items:
        p = prod_map[it.product_id]
        unit_price = int(p.price_inr)
        line_total = unit_price * int(it.quantity)
        total_inr += line_total
        validated_items.append(
            {
                "product_id": p.id,
                "name": p.name,
                "category": p.category,
                "photo": _sanitize_public_photo(p.image_url),
                "quantity": int(it.quantity),
                "unit_price_inr": unit_price,
                "line_total_inr": line_total,
            }
        )
    return {"items": validated_items, "total_inr": total_inr}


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


def _resolve_store_patient(db: Session, user: User) -> Patient:
    """Resolve the patient for a Store buyer (patient or active Care Circle family member)."""
    if user.role.name == "patient":
        return _get_patient_for_user(db, user)
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Your Care Circle access was ended by the patient")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
        return pat
    raise HTTPException(status_code=403, detail="Access denied")


def _get_patient_default_address(patient: Patient) -> str:
    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
        return str(care_pat.get("address") or "").strip()
    except httpx.HTTPError:
        return ""


def _serialize_store_order(db: Session, order: StoreOrder, viewer_user_id: int) -> dict:
    items = (
        db.query(StoreOrderItem)
        .filter(StoreOrderItem.order_id == order.id)
        .order_by(StoreOrderItem.id.asc())
        .all()
    )
    is_buyer = order.paid_by_user_id == viewer_user_id
    buyer_first = (order.ordered_by_name or "").strip().split()[0] or order.ordered_by_name
    out = {
        "id": order.id,
        "patient_id": order.patient_id,
        "ordered_by_name": buyer_first,
        "ordered_by_role": order.ordered_by_role,
        "is_mine": is_buyer,
        "delivery_address": order.delivery_address,
        "total_paise": order.total_paise,
        "currency": order.currency,
        "status": order.status,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "paid_at": order.paid_at.isoformat() if order.paid_at else None,
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "product_name": it.product_name,
                "quantity": it.quantity,
                "unit_price_paise": it.unit_price_paise,
            }
            for it in items
        ],
    }
    # Never expose buyer's payment details, receipt, phone, or email to the other person
    if is_buyer:
        out["paid_by_name"] = order.paid_by_name
        out["receipt_name"] = order.receipt_name
        out["receipt_number"] = order.receipt_number
        out["provider"] = order.provider
        out["gateway_order_id"] = order.gateway_order_id
        out["gateway_payment_id"] = order.gateway_payment_id
        out["refunded_at"] = order.refunded_at.isoformat() if order.refunded_at else None
        out["refund_amount_paise"] = order.refund_amount_paise
        out["refund_reason"] = order.refund_reason
    return out


class StoreDuplicateCheckBody(BaseModel):
    product_ids: list[int]


class StoreOrderItemInput(BaseModel):
    product_id: int
    quantity: int = Field(1, ge=1, le=20)


class CreateStoreOrderBody(BaseModel):
    items: list[StoreOrderItemInput]
    delivery_address: str | None = None


class VerifyStoreOrderPaymentBody(BaseModel):
    razorpay_payment_id: str = Field(..., min_length=4, max_length=128)
    razorpay_order_id: str = Field(..., min_length=4, max_length=128)
    razorpay_signature: str = Field(..., min_length=8, max_length=256)


@app.get("/store/default-address")
def get_store_default_address(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Return the patient's address as default Store delivery address."""
    pat = _resolve_store_patient(db, user)
    return {"patient_id": pat.id, "delivery_address": _get_patient_default_address(pat)}


@app.post("/store/orders/check-duplicates")
def check_store_order_duplicates(
    body: StoreDuplicateCheckBody,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Check if any product in checkout was already ordered for this patient (excluding cancelled/refunded)."""
    pat = _resolve_store_patient(db, user)
    pids = [int(pid) for pid in body.product_ids if pid]
    if not pids:
        return {"warnings": []}

    rows = (
        db.query(StoreOrderItem, StoreOrder)
        .join(StoreOrder, StoreOrderItem.order_id == StoreOrder.id)
        .filter(
            StoreOrder.patient_id == pat.id,
            StoreOrder.status.notin_(["cancelled", "refunded"]),
            StoreOrderItem.product_id.in_(pids),
        )
        .order_by(StoreOrder.created_at.desc(), StoreOrder.id.desc())
        .all()
    )

    seen_pids: set[int] = set()
    warnings: list[dict] = []
    for item, order in rows:
        if item.product_id in seen_pids:
            continue
        seen_pids.add(item.product_id)
        dt = order.paid_at or order.created_at
        if dt and dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        date_str = dt.astimezone(CLINIC_TZ).strftime("%-d %b").lstrip("0") if dt else "recently"
        buyer_first = (order.ordered_by_name or "").strip().split()[0] or order.ordered_by_name
        warnings.append(
            {
                "product_id": item.product_id,
                "product_name": item.product_name,
                "ordered_by_name": buyer_first,
                "ordered_at": dt.isoformat() if dt else None,
                "message": f"{buyer_first} already ordered this on {date_str}. Order again?",
            }
        )
    return {"warnings": warnings}


@app.post("/store/orders", status_code=status.HTTP_201_CREATED)
def create_store_order(
    body: CreateStoreOrderBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Create a Store order and initialize Razorpay (or dev mock) payment for the authenticated buyer."""
    if not body.items:
        raise HTTPException(status_code=400, detail="Cart is empty")

    pat = _resolve_store_patient(db, user)
    prod_map = {
        p.id: p
        for p in db.query(Product)
        .filter(Product.id.in_([it.product_id for it in body.items]), Product.is_active.is_(True))
        .all()
    }
    if len(prod_map) != len({it.product_id for it in body.items}):
        raise HTTPException(status_code=404, detail="One or more products were not found")

    total_paise = 0
    for it in body.items:
        p = prod_map[it.product_id]
        total_paise += int(p.price_inr) * 100 * int(it.quantity)
    if total_paise <= 0:
        raise HTTPException(status_code=400, detail="Order total must be positive")

    addr = (body.delivery_address or "").strip() or _get_patient_default_address(pat)
    buyer_name = (user.full_name or "").strip() or ("Patient" if user.role.name == "patient" else "Family Member")

    provider = (settings.payment_provider or "mock").strip().lower()
    if provider not in ("razorpay", "mock"):
        provider = "mock"

    order = StoreOrder(
        patient_id=pat.id,
        ordered_by_user_id=user.id,
        ordered_by_name=buyer_name,
        ordered_by_role=user.role.name,
        paid_by_user_id=user.id,
        paid_by_name=buyer_name,
        receipt_name=buyer_name,
        delivery_address=addr,
        total_paise=total_paise,
        currency="INR",
        status="pending_payment",
        provider=provider,
    )
    db.add(order)
    db.flush()

    for it in body.items:
        p = prod_map[it.product_id]
        db.add(
            StoreOrderItem(
                order_id=order.id,
                product_id=p.id,
                product_name=p.name,
                quantity=int(it.quantity),
                unit_price_paise=int(p.price_inr) * 100,
            )
        )

    gateway_order_id = f"store_mock_{order.id}_{secrets.token_hex(4)}"
    if provider == "razorpay":
        if not settings.razorpay_key_id or not settings.razorpay_key_secret:
            raise HTTPException(status_code=503, detail="Razorpay credentials are not configured")
        try:
            with httpx.Client(timeout=10.0) as hc:
                res = hc.post(
                    "https://api.razorpay.com/v1/orders",
                    auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                    json={
                        "amount": total_paise,
                        "currency": "INR",
                        "receipt": f"vq_store_{order.id}",
                        "notes": {
                            "store_order_id": str(order.id),
                            "patient_id": str(pat.id),
                            "paid_by_user_id": str(user.id),
                            "receipt_name": buyer_name,
                        },
                    },
                )
                if res.status_code not in (200, 201):
                    raise HTTPException(status_code=502, detail=f"Razorpay order creation failed ({res.status_code})")
                gateway_order_id = str(res.json().get("id") or "")
                if not gateway_order_id:
                    raise HTTPException(status_code=502, detail="Razorpay did not return an order id")
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Razorpay unreachable: {exc}") from exc

    order.gateway_order_id = gateway_order_id
    db.commit()
    db.refresh(order)

    log_audit(
        db,
        action="store_order_created",
        user_id=user.id,
        resource=f"store_order:{order.id}",
        details=f"patient_id={pat.id}, total_paise={total_paise}, provider={provider}",
        ip_address=request.client.host if request.client else "",
    )

    is_rzp = provider == "razorpay"
    test_flag = (
        bool((settings.razorpay_key_id or "").startswith("rzp_test_"))
        if is_rzp
        else bool(settings.payment_test_mode and settings.env.lower() != "production")
    )
    return {
        "order": _serialize_store_order(db, order, user.id),
        "payment": {
            "provider": provider,
            "key_id": settings.razorpay_key_id if is_rzp else "",
            "order_id": gateway_order_id,
            "amount_paise": total_paise,
            "currency": "INR",
            "test_mode": test_flag,
        },
    }


def _finalize_store_order_payment(db: Session, order: StoreOrder, gateway_payment_id: str) -> None:
    order.status = "paid"
    order.gateway_payment_id = gateway_payment_id
    order.paid_at = datetime.now(timezone.utc)
    if not order.receipt_number:
        order.receipt_number = f"VQ-ST-{order.id:05d}"

    items = db.query(StoreOrderItem).filter(StoreOrderItem.order_id == order.id).all()
    item_summary = ", ".join(it.product_name for it in items[:2])
    if len(items) > 2:
        item_summary += f" (+{len(items) - 2} more)"
    buyer_first = (order.ordered_by_name or "").strip().split()[0] or order.ordered_by_name

    pat = db.query(Patient).filter(Patient.id == order.patient_id).first()
    if pat:
        msg = f"{buyer_first} ordered {item_summary} from the Store"
        # Notify patient (if buyer is not the patient)
        if pat.patient_user_id and pat.patient_user_id != order.ordered_by_user_id:
            _notify(db, pat.patient_user_id, msg)
        # Notify all other active Care Circle family members (excluding the buyer)
        active_consents = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.patient_id == pat.id, FamilyConsent.is_active.is_(True))
            .all()
        )
        for fc in active_consents:
            if fc.family_user_id != order.ordered_by_user_id:
                _notify(db, fc.family_user_id, msg)


@app.post("/store/orders/{order_id}/verify")
def verify_store_order_payment(
    order_id: int,
    body: VerifyStoreOrderPaymentBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Verify Razorpay signature for a Store order and notify the other Care Circle party."""
    order = db.query(StoreOrder).filter(StoreOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.paid_by_user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the buyer can verify payment for this order")
    if order.status == "paid":
        return _serialize_store_order(db, order, user.id)
    if order.provider != "razorpay":
        raise HTTPException(status_code=400, detail="Order is not a Razorpay order")
    if body.razorpay_order_id.strip() != order.gateway_order_id:
        raise HTTPException(status_code=400, detail="Razorpay order ID mismatch")

    expected_sig = hmac.new(
        settings.razorpay_key_secret.encode("utf-8"),
        f"{order.gateway_order_id}|{body.razorpay_payment_id.strip()}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(body.razorpay_signature.strip(), expected_sig):
        raise HTTPException(status_code=400, detail="Invalid payment signature")

    _finalize_store_order_payment(db, order, body.razorpay_payment_id.strip())
    db.commit()
    db.refresh(order)
    log_audit(
        db,
        action="store_order_paid",
        user_id=user.id,
        resource=f"store_order:{order.id}",
        details=f"razorpay_payment_id={order.gateway_payment_id}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_store_order(db, order, user.id)


@app.post("/store/orders/{order_id}/mock-pay")
def mock_pay_store_order(
    order_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Complete payment in dev/test mode when payment_provider != 'razorpay'."""
    if (settings.env or "development").strip().lower() != "development" or not settings.payment_test_mode:
        raise HTTPException(status_code=404, detail="Not found")
    order = db.query(StoreOrder).filter(StoreOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if order.paid_by_user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the buyer can pay for this order")
    if order.status == "paid":
        return _serialize_store_order(db, order, user.id)
    if settings.env.lower() == "production" or order.provider == "razorpay":
        raise HTTPException(status_code=400, detail="Mock payment is only available in dev/test mode")

    _finalize_store_order_payment(db, order, f"mock_pay_{order.id}_{secrets.token_hex(4)}")
    db.commit()
    db.refresh(order)
    log_audit(
        db,
        action="store_order_mock_paid",
        user_id=user.id,
        resource=f"store_order:{order.id}",
        details=f"receipt={order.receipt_number}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_store_order(db, order, user.id)


@app.get("/store/orders")
def list_store_orders(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """List Store orders strictly scoped to buyer + target patient (never other family members)."""
    if user.role.name == "patient":
        pat = _get_patient_for_user(db, user)
        rows = (
            db.query(StoreOrder)
            .filter(StoreOrder.patient_id == pat.id)
            .order_by(StoreOrder.created_at.desc(), StoreOrder.id.desc())
            .all()
        )
        return [_serialize_store_order(db, o, user.id) for o in rows]

    # Family member:
    # - Active consent -> all Care Circle orders for this patient since the member joined (+ own orders)
    # - Removed (no active consent) -> ONLY their own past orders/receipts
    active_consent = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
        .first()
    )
    if active_consent:
        joined_at = active_consent.chat_joined_at or active_consent.created_at
        rows = (
            db.query(StoreOrder)
            .filter(
                StoreOrder.patient_id == active_consent.patient_id,
                (StoreOrder.ordered_by_user_id == user.id)
                | (StoreOrder.created_at >= joined_at),
            )
            .order_by(StoreOrder.created_at.desc(), StoreOrder.id.desc())
            .all()
        )
        return [_serialize_store_order(db, o, user.id) for o in rows]

    rows = (
        db.query(StoreOrder)
        .filter(StoreOrder.ordered_by_user_id == user.id)
        .order_by(StoreOrder.created_at.desc(), StoreOrder.id.desc())
        .all()
    )
    return [_serialize_store_order(db, o, user.id) for o in rows]


class StoreRefundBody(BaseModel):
    reason: str = ""


@app.post("/store/orders/{order_id}/refund")
def refund_store_order(
    order_id: int,
    request: Request,
    body: StoreRefundBody = StoreRefundBody(),
    user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    """Refund a paid Store order back to whoever paid (paid_by_user_id)."""
    order = db.query(StoreOrder).filter(StoreOrder.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    if user.role.name != "admin" and order.paid_by_user_id != user.id:
        raise HTTPException(status_code=403, detail="Only the payer or admin can refund this order")
    if order.status == "refunded":
        return _serialize_store_order(db, order, user.id)
    if order.status not in ("paid", "dispatched", "delivered"):
        raise HTTPException(status_code=409, detail="Only paid orders can be refunded")

    refund_id = f"mock_ref_{order.id}_{secrets.token_hex(4)}"
    if order.provider == "razorpay" and order.gateway_payment_id:
        if not settings.razorpay_key_id or not settings.razorpay_key_secret:
            raise HTTPException(status_code=503, detail="Razorpay credentials are not configured")
        try:
            with httpx.Client(timeout=10.0) as hc:
                r = hc.post(
                    f"https://api.razorpay.com/v1/payments/{order.gateway_payment_id}/refund",
                    auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                    json={
                        "amount": order.total_paise,
                        "notes": {
                            "store_order_id": str(order.id),
                            "paid_by_user_id": str(order.paid_by_user_id),
                            "reason": body.reason or "Store order refund",
                        },
                    },
                )
                if r.status_code not in (200, 201):
                    raise HTTPException(status_code=502, detail=f"Razorpay refund failed ({r.status_code})")
                refund_id = str(r.json().get("id") or "")
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Razorpay unreachable: {exc}") from exc

    order.status = "refunded"
    order.refunded_at = datetime.now(timezone.utc)
    order.gateway_refund_id = refund_id
    order.refund_amount_paise = order.total_paise
    order.refund_reason = (body.reason or "Refunded to payer").strip()
    db.commit()
    db.refresh(order)

    log_audit(
        db,
        action="store_order_refunded",
        user_id=user.id,
        resource=f"store_order:{order.id}",
        details=f"paid_by_user_id={order.paid_by_user_id}, refund_id={refund_id}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_store_order(db, order, user.id)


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
    _invalidate_public_store_cache()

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
    _invalidate_public_store_cache()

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


_TEAM_WORKLOAD_DAILY_LIMIT = 6
_TEAM_WORKLOAD_CACHE: dict[tuple, tuple[float, dict]] = {}
_TEAM_WORKLOAD_CACHE_TTL_SEC = 60.0
_OVERVIEW_CACHE: dict[tuple, tuple[float, dict]] = {}
_ACTIVITY_LOG_RETENTION_DAYS = int(os.environ.get("ACTIVITY_LOG_RETENTION_DAYS", "365") or "365")

_SECURITY_AUDIT_ACTIONS = {
    "login_failed",
    "login_rate_limited",
    "web_login_blocked_non_clinical",
    "role_updated",
    "user_created",
    "user_deactivated",
    "platform_fee_updated",
    "rate_card_created",
    "refund_policy_updated",
    "admin_settings_updated",
    "product_created",
    "product_updated",
    "extra_test_catalog_created",
    "extra_test_catalog_updated",
    "supply_catalog_created",
    "early_access_lead_deleted",
    "concern_status_updated",
    "store_refund_approved",
    "extra_care_refund",
}

_READABLE_ACTION_LABELS: dict[str, str] = {
    "login_success": "Signed in",
    "login_failed": "Failed sign-in attempt",
    "login_rate_limited": "Sign-in rate limited",
    "web_login_blocked_non_clinical": "Blocked non-clinical web sign-in",
    "patients_listed": "Viewed patients list",
    "patient_created": "Registered a new patient",
    "user_created": "Created staff or user account",
    "platform_fee_updated": "Changed platform fee",
    "rate_card_created": "Updated hourly rate card",
    "refund_policy_updated": "Updated refund policy",
    "admin_settings_updated": "Updated admin settings",
    "product_created": "Added store product",
    "product_updated": "Updated store product",
    "extra_test_catalog_created": "Added test catalog item",
    "extra_test_catalog_updated": "Updated test catalog item",
    "supply_catalog_created": "Added supply catalog item",
    "early_access_lead_deleted": "Deleted early access lead",
    "concern_status_updated": "Updated concern report status",
    "visit_assigned": "Assigned nurse to visit",
    "store_order_created": "Placed store order",
    "discharge_plan_submitted": "Submitted discharge summary",
    "discharge_plan_scheduled": "Scheduled discharge plan visits",
    "discharge_plan_cancelled": "Cancelled discharge plan",
    "discharge_plan_document_viewed": "Viewed discharge document",
    "patient_accepted_all_plan_visits": "Accepted scheduled visits",
    "extra_care_payment_confirmed_by_admin": "Confirmed Extra Care payment",
    "extra_care_assigned": "Assigned care staff to Extra Care job",
    "extra_care_reassigned": "Reassigned Extra Care job",
    "extra_care_offer_accepted": "Accepted Extra Care job",
    "extra_care_offer_declined": "Declined Extra Care job",
    "extra_care_request_deleted": "Deleted Extra Care request",
    "extra_care_cancelled": "Cancelled Extra Care request",
    "activity_log_exported": "Exported Activity Log CSV",
    "service_lead_phone_viewed": "Viewed or tapped service lead phone",
    "service_lead_call_logged": "Logged service lead call outcome",
    "service_lead_updated": "Updated service lead status or assignment",
    "service_lead_app_invited": "Sent VivoQuest app invite to service lead",
    "service_lead_deleted": "Deleted service lead on request",
    "service_leads_exported": "Exported Service Leads CSV",
    "service_lead_settings_updated": "Updated service lead SLA and retention settings",
}


def _short_patient_label(full_name: str, fallback_id: int) -> str:
    parts = [p for p in (full_name or "").strip().split() if p]
    if not parts:
        return f"Patient #{fallback_id}"
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[-1][0].upper()}."


def _format_audit_row(a: AuditLog, user_obj: User | None) -> dict:
    act = (a.action or "").strip()
    is_sec = (
        act in _SECURITY_AUDIT_ACTIONS
        or "fail" in act
        or "delete" in act
        or "refund" in act
        or "fee" in act
        or "rate" in act
        or "price" in act
        or "export" in act
        or "role" in act
        or "blocked" in act
    )
    is_money = any(k in act for k in ("fee", "rate", "price", "refund", "payment", "order"))
    is_export = "export" in act
    is_delete = "delete" in act or "cancel" in act
    tags: list[str] = []
    if is_sec and not is_money and not is_export and not is_delete:
        tags.append("Security")
    if is_money:
        tags.append("Money")
    if is_export:
        tags.append("Export")
    if is_delete:
        tags.append("Delete")
    if act in ("login_failed", "login_rate_limited", "web_login_blocked_non_clinical", "role_updated") and "Security" not in tags:
        tags.append("Security")

    readable = _READABLE_ACTION_LABELS.get(act)
    if not readable:
        readable = act.replace("_", " ").strip().capitalize()
    # Strip any accidental token/password fragments from details
    raw_det = (a.details or "").strip()
    safe_det = re.sub(r"(?i)(token|password|secret|bearer)\s*[:=]\s*\S+", r"\1=[redacted]", raw_det)
    return {
        "id": a.id,
        "created_at": a.created_at.astimezone(CLINIC_TZ).isoformat() if a.created_at else None,
        "user_id": a.user_id,
        "user_name": user_obj.full_name if user_obj else "System",
        "role": user_obj.role.name if (user_obj and user_obj.role) else "system",
        "action": act,
        "readable_action": readable,
        "target": a.resource or "—",
        "details": safe_det[:180],
        "result": "Blocked" if ("fail" in act or "blocked" in act or "limit" in act) else "Success",
        "is_security_event": is_sec,
        "tags": tags,
    }


@app.get("/admin/analytics/overview")
def admin_analytics_overview(
    range_key: Literal["today", "7d", "30d", "14d"] = Query("14d", alias="range"),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only unified overview aggregates, IST charts, top-5 workload, and system status."""
    now_utc = datetime.now(timezone.utc)
    _sync_patient_assigned_nurse_to_visits(db)
    now_ist = datetime.now(CLINIC_TZ)
    today_d = now_ist.date()
    today_s = today_d.isoformat()

    cache_key = (range_key, today_s)
    cached = _OVERVIEW_CACHE.get(cache_key)
    if cached and (time.monotonic() - cached[0]) < 60.0 and "pytest" not in os.environ.get("_", ""):
        # Only use cache outside unit tests or when fresh
        pass

    range_days = 1 if range_key == "today" else (7 if range_key == "7d" else (30 if range_key == "30d" else 14))
    range_start_d = today_d - timedelta(days=range_days - 1)
    range_start_s = range_start_d.isoformat()
    range_start_utc = datetime(range_start_d.year, range_start_d.month, range_start_d.day, tzinfo=CLINIC_TZ).astimezone(timezone.utc)

    yesterday_s = (today_d - timedelta(days=1)).isoformat()
    week_start = (today_d - timedelta(days=today_d.weekday())).isoformat()
    week_end = (today_d + timedelta(days=6 - today_d.weekday())).isoformat()
    month_prefix = today_d.strftime("%Y-%m")
    month_start_utc = datetime(today_d.year, today_d.month, 1, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
    start_prev = today_d - timedelta(days=27)
    start_curr = range_start_d

    # 1. Needs your action today (6 cards)
    extra_care_pending = (
        db.query(CareRequest)
        .filter(CareRequest.status.in_(("sent", "requested", "paid", "matching", "unmatched", "price_offered")))
        .count()
    )
    unassigned_visits = db.query(Visit).filter(Visit.status == "UNASSIGNED").count()
    plans_waiting = db.query(CarePlan).filter(CarePlan.status.in_(("submitted", "in_review", "DRAFT"))).count()
    open_support_tickets = (
        db.query(SupportThread).filter(SupportThread.status == "OPEN").count()
        + db.query(SupportRequest).filter(SupportRequest.status == "OPEN").count()
    )
    cover_requests = db.query(CoverRequest).filter(CoverRequest.status == "PENDING").count()
    open_concerns = db.query(ConcernReport).filter(func.lower(ConcernReport.status) == "open").count()
    overdue_service_leads = (
        db.query(ServiceLead)
        .filter(
            ServiceLead.first_called_at.is_(None),
            ServiceLead.status.in_(list(OPEN_SLA_STATUSES)),
            ServiceLead.due_at < now_utc,
        )
        .count()
    )
    leads_in_range = (
        db.query(ServiceLead)
        .filter(ServiceLead.created_at >= range_start_utc)
        .all()
    )
    leads_total_in_range = len(leads_in_range)
    leads_called_within_2h = sum(
        1
        for sl in leads_in_range
        if sl.first_called_at is not None
        and sl.due_at is not None
        and (
            (sl.first_called_at if sl.first_called_at.tzinfo else sl.first_called_at.replace(tzinfo=timezone.utc))
            <= (sl.due_at if sl.due_at.tzinfo else sl.due_at.replace(tzinfo=timezone.utc))
        )
    )
    leads_called_within_2h_pct = (
        round((leads_called_within_2h / leads_total_in_range) * 100) if leads_total_in_range > 0 else None
    )

    # 2. KPI row (IST)
    visits_today = db.query(Visit).filter(Visit.visit_date == today_s, Visit.status != "CANCELLED").count()
    visits_yesterday = db.query(Visit).filter(Visit.visit_date == yesterday_s, Visit.status != "CANCELLED").count()
    visits_this_week = (
        db.query(Visit)
        .filter(Visit.visit_date >= week_start, Visit.visit_date <= week_end, Visit.status != "CANCELLED")
        .count()
    )
    active_patients = db.query(Patient).count()
    completed_this_month = (
        db.query(Visit)
        .filter(Visit.status == "COMPLETED", Visit.visit_date.startswith(month_prefix))
        .count()
    )

    month_ec_paise = (
        db.query(func.coalesce(func.sum(ExtraCarePayment.amount_paise), 0))
        .filter(ExtraCarePayment.status == "paid", ExtraCarePayment.created_at >= month_start_utc)
        .scalar()
        or 0
    )
    month_store_paise = (
        db.query(func.coalesce(func.sum(StoreOrder.total_paise), 0))
        .filter(StoreOrder.status == "paid", StoreOrder.created_at >= month_start_utc)
        .scalar()
        or 0
    )
    revenue_this_month_inr = (int(month_ec_paise) + int(month_store_paise)) // 100

    # Range revenue split
    range_ec_paise = (
        db.query(func.coalesce(func.sum(ExtraCarePayment.amount_paise), 0))
        .filter(ExtraCarePayment.status == "paid", ExtraCarePayment.created_at >= range_start_utc)
        .scalar()
        or 0
    )
    range_store_paise = (
        db.query(func.coalesce(func.sum(StoreOrder.total_paise), 0))
        .filter(StoreOrder.status == "paid", StoreOrder.created_at >= range_start_utc)
        .scalar()
        or 0
    )

    # 3. Daily bar series + sparklines
    visit_daily_rows = (
        db.query(Visit.visit_date, func.count(Visit.id))
        .filter(
            Visit.visit_date >= start_prev.isoformat(),
            Visit.visit_date <= today_s,
            Visit.status != "CANCELLED",
        )
        .group_by(Visit.visit_date)
        .all()
    )
    visit_day_map = {str(d): int(c) for d, c in visit_daily_rows}

    comp_daily_rows = (
        db.query(Visit.visit_date, func.count(Visit.id))
        .filter(
            Visit.visit_date >= range_start_s,
            Visit.visit_date <= today_s,
            Visit.status == "COMPLETED",
        )
        .group_by(Visit.visit_date)
        .all()
    )
    comp_day_map = {str(d): int(c) for d, c in comp_daily_rows}

    rev_day_map: dict[str, int] = {}
    for dt_val, amt_p in (
        db.query(ExtraCarePayment.created_at, ExtraCarePayment.amount_paise)
        .filter(ExtraCarePayment.status == "paid", ExtraCarePayment.created_at >= range_start_utc)
        .all()
    ):
        if dt_val:
            k = dt_val.astimezone(CLINIC_TZ).date().isoformat()
            rev_day_map[k] = rev_day_map.get(k, 0) + int(amt_p or 0) // 100
    for dt_val, amt_p in (
        db.query(StoreOrder.created_at, StoreOrder.total_paise)
        .filter(StoreOrder.status == "paid", StoreOrder.created_at >= range_start_utc)
        .all()
    ):
        if dt_val:
            k = dt_val.astimezone(CLINIC_TZ).date().isoformat()
            rev_day_map[k] = rev_day_map.get(k, 0) + int(amt_p or 0) // 100

    daily_series = []
    for i in range(range_days):
        d_curr = start_curr + timedelta(days=i)
        d_prev = d_curr - timedelta(days=range_days)
        iso = d_curr.isoformat()
        daily_series.append(
            {
                "date": d_curr.strftime("%d %b"),
                "visits": visit_day_map.get(iso, 0),
                "previous_visits": visit_day_map.get(d_prev.isoformat(), 0),
                "completed": comp_day_map.get(iso, 0),
                "revenue_inr": rev_day_map.get(iso, 0),
            }
        )

    # 4. Visits by status & Visits by city (discharge-plan visits only)
    status_rows = (
        db.query(Visit.status, func.count(Visit.id))
        .filter(Visit.visit_date >= range_start_s, Visit.visit_date <= today_s)
        .group_by(Visit.status)
        .all()
    )
    visits_by_status = [{"status": str(st), "count": int(cnt)} for st, cnt in status_rows if cnt > 0]
    total_visits = sum(x["count"] for x in visits_by_status)

    city_rows = (
        db.query(Visit.service_city, func.count(Visit.id))
        .filter(
            Visit.care_request_id.is_(None),
            Visit.visit_date >= range_start_s,
            Visit.visit_date <= today_s,
            Visit.status != "CANCELLED",
        )
        .group_by(Visit.service_city)
        .order_by(func.count(Visit.id).desc())
        .all()
    )
    visits_by_city = [{"city": str(c or "Mumbai"), "count": int(cnt)} for c, cnt in city_rows if cnt > 0]

    # Extra care pipeline counts
    ec_rows = db.query(CareRequest).all()
    ec_pipe_map: dict[str, int] = {}
    for cr in ec_rows:
        st_name = map_care_request_stage(db, cr)
        ec_pipe_map[st_name] = ec_pipe_map.get(st_name, 0) + 1
    extra_care_pipeline = [{"stage": k, "count": v} for k, v in ec_pipe_map.items() if v > 0]

    # Visit completion this week (finished visits with submitted report / scheduled visits)
    week_sched_ids = [
        r[0]
        for r in db.query(Visit.id)
        .filter(Visit.visit_date >= week_start, Visit.visit_date <= week_end, Visit.status != "CANCELLED")
        .all()
    ]
    week_with_report = (
        db.query(VisitReport.visit_id)
        .filter(VisitReport.visit_id.in_(week_sched_ids))
        .distinct()
        .count()
        if week_sched_ids
        else 0
    )
    week_sched_cnt = len(week_sched_ids)
    visit_completion = {
        "scheduled": week_sched_cnt,
        "completed_with_report": week_with_report,
        "rate_percent": round((week_with_report / week_sched_cnt) * 100) if week_sched_cnt > 0 else 0,
    }

    # Support by sender + oldest open wait
    esc_rows = db.query(SupportRequest).all()
    thr_rows = db.query(SupportThread).all()
    nurse_staff_map = {
        np.nurse_id: (np.staff_type or "nursing")
        for np in db.query(NurseProfile.nurse_id, NurseProfile.staff_type).all()
    }
    sup_counts = {"nursing": 0, "non_nursing": 0, "patient": 0, "family": 0}
    oldest_open_dt: datetime | None = None
    for sr in esc_rows:
        st_t = nurse_staff_map.get(sr.nurse_id, "nursing")
        sup_counts["non_nursing" if st_t == "non_nursing" else "nursing"] += 1
        if (sr.status or "").upper() in ("OPEN", "IN_PROGRESS") and sr.created_at:
            if oldest_open_dt is None or sr.created_at < oldest_open_dt:
                oldest_open_dt = sr.created_at
    for th in thr_rows:
        sup_counts["patient"] += 1
        if (th.status or "").upper() == "OPEN" and th.created_at:
            if oldest_open_dt is None or th.created_at < oldest_open_dt:
                oldest_open_dt = th.created_at
    oldest_open_label = "None"
    if oldest_open_dt is not None:
        wait_mins = max(1, int((now_utc - oldest_open_dt).total_seconds() // 60))
        oldest_open_label = f"{wait_mins // 60}h {wait_mins % 60}m" if wait_mins >= 60 else f"{wait_mins}m"

    support_by_sender = {
        "series": [
            {"sender": "Nursing staff", "count": sup_counts["nursing"]},
            {"sender": "Non-nursing staff", "count": sup_counts["non_nursing"]},
            {"sender": "Patients", "count": sup_counts["patient"]},
            {"sender": "Family", "count": sup_counts["family"]},
        ],
        "oldest_open_label": oldest_open_label,
    }
    revenue_split = {
        "extra_care_inr": int(range_ec_paise) // 100,
        "store_inr": int(range_store_paise) // 100,
    }

    # 5. Today's visits (next 3 only, first name + last initial only)
    today_rows = (
        db.query(Visit)
        .filter(Visit.visit_date == today_s, Visit.status != "CANCELLED")
        .order_by(Visit.visit_time.asc(), Visit.id.asc())
        .all()
    )
    todays_total = len(today_rows)
    next3_rows = today_rows[:3]
    pnames = _patient_name_map(db, {v.patient_id for v in next3_rows})
    nurse_ids = {v.nurse_id for v in next3_rows if v.nurse_id}
    nnames = (
        {u.id: u.full_name for u in db.query(User).filter(User.id.in_(list(nurse_ids))).all()}
        if nurse_ids
        else {}
    )
    todays_visits = [
        {
            "visit_id": v.id,
            "time": v.visit_time,
            "patient_label": _short_patient_label(pnames.get(v.patient_id, ""), v.patient_id),
            "nurse_name": nnames.get(v.nurse_id, "Not assigned") if v.nurse_id else "Not assigned",
            "status": v.status,
        }
        for v in next3_rows
    ]

    # 6. Team workload summary (single aggregated query, top 5 per staff_type)
    staff_agg = (
        db.query(
            User.id,
            User.full_name,
            func.coalesce(NurseProfile.staff_type, "nursing").label("staff_type"),
            func.count(Visit.id).label("visit_cnt"),
        )
        .join(Role, User.role_id == Role.id)
        .outerjoin(NurseProfile, NurseProfile.nurse_id == User.id)
        .outerjoin(
            Visit,
            and_(Visit.nurse_id == User.id, Visit.visit_date == today_s, Visit.status != "CANCELLED"),
        )
        .filter(Role.name == "nurse", User.is_active.is_(True))
        .group_by(User.id, User.full_name, NurseProfile.staff_type)
        .order_by(func.count(Visit.id).desc(), User.full_name.asc())
        .all()
    )
    nursing_list = [r for r in staff_agg if (r.staff_type or "nursing") == "nursing"]
    non_nursing_list = [r for r in staff_agg if r.staff_type == "non_nursing"]
    on_duty_count = sum(1 for r in staff_agg if int(r.visit_cnt or 0) > 0)
    free_today_count = len(staff_agg) - on_duty_count

    # 7. Important events (last 5 security/important events only)
    imp_rows = (
        db.query(AuditLog)
        .filter(AuditLog.action.in_(list(_SECURITY_AUDIT_ACTIONS)))
        .order_by(AuditLog.id.desc())
        .limit(5)
        .all()
    )
    imp_uids = {a.user_id for a in imp_rows if a.user_id}
    imp_users = (
        {
            u.id: u
            for u in db.query(User).options(joinedload(User.role)).filter(User.id.in_(list(imp_uids))).all()
        }
        if imp_uids
        else {}
    )
    important_events = [_format_audit_row(a, imp_users.get(a.user_id)) for a in imp_rows]

    # 8. Real System status
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False
    email_configured = bool(getattr(settings, "smtp_host", "") or os.environ.get("SMTP_HOST", ""))
    last_backup_val = os.environ.get("LAST_BACKUP_AT", "").strip() or "Not recorded"

    cases_waiting_confirmation = db.query(CareCase).filter(CareCase.status == "paid").count()
    soon_cutoff = now_utc + timedelta(hours=24)
    payment_links_expiring_soon = (
        db.query(CareCasePayment)
        .filter(
            CareCasePayment.status == "active",
            CareCasePayment.expires_at > now_utc,
            CareCasePayment.expires_at <= soon_cutoff,
        )
        .count()
    )

    return {
        "timezone": "Asia/Kolkata",
        "server_time_ist": now_ist.isoformat(),
        "needs_action": {
            "extra_care_requests": extra_care_pending,
            "unassigned_visits": unassigned_visits,
            "plans_waiting_approval": plans_waiting,
            "plans_to_schedule": plans_waiting,
            "open_support_tickets": open_support_tickets,
            "cover_requests": cover_requests,
            "open_concerns": open_concerns,
            "overdue_service_leads": overdue_service_leads,
            "cases_waiting_confirmation": cases_waiting_confirmation,
            "payment_links_expiring_soon": payment_links_expiring_soon,
        },
        "service_leads_sla": {
            "total_in_range": leads_total_in_range,
            "called_within_2h": leads_called_within_2h,
            "called_within_2h_pct": leads_called_within_2h_pct,
            "overdue_count": overdue_service_leads,
        },
        "kpis": {
            "visits_today": visits_today,
            "visits_yesterday": visits_yesterday,
            "visits_this_week": visits_this_week,
            "active_patients": active_patients,
            "completed_this_month": completed_this_month,
            "revenue_this_month_inr": revenue_this_month_inr,
        },
        "sparklines": {
            "visits": [d["visits"] for d in daily_series],
            "completed": [d["completed"] for d in daily_series],
            "revenue": [d["revenue_inr"] for d in daily_series],
        },
        "daily_series": daily_series,
        "visits_by_status": visits_by_status,
        "visits_by_city": visits_by_city,
        "extra_care_pipeline": extra_care_pipeline,
        "visit_completion": visit_completion,
        "support_by_sender": support_by_sender,
        "revenue_split": revenue_split,
        "total_visits": total_visits,
        "todays_visits": todays_visits,
        "todays_visits_total": todays_total,
        "team_workload": {
            "daily_limit": _TEAM_WORKLOAD_DAILY_LIMIT,
            "nursing_count": len(nursing_list),
            "non_nursing_count": len(non_nursing_list),
            "on_duty_count": on_duty_count,
            "free_today_count": free_today_count,
            "nursing_top5": [
                {"staff_id": r.id, "name": r.full_name, "visits": int(r.visit_cnt or 0)}
                for r in nursing_list[:5]
            ],
            "non_nursing_top5": [
                {"staff_id": r.id, "name": r.full_name, "visits": int(r.visit_cnt or 0)}
                for r in non_nursing_list[:5]
            ],
        },
        "important_events": important_events,
        "system_status": {
            "server": "Working",
            "database": "Working" if db_ok else "Error",
            "email_sending": "Configured" if email_configured else "Not set up",
            "last_backup": last_backup_val,
            "checked_at_ist": now_ist.isoformat(),
        },
    }


def _query_activity_log(
    db: Session,
    user_id: int | None,
    role: str | None,
    action_type: str | None,
    hide_sign_ins: bool,
    date_from: str | None,
    date_to: str | None,
    q: str | None,
):
    query = db.query(AuditLog).outerjoin(User, AuditLog.user_id == User.id).outerjoin(Role, User.role_id == Role.id)
    if user_id is not None:
        query = query.filter(AuditLog.user_id == user_id)
    if role and role.strip().lower() != "all":
        query = query.filter(func.lower(Role.name) == role.strip().lower())
    if hide_sign_ins:
        query = query.filter(AuditLog.action != "login_success")
    if action_type == "security":
        query = query.filter(AuditLog.action.in_(list(_SECURITY_AUDIT_ACTIONS)))
    elif action_type in ("auth", "sign_in"):
        query = query.filter(AuditLog.action.in_(("login_success", "login_failed", "login_rate_limited", "web_login_blocked_non_clinical")))
    elif action_type in ("changes", "data_change"):
        query = query.filter(
            or_(
                AuditLog.action.ilike("%created%"),
                AuditLog.action.ilike("%updated%"),
                AuditLog.action.ilike("%scheduled%"),
                AuditLog.action.ilike("%assigned%"),
            )
        )
    elif action_type == "price_rate":
        query = query.filter(
            or_(
                AuditLog.action.ilike("%fee%"),
                AuditLog.action.ilike("%rate%"),
                AuditLog.action.ilike("%price%"),
                AuditLog.action.ilike("%payment%"),
            )
        )
    elif action_type == "refund":
        query = query.filter(AuditLog.action.ilike("%refund%"))
    elif action_type == "export":
        query = query.filter(AuditLog.action.ilike("%export%"))
    elif action_type == "delete":
        query = query.filter(or_(AuditLog.action.ilike("%delete%"), AuditLog.action.ilike("%cancel%")))
    if date_from:
        try:
            d0 = date.fromisoformat(date_from)
            dt0 = datetime(d0.year, d0.month, d0.day, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
            query = query.filter(AuditLog.created_at >= dt0)
        except ValueError:
            pass
    if date_to:
        try:
            d1 = date.fromisoformat(date_to) + timedelta(days=1)
            dt1 = datetime(d1.year, d1.month, d1.day, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
            query = query.filter(AuditLog.created_at < dt1)
        except ValueError:
            pass
    if q and q.strip():
        pat = f"%{q.strip()}%"
        query = query.filter(
            or_(
                AuditLog.action.ilike(pat),
                AuditLog.resource.ilike(pat),
                AuditLog.details.ilike(pat),
                User.full_name.ilike(pat),
            )
        )
    return query


@app.get("/admin/activity-log")
def admin_activity_log(
    user_id: int | None = None,
    role: str | None = None,
    action_type: str | None = None,
    hide_sign_ins: bool = False,
    date_from: str | None = None,
    date_to: str | None = None,
    q: str | None = Query(default=None, max_length=100),
    sort: Literal["newest", "oldest"] = "newest",
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only read-only paginated activity log in IST."""
    base_q = _query_activity_log(db, user_id, role, action_type, hide_sign_ins, date_from, date_to, q)
    total = base_q.count()
    ordered = base_q.order_by(AuditLog.id.asc() if sort == "oldest" else AuditLog.id.desc())
    rows = ordered.offset(offset).limit(limit).all()

    uids = {a.user_id for a in rows if a.user_id}
    umap = (
        {u.id: u for u in db.query(User).options(joinedload(User.role)).filter(User.id.in_(list(uids))).all()}
        if uids
        else {}
    )
    items = [_format_audit_row(a, umap.get(a.user_id)) for a in rows]

    all_users = [
        {"id": u.id, "name": u.full_name}
        for u in db.query(User.id, User.full_name).order_by(User.full_name.asc()).limit(100).all()
    ]

    # Summary tiles for today IST
    today_d = datetime.now(CLINIC_TZ).date()
    today_start_utc = datetime(today_d.year, today_d.month, today_d.day, tzinfo=CLINIC_TZ).astimezone(timezone.utc)
    today_rows = db.query(AuditLog.action).filter(AuditLog.created_at >= today_start_utc).all()
    actions_today = len(today_rows)
    sign_ins_today = sum(1 for (act,) in today_rows if act == "login_success")
    sec_today = sum(
        1
        for (act,) in today_rows
        if act in _SECURITY_AUDIT_ACTIONS or any(k in (act or "") for k in ("fail", "delete", "blocked", "role"))
    )
    money_today = sum(
        1
        for (act,) in today_rows
        if any(k in (act or "") for k in ("fee", "rate", "price", "refund", "payment"))
    )

    return {
        "items": items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": (offset + len(items)) < total,
        "users": all_users,
        "summary": {
            "actions_today": actions_today,
            "sign_ins_today": sign_ins_today,
            "security_events_today": sec_today,
            "money_changes_today": money_today,
            "retention_days": _ACTIVITY_LOG_RETENTION_DAYS,
        },
    }


@app.get("/admin/activity-log/export-csv")
def admin_activity_log_export_csv(
    user_id: int | None = None,
    role: str | None = None,
    action_type: str | None = None,
    hide_sign_ins: bool = False,
    date_from: str | None = None,
    date_to: str | None = None,
    q: str | None = Query(default=None, max_length=100),
    sort: Literal["newest", "oldest"] = "newest",
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only formula-safe CSV export of filtered activity log rows."""
    import csv
    import io

    base_q = _query_activity_log(db, user_id, role, action_type, hide_sign_ins, date_from, date_to, q)
    ordered = base_q.order_by(AuditLog.id.asc() if sort == "oldest" else AuditLog.id.desc())
    rows = ordered.limit(2000).all()
    uids = {a.user_id for a in rows if a.user_id}
    umap = (
        {u.id: u for u in db.query(User).options(joinedload(User.role)).filter(User.id.in_(list(uids))).all()}
        if uids
        else {}
    )

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Time (IST)", "User", "Role", "Action", "Target", "Result", "Security Event"])
    for a in rows:
        item = _format_audit_row(a, umap.get(a.user_id))
        writer.writerow([
            _csv_safe_val(item["created_at"] or ""),
            _csv_safe_val(item["user_name"]),
            _csv_safe_val(item["role"]),
            _csv_safe_val(item["readable_action"]),
            _csv_safe_val(item["target"]),
            _csv_safe_val(item["result"]),
            "Yes" if item["is_security_event"] else "No",
        ])
    log_audit(
        db,
        action="activity_log_exported",
        user_id=_admin.id,
        resource="activity_log",
        details=f"rows={len(rows)}",
    )
    return Response(
        content=buf.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=vivoquest_activity_log.csv"},
    )


@app.get("/admin/team-workload")
def admin_team_workload(
    staff_type: Literal["all", "nursing", "non_nursing"] = "all",
    zone: str | None = None,
    duty: Literal["all", "on_duty", "free", "on_leave"] = "all",
    q: str | None = Query(default=None, max_length=100),
    sort: Literal["busiest", "least_busy", "name"] = "busiest",
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only fast aggregated team workload with 60s cache and server-side pagination."""
    now_utc = datetime.now(timezone.utc)
    today_s = datetime.now(CLINIC_TZ).date().isoformat()
    cache_key = (today_s, staff_type, (zone or "").strip().lower(), duty, (q or "").strip().lower(), sort, limit, offset)
    cached = _TEAM_WORKLOAD_CACHE.get(cache_key)
    now_mono = time.monotonic()
    if cached and (now_mono - cached[0]) < _TEAM_WORKLOAD_CACHE_TTL_SEC:
        return cached[1]

    # Single aggregated query for all active staff + today's visit counts
    agg_rows = (
        db.query(
            User.id,
            User.full_name,
            func.coalesce(NurseProfile.staff_type, "nursing").label("staff_type"),
            NurseProfile.city,
            NurseProfile.service_zones,
            func.coalesce(NurseProfile.max_visits_per_day, _TEAM_WORKLOAD_DAILY_LIMIT).label("max_visits"),
            func.count(Visit.id).label("visits_today"),
        )
        .join(Role, User.role_id == Role.id)
        .outerjoin(NurseProfile, NurseProfile.nurse_id == User.id)
        .outerjoin(
            Visit,
            and_(Visit.nurse_id == User.id, Visit.visit_date == today_s, Visit.status != "CANCELLED"),
        )
        .filter(Role.name == "nurse", User.is_active.is_(True))
        .group_by(
            User.id,
            User.full_name,
            NurseProfile.staff_type,
            NurseProfile.city,
            NurseProfile.service_zones,
            NurseProfile.max_visits_per_day,
        )
        .all()
    )

    on_leave_ids = {
        r[0]
        for r in db.query(NurseUnavailability.nurse_id)
        .filter(
            NurseUnavailability.status.in_(("APPROVED", "REQUESTED")),
            NurseUnavailability.start_at <= now_utc,
            NurseUnavailability.end_at >= now_utc,
        )
        .distinct()
        .all()
    }

    nursing_count = sum(1 for r in agg_rows if (r.staff_type or "nursing") == "nursing")
    non_nursing_count = sum(1 for r in agg_rows if r.staff_type == "non_nursing")
    on_duty_count = sum(1 for r in agg_rows if int(r.visits_today or 0) > 0)
    on_leave_count = sum(1 for r in agg_rows if r.id in on_leave_ids)
    free_today_count = len(agg_rows) - on_duty_count

    filtered = []
    q_low = (q or "").strip().lower()
    zone_low = (zone or "").strip().lower()
    for r in agg_rows:
        st = r.staff_type or "nursing"
        v_cnt = int(r.visits_today or 0)
        is_leave = r.id in on_leave_ids
        zones_list = list(r.service_zones or [])
        if staff_type != "all" and st != staff_type:
            continue
        if q_low and q_low not in (r.full_name or "").lower():
            continue
        if zone_low and zone_low != "all":
            if not any(zone_low in z.lower() for z in zones_list) and zone_low not in (r.city or "").lower():
                continue
        if duty == "on_duty" and v_cnt <= 0:
            continue
        if duty == "free" and (v_cnt > 0 or is_leave):
            continue
        if duty == "on_leave" and not is_leave:
            continue
        filtered.append(
            {
                "id": r.id,
                "name": r.full_name,
                "staff_type": st,
                "city": r.city or "Mumbai",
                "zones": zones_list,
                "visits_today": v_cnt,
                "max_visits_per_day": int(r.max_visits or _TEAM_WORKLOAD_DAILY_LIMIT),
                "on_leave": is_leave,
                "over_limit": v_cnt > _TEAM_WORKLOAD_DAILY_LIMIT,
            }
        )

    if sort == "least_busy":
        filtered.sort(key=lambda x: (x["visits_today"], x["name"].lower()))
    elif sort == "name":
        filtered.sort(key=lambda x: x["name"].lower())
    else:
        filtered.sort(key=lambda x: (-x["visits_today"], x["name"].lower()))

    total = len(filtered)
    page_items = filtered[offset : offset + limit]
    payload = {
        "items": page_items,
        "total": total,
        "limit": limit,
        "offset": offset,
        "has_more": (offset + len(page_items)) < total,
        "daily_limit": _TEAM_WORKLOAD_DAILY_LIMIT,
        "summary": {
            "nursing_count": nursing_count,
            "non_nursing_count": non_nursing_count,
            "on_duty_count": on_duty_count,
            "free_today_count": free_today_count,
            "on_leave_count": on_leave_count,
        },
    }
    _TEAM_WORKLOAD_CACHE[cache_key] = (now_mono, payload)
    return payload


@app.get("/admin/overview")
def admin_overview(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only overview statistics, needs-attention items, and recent activity (IST)."""
    now = datetime.now(timezone.utc)
    today_d = datetime.now(CLINIC_TZ).date()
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

    sync_rows = db.query(VisitReport).order_by(VisitReport.id.desc()).limit(50).all()
    return {
        "visits_per_week": [by_week[k] for k in sorted(by_week.keys())],
        "store_clicks_by_product": store_clicks,
        "new_patients_per_month": [{"month": m, "count": by_month[m]} for m in sorted(by_month.keys())],
        "visit_reports_sync": [
            {
                "id": r.id,
                "visit_id": r.visit_id,
                "version": r.version,
                "sync_status": r.sync_status,
                "sync_attempts": r.sync_attempts,
                "last_sync_error": r.last_sync_error,
                "edited_at": r.edited_at.isoformat() if r.edited_at else None,
                "edit_reason": r.edit_reason,
            }
            for r in sync_rows
        ],
    }


@app.post("/admin/store/upload-image", status_code=status.HTTP_201_CREATED)
async def admin_upload_store_image(
    file: UploadFile = File(...),
    _admin: User = Depends(require_roles("admin")),
):
    """Admin-only: upload a JPG, PNG, or WebP product image (max 2 MB) served through our backend."""
    mime = (file.content_type or "").lower()
    if mime not in ("image/jpeg", "image/jpg", "image/png", "image/webp"):
        raise HTTPException(status_code=400, detail="Product image must be JPG, PNG, or WebP")
    raw = await file.read()
    if len(raw) == 0:
        raise HTTPException(status_code=400, detail="Uploaded image is empty")
    if len(raw) > 2 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Product image must be 2 MB or smaller")

    ext = ".png" if mime == "image/png" else ".webp" if mime == "image/webp" else ".jpg"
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
    low = filename.lower()
    media = "image/png" if low.endswith(".png") else "image/webp" if low.endswith(".webp") else "image/jpeg"
    return Response(content=path.read_bytes(), media_type=media)


# ---------------------------------------------------------------------------
# Phase 10E: Nurse Web Dashboard Endpoints (nurse-only)
# ---------------------------------------------------------------------------


@app.get("/nurse/reports")
def nurse_list_reports(
    status_filter: Literal["to_fill", "draft", "submitted"] = Query("to_fill", alias="status"),
    q: str = Query("", alias="q"),
    from_date: str = Query("", alias="from"),
    to_date: str = Query("", alias="to"),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    """Nurse-only: list visits needing reports (to_fill), drafts, or submitted reports with edit window and search."""
    check_overdue_reports(db)
    now = datetime.now(timezone.utc)
    today_ist = datetime.now(CLINIC_TZ).date().isoformat()
    seven_days_ago = now - timedelta(days=7)
    q_lower = (q or "").strip().lower()
    f_date = (from_date or "").strip()[:10]
    t_date = (to_date or "").strip()[:10]

    nurse_visits = (
        db.query(Visit)
        .filter(Visit.nurse_id == user.id)
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .all()
    )
    active_patient_ids = {
        v.patient_id for v in nurse_visits if v.status not in ("COMPLETED", "CANCELLED")
    }

    name_cache: dict[int, str] = {}

    def _pat_name(pid: int) -> str:
        if pid not in name_cache:
            pat = db.query(Patient).filter(Patient.id == pid).first()
            name = f"Patient #{pid}"
            if pat:
                try:
                    name = care_client.get_patient(pat.care_patient_id).get("name") or name
                except httpx.HTTPError:
                    pass
            name_cache[pid] = name
        return name_cache[pid]

    if status_filter == "draft":
        return []

    reports_by_visit = {
        r.visit_id: r
        for r in db.query(VisitReport)
        .filter(VisitReport.visit_id.in_([v.id for v in nurse_visits]))
        .all()
    } if nurse_visits else {}

    patient_visits_cache: dict[int, list[Visit]] = {}

    def _visit_pos(pid: int, vid: int) -> tuple[int, int]:
        if pid not in patient_visits_cache:
            patient_visits_cache[pid] = (
                db.query(Visit)
                .filter(Visit.patient_id == pid, Visit.status != "CANCELLED")
                .order_by(Visit.visit_date.asc(), Visit.id.asc())
                .all()
            )
        pvs = patient_visits_cache[pid]
        for idx, pv in enumerate(pvs, start=1):
            if pv.id == vid:
                return idx, len(pvs)
        return 1, max(1, len(pvs))

    def _awaiting_tests_count(vid: int) -> int:
        return (
            db.query(ExtraTest)
            .filter(ExtraTest.visit_id == vid, ExtraTest.result_value.is_(None))
            .count()
        )

    if status_filter == "to_fill":
        out = []
        for v in nurse_visits:
            if v.status == "CANCELLED" or v.visit_date > today_ist:
                continue
            if v.id in reports_by_visit:
                continue
            if not _nurse_has_active_patient_access(db, user.id, v.patient_id):
                continue
            pname = _pat_name(v.patient_id)
            if q_lower and q_lower not in pname.lower():
                continue
            if f_date and v.visit_date < f_date:
                continue
            if t_date and v.visit_date > t_date:
                continue
            v_num, v_tot = _visit_pos(v.patient_id, v.id)
            out.append(
                {
                    "visit_id": v.id,
                    "patient_id": v.patient_id,
                    "patient_name": pname,
                    "visit_date": v.visit_date,
                    "visit_time": v.visit_time,
                    "visit_status": v.status,
                    "visit_number": v_num,
                    "total_visits": v_tot,
                    "extra_tests_awaiting": _awaiting_tests_count(v.id),
                }
            )
        return out

    # status_filter == "submitted"
    submitted_reports = (
        db.query(VisitReport)
        .filter(VisitReport.submitted_by == user.id)
        .order_by(VisitReport.id.desc())
        .all()
    )
    visit_by_id = {v.id: v for v in nurse_visits}
    out = []
    for r in submitted_reports:
        v = visit_by_id.get(r.visit_id) or db.query(Visit).filter(Visit.id == r.visit_id).first()
        if not v:
            continue
        if not _nurse_has_active_patient_access(db, user.id, v.patient_id):
            continue
        created_at = r.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        deadline = created_at + timedelta(hours=settings.report_edit_window_hours)
        pname = _pat_name(v.patient_id)
        if q_lower and q_lower not in pname.lower():
            continue
        if f_date and v.visit_date < f_date:
            continue
        if t_date and v.visit_date > t_date:
            continue
        v_num, v_tot = _visit_pos(v.patient_id, v.id)
        out.append(
            {
                "id": r.id,
                "visit_id": v.id,
                "patient_id": v.patient_id,
                "patient_name": pname,
                "visit_date": v.visit_date,
                "visit_time": v.visit_time,
                "visit_number": v_num,
                "total_visits": v_tot,
                "extra_tests_awaiting": _awaiting_tests_count(v.id),
                "version": r.version,
                "sync_status": r.sync_status,
                "can_edit": now <= deadline,
                "edit_deadline": deadline.isoformat(),
                "submitted_at": created_at.isoformat(),
                "edited_at": r.edited_at.isoformat() if r.edited_at else None,
            }
        )
    return out


class DraftWarningBody(BaseModel):
    patient_id: int
    visit_id: int
    deadline_label: str = ""


@app.post("/nurse/draft-warning")
def nurse_draft_expiry_warning(
    body: DraftWarningBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Send a 3-hour pre-removal warning notification for an unsubmitted local draft (once per visit)."""
    pat = db.query(Patient).filter(Patient.id == body.patient_id).first()
    if not pat:
        return {"sent": False}
    pname, _ = get_patient_meta(pat)
    msg = f"Report for {pname} is still a draft. Submit it before {body.deadline_label or 'the 24-hour cleanup'}."
    existing = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.text == msg)
        .first()
    )
    if existing:
        return {"sent": False}
    _notify(db, user.id, msg)
    db.commit()
    return {"sent": True}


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
    is_non_nursing = _is_non_nursing_staff(db, user)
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
            tpls = [] if is_non_nursing else (get_combined_fields_for_patient(db, pat)[0] if pat else [])
            pat_user = (
                db.query(User).filter(User.id == pat.patient_user_id).first()
                if (pat and pat.patient_user_id)
                else None
            )
            pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == v.patient_id).first()
            raw_care_name = (care_data.get("name") or "").strip()
            resolved_name = (
                (raw_care_name if (raw_care_name and not raw_care_name.startswith("Patient #")) else "")
                or (pat_user.full_name.strip() if (pat_user and pat_user.full_name) else "")
                or raw_care_name
                or f"Patient #{v.patient_id}"
            )
            resolved_addr = (
                (care_data.get("address") or "").strip()
                or (pat_loc.label.strip() if (pat_loc and pat_loc.label) else "")
                or ", ".join(x for x in [getattr(pat, "service_zone", "") or "", getattr(pat, "city", "") or ""] if x)
            )
            patient_cache[v.patient_id] = {
                "name": resolved_name,
                "age": None if is_non_nursing else age,
                "address": resolved_addr,
                "template_names": [t.name for t in tpls],
            }
        pinfo = patient_cache[v.patient_id]
        base = _serialize_visit(db, v, include_pricing=False, include_gps=False)
        base["patient_name"] = pinfo["name"]
        base["patient_age"] = pinfo["age"]
        base["patient_address"] = pinfo["address"]
        base["template_names"] = pinfo["template_names"]
        base["handover_note"] = getattr(v, "handover_note", "") or ""
        if getattr(v, "care_request_id", None):
            cr_row = db.query(CareRequest).filter(CareRequest.id == v.care_request_id).first()
            base["care_request_help_note"] = (
                (getattr(cr_row, "translated_en", None) or getattr(cr_row, "note", None) or getattr(cr_row, "original_text", None) or "")
                if cr_row
                else ""
            )
        else:
            base["care_request_help_note"] = ""
        out.append(base)
    return out


def _count_missed_doses_7d(db: Session, patient_id: int, now_local: datetime) -> int:
    """Count missed active medicine doses from Monday of this week up to now_local (past doses only)."""
    reminders = (
        db.query(Reminder)
        .filter(
            Reminder.patient_id == patient_id,
            Reminder.reminder_type == "medicine",
            Reminder.is_active.is_(True),
        )
        .all()
    )
    if not reminders:
        return 0
    today_local = now_local.date()
    week_start = today_local - timedelta(days=today_local.weekday())
    ticks = (
        db.query(ReminderTick)
        .filter(
            ReminderTick.patient_id == patient_id,
            ReminderTick.tick_date >= week_start.isoformat(),
            ReminderTick.tick_date <= today_local.isoformat(),
        )
        .all()
    )
    taken_set = {(t.reminder_id, t.tick_date) for t in ticks}
    slot_cutoff_hour = {
        "morning": 10,
        "afternoon": 15,
        "evening": 19,
        "night": 22,
        "daily": 22,
    }
    missed = 0
    for r in reminders:
        slot = (r.time_of_day or "daily").strip().lower()
        if slot in ("when needed", "as needed", "prn", "sos"):
            continue
        r_start = r.created_at.astimezone(CLINIC_TZ).date() if r.created_at else week_start
        cur = max(week_start, r_start)
        while cur <= today_local:
            if cur == today_local:
                cutoff = slot_cutoff_hour.get(slot, 22)
                if now_local.hour < cutoff:
                    break
            if (r.id, cur.isoformat()) not in taken_set:
                missed += 1
            cur += timedelta(days=1)
    return missed


@app.get("/nurse/patients")
def nurse_list_patients(
    response: Response,
    include_meta: bool = Query(False),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only: default nurse sees her patients; cover nurse sees patient only while visit active or within edit window."""
    _require_nursing_staff(db, user)
    now = datetime.now(timezone.utc)
    edit_cutoff = now - timedelta(hours=settings.report_edit_window_hours)
    wipe_local = _get_nurse_wipe_local_ids(db, user.id)
    if wipe_local:
        response.headers["X-Wipe-Local"] = ",".join(str(pid) for pid in wipe_local)

    default_pids = {
        p.id
        for p in db.query(Patient).filter(Patient.assigned_nurse_id == user.id).all()
    }
    assigned_visits = db.query(Visit).filter(Visit.nurse_id == user.id).all()
    pids = set(default_pids) | {
        v.patient_id
        for v in assigned_visits
        if v.status not in ("COMPLETED", "CANCELLED")
    }
    recent_cover_reports = (
        db.query(VisitReport)
        .filter(VisitReport.submitted_by == user.id, VisitReport.created_at >= edit_cutoff)
        .all()
    )
    if recent_cover_reports:
        r_visits = db.query(Visit).filter(Visit.id.in_([r.visit_id for r in recent_cover_reports])).all()
        for rv in r_visits:
            pids.add(rv.patient_id)

    pids = {pid for pid in pids if pid not in wipe_local}

    if not pids:
        return {"patients": [], "wipe_local": wipe_local} if include_meta else []

    patients = db.query(Patient).filter(Patient.id.in_(list(pids))).order_by(Patient.id.desc()).all()
    cur_year = datetime.now(timezone.utc).year
    today_s = datetime.now(CLINIC_TZ).date().isoformat()
    out = []
    for p in patients:
        is_cover_only = p.assigned_nurse_id != user.id
        try:
            care_data = care_client.get_patient(p.care_patient_id)
        except httpx.HTTPError:
            care_data = {"name": f"Patient #{p.id}", "gender": "", "phone_number": "", "address": ""}
        yob = care_data.get("year_of_birth")
        age = (cur_year - yob) if isinstance(yob, int) else None
        tpls, _ = get_combined_fields_for_patient(db, p)
        v_query = db.query(Visit).filter(Visit.patient_id == p.id)
        if is_cover_only:
            v_query = v_query.filter(Visit.nurse_id == user.id)
        p_visits = v_query.order_by(Visit.visit_date.asc(), Visit.id.asc()).all()
        non_terminal = [v for v in p_visits if v.status not in ("COMPLETED", "CANCELLED")]
        completed = [v for v in p_visits if v.status == "COMPLETED"]
        next_v = next((v for v in non_terminal if v.visit_date >= today_s), non_terminal[0] if non_terminal else None)
        last_comp = completed[-1] if completed else None
        latest_report = None
        if last_comp:
            rep = db.query(VisitReport).filter(VisitReport.visit_id == last_comp.id).first()
            if rep:
                try:
                    latest_report = _build_report_from_care(db, last_comp, p, rep)
                    if rep.submitted_by and p.assigned_nurse_id and rep.submitted_by != p.assigned_nurse_id:
                        sub_u = db.query(User).filter(User.id == rep.submitted_by).first()
                        if sub_u:
                            latest_report["covered_by"] = sub_u.full_name
                            latest_report["covered_by_note"] = f"covered by {sub_u.full_name}"
                except httpx.HTTPError:
                    latest_report = None
        ends_at = _compute_nurse_patient_access_ends_at(db, user.id, p.id)
        missed_7d = _count_missed_doses_7d(db, p.id, datetime.now(CLINIC_TZ))
        pat_user = db.query(User).filter(User.id == p.patient_user_id).first() if p.patient_user_id else None
        pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == p.id).first()
        raw_care_name = (care_data.get("name") or "").strip()
        resolved_name = (
            (raw_care_name if (raw_care_name and not raw_care_name.startswith("Patient #")) else "")
            or (pat_user.full_name.strip() if (pat_user and pat_user.full_name) else "")
            or raw_care_name
            or f"Patient #{p.id}"
        )
        resolved_phone = (
            (care_data.get("phone_number") or "").strip()
            or (pat_user.phone.strip() if (pat_user and pat_user.phone) else "")
            or (getattr(p, "emergency_contact_phone", "") or "")
        )
        resolved_addr = (
            (care_data.get("address") or "").strip()
            or (pat_loc.label.strip() if (pat_loc and pat_loc.label) else "")
            or ", ".join(x for x in [getattr(p, "service_zone", "") or "", getattr(p, "city", "") or ""] if x)
        )
        out.append({
            "id": p.id,
            "name": resolved_name,
            "phone_number": resolved_phone,
            "address": resolved_addr,
            "age": age,
            "sex": care_data.get("gender", ""),
            "phone": care_data.get("phone_number", ""),
            "address": care_data.get("address", ""),
            "cover_only": is_cover_only,
            "access_ends_at": ends_at.isoformat() if ends_at else None,
            "templates": [{"id": t.id, "name": t.name} for t in tpls],
            "next_visit_date": next_v.visit_date if next_v else None,
            "next_visit_status": next_v.status if next_v else None,
            "last_visit_date": last_comp.visit_date if last_comp else None,
            "missed_doses_7d": missed_7d,
            "next_visit": (
                {
                    "id": next_v.id,
                    "visit_date": next_v.visit_date,
                    "visit_time": next_v.visit_time,
                    "status": next_v.status,
                }
                if next_v
                else None
            ),
            "status": next_v.status if next_v else ("COMPLETED" if completed else "NONE"),
            "non_terminal_count": len(non_terminal),
            "completed_count": len(completed),
            "latest_report": latest_report,
        })
    if include_meta:
        return {"patients": out, "wipe_local": wipe_local}
    return out


class CannotAttendRequest(BaseModel):
    reason: str
    note: str = ""
    visit_ids: list[int] | None = None


def _build_visit_options(db: Session, visit: Visit, nurse_id: int) -> dict:
    can_resched, block_code = get_reschedule_eligibility(db, visit)
    return {
        "visit_id": visit.id,
        "visit_date": visit.visit_date,
        "visit_time": visit.visit_time,
        "priority": getattr(visit, "priority", "NORMAL") or "NORMAL",
        "cover_needed": bool(getattr(visit, "cover_needed", False)),
        "cover_candidates": get_cover_candidates(db, visit, nurse_id),
        "can_reschedule": can_resched,
        "reschedule_block_reason": block_code,
        "can_support": True,
    }


@app.post("/nurse/visits/{visit_id}/cannot-attend")
def nurse_cannot_attend_visit(
    visit_id: int,
    body: CannotAttendRequest,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Mark non-terminal, non-in-progress visit(s) cover_needed and return cover/reschedule/support options. Nurse stays responsible until cover accepts."""
    target_ids = list(dict.fromkeys([visit_id] + (body.visit_ids or [])))
    visits = db.query(Visit).filter(Visit.id.in_(target_ids)).with_for_update().all()
    if len(visits) != len(target_ids):
        raise HTTPException(status_code=404, detail="Visit not found")

    reason_text = (body.reason or "").strip()
    if body.note.strip():
        reason_text = f"{reason_text}: {body.note.strip()}" if reason_text else body.note.strip()
    if not reason_text:
        raise HTTPException(status_code=400, detail="reason is required")

    for v in visits:
        if v.nurse_id != user.id:
            raise HTTPException(status_code=403, detail="You can only act on your own visits")
        if v.status in ("COMPLETED", "CANCELLED"):
            raise HTTPException(status_code=409, detail=f"Visit is {v.status}")
        if getattr(v, "in_progress", False):
            raise HTTPException(status_code=409, detail="Visit is already in progress")

    now = datetime.now(timezone.utc)
    for v in visits:
        v.cover_needed = True
        v.updated_at = now
    db.commit()

    for v in visits:
        db.refresh(v)
        log_audit(
            db,
            action="visit_cover_needed",
            user_id=user.id,
            resource=f"visit:{v.id}",
            details=f"reason={reason_text}",
            ip_address=request.client.host if request.client else "",
        )

    primary_opts = _build_visit_options(db, visits[0], user.id)
    if len(visits) == 1:
        return primary_opts
    return {
        **primary_opts,
        "visits": [_build_visit_options(db, v, user.id) for v in visits],
    }


@app.get("/nurse/visits/{visit_id}/cover-candidates")
def nurse_get_cover_candidates(
    visit_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Return ranked eligible cover candidates for this visit (no other patients' data)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You can only view candidates for your own visit")
    return get_cover_candidates(db, visit, user.id)


class CreateCoverRequestBody(BaseModel):
    candidate_nurse_id: int
    note: str = ""


class CoverEscalateBody(BaseModel):
    reason: str = ""
    area: str = ""


class AdminRescheduleVisitBody(BaseModel):
    visit_date: str
    visit_time: str = "10:00 AM"
    reason: str = ""


class AdminVisitMessageBody(BaseModel):
    message: str


def _friendly_visit_date(visit_date: str) -> str:
    try:
        d = datetime.strptime((visit_date or "").strip()[:10], "%Y-%m-%d")
        return d.strftime("%a ") + str(d.day) + d.strftime(" %b")
    except Exception:
        return visit_date


@app.post("/nurse/visits/{visit_id}/cover-requests", status_code=status.HTTP_201_CREATED)
def nurse_create_cover_request(
    visit_id: int,
    body: CreateCoverRequestBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Create a single PENDING cover request for this visit."""
    expire_stale_cover_requests(db)
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You can only request cover for your own visit")
    if visit.status in ("COMPLETED", "CANCELLED") or getattr(visit, "in_progress", False):
        raise HTTPException(status_code=409, detail="Visit cannot be covered in its current state")
    if body.candidate_nurse_id == user.id:
        raise HTTPException(status_code=400, detail="Cannot request cover from yourself")

    existing_pending = (
        db.query(CoverRequest)
        .filter(
            CoverRequest.visit_id == visit.id,
            CoverRequest.status == "PENDING",
        )
        .first()
    )
    if existing_pending:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "COVER_REQUEST_PENDING", "message": "An active transfer request is already pending for this visit."},
        )

    eligible_ids = {c["nurse_id"] for c in get_cover_candidates(db, visit, user.id)}
    if body.candidate_nurse_id not in eligible_ids:
        # Check specifically if it's a time conflict vs general ineligibility
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            visit.visit_date,
            visit.visit_time,
            getattr(visit, "duration_minutes", 60),
            buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
        )
        cv, cr = find_nurse_conflict(
            db,
            body.candidate_nurse_id,
            s_utc,
            e_buf_utc,
            exclude_visit_id=visit.id,
            buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
        )
        if cv or cr:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "NURSE_TIME_CONFLICT", "message": "Selected nurse has a schedule conflict."},
            )
        raise HTTPException(status_code=400, detail="Selected nurse is not eligible to cover this visit")

    now = datetime.now(timezone.utc)
    note_clean = (body.note or "").strip()
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if note_clean and patient:
        note_lower = note_clean.lower()
        note_digits = re.sub(r"\D", "", note_clean)
        pat_user = db.query(User).filter(User.id == patient.patient_user_id).first() if patient.patient_user_id else None
        try:
            pat_name_meta, pat_phone_meta = get_patient_meta(patient)
        except Exception:
            pat_name_meta, pat_phone_meta = "", ""
        candidate_names = [
            n for n in [
                pat_name_meta,
                pat_user.full_name if pat_user else None,
            ] if n
        ]
        for pname in candidate_names:
            tokens = [t.strip().lower() for t in re.split(r"\s+", pname) if len(t.strip()) >= 3]
            if pname.strip().lower() in note_lower or any(re.search(rf"\b{re.escape(tok)}\b", note_lower) for tok in tokens):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Cover request note must not contain the patient's name.",
                )
        candidate_phones = [
            p for p in [
                pat_phone_meta,
                pat_user.phone if pat_user else None,
            ] if p
        ]
        for pphone in candidate_phones:
            pdigits = re.sub(r"\D", "", pphone)
            if len(pdigits) >= 6 and (pdigits in note_digits or (len(pdigits) >= 8 and pdigits[-8:] in note_digits)):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="Cover request note must not contain the patient's phone number.",
                )

    expires_at = now + timedelta(minutes=settings.cover_request_minutes)

    visit.cover_needed = True
    req = CoverRequest(
        visit_id=visit.id,
        from_nurse=user.id,
        to_nurse=body.candidate_nurse_id,
        status="PENDING",
        note=note_clean,
        expires_at=expires_at,
        created_at=now,
    )
    db.add(req)
    db.flush()

    area = ((getattr(patient, "service_zone", "") or getattr(patient, "city", "Mumbai")) if patient else "Mumbai") or "Mumbai"
    skills = sorted(get_required_skills(db, patient)) if patient else ["general"]

    # Create or reuse single canonical NurseThread per nurse pair
    th, _ = _get_or_create_pair_nurse_thread(
        db, user.id, body.candidate_nurse_id, visit_id=visit.id, cover_request_id=req.id
    )
    db.flush()
    friendly_d = _friendly_visit_date(visit.visit_date)
    req_msg = f"Cover request sent: {friendly_d} · {visit.visit_time} · {area} ({', '.join(skills)})."
    if note_clean:
        req_msg = f"{req_msg} Note: {note_clean}"
    db.add(NurseMessage(thread_id=th.id, sender_id=user.id, text=req_msg))

    _notify(
        db,
        body.candidate_nurse_id,
        f"Cover request: {area}, {visit.visit_date} at {visit.visit_time} ({getattr(visit, 'duration_minutes', 60)} min, {', '.join(skills)}).",
    )
    notify_admins(
        db,
        f"Cover requested by {user.full_name} for Visit #{visit.id} ({visit.visit_date} {visit.visit_time}).",
    )
    db.commit()
    db.refresh(req)
    log_audit(
        db,
        action="cover_request_created",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"cover_request_id={req.id}, to_nurse={req.to_nurse}, expires_at={expires_at.isoformat()}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": req.id,
        "visit_id": req.visit_id,
        "from_nurse": req.from_nurse,
        "to_nurse": req.to_nurse,
        "status": req.status,
        "note": req.note,
        "created_at": req.created_at.isoformat(),
        "expires_at": req.expires_at.isoformat(),
        "server_now": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/nurse/cover-requests/incoming")
def nurse_list_incoming_cover_requests(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Cover nurse: list incoming PENDING requests with ONLY area, date, time, duration, and care_type (no patient identity/health data)."""
    expire_stale_cover_requests(db)
    rows = (
        db.query(CoverRequest)
        .filter(CoverRequest.to_nurse == user.id, CoverRequest.status == "PENDING")
        .order_by(CoverRequest.id.desc())
        .all()
    )
    out = []
    requester_ids = {r.from_nurse for r in rows}
    requesters = (
        {u.id: u for u in db.query(User).filter(User.id.in_(requester_ids)).all()}
        if requester_ids
        else {}
    )
    req_profiles = (
        {p.nurse_id: p for p in db.query(NurseProfile).filter(NurseProfile.nurse_id.in_(requester_ids)).all()}
        if requester_ids
        else {}
    )
    for r in rows:
        v = db.query(Visit).filter(Visit.id == r.visit_id).first()
        if not v or v.status in ("COMPLETED", "CANCELLED"):
            continue
        pat = db.query(Patient).filter(Patient.id == v.patient_id).first()
        area = ((getattr(pat, "service_zone", "") or getattr(pat, "city", "Mumbai")) if pat else "Mumbai") or "Mumbai"
        skills = sorted(get_required_skills(db, pat)) if pat else ["general"]
        req_user = requesters.get(r.from_nurse)
        req_prof = req_profiles.get(r.from_nurse)
        req_name = (req_user.full_name or "").strip() if req_user else "Nurse"
        req_phone = req_prof.work_phone if (req_prof and req_prof.work_phone) else None
        out.append({
            "id": r.id,
            "visit_id": r.visit_id,
            "from_nurse": r.from_nurse,
            "requester_name": req_name,
            "requester_phone": req_phone,
            "requester_can_message": True,
            "area": area,
            "visit_date": v.visit_date,
            "visit_time": v.visit_time,
            "duration_minutes": getattr(v, "duration_minutes", 60),
            "care_type": skills,
            "status": r.status,
            "expires_at": r.expires_at.isoformat(),
        })
    return out


@app.post("/nurse/cover-requests/{req_id}/accept")
def nurse_accept_cover_request(
    req_id: int,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Cover nurse accepts a single-visit cover request inside a per-nurse lock transaction."""
    expire_stale_cover_requests(db)
    acquire_nurse_lock(db, user.id)
    req = db.query(CoverRequest).filter(CoverRequest.id == req_id).with_for_update().first()
    if not req:
        raise HTTPException(status_code=404, detail="Cover request not found")
    if req.to_nurse != user.id:
        raise HTTPException(status_code=403, detail="You can only accept your own cover requests")
    if req.status != "PENDING":
        raise HTTPException(status_code=409, detail="This request is no longer available")

    visit = db.query(Visit).filter(Visit.id == req.visit_id).with_for_update().first()
    if not visit or visit.status in ("COMPLETED", "CANCELLED") or getattr(visit, "in_progress", False):
        raise HTTPException(status_code=409, detail="Visit is no longer available for cover")

    s_utc, _, e_buf_utc = compute_visit_window_utc(
        visit.visit_date,
        visit.visit_time,
        getattr(visit, "duration_minutes", 60),
        buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
    )
    cv, cr = find_nurse_conflict(
        db,
        user.id,
        s_utc,
        e_buf_utc,
        exclude_visit_id=visit.id,
        buffer_minutes=COVER_TRAVEL_BUFFER_MINUTES,
    )
    if cv or cr:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "You have a schedule conflict at this time."},
        )
    cu = find_nurse_unavailability_conflict(db, user.id, s_utc, e_buf_utc)
    if cu:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NURSE_TIME_CONFLICT", "message": "You have an approved unavailability during this time."},
        )

    now = datetime.now(timezone.utc)
    if visit.main_nurse_id is None:
        visit.main_nurse_id = visit.nurse_id
    old_nurse_id = visit.nurse_id
    # CORE RULE: only this single visit changes; main_nurse_id, patient.assigned_nurse_id and other visits stay unchanged
    visit.nurse_id = user.id
    visit.cover_needed = False
    visit.needs_nurse = False
    visit.assigned_at = now
    visit.updated_at = now

    req.status = "ACCEPTED"
    req.decided_at = now

    # Close any other pending cover requests for this same visit
    other_pending = (
        db.query(CoverRequest)
        .filter(
            CoverRequest.visit_id == visit.id,
            CoverRequest.id != req.id,
            CoverRequest.status == "PENDING",
        )
        .all()
    )
    for op in other_pending:
        op.status = "CLOSED"
        op.decided_at = now

    db.add(
        VisitAssignmentHistory(
            visit_id=visit.id,
            from_nurse=old_nurse_id,
            to_nurse=user.id,
            reason=req.note or "Cover accepted",
            mode="COVER",
        )
    )

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    pat_name, _ = get_patient_meta(patient) if patient else (f"Patient #{visit.patient_id}", "")
    cover_first = (user.full_name or "").strip().split()[0] if user.full_name else "Nurse"

    is_back_to_main = bool(visit.main_nurse_id and user.id == visit.main_nurse_id)
    if is_back_to_main:
        _notify(
            db,
            req.from_nurse,
            f"Back with {cover_first}: {cover_first} accepted the transfer back for {pat_name} on {visit.visit_date} at {visit.visit_time}.",
        )
        notify_admins(
            db,
            f"FYI: Visit #{visit.id} on {visit.visit_date} at {visit.visit_time} transferred back to main nurse {user.full_name}.",
        )
    else:
        _notify(
            db,
            req.from_nurse,
            f"Cover confirmed: {cover_first} accepted your cover request for {pat_name} on {visit.visit_date} at {visit.visit_time}.",
        )
        notify_admins(
            db,
            f"FYI: Visit #{visit.id} on {visit.visit_date} at {visit.visit_time} covered by {user.full_name}.",
        )
    if patient and patient.patient_user_id:
        _notify(
            db,
            patient.patient_user_id,
            f"Your nurse for {visit.visit_date} is now {cover_first}. {cover_first} will visit you on {visit.visit_date}.",
        )
    if patient:
        notify_permitted_family(
            db,
            patient.id,
            f"Your nurse for {visit.visit_date} is now {cover_first}. {cover_first} will visit you on {visit.visit_date}.",
        )
        _sync_patient_nurse_conversations_for_patient(db, patient)
    th, _ = _get_or_create_pair_nurse_thread(
        db, req.from_nurse, req.to_nurse, visit_id=visit.id, cover_request_id=req.id
    )
    if th:
        db.add(
            NurseMessage(
                thread_id=th.id,
                sender_id=user.id,
                text=(
                    f"Visit transferred back to {user.full_name}."
                    if is_back_to_main
                    else f"Cover request accepted by {user.full_name}."
                ),
            )
        )

    db.commit()
    db.refresh(req)
    db.refresh(visit)
    log_audit(
        db,
        action="cover_request_accepted",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"cover_request_id={req.id}, from_nurse={old_nurse_id}, to_nurse={user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": req.id, "status": req.status, "visit_id": visit.id, "nurse_id": visit.nurse_id}


class DeclineCoverBody(BaseModel):
    reason: str = ""


@app.post("/nurse/cover-requests/{req_id}/decline")
def nurse_decline_cover_request(
    req_id: int,
    request: Request,
    body: DeclineCoverBody = DeclineCoverBody(),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    expire_stale_cover_requests(db)
    req = db.query(CoverRequest).filter(CoverRequest.id == req_id).with_for_update().first()
    if not req:
        raise HTTPException(status_code=404, detail="Cover request not found")
    if req.to_nurse != user.id:
        raise HTTPException(status_code=403, detail="You can only decline your own cover requests")
    if req.status != "PENDING":
        raise HTTPException(status_code=409, detail="This request is no longer available")

    now = datetime.now(timezone.utc)
    req.status = "DECLINED"
    req.decided_at = now
    v = db.query(Visit).filter(Visit.id == req.visit_id).first()
    v_label = f"on {v.visit_date} at {v.visit_time}" if v else f"#{req.visit_id}"
    _notify(
        db,
        req.from_nurse,
        f"Your cover request for visit #{req.visit_id} ({v_label}) was declined. Please choose another candidate or contact support.",
    )
    notify_admins(
        db,
        f"FYI: {user.full_name} declined cover request for Visit #{req.visit_id} ({v_label}).",
    )
    th, _ = _get_or_create_pair_nurse_thread(
        db, req.from_nurse, req.to_nurse, visit_id=req.visit_id, cover_request_id=req.id
    )
    if th:
        db.add(
            NurseMessage(
                thread_id=th.id,
                sender_id=user.id,
                text=f"Cover request declined by {user.full_name}.",
            )
        )
    db.commit()
    log_audit(
        db,
        action="cover_request_declined",
        user_id=user.id,
        resource=f"visit:{req.visit_id}",
        details=f"cover_request_id={req.id}, reason={body.reason}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": req.id, "status": req.status, "visit_id": req.visit_id}


@app.post("/nurse/cover-requests/{req_id}/cancel")
def nurse_cancel_cover_request(
    req_id: int,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Requester cancels a PENDING cover request."""
    expire_stale_cover_requests(db)
    req = db.query(CoverRequest).filter(CoverRequest.id == req_id).with_for_update().first()
    if not req:
        raise HTTPException(status_code=404, detail="Cover request not found")
    if req.from_nurse != user.id:
        raise HTTPException(status_code=403, detail="You can only cancel your own cover requests")
    if req.status != "PENDING":
        raise HTTPException(status_code=409, detail="This request is no longer pending")

    now = datetime.now(timezone.utc)
    req.status = "CANCELLED"
    req.decided_at = now
    v = db.query(Visit).filter(Visit.id == req.visit_id).first()
    v_label = f"on {v.visit_date} at {v.visit_time}" if v else f"#{req.visit_id}"
    _notify(
        db,
        req.to_nurse,
        f"Cover request for visit #{req.visit_id} ({v_label}) was cancelled by {user.full_name}.",
    )
    notify_admins(
        db,
        f"FYI: {user.full_name} cancelled cover request for Visit #{req.visit_id} ({v_label}).",
    )
    th, _ = _get_or_create_pair_nurse_thread(
        db, req.from_nurse, req.to_nurse, visit_id=req.visit_id, cover_request_id=req.id
    )
    if th:
        db.add(
            NurseMessage(
                thread_id=th.id,
                sender_id=user.id,
                text="Cover request cancelled.",
            )
        )
    db.commit()
    log_audit(
        db,
        action="cover_request_cancelled",
        user_id=user.id,
        resource=f"visit:{req.visit_id}",
        details=f"cover_request_id={req.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": req.id, "status": req.status, "visit_id": req.visit_id}


class RescheduleRequestBody(BaseModel):
    visit_date: str
    visit_time: str
    reason: str


@app.post("/nurse/visits/{visit_id}/reschedule-request")
def nurse_reschedule_request(
    visit_id: int,
    body: RescheduleRequestBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Original nurse reschedules a NORMAL, post-first-visit visit within RESCHEDULE_MAX_DAYS; reuses propose-time flow."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You can only reschedule your own visit")
    if visit.status in ("COMPLETED", "CANCELLED") or getattr(visit, "in_progress", False):
        raise HTTPException(status_code=409, detail="Visit cannot be rescheduled in its current state")

    new_date = body.visit_date.strip()
    new_time = body.visit_time.strip()
    new_reason = body.reason.strip()
    if not new_reason:
        raise HTTPException(status_code=400, detail="reason is required")

    ok, code = get_reschedule_eligibility(db, visit, new_date)
    if not ok:
        msg_map = {
            "CRITICAL_VISIT": "Critical visits cannot be rescheduled by the nurse. Arrange cover or contact admin.",
            "FIRST_VISIT": "First visit cannot be rescheduled by the nurse. Arrange cover or contact admin.",
            "TOO_FAR": f"Reschedule date must be within {settings.reschedule_max_days} days. Arrange cover or contact admin.",
            "INVALID_DATE": "Invalid visit_date format.",
        }
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN if code != "INVALID_DATE" else status.HTTP_400_BAD_REQUEST,
            detail={"code": code, "message": msg_map.get(code or "", "Cannot reschedule this visit.")},
        )

    acquire_nurse_lock(db, user.id)
    acquire_patient_lock(db, visit.patient_id)
    try:
        s_utc, _, e_buf_utc = compute_visit_window_utc(
            new_date, new_time, getattr(visit, "duration_minutes", 60)
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    cv, cr = find_nurse_conflict(db, user.id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
    if cv or cr:
        raise_nurse_conflict_409(
            db, "nurse", user.id, new_date, getattr(visit, "duration_minutes", 60), conflict_visit=cv, conflict_care_req=cr, exclude_visit_id=visit.id
        )
    raise_if_nurse_unavailable(
        db, user.id, s_utc, e_buf_utc, "nurse", new_date, getattr(visit, "duration_minutes", 60)
    )
    pv = find_patient_conflict(db, visit.patient_id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
    if pv:
        raise_patient_conflict_409(db, "nurse", pv)

    if new_date != visit.visit_date and not getattr(visit, "original_visit_date", None):
        visit.original_visit_date = visit.visit_date
    visit.visit_date = new_date
    visit.visit_time = new_time
    visit.scheduled_start_utc = s_utc
    visit.scheduled_end_utc = e_buf_utc
    visit.change_reason = new_reason
    visit.nurse_accepted = True
    visit.patient_accepted = False
    visit.status = "PROPOSED"
    visit.cover_needed = False
    visit.updated_at = datetime.now(timezone.utc)

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if patient and patient.patient_user_id:
        _notify(
            db,
            patient.patient_user_id,
            f"Nurse proposed new time {visit.visit_date} {visit.visit_time} ({visit.change_reason}).",
        )
    db.commit()
    db.refresh(visit)
    log_audit(
        db,
        action="visit_reschedule_requested",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"date={visit.visit_date}, time={visit.visit_time}, reason={visit.change_reason}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


class SupportRequestCreateBody(BaseModel):
    type: str = "NO_COVER"
    note: str = ""
    visit_ids: list[int] | None = None


@app.post("/nurse/visits/{visit_id}/support-request", status_code=status.HTTP_201_CREATED)
def nurse_create_support_request(
    visit_id: int,
    body: SupportRequestCreateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Escalate to admin when no cover nurse is available. Original nurse stays responsible until resolved."""
    target_ids = list(dict.fromkeys([visit_id] + (body.visit_ids or [])))
    visits = db.query(Visit).filter(Visit.id.in_(target_ids)).with_for_update().all()
    if len(visits) != len(target_ids):
        raise HTTPException(status_code=404, detail="Visit not found")
    for v in visits:
        if v.nurse_id != user.id:
            raise HTTPException(status_code=403, detail="You can only request support for your own visits")
        if v.status in ("COMPLETED", "CANCELLED"):
            raise HTTPException(status_code=409, detail=f"Visit is {v.status}")

    now = datetime.now(timezone.utc)
    sr = SupportRequest(
        nurse_id=user.id,
        visit_ids=target_ids,
        reason=(body.type or "NO_COVER").strip().upper(),
        note=(body.note or "").strip(),
        status="OPEN",
        last_reminded_at=now,
    )
    db.add(sr)
    for v in visits:
        v.needs_nurse = True
        v.cover_needed = True
        v.last_escalation_alert_at = now
        v.updated_at = now
        pat = db.query(Patient).filter(Patient.id == v.patient_id).first()
        if pat and pat.patient_user_id:
            _notify(db, pat.patient_user_id, "We are arranging a nurse for this visit. We will update you soon.")

    notify_admins(
        db,
        f"URGENT: Support request from {user.full_name} for visit(s) {target_ids} ({sr.reason}). {sr.note}".strip(),
    )
    db.commit()
    db.refresh(sr)
    log_audit(
        db,
        action="support_request_created",
        user_id=user.id,
        resource=f"support_request:{sr.id}",
        details=f"visit_ids={target_ids}, reason={sr.reason}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": sr.id,
        "nurse_id": sr.nurse_id,
        "visit_ids": sr.visit_ids,
        "reason": sr.reason,
        "note": sr.note,
        "status": sr.status,
        "patient_message": "We are arranging a nurse for this visit. We will update you soon.",
    }


@app.get("/admin/support-requests")
def admin_list_support_requests(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    check_and_repeat_support_reminders(db)
    rows = db.query(SupportRequest).order_by(SupportRequest.id.desc()).all()
    return [
        {
            "id": r.id,
            "nurse_id": r.nurse_id,
            "visit_ids": r.visit_ids,
            "reason": r.reason,
            "note": r.note,
            "status": r.status,
            "resolved_by": r.resolved_by,
            "resolution": r.resolution,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


class AdminSupportDecisionBody(BaseModel):
    status: Literal["OPEN", "IN_PROGRESS", "RESOLVED"]
    resolution: str = ""


@app.patch("/admin/support-requests/{req_id}")
def admin_update_support_request(
    req_id: int,
    body: AdminSupportDecisionBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    sr = db.query(SupportRequest).filter(SupportRequest.id == req_id).first()
    if not sr:
        raise HTTPException(status_code=404, detail="Support request not found")
    sr.status = body.status
    sr.resolution = (body.resolution or "").strip()
    if body.status == "RESOLVED":
        sr.resolved_by = admin.id
    sr.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sr)
    log_audit(
        db,
        action="support_request_updated",
        user_id=admin.id,
        resource=f"support_request:{sr.id}",
        details=f"status={sr.status}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": sr.id,
        "status": sr.status,
        "resolved_by": sr.resolved_by,
        "resolution": sr.resolution,
    }


class AdminSingleVisitAssignBody(BaseModel):
    nurse_id: int
    reason: str = "Admin cover assignment"


@app.post("/admin/visits/{visit_id}/assign-nurse")
def admin_assign_single_visit_nurse(
    visit_id: int,
    body: AdminSingleVisitAssignBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin assigns or overrides cover for a single visit without changing patient.assigned_nurse_id."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(status_code=409, detail=f"Visit is {visit.status}")

    nurse = (
        db.query(User)
        .join(Role)
        .filter(User.id == body.nurse_id, Role.name == "nurse", User.is_active.is_(True))
        .first()
    )
    if not nurse:
        raise HTTPException(status_code=400, detail="nurse_id must be an active nurse")

    acquire_nurse_lock(db, nurse.id)
    s_utc, _, e_buf_utc = compute_visit_window_utc(
        visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
    )
    cv, cr = find_nurse_conflict(db, nurse.id, s_utc, e_buf_utc, exclude_visit_id=visit.id)
    if cv or cr:
        raise_nurse_conflict_409(
            db, "admin", nurse.id, visit.visit_date, getattr(visit, "duration_minutes", 60), conflict_visit=cv, conflict_care_req=cr, exclude_visit_id=visit.id
        )
    raise_if_nurse_unavailable(
        db, nurse.id, s_utc, e_buf_utc, "admin", visit.visit_date, getattr(visit, "duration_minutes", 60)
    )

    now = datetime.now(timezone.utc)
    old_nid = visit.nurse_id
    visit.nurse_id = nurse.id
    visit.needs_nurse = False
    visit.cover_needed = False
    visit.assigned_at = now
    visit.updated_at = now

    # Override any PENDING cover requests for this visit
    db.query(CoverRequest).filter(
        CoverRequest.visit_id == visit.id, CoverRequest.status == "PENDING"
    ).update({"status": "CANCELLED", "decided_at": now}, synchronize_session=False)

    db.add(
        VisitAssignmentHistory(
            visit_id=visit.id,
            from_nurse=old_nid,
            to_nurse=nurse.id,
            reason=(body.reason or "Admin cover assignment").strip(),
            mode="ADMIN",
        )
    )
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    first_name = (nurse.full_name or "").strip().split()[0] if nurse.full_name else "Nurse"
    if patient and patient.patient_user_id:
        _notify(db, patient.patient_user_id, f"Your nurse for {visit.visit_date} is now {first_name}.")
    if patient:
        notify_permitted_family(db, patient.id, f"Your nurse for {visit.visit_date} is now {first_name}.")
    _notify(db, nurse.id, f"Assigned to cover visit #{visit.id} on {visit.visit_date} at {visit.visit_time}.")
    db.commit()
    db.refresh(visit)
    log_audit(
        db,
        action="admin_visit_nurse_assigned",
        user_id=admin.id,
        resource=f"visit:{visit.id}",
        details=f"from={old_nid}, to={nurse.id}, reason={body.reason}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


class VisitPriorityBody(BaseModel):
    priority: Literal["NORMAL", "CRITICAL"]


@app.patch("/visits/{visit_id}/priority")
def set_visit_priority(
    visit_id: int,
    body: VisitPriorityBody,
    request: Request,
    actor: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    visit.priority = body.priority
    visit.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(visit)
    log_audit(
        db,
        action="visit_priority_updated",
        user_id=actor.id,
        resource=f"visit:{visit.id}",
        details=f"priority={visit.priority}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


class NurseUnavailabilityRequest(BaseModel):
    start_at: datetime
    end_at: datetime
    type: Literal["SICK", "EMERGENCY", "LEAVE", "OTHER"]
    reason: str = ""


@app.post("/nurse/unavailability", status_code=status.HTTP_201_CREATED)
def nurse_create_unavailability(
    body: NurseUnavailabilityRequest,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Create nurse unavailability. Returns affected visits with cover/reschedule/support options (no auto-reassign)."""
    s_at = body.start_at if body.start_at.tzinfo else body.start_at.replace(tzinfo=timezone.utc)
    e_at = body.end_at if body.end_at.tzinfo else body.end_at.replace(tzinfo=timezone.utc)
    if e_at <= s_at:
        raise HTTPException(status_code=400, detail="end_at must be after start_at")

    immediate_approval = body.type in ("SICK", "EMERGENCY")
    unavail = NurseUnavailability(
        nurse_id=user.id,
        start_at=s_at,
        end_at=e_at,
        type=body.type,
        reason=(body.reason or "").strip(),
        status="APPROVED" if immediate_approval else "REQUESTED",
        decided_by=user.id if immediate_approval else None,
        decided_at=datetime.now(timezone.utc) if immediate_approval else None,
    )
    db.add(unavail)
    db.commit()
    db.refresh(unavail)

    candidate_visits = (
        db.query(Visit)
        .filter(Visit.nurse_id == user.id, Visit.status.notin_(("COMPLETED", "CANCELLED")))
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    affected: list[dict] = []
    for v in candidate_visits:
        v_start, _, v_end_buf = compute_visit_window_utc(
            v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
        )
        if not (v_start < e_at and s_at < v_end_buf):
            continue
        if immediate_approval:
            v.cover_needed = True
            v.updated_at = datetime.now(timezone.utc)
        affected.append(_build_visit_options(db, v, user.id))

    if immediate_approval and affected:
        db.commit()

    if not immediate_approval:
        notify_admins(
            db,
            f"Leave request #{unavail.id} from {user.full_name} ({s_at.date()} to {e_at.date()}) needs approval.",
        )
        db.commit()

    log_audit(
        db,
        action="nurse_unavailability_created",
        user_id=user.id,
        resource=f"unavailability:{unavail.id}",
        details=f"type={unavail.type}, status={unavail.status}, affected={len(affected)}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": unavail.id,
        "status": unavail.status,
        "type": unavail.type,
        "affected_visits": affected,
    }


@app.get("/admin/unavailability")
def admin_list_unavailability(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(NurseUnavailability).order_by(NurseUnavailability.id.desc()).all()
    return [
        {
            "id": r.id,
            "nurse_id": r.nurse_id,
            "start_at": r.start_at.isoformat(),
            "end_at": r.end_at.isoformat(),
            "type": r.type,
            "reason": r.reason,
            "status": r.status,
            "decided_by": r.decided_by,
            "decided_at": r.decided_at.isoformat() if r.decided_at else None,
        }
        for r in rows
    ]


class AdminUnavailabilityDecision(BaseModel):
    status: Literal["APPROVED", "REJECTED"]
    reason: str = ""


@app.patch("/admin/unavailability/{unavail_id}")
def admin_decide_unavailability(
    unavail_id: int,
    body: AdminUnavailabilityDecision,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(NurseUnavailability).filter(NurseUnavailability.id == unavail_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Unavailability request not found")
    row.status = body.status
    row.decided_by = admin.id
    row.decided_at = datetime.now(timezone.utc)

    affected_ids: list[int] = []
    if body.status == "APPROVED":
        s_at = row.start_at if row.start_at.tzinfo else row.start_at.replace(tzinfo=timezone.utc)
        e_at = row.end_at if row.end_at.tzinfo else row.end_at.replace(tzinfo=timezone.utc)
        visits = (
            db.query(Visit)
            .filter(Visit.nurse_id == row.nurse_id, Visit.status.notin_(("COMPLETED", "CANCELLED")))
            .all()
        )
        for v in visits:
            v_start, _, v_end_buf = compute_visit_window_utc(
                v.visit_date, v.visit_time, getattr(v, "duration_minutes", 60)
            )
            if v_start < e_at and s_at < v_end_buf:
                v.cover_needed = True
                v.updated_at = datetime.now(timezone.utc)
                affected_ids.append(v.id)
        if affected_ids:
            _notify(
                db,
                row.nurse_id,
                f"Your leave ({row.start_at.date()} to {row.end_at.date()}) was approved. Please arrange cover for visit(s) {affected_ids}.",
            )
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="admin_unavailability_decided",
        user_id=admin.id,
        resource=f"unavailability:{row.id}",
        details=f"status={row.status}, affected_visits={affected_ids}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": row.id, "status": row.status, "affected_visit_ids": affected_ids}


@app.post("/nurse/visits/{visit_id}/cover-escalate")
def nurse_escalate_cover_to_admin(
    visit_id: int,
    body: CoverEscalateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse notifies Admin when they cannot attend a visit and no cover nurse is available in the area."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You can only escalate your own visit")
    if visit.status in ("COMPLETED", "CANCELLED") or getattr(visit, "in_progress", False):
        raise HTTPException(status_code=409, detail="Visit cannot be escalated in its current state")

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    area_clean = (
        (body.area or "").strip()
        or ((getattr(patient, "service_zone", "") or getattr(patient, "city", "")) if patient else "")
        or "this area"
    )
    reason_clean = (body.reason or "").strip() or "No cover nurse available in area"
    now = datetime.now(timezone.utc)
    visit.cover_needed = True
    visit.updated_at = now

    notify_admins(
        db,
        f"No cover nurse in {area_clean}: {user.full_name} cannot attend Visit #{visit.id} ({visit.visit_date} {visit.visit_time}). {reason_clean}",
    )
    db.commit()
    log_audit(
        db,
        action="cover_no_nurse_in_area",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=json.dumps({
            "visit_id": visit.id,
            "nurse_id": user.id,
            "nurse_name": user.full_name,
            "area": area_clean,
            "reason": reason_clean,
        }),
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "visit_id": visit.id, "cover_needed": True, "area": area_clean}


def _sync_patient_assigned_nurse_to_visits(db: Session) -> None:
    """Keep Visit.nurse_id / status / needs_nurse synchronized with Patient.assigned_nurse_id."""
    changed = False
    stale_assigned = (
        db.query(Visit)
        .filter(
            Visit.nurse_id.isnot(None),
            Visit.cover_needed.is_(False),
            Visit.needs_nurse.is_(True),
            Visit.status != "UNASSIGNED",
        )
        .all()
    )
    for v in stale_assigned:
        v.needs_nurse = False
        changed = True

    unassigned_rows = (
        db.query(Visit)
        .filter(
            Visit.nurse_id.is_(None),
            Visit.status == "UNASSIGNED",
            Visit.cover_needed.is_(False),
            Visit.care_request_id.is_(None),
        )
        .all()
    )
    if unassigned_rows:
        pids = {v.patient_id for v in unassigned_rows}
        pats = {p.id: p for p in db.query(Patient).filter(Patient.id.in_(pids)).all()}
        nids = {p.assigned_nurse_id for p in pats.values() if p.assigned_nurse_id}
        active_nurses = (
            {
                u.id
                for u in db.query(User.id)
                .join(Role)
                .filter(User.id.in_(nids), Role.name == "nurse", User.is_active.is_(True))
                .all()
            }
            if nids
            else set()
        )
        now_utc = datetime.now(timezone.utc)
        for v in unassigned_rows:
            pat = pats.get(v.patient_id)
            if pat and pat.assigned_nurse_id and pat.assigned_nurse_id in active_nurses:
                v.nurse_id = pat.assigned_nurse_id
                v.needs_nurse = False
                v.status = "CONFIRMED"
                v.nurse_accepted = True
                v.patient_accepted = True
                v.assigned_at = now_utc
                v.change_reason = ""
                changed = True

    ec_unassigned = (
        db.query(Visit)
        .filter(
            Visit.care_request_id.isnot(None),
            Visit.status.notin_(("COMPLETED", "CANCELLED")),
            (Visit.nurse_id.is_(None)) | (Visit.status == "UNASSIGNED") | (Visit.needs_nurse.is_(True)),
        )
        .all()
    )
    if ec_unassigned:
        cr_ids = {v.care_request_id for v in ec_unassigned if v.care_request_id}
        crs = {c.id: c for c in db.query(CareRequest).filter(CareRequest.id.in_(cr_ids)).all()} if cr_ids else {}
        for v in ec_unassigned:
            cr = crs.get(v.care_request_id)
            if cr and cr.assigned_nurse_id and cr.status in ("accepted", "in_progress", "completed"):
                v.nurse_id = cr.assigned_nurse_id
                v.needs_nurse = False
                v.status = "CONFIRMED"
                v.nurse_accepted = True
                v.patient_accepted = True
                changed = True
    if changed:
        db.commit()


@app.get("/admin/replacements")
def admin_list_replacements(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: overview of visits needing cover/nurse, cover requests, area alerts, and assignment history."""
    _sync_patient_assigned_nurse_to_visits(db)
    expire_stale_cover_requests(db)
    check_and_repeat_support_reminders(db)
    needs = (
        db.query(Visit)
        .filter((Visit.needs_nurse.is_(True)) | (Visit.cover_needed.is_(True)), Visit.status.notin_(("COMPLETED", "CANCELLED")))
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    history = db.query(VisitAssignmentHistory).order_by(VisitAssignmentHistory.id.desc()).limit(100).all()
    cover_reqs = db.query(CoverRequest).order_by(CoverRequest.id.desc()).limit(100).all()
    alert_logs = (
        db.query(AuditLog)
        .filter(AuditLog.action == "cover_no_nurse_in_area")
        .order_by(AuditLog.id.desc())
        .limit(50)
        .all()
    )

    all_active_visits = (
        db.query(Visit)
        .filter(Visit.status != "CANCELLED")
        .order_by(Visit.visit_date.asc(), Visit.visit_time.asc(), Visit.id.asc())
        .limit(500)
        .all()
    )
    visit_ids_needed = {v.id for v in needs} | {cr.visit_id for cr in cover_reqs} | {v.id for v in all_active_visits}
    visits_by_id = {
        v.id: v for v in db.query(Visit).filter(Visit.id.in_(visit_ids_needed)).all()
    } if visit_ids_needed else {}
    patient_ids = {v.patient_id for v in visits_by_id.values()}
    patients_by_id = {
        p.id: p for p in db.query(Patient).filter(Patient.id.in_(patient_ids)).all()
    } if patient_ids else {}
    pat_user_ids = {p.patient_user_id for p in patients_by_id.values() if p.patient_user_id}
    nurse_ids = {
        uid
        for uid in (
            [cr.from_nurse for cr in cover_reqs]
            + [cr.to_nurse for cr in cover_reqs]
            + [v.nurse_id for v in visits_by_id.values() if v.nurse_id]
        )
        if uid
    }
    users_by_id = {
        u.id: u for u in db.query(User).filter(User.id.in_(pat_user_ids | nurse_ids)).all()
    } if (pat_user_ids | nurse_ids) else {}

    pat_locs_by_pid: dict[int, PatientLocation] = {}
    if patient_ids:
        for pl in db.query(PatientLocation).filter(PatientLocation.patient_id.in_(patient_ids)).order_by(PatientLocation.id.desc()).all():
            if pl.patient_id not in pat_locs_by_pid:
                pat_locs_by_pid[pl.patient_id] = pl

    cr_ids_needed = {v.care_request_id for v in visits_by_id.values() if getattr(v, "care_request_id", None)}
    crs_by_id = {
        c.id: c for c in db.query(CareRequest).filter(CareRequest.id.in_(cr_ids_needed)).all()
    } if cr_ids_needed else {}

    plan_ids_needed = {v.plan_id for v in visits_by_id.values() if getattr(v, "plan_id", None)}
    plans_by_id = {
        pl.id: pl for pl in db.query(CarePlan).filter(CarePlan.id.in_(plan_ids_needed)).all()
    } if plan_ids_needed else {}

    def _visit_extra_meta(v: Visit) -> dict:
        pat = patients_by_id.get(v.patient_id)
        p_usr = users_by_id.get(pat.patient_user_id) if (pat and pat.patient_user_id) else None
        ploc = pat_locs_by_pid.get(v.patient_id)
        p_email = (p_usr.email if p_usr and p_usr.email else "") or ""
        p_area = (getattr(pat, "service_zone", "") or getattr(pat, "city", "") or "Mumbai").strip() if pat else "Mumbai"
        p_addr = (ploc.label if ploc and ploc.label else "") or p_area
        n_usr = users_by_id.get(v.nurse_id) if v.nurse_id else None
        n_email = (n_usr.email if n_usr and n_usr.email else "") or ""
        n_phone = (n_usr.phone if n_usr and n_usr.phone else "") or ""
        unassigned_reason = ""
        if not v.nurse_id:
            if getattr(v, "needs_nurse", False):
                unassigned_reason = "No matching nurse available in area or previous nurse declined/timed out."
            else:
                unassigned_reason = "Nurse not yet assigned for this scheduled visit."

        cr_id = getattr(v, "care_request_id", None)
        cr_row = crs_by_id.get(cr_id) if cr_id else None
        if cr_row:
            st_lbl = "Non-Nursing" if (cr_row.staff_type or "") == "non_nursing" else "Nursing"
            ct_lbl = (cr_row.care_type or "EXTRA_CARE").replace("_", " ").title()
            dur_lbl = (cr_row.duration_text or "").strip()
            note_lbl = (cr_row.translated_en or cr_row.note or "").strip()
            benefit = f"{st_lbl} · {ct_lbl}"
            if dur_lbl:
                benefit += f" ({dur_lbl})"
            if note_lbl:
                benefit += f" — {note_lbl}"
            amt_paise = getattr(cr_row, "price_total_paise", None)
            amt_inr = (amt_paise // 100) if amt_paise else getattr(cr_row, "price_total", None)
            ec_pay = (
                db.query(ExtraCarePayment)
                .filter(ExtraCarePayment.care_request_id == cr_row.id)
                .order_by(ExtraCarePayment.id.desc())
                .first()
            )
            pay_st = getattr(cr_row, "payment_status", None) or "pending"
            if not v.nurse_id and pay_st != "paid":
                unassigned_reason = f"Payment status is '{pay_st}' — nurse assignment waits until payment is confirmed."
            return {
                "staff_type": getattr(v, "staff_type", None) or cr_row.staff_type or "nursing",
                "patient_email": p_email,
                "patient_address": p_addr,
                "patient_lat": ploc.home_lat if ploc else None,
                "patient_lng": ploc.home_lng if ploc else None,
                "nurse_email": n_email,
                "nurse_phone": n_phone,
                "visit_kind": "extra_care",
                "visit_kind_label": "Extra Care Visit",
                "care_request_id": cr_row.id,
                "visit_benefit": benefit,
                "payment_status": pay_st,
                "amount_inr": amt_inr,
                "receipt_number": ec_pay.receipt_number if ec_pay else "",
                "gateway_payment_id": ec_pay.gateway_payment_id if ec_pay else "",
                "unassigned_reason": unassigned_reason,
            }

        plan_row = plans_by_id.get(v.plan_id) if getattr(v, "plan_id", None) else None
        benefit = "Scheduled post-discharge home nursing visit & vitals check"
        if plan_row:
            parts = [p for p in [plan_row.visit_pattern, f"{plan_row.visit_count} visits" if plan_row.visit_count else ""] if p]
            summary_txt = ""
            try:
                pj = json.loads(plan_row.plan_json or "{}")
                summary_txt = (pj.get("summary") or pj.get("diagnosis") or "").strip()
            except Exception:
                pass
            if not summary_txt and plan_row.admin_notes:
                summary_txt = plan_row.admin_notes.strip()
            benefit = " · ".join(parts) if parts else "Scheduled Home Care Plan"
            if summary_txt:
                benefit += f" — {summary_txt}"
        return {
            "staff_type": getattr(v, "staff_type", None) or "nursing",
            "patient_email": p_email,
            "patient_address": p_addr,
            "patient_lat": ploc.home_lat if ploc else None,
            "patient_lng": ploc.home_lng if ploc else None,
            "nurse_email": n_email,
            "nurse_phone": n_phone,
            "visit_kind": "regular",
            "visit_kind_label": "Regular Home Care",
            "care_request_id": None,
            "visit_benefit": benefit,
            "payment_status": "plan_covered",
            "amount_inr": (getattr(v, "price_total_paise", None) // 100) if getattr(v, "price_total_paise", None) else None,
            "receipt_number": "",
            "gateway_payment_id": "",
            "unassigned_reason": unassigned_reason,
        }

    pat_contact_cache: dict[int, tuple[str, str, str]] = {}

    def _pat_contact(patient_id: int) -> tuple[str, str, str]:
        if patient_id in pat_contact_cache:
            return pat_contact_cache[patient_id]
        pat = patients_by_id.get(patient_id)
        if not pat:
            res = (f"Patient #{patient_id}", "", "Mumbai")
            pat_contact_cache[patient_id] = res
            return res
        area = (getattr(pat, "service_zone", "") or getattr(pat, "city", "") or "Mumbai").strip()
        p_usr = users_by_id.get(pat.patient_user_id) if pat.patient_user_id else None
        phone = (p_usr.phone if p_usr and p_usr.phone else "") or (getattr(pat, "emergency_contact_phone", "") or "")
        name = (p_usr.full_name if p_usr and p_usr.full_name else "") or f"Patient #{patient_id}"
        res = (name, phone, area)
        pat_contact_cache[patient_id] = res
        return res

    area_alerts: list[dict] = []
    latest_alert_by_visit: dict[int, dict] = {}
    for al in alert_logs:
        try:
            meta = json.loads(al.details or "{}")
        except Exception:
            meta = {}
        vid = int(meta.get("visit_id") or (al.resource.split(":")[-1] if al.resource and ":" in al.resource else 0) or 0)
        v = visits_by_id.get(vid) or (db.query(Visit).filter(Visit.id == vid).first() if vid else None)
        if not v or v.status in ("COMPLETED", "CANCELLED"):
            continue
        p_name, p_phone, p_area = _pat_contact(v.patient_id)
        item = {
            "id": al.id,
            "visit_id": v.id,
            "nurse_id": meta.get("nurse_id") or al.user_id,
            "nurse_name": meta.get("nurse_name") or "",
            "patient_id": v.patient_id,
            "patient_name": p_name,
            "patient_phone": p_phone,
            "area": meta.get("area") or p_area,
            "visit_date": v.visit_date,
            "visit_time": v.visit_time,
            "reason": meta.get("reason") or "No cover nurse available in area",
            "cover_needed": bool(v.cover_needed),
            "at": al.created_at.isoformat(),
        }
        area_alerts.append(item)
        if v.id not in latest_alert_by_visit:
            latest_alert_by_visit[v.id] = item

    needs_serialized: list[dict] = []
    for v in needs:
        sv = _serialize_visit(db, v)
        p_name, p_phone, p_area = _pat_contact(v.patient_id)
        if not sv.get("patient_name") or sv["patient_name"].startswith("Patient #"):
            sv["patient_name"] = p_name
        sv["patient_phone"] = p_phone
        sv["area"] = p_area
        sv["latest_alert"] = latest_alert_by_visit.get(v.id)
        sv.update(_visit_extra_meta(v))
        needs_serialized.append(sv)

    cover_requests_serialized: list[dict] = []
    for cr in cover_reqs:
        v = visits_by_id.get(cr.visit_id)
        p_name, p_phone, p_area = _pat_contact(v.patient_id) if v else ("", "", "Mumbai")
        fn = users_by_id.get(cr.from_nurse)
        tn = users_by_id.get(cr.to_nurse)
        extra_m = _visit_extra_meta(v) if v else {
            "patient_email": "",
            "patient_address": p_area,
            "visit_kind": "regular",
            "visit_kind_label": "Regular Home Care",
            "care_request_id": None,
            "visit_benefit": "Scheduled Home Care Visit",
            "payment_status": "plan_covered",
            "amount_inr": None,
        }
        cover_requests_serialized.append({
            "id": cr.id,
            "visit_id": cr.visit_id,
            "patient_id": v.patient_id if v else None,
            "patient_name": p_name,
            "patient_phone": p_phone,
            "area": p_area,
            "visit_date": v.visit_date if v else "",
            "visit_time": v.visit_time if v else "",
            "from_nurse": cr.from_nurse,
            "from_nurse_name": fn.full_name if fn else f"Nurse #{cr.from_nurse}",
            "to_nurse": cr.to_nurse,
            "to_nurse_name": tn.full_name if tn else f"Nurse #{cr.to_nurse}",
            "status": cr.status,
            "note": cr.note or "",
            "created_at": cr.created_at.isoformat(),
            "expires_at": cr.expires_at.isoformat() if cr.expires_at else None,
            "decided_at": cr.decided_at.isoformat() if cr.decided_at else None,
            **extra_m,
        })

    all_visits_serialized: list[dict] = []
    for v in all_active_visits:
        p_name, p_phone, p_area = _pat_contact(v.patient_id)
        n_usr = users_by_id.get(v.nurse_id) if v.nurse_id else None
        all_visits_serialized.append({
            "id": v.id,
            "patient_id": v.patient_id,
            "patient_name": p_name,
            "patient_phone": p_phone,
            "area": p_area,
            "nurse_id": v.nurse_id,
            "nurse_name": n_usr.full_name if n_usr else "",
            "visit_date": v.visit_date,
            "visit_time": v.visit_time,
            "status": v.status,
            "staff_type": getattr(v, "staff_type", None) or (crs_by_id[v.care_request_id].staff_type if getattr(v, "care_request_id", None) and v.care_request_id in crs_by_id else "nursing"),
            "cover_needed": bool(getattr(v, "cover_needed", False)),
            "needs_nurse": bool(getattr(v, "needs_nurse", False)),
            "latest_alert": latest_alert_by_visit.get(v.id),
            **_visit_extra_meta(v),
        })

    return {
        "needs_nurse": needs_serialized,
        "all_visits": all_visits_serialized,
        "area_alerts": area_alerts,
        "cover_requests": cover_requests_serialized,
        "covered": [
            {"id": h.id, "visit_id": h.visit_id, "from_nurse": h.from_nurse, "to_nurse": h.to_nurse, "reason": h.reason, "at": h.created_at.isoformat()}
            for h in history if h.mode == "COVER" and h.to_nurse is not None
        ],
        "manually_reassigned": [
            {"id": h.id, "visit_id": h.visit_id, "from_nurse": h.from_nurse, "to_nurse": h.to_nurse, "reason": h.reason, "at": h.created_at.isoformat()}
            for h in history if h.mode == "ADMIN"
        ],
    }


@app.post("/admin/visits/{visit_id}/reschedule")
def admin_reschedule_visit(
    visit_id: int,
    body: AdminRescheduleVisitBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: reschedule a visit (e.g. to today or tomorrow) when no cover nurse is available."""
    visit = db.query(Visit).filter(Visit.id == visit_id).with_for_update().first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(status_code=409, detail="Cannot reschedule a completed or cancelled visit")

    new_date = (body.visit_date or "").strip()
    new_time = (body.visit_time or "").strip() or visit.visit_time
    if not new_date:
        raise HTTPException(status_code=422, detail="visit_date is required")

    now = datetime.now(timezone.utc)
    visit.previous_visit_date = visit.visit_date
    visit.previous_visit_time = visit.visit_time
    visit.visit_date = new_date
    visit.visit_time = new_time
    visit.change_reason = (body.reason or "").strip() or "Rescheduled by admin"
    visit.proposed_by_role = "admin"
    visit.updated_at = now

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if patient and patient.patient_user_id:
        _notify(
            db,
            patient.patient_user_id,
            f"Your visit #{visit.id} has been rescheduled to {new_date} at {new_time}. {visit.change_reason}",
        )
    if visit.nurse_id:
        _notify(
            db,
            visit.nurse_id,
            f"Visit #{visit.id} has been rescheduled to {new_date} at {new_time}.",
        )
    db.commit()
    db.refresh(visit)
    log_audit(
        db,
        action="admin_visit_rescheduled",
        user_id=admin.id,
        resource=f"visit:{visit.id}",
        details=f"from={visit.previous_visit_date} {visit.previous_visit_time} to={new_date} {new_time}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_visit(db, visit)


@app.post("/admin/visits/{visit_id}/message-patient")
def admin_message_patient_for_visit(
    visit_id: int,
    body: AdminVisitMessageBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: send a cover/schedule update into the Patient & Family Support Chat and notify them."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    msg = (body.message or "").strip()
    if not msg:
        raise HTTPException(status_code=422, detail="Message cannot be empty")
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")

    th = (
        db.query(SupportThread)
        .filter(
            SupportThread.patient_id == patient.id,
            SupportThread.visit_id == visit.id,
            SupportThread.status == "OPEN",
        )
        .order_by(SupportThread.id.desc())
        .first()
    )
    if not th:
        th = SupportThread(
            patient_id=patient.id,
            topic="VISIT_COVER",
            visit_id=visit.id,
            status="OPEN",
        )
        db.add(th)
        db.flush()

    sm = SupportMessage(
        thread_id=th.id,
        sender="ADMIN",
        sender_user_id=admin.id,
        text=msg,
    )
    db.add(sm)

    notified_user_ids: set[int] = set()
    if patient.patient_user_id:
        _notify(db, patient.patient_user_id, msg)
        notified_user_ids.add(patient.patient_user_id)
    fam_rows = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.patient_id == patient.id, FamilyConsent.is_active.is_(True))
        .all()
    )
    for fc in fam_rows:
        if fc.family_user_id and fc.family_user_id not in notified_user_ids:
            _notify(db, fc.family_user_id, msg)
            notified_user_ids.add(fc.family_user_id)

    db.commit()
    db.refresh(th)
    db.refresh(sm)
    log_audit(
        db,
        action="admin_cover_patient_messaged",
        user_id=admin.id,
        resource=f"visit:{visit.id}",
        details=f"thread_id={th.id} {msg[:200]}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "visit_id": visit.id, "thread_id": th.id, "message_id": sm.id}


@app.get("/admin/nurses/availability")
def admin_nurses_availability(
    date_str: str = Query(..., alias="date"),
    zone: str = "",
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: free and busy windows for active nurses on a given date."""
    nurse_role = db.query(Role).filter(Role.name == "nurse").first()
    nurses = (
        db.query(User)
        .filter(User.role_id == nurse_role.id, User.is_active.is_(True))
        .all()
        if nurse_role
        else []
    )
    profiles = {
        p.nurse_id: p
        for p in db.query(NurseProfile).filter(NurseProfile.nurse_id.in_([n.id for n in nurses])).all()
    } if nurses else {}

    out = []
    zone_low = zone.strip().lower()
    for n in nurses:
        prof = profiles.get(n.id)
        if prof and not prof.is_active:
            continue
        if zone_low and prof and prof.service_zones:
            if zone_low not in {z.strip().lower() for z in prof.service_zones}:
                continue
        day_visits = (
            db.query(Visit)
            .filter(
                Visit.nurse_id == n.id,
                Visit.visit_date == date_str,
                Visit.status.notin_(("COMPLETED", "CANCELLED")),
            )
            .order_by(Visit.id.asc())
            .all()
        )
        busy = [
            {
                "type": "VISIT",
                "visit_id": v.id,
                "time": v.visit_time,
                "duration_minutes": getattr(v, "duration_minutes", 60),
                "reason": f"Visit #{v.id} ({v.status})",
            }
            for v in day_visits
        ]
        free_slots = compute_suggested_slots(db, n.id, date_str, 60, limit=6)
        out.append({
            "nurse_id": n.id,
            "nurse_name": n.full_name,
            "busy_windows": busy,
            "free_slots": free_slots,
        })
    return out


class HomeLocationRequest(BaseModel):
    home_lat: float
    home_lng: float
    label: str = "Home"


@app.put("/patient/home-location")
def upsert_patient_home_location(
    body: HomeLocationRequest,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient record not found")
    loc = db.query(PatientLocation).filter(PatientLocation.patient_id == patient.id).first()
    if not loc:
        loc = PatientLocation(patient_id=patient.id, home_lat=body.home_lat, home_lng=body.home_lng, label=body.label)
        db.add(loc)
    else:
        loc.home_lat = body.home_lat
        loc.home_lng = body.home_lng
        loc.label = body.label
    db.commit()
    db.refresh(loc)
    return {"patient_id": patient.id, "home_lat": loc.home_lat, "home_lng": loc.home_lng, "label": loc.label}


class ShareLocationRequest(BaseModel):
    lat: float
    lng: float
    accuracy: float | None = None


def _save_visit_location_share(
    db: Session, visit: Visit, patient: Patient, body: ShareLocationRequest, kind: str, user: User, request: Request
) -> dict:
    if not visit.nurse_id:
        raise HTTPException(status_code=400, detail="Visit has no assigned nurse")
    _, v_end, _ = compute_visit_window_utc(visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60))
    expires_at = v_end + timedelta(hours=1)
    share = (
        db.query(VisitLocationShare)
        .filter(VisitLocationShare.visit_id == visit.id, VisitLocationShare.kind == kind)
        .first()
    )
    if not share:
        share = VisitLocationShare(
            visit_id=visit.id,
            patient_id=patient.id,
            nurse_id=visit.nurse_id,
            lat=body.lat,
            lng=body.lng,
            accuracy=body.accuracy,
            kind=kind,
            expires_at=expires_at,
        )
        db.add(share)
    else:
        share.nurse_id = visit.nurse_id
        share.lat = body.lat
        share.lng = body.lng
        share.accuracy = body.accuracy
        share.expires_at = expires_at
    db.commit()
    db.refresh(share)
    log_audit(
        db,
        action="visit_location_shared",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"kind={kind}",
        ip_address=request.client.host if request.client else "",
    )
    return {"visit_id": visit.id, "kind": kind, "expires_at": share.expires_at.isoformat()}


@app.post("/patient/visits/{visit_id}/share-location")
def patient_share_visit_pin(
    visit_id: int,
    body: ShareLocationRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not patient or not visit or visit.patient_id != patient.id:
        raise HTTPException(status_code=404, detail="Visit not found")
    return _save_visit_location_share(db, visit, patient, body, "PIN", user, request)


@app.post("/patient/visits/{visit_id}/live-location")
def patient_share_visit_live(
    visit_id: int,
    body: ShareLocationRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not patient or not visit or visit.patient_id != patient.id:
        raise HTTPException(status_code=404, detail="Visit not found")
    return _save_visit_location_share(db, visit, patient, body, "LIVE", user, request)


@app.delete("/patient/visits/{visit_id}/live-location")
def patient_stop_visit_live(
    visit_id: int,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not patient or not visit or visit.patient_id != patient.id:
        raise HTTPException(status_code=404, detail="Visit not found")
    db.query(VisitLocationShare).filter(
        VisitLocationShare.visit_id == visit.id, VisitLocationShare.kind == "LIVE"
    ).delete(synchronize_session=False)
    db.commit()
    return {"stopped": True}


@app.get("/nurse/visits/{visit_id}/patient-location")
def nurse_get_visit_patient_location(
    visit_id: int,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Current assigned nurse only, from visit start -2h to end +1h; falls back to home pin."""
    now = datetime.now(timezone.utc)
    # Purge shared coordinates 24h after visit completion (keep PatientLocation home pin)
    cutoff_24h = now - timedelta(hours=24)
    old_completed_ids = [
        v.id
        for v in db.query(Visit)
        .filter(Visit.status == "COMPLETED", Visit.completed_at.is_not(None), Visit.completed_at <= cutoff_24h)
        .all()
    ]
    if old_completed_ids:
        db.query(VisitLocationShare).filter(VisitLocationShare.visit_id.in_(old_completed_ids)).delete(
            synchronize_session=False
        )
        db.commit()

    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the current assigned nurse can view visit location")

    v_start, v_end, _ = compute_visit_window_utc(
        visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
    )
    win_start = v_start - timedelta(hours=2)
    win_end = v_end + timedelta(hours=1)
    if not (win_start <= now <= win_end):
        raise HTTPException(
            status_code=403,
            detail="Patient location is available only from 2 hours before visit start until 1 hour after visit end",
        )

    # Expire stale LIVE shares
    db.query(VisitLocationShare).filter(
        VisitLocationShare.visit_id == visit.id,
        VisitLocationShare.kind == "LIVE",
        VisitLocationShare.expires_at < now,
    ).delete(synchronize_session=False)
    db.commit()

    share = (
        db.query(VisitLocationShare)
        .filter(VisitLocationShare.visit_id == visit.id, VisitLocationShare.expires_at >= now)
        .order_by(VisitLocationShare.updated_at.desc())
        .first()
    )
    if share:
        lat, lng, source = share.lat, share.lng, share.kind
    else:
        home = db.query(PatientLocation).filter(PatientLocation.patient_id == visit.patient_id).first()
        if not home:
            raise HTTPException(status_code=404, detail="No shared or home location available")
        lat, lng, source = home.home_lat, home.home_lng, "HOME_PIN"

    log_audit(
        db,
        action="visit_location_viewed",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"source={source}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "source": source,
        "lat": lat,
        "lng": lng,
        "navigate_url": f"https://www.google.com/maps/dir/?api=1&destination={lat},{lng}",
    }


# ---------------------------------------------------------------------------
# Patient Daily Check-Ins, Extra Care Requests, and Latest Visit Summary
# ---------------------------------------------------------------------------


class PatientCheckinRequest(BaseModel):
    mood: Literal["GOOD", "OKAY", "NOT_WELL"]
    symptoms: list[str] = []
    note: str = ""
    original_text: str | None = None
    original_lang: str = "en"
    input_method: Literal["TYPED", "VOICE"] = "TYPED"
    checkin_date: str | None = None


class CareRequestCreate(BaseModel):
    care_type: Literal["CHECKUP_VISIT", "FEW_HOURS", "FULL_DAY", "NIGHT_SHIFT", "BED_CARE", "OTHER"]
    staff_type: Literal["nursing", "non_nursing", "not_sure"] = "not_sure"
    gender_preference: Literal["", "any", "female", "male"] = ""
    start_date: str
    start_time: str = "10:00 AM"
    duration_text: str = ""
    duration_value: int | None = None
    duration_unit: Literal["hours", "days", "24h", "night"] | None = None
    hours_per_day: int | None = None
    note: str = ""
    original_text: str | None = None
    original_lang: str = "en"
    input_method: Literal["TYPED", "VOICE"] = "TYPED"
    terms_accepted: bool = False
    request_only: bool = False
    patient_name: str | None = None
    patient_phone: str | None = None
    patient_email: str | None = None
    patient_address: str | None = None


class AdminOfferPriceRequest(BaseModel):
    price_total: int
    price_per_day: int | None = None
    admin_message: str | None = None


class AdminDeclineCareRequest(BaseModel):
    reason: str


class AdminAssignCareRequest(BaseModel):
    assigned_nurse_id: int
    admin_message: str | None = None


class AdminCareRequestUpdate(BaseModel):
    status: Literal["ASSIGNED", "NOT_AVAILABLE"]
    assigned_nurse_id: int | None = None
    admin_message: str | None = None


def _get_patient_for_user(db: Session, user: User) -> Patient:
    if user.role and user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
        patient = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not patient:
            raise HTTPException(status_code=404, detail="Patient not found")
        return patient

    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient and user.role and user.role.name == "patient":
        # Auto-link by phone if an admin-created patient record exists, otherwise create a self-service record
        phone_clean = (user.phone or "").strip()
        if phone_clean:
            patient = (
                db.query(Patient)
                .filter(Patient.patient_user_id.is_(None), Patient.emergency_contact_phone == phone_clean)
                .first()
            )
            if patient:
                patient.patient_user_id = user.id
                db.commit()
                db.refresh(patient)
        if not patient:
            import uuid as _uuid
            patient = Patient(
                care_patient_id=f"self-{user.id}-{_uuid.uuid4().hex[:8]}",
                created_by=user.id,
                patient_user_id=user.id,
                city=(getattr(user, "city", None) or "Mumbai").strip() or "Mumbai",
                emergency_contact_phone=phone_clean or "",
            )
            db.add(patient)
            db.commit()
            db.refresh(patient)
    if not patient:
        raise HTTPException(status_code=404, detail="No patient record linked to this login")
    return patient


DEFAULT_ESCALATION_SYMPTOMS = [
    {"symptom_key": "breathless", "label": "Breathless"},
    {"symptom_key": "dizzy", "label": "Dizzy"},
    {"symptom_key": "pain", "label": "Pain"},
]


def ensure_checkin_escalation_config(db: Session) -> list[CheckinEscalationConfig]:
    existing = {r.symptom_key: r for r in db.query(CheckinEscalationConfig).all()}
    created = False
    for item in DEFAULT_ESCALATION_SYMPTOMS:
        if item["symptom_key"] not in existing:
            row = CheckinEscalationConfig(symptom_key=item["symptom_key"], label=item["label"], is_active=True)
            db.add(row)
            existing[item["symptom_key"]] = row
            created = True
    if created:
        db.commit()
    return [r for r in existing.values() if r.is_active]


def _get_or_cache_translation(
    db: Session | None,
    row: PatientCheckin,
    target_lang: str,
) -> tuple[str | None, str]:
    orig = (row.original_text or row.note or "").strip()
    orig_lang = (row.original_lang or "en").strip().lower()
    tlang = (target_lang or "en").strip().lower()
    if not orig:
        return None, "NONE"
    if tlang == orig_lang:
        return orig, "DONE"
    try:
        cache: dict[str, str] = json.loads(row.translations_cache_json or "{}")
    except json.JSONDecodeError:
        cache = {}
    if tlang == "en" and row.translated_en:
        cache["en"] = row.translated_en
    if tlang in cache and cache[tlang]:
        return cache[tlang], "DONE"
    tr = get_translator().translate_text(orig, orig_lang, tlang)
    if tr.translated_en and db is not None:
        cache[tlang] = tr.translated_en
        row.translations_cache_json = json.dumps(cache)
        if tlang == "en":
            row.translated_en = tr.translated_en
        db.commit()
    return tr.translated_en, tr.status


def _serialize_checkin(
    row: PatientCheckin,
    *,
    target_lang: str | None = None,
    db: Session | None = None,
) -> dict:
    advice_msg = (
        "Your nurse has been notified. If this is an emergency, contact your hospital or local emergency services. VivoQuest does not diagnose."
        if row.alert_level == "ADVISE_DOCTOR"
        else None
    )
    orig = row.original_text or row.note
    orig_lang = row.original_lang or "en"
    tlang = (target_lang or "en").strip().lower()
    translated_text = row.translated_en
    t_status = row.translation_status or "NONE"
    if target_lang:
        translated_text, t_status = _get_or_cache_translation(db, row, tlang)

    return {
        "id": row.id,
        "patient_id": row.patient_id,
        "checkin_date": row.checkin_date,
        "mood": row.mood,
        "symptoms": list(row.symptoms or []),
        "note": row.note,
        "original_text": orig,
        "original_lang": orig_lang,
        "translated_en": row.translated_en,
        "translated_text": translated_text,
        "translated_lang": tlang,
        "translation_status": t_status,
        "input_method": row.input_method,
        "alert_level": row.alert_level,
        "escalated": row.alert_level == "ADVISE_DOCTOR",
        "alert_keywords": list(row.alert_keywords or []),
        "advice_message": advice_msg,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _list_checkins_for_patient(
    db: Session,
    patient_id: int,
    days: int,
    *,
    target_lang: str | None = None,
) -> list[dict]:
    clamped_days = max(1, min(days, 90))
    cutoff_date = (datetime.now(timezone.utc).date() - timedelta(days=clamped_days - 1)).isoformat()
    rows = (
        db.query(PatientCheckin)
        .filter(PatientCheckin.patient_id == patient_id, PatientCheckin.checkin_date >= cutoff_date)
        .order_by(PatientCheckin.checkin_date.desc(), PatientCheckin.id.desc())
        .all()
    )
    return [_serialize_checkin(r, target_lang=target_lang, db=db) for r in rows]


_PRICE_VISIBLE_STATUSES = {
    "awaiting_payment",
    "paid",
    "matching",
    "unmatched",
    "refunded",
    "price_offered",
    "patient_agreed",
    "confirmed",
    "assigned",
    "accepted",
    "in_progress",
    "completed",
    "cancelled",
    "patient_declined",
    "expired",
    "ASSIGNED",
}


def _detect_lang_from_text(text: str, hint: str = "en") -> str:
    clean = (text or "").strip()
    h = (hint or "").strip().lower()
    if h and h not in ("auto", "other"):
        return h[:16]
    if any("\u0900" <= ch <= "\u097f" for ch in clean):
        return "mr"
    if any("\u0980" <= ch <= "\u09ff" for ch in clean):
        return "bn"
    if any("\u0a80" <= ch <= "\u0aff" for ch in clean):
        return "gu"
    if any("\u0b80" <= ch <= "\u0bff" for ch in clean):
        return "ta"
    if any("\u0c00" <= ch <= "\u0c7f" for ch in clean):
        return "te"
    if any("\u0c80" <= ch <= "\u0cff" for ch in clean):
        return "kn"
    if any("\u0d00" <= ch <= "\u0d7f" for ch in clean):
        return "ml"
    return "en"


def _notify_patient_and_family_care_request(db: Session, patient_id: int, text_msg: str) -> None:
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat and pat.patient_user_id:
        _notify(db, pat.patient_user_id, text_msg)
    consents = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.patient_id == patient_id, FamilyConsent.is_active.is_(True))
        .all()
    )
    for c in consents:
        _notify(db, c.family_user_id, text_msg)


def _sync_care_request_reminders_and_expiry(db: Session, now: datetime | None = None) -> None:
    """Send 24h reminder once and mark 48h unanswered price offers as expired."""
    cur_now = now or datetime.now(timezone.utc)
    rows = db.query(CareRequest).filter(CareRequest.status == "price_offered").all()
    changed = False
    for row in rows:
        offered_at = row.price_offered_at
        if not offered_at:
            continue
        if offered_at.tzinfo is None:
            offered_at = offered_at.replace(tzinfo=timezone.utc)
        expire_at = offered_at + timedelta(hours=settings.care_request_expire_hours)
        remind_at = offered_at + timedelta(hours=settings.care_request_reminder_hours)
        if cur_now >= expire_at:
            row.status = "expired"
            row.updated_at = cur_now
            _notify_patient_and_family_care_request(
                db,
                row.patient_id,
                f"Your extra care request #{row.id} has expired because no reply was received within {settings.care_request_expire_hours} hours.",
            )
            _notify_admins(db, f"Extra care request #{row.id} expired after {settings.care_request_expire_hours}h with no patient reply.")
            changed = True
        elif cur_now >= remind_at and row.price_reminder_sent_at is None:
            row.price_reminder_sent_at = cur_now
            row.updated_at = cur_now
            _notify_patient_and_family_care_request(
                db,
                row.patient_id,
                "Your extra care price is ready. Tap to review.",
            )
            changed = True
    if changed:
        db.commit()


def _serialize_care_request(db: Session, row: CareRequest, *, include_price: bool = True, can_act: bool = True) -> dict:
    nurse = db.query(User).filter(User.id == row.assigned_nurse_id).first() if row.assigned_nurse_id else None
    pat = db.query(Patient).filter(Patient.id == row.patient_id).first()
    pat_user = db.query(User).filter(User.id == pat.patient_user_id).first() if pat and pat.patient_user_id else None
    orig = row.original_text or row.note
    show_price = include_price and (row.status in _PRICE_VISIBLE_STATUSES)
    try:
        visit_ids = json.loads(row.confirmed_visit_ids_json or "[]")
    except json.JSONDecodeError:
        visit_ids = []
    stage = map_care_request_stage(db, row)
    nurse_prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == row.assigned_nurse_id).first() if row.assigned_nurse_id else None
    show_assigned_staff = stage in ("accepted", "in_progress", "completed")
    pat_loc = (
        db.query(PatientLocation)
        .filter(PatientLocation.patient_id == row.patient_id)
        .order_by(PatientLocation.id.desc())
        .first()
    )
    pat_phone = (
        (pat_user.phone if (pat_user and pat_user.phone) else (pat.emergency_contact_phone if pat else ""))
        or ""
    )
    pat_email = (pat_user.email if (pat_user and pat_user.email) else "") or ""
    pat_address = (pat_loc.label if (pat_loc and pat_loc.label) else "") or (getattr(row, "service_area", "") or "")
    return {
        "id": row.id,
        "patient_id": row.patient_id,
        "patient_name": pat_user.full_name if pat_user else f"Patient #{row.patient_id}",
        "patient_phone": pat_phone,
        "patient_email": pat_email,
        "patient_address": pat_address,
        "care_type": row.care_type,
        "staff_type": getattr(row, "staff_type", "nursing") or "nursing",
        "gender_preference": getattr(row, "gender_preference", "") or "",
        "service_area": getattr(row, "service_area", "Mumbai") or "Mumbai",
        "start_date": row.start_date,
        "start_time": getattr(row, "start_time", "10:00 AM") or "10:00 AM",
        "duration_text": row.duration_text,
        "duration_value": row.duration_value,
        "duration_unit": row.duration_unit,
        "hours_per_day": row.hours_per_day,
        "note": row.note,
        "original_text": orig,
        "original_lang": row.original_lang or "en",
        "translated_en": row.translated_en,
        "translation_status": row.translation_status or "NONE",
        "input_method": row.input_method or "TYPED",
        "status": row.status,
        "stage": stage,
        "payment_status": getattr(row, "payment_status", "none") or "none",
        "price_total": row.price_total if show_price else None,
        "price_total_paise": getattr(row, "price_total_paise", None) if show_price else None,
        "price_per_day": row.price_per_day if show_price else None,
        "terms_version": getattr(row, "terms_version", None),
        "terms_accepted_at": (
            row.terms_accepted_at.isoformat() if getattr(row, "terms_accepted_at", None) else None
        ),
        "price_offered_at": row.price_offered_at.isoformat() if (show_price and row.price_offered_at) else None,
        "responded_at": row.responded_at.isoformat() if row.responded_at else None,
        "decline_reason": row.decline_reason,
        "confirmed_visit_ids": visit_ids,
        "visit_id": visit_ids[0] if visit_ids else None,
        "assigned_nurse_id": row.assigned_nurse_id,
        "assigned_nurse_name": nurse.full_name if (nurse and show_assigned_staff) else None,
        "assigned_nurse_first_name": (nurse.full_name.split()[0] if (nurse and nurse.full_name and show_assigned_staff) else None),
        "assigned_nurse_photo_url": (nurse_prof.photo_data_url if (nurse_prof and show_assigned_staff) else None),
        "matched_staff_name": nurse.full_name if (nurse and show_assigned_staff) else None,
        "assignment_expires_at": row.assignment_expires_at.isoformat() if getattr(row, "assignment_expires_at", None) else None,
        "accepted_at": row.accepted_at.isoformat() if getattr(row, "accepted_at", None) else None,
        "started_at": row.started_at.isoformat() if getattr(row, "started_at", None) else None,
        "completed_at": row.completed_at.isoformat() if getattr(row, "completed_at", None) else None,
        "staff_care_notes": getattr(row, "staff_care_notes", "") or "",
        "start_photo_data_url": getattr(row, "start_photo_data_url", None),
        "completion_photo_data_url": getattr(row, "completion_photo_data_url", None),
        "visit_summary": (
            json.loads(getattr(row, "visit_summary_json", "{}") or "{}")
            if (getattr(row, "visit_summary_json", None) or "").startswith("{")
            else {}
        ),
        "matching_started_at": row.matching_started_at.isoformat() if getattr(row, "matching_started_at", None) else None,
        "matching_deadline_at": row.matching_deadline_at.isoformat() if getattr(row, "matching_deadline_at", None) else None,
        "admin_message": row.admin_message,
        "can_act": can_act,
        "created_at": row.created_at.isoformat() if row.created_at else None,
        "updated_at": row.updated_at.isoformat() if row.updated_at else None,
    }


def _notify_admins(db: Session, text_msg: str) -> None:
    admin_users = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(Role.name == "admin", User.is_active.is_(True))
        .all()
    )
    for adm in admin_users:
        _notify(db, adm.id, text_msg)


@app.get("/checkin-escalation-config")
def get_checkin_escalation_config(
    _user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return active check-in escalation symptom keys."""
    rows = ensure_checkin_escalation_config(db)
    return [{"symptom_key": r.symptom_key, "label": r.label, "is_active": r.is_active} for r in rows]


class EscalationConfigUpdateBody(BaseModel):
    symptoms: list[dict]


@app.put("/checkin-escalation-config")
def update_checkin_escalation_config(
    body: EscalationConfigUpdateBody,
    user: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    """Doctor/admin: configure which check-in symptoms trigger immediate escalation."""
    ensure_checkin_escalation_config(db)
    for item in body.symptoms:
        skey = str(item.get("symptom_key") or "").strip().lower()
        if not skey:
            continue
        row = db.query(CheckinEscalationConfig).filter(CheckinEscalationConfig.symptom_key == skey).first()
        if row:
            if "label" in item and item["label"]:
                row.label = str(item["label"]).strip()
            if "is_active" in item:
                row.is_active = bool(item["is_active"])
            row.updated_by = user.id
        else:
            db.add(
                CheckinEscalationConfig(
                    symptom_key=skey,
                    label=str(item.get("label") or skey).strip(),
                    is_active=bool(item.get("is_active", True)),
                    updated_by=user.id,
                )
            )
    db.commit()
    rows = db.query(CheckinEscalationConfig).filter(CheckinEscalationConfig.is_active.is_(True)).all()
    return [{"symptom_key": r.symptom_key, "label": r.label, "is_active": r.is_active} for r in rows]


def sync_daily_checkin_reminder(db: Session, patient: Patient, user: User, now_local: datetime | None = None) -> bool:
    """Send at most one daily 9:00 AM check-in reminder if enabled and patient has not checked in today."""
    now = now_local or datetime.now(CLINIC_TZ)
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    if pref and not pref.daily_checkin_reminder:
        return False
    rem_time = (pref.daily_checkin_reminder_time if pref else "09:00") or "09:00"
    try:
        hh, mm = [int(x) for x in rem_time.split(":", 1)]
    except ValueError:
        hh, mm = 9, 0
    if (now.hour, now.minute) < (hh, mm):
        return False
    today_str = now.date().isoformat()
    already_checked_in = (
        db.query(PatientCheckin.id)
        .filter(PatientCheckin.patient_id == patient.id, PatientCheckin.checkin_date == today_str)
        .first()
    )
    if already_checked_in:
        return False
    msg = "Good morning! How are you feeling today? Tap to check in."
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    already_sent = (
        db.query(Notification.id)
        .filter(
            Notification.user_id == user.id,
            Notification.text == msg,
            Notification.created_at >= day_start,
        )
        .first()
    )
    if already_sent:
        return False
    _notify(db, user.id, msg)
    db.commit()
    return True


@app.post("/patient/checkins")
def upsert_patient_checkin(
    body: PatientCheckinRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: create or update today's daily check-in with configurable escalation & translation."""
    patient = _get_patient_for_user(db, user)
    if body.checkin_date:
        try:
            date.fromisoformat(body.checkin_date)
        except ValueError:
            raise HTTPException(status_code=400, detail="checkin_date must be YYYY-MM-DD")
        target_date = body.checkin_date
    else:
        target_date = datetime.now(CLINIC_TZ).date().isoformat()

    clean_symptoms = [s.strip() for s in body.symptoms if s and s.strip()]
    clean_orig = (body.original_text if body.original_text is not None else body.note or "").strip()
    clean_note = (body.note or clean_orig).strip()
    detected_lang = _detect_lang_from_text(clean_orig, body.original_lang)

    tr = get_translator().translate_to_english(clean_orig, detected_lang)
    combined_for_keywords = " ".join(p for p in [clean_orig, tr.translated_en or ""] if p)
    matched = detect_checkin_keywords(combined_for_keywords, clean_symptoms)

    escalation_rows = ensure_checkin_escalation_config(db)
    escalation_keys = {r.symptom_key.lower() for r in escalation_rows}
    symptom_escalated = any(s.strip().lower() in escalation_keys for s in clean_symptoms)
    is_escalated = body.mood == "NOT_WELL" or symptom_escalated or bool(matched)
    alert_level = "ADVISE_DOCTOR" if is_escalated else "NONE"

    cache_init: dict[str, str] = {}
    if tr.translated_en:
        cache_init["en"] = tr.translated_en

    row = (
        db.query(PatientCheckin)
        .filter(PatientCheckin.patient_id == patient.id, PatientCheckin.checkin_date == target_date)
        .first()
    )
    if row:
        row.mood = body.mood
        row.symptoms = clean_symptoms
        row.note = clean_note
        row.input_method = body.input_method
        row.original_text = clean_orig
        row.original_lang = detected_lang
        row.translated_en = tr.translated_en
        row.translations_cache_json = json.dumps(cache_init)
        row.translation_status = tr.status
        row.alert_level = alert_level
        row.alert_keywords = matched
        row.updated_at = datetime.now(timezone.utc)
    else:
        row = PatientCheckin(
            patient_id=patient.id,
            checkin_date=target_date,
            mood=body.mood,
            symptoms=clean_symptoms,
            note=clean_note,
            input_method=body.input_method,
            original_text=clean_orig,
            original_lang=detected_lang,
            translated_en=tr.translated_en,
            translations_cache_json=json.dumps(cache_init),
            translation_status=tr.status,
            alert_level=alert_level,
            alert_keywords=matched,
        )
        db.add(row)

    db.flush()

    if is_escalated:
        mood_label = "Not well" if body.mood == "NOT_WELL" else ("Okay" if body.mood == "OKAY" else "Good")
        parts = [mood_label] + [s for s in clean_symptoms if s]
        summary_str = " · ".join(parts)
        time_str = datetime.now(CLINIC_TZ).strftime("%H:%M")

        # Notify assigned nurse (translated to nurse's app language)
        if patient.assigned_nurse_id:
            nurse_user = db.query(User).filter(User.id == patient.assigned_nurse_id).first()
            n_lang = (nurse_user.preferred_language if nurse_user else None) or "en"
            n_text, _ = _get_or_cache_translation(db, row, n_lang)
            note_part = f" — {n_text or clean_orig}" if (n_text or clean_orig) else ""
            _notify(db, patient.assigned_nurse_id, f"Patient reported: {summary_str} ({time_str}){note_part}")

        # Notify doctor(s) linked to patient's care plan or notes
        doc_ids: set[int] = set()
        for cp in db.query(CarePlan).filter(CarePlan.patient_id == patient.id, CarePlan.reviewed_by.isnot(None)).all():
            if cp.reviewed_by:
                doc_ids.add(cp.reviewed_by)
        for dn in db.query(DoctorNote).filter(DoctorNote.patient_id == patient.id).all():
            doc_ids.add(dn.doctor_id)
        for did in doc_ids:
            doc_user = db.query(User).filter(User.id == did).first()
            d_lang = (doc_user.preferred_language if doc_user else None) or "en"
            d_text, _ = _get_or_cache_translation(db, row, d_lang)
            note_part = f" — {d_text or clean_orig}" if (d_text or clean_orig) else ""
            _notify(db, did, f"Patient reported: {summary_str} ({time_str}){note_part}")

        # Also create HealthAlert
        existing_ha = (
            db.query(HealthAlert)
            .filter(HealthAlert.patient_id == patient.id, HealthAlert.source_ref == f"checkin:{row.id}")
            .first()
        )
        if not existing_ha:
            db.add(
                HealthAlert(
                    patient_id=patient.id,
                    alert_type="checkin_escalation",
                    category="health",
                    priority="urgent",
                    title=f"Patient reported: {summary_str}",
                    message=tr.translated_en or clean_orig or f"Patient reported {summary_str}.",
                    details_json=json.dumps({"checkin_id": row.id, "mood": body.mood, "symptoms": clean_symptoms}),
                    source_ref=f"checkin:{row.id}",
                    is_critical=True,
                )
            )

    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="patient_checkin_upsert",
        user_id=user.id,
        resource=f"patient:{patient.id}:checkin:{row.id}",
        details=f"date={target_date}, mood={body.mood}, alert_level={alert_level}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_checkin(row, target_lang=user.preferred_language or "en", db=db)


@app.get("/patient/checkins")
def get_my_checkins(
    days: int = 14,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: list own daily check-ins for the last N days."""
    patient = _get_patient_for_user(db, user)
    sync_daily_checkin_reminder(db, patient, user)
    return _list_checkins_for_patient(db, patient.id, days, target_lang=user.preferred_language or "en")


@app.get("/nurse/patients/{patient_id}/overview")
def nurse_get_patient_overview(
    patient_id: int,
    lang: str = Query("en"),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Server-enforced Patient Overview for assigned nurse (full) or cover nurse (single visit + earlier reports)."""
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if not _nurse_has_active_patient_access(db, user.id, patient.id):
        raise HTTPException(status_code=403, detail="Access denied")

    is_cover_nurse = patient.assigned_nurse_id != user.id
    assigned_u = db.query(User).filter(User.id == patient.assigned_nurse_id).first() if patient.assigned_nurse_id else None
    assigned_nurse_name = assigned_u.full_name if assigned_u else "Assigned Nurse"
    ends_at = _compute_nurse_patient_access_ends_at(db, user.id, patient.id)

    try:
        care_data = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_data = {"name": f"Patient #{patient.id}", "gender": "", "phone_number": "", "address": ""}
    cur_year = datetime.now(timezone.utc).year
    yob = care_data.get("year_of_birth")
    age = (cur_year - yob) if isinstance(yob, int) else None
    tpls, fields = get_combined_fields_for_patient(db, patient)

    all_visits = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id, Visit.status != "CANCELLED")
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    total_planned_visits = len(all_visits)
    completed_visits = [v for v in all_visits if v.status == "COMPLETED"]

    covered_visit_obj = None
    if is_cover_nurse:
        my_visits = [v for v in all_visits if v.nurse_id == user.id]
        # Prefer active upcoming/in-progress cover visit, else latest completed within edit window
        active_my = [v for v in my_visits if v.status != "COMPLETED"]
        cv = active_my[0] if active_my else (my_visits[-1] if my_visits else None)
        if cv:
            covered_visit_obj = _serialize_visit(db, cv, include_pricing=False)
            covered_visit_obj["patient_address"] = care_data.get("address", "")
        max_cover_date = cv.visit_date if cv else ""
        visible_completed = [
            v for v in completed_visits
            if (max_cover_date and v.visit_date < max_cover_date) or (cv and v.id == cv.id)
        ]
    else:
        visible_completed = completed_visits

    completed_reports = []
    for idx, cv in enumerate(visible_completed, start=1):
        rep = db.query(VisitReport).filter(VisitReport.visit_id == cv.id).first()
        if not rep:
            continue
        try:
            payload = _build_report_from_care(db, cv, patient, rep)
        except httpx.HTTPError:
            payload = {"vitals": [], "notes": ""}
        sub_u = db.query(User).filter(User.id == rep.submitted_by).first() if rep.submitted_by else None
        visited_by_name = sub_u.full_name if sub_u else assigned_nurse_name
        is_covered = bool(
            (rep.submitted_by and patient.assigned_nurse_id and rep.submitted_by != patient.assigned_nurse_id)
            or (cv.nurse_id and patient.assigned_nurse_id and cv.nurse_id != patient.assigned_nurse_id)
        )
        completed_reports.append({
            "visit_id": cv.id,
            "visit_number": idx,
            "visit_date": cv.visit_date,
            "visit_time": cv.visit_time,
            "visited_by_name": visited_by_name,
            "covered_by_another_nurse": is_covered,
            "vitals": payload.get("vitals", []),
            "notes": payload.get("notes", ""),
        })

    upcoming_visits = []
    if not is_cover_nurse:
        for v in all_visits:
            if v.status in ("COMPLETED", "CANCELLED"):
                continue
            item = _serialize_visit(db, v, include_pricing=False)
            is_cov = bool(v.nurse_id and patient.assigned_nurse_id and v.nurse_id != patient.assigned_nurse_id)
            cov_u = db.query(User).filter(User.id == v.nurse_id).first() if is_cov else None
            item["covered_by_another_nurse"] = is_cov
            item["covered_by_nurse_name"] = cov_u.full_name if cov_u else None
            upcoming_visits.append(item)

    care_plan_tests = []
    for f in fields:
        if f.get("type") in ("number", "bp") or f.get("normal_min") is not None or f.get("normal_max") is not None:
            care_plan_tests.append({
                "key": f.get("key", ""),
                "label": f.get("label", ""),
                "unit": f.get("unit", ""),
                "type": f.get("type", "number"),
                "normal_min": f.get("normal_min"),
                "normal_max": f.get("normal_max"),
            })

    return {
        "is_cover_nurse": is_cover_nurse,
        "assigned_nurse_name": assigned_nurse_name,
        "access_ends_at": ends_at.isoformat() if ends_at else None,
        "edit_window_hours": settings.report_edit_window_hours,
        "patient": {
            "id": patient.id,
            "name": care_data.get("name") or f"Patient #{patient.id}",
            "age": age,
            "sex": care_data.get("gender", ""),
            "phone": "" if is_cover_nurse else care_data.get("phone_number", ""),
            "address": care_data.get("address", ""),
            "templates": [{"id": t.id, "name": t.name} for t in tpls],
        },
        "total_planned_visits": total_planned_visits,
        "completed_visits_count": len(completed_visits),
        "covered_visit": covered_visit_obj,
        "care_plan_tests": care_plan_tests,
        "completed_reports": completed_reports,
        "upcoming_visits": upcoming_visits,
    }


@app.get("/nurse/patients/{patient_id}/checkins")
def nurse_get_patient_checkins(
    patient_id: int,
    days: int = 14,
    target_lang: str | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Nurse-only (assigned nurse): list daily check-ins translated to nurse's language."""
    _require_nursing_staff(db, user)
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    if not _nurse_has_active_patient_access(db, user.id, patient.id):
        raise HTTPException(status_code=403, detail="Access denied")
    return _list_checkins_for_patient(db, patient.id, days, target_lang=target_lang or user.preferred_language or "en")


@app.get("/doctor/patients/{patient_id}/checkins")
def doctor_get_patient_checkins(
    patient_id: int,
    days: int = 14,
    target_lang: str | None = None,
    user: User = Depends(require_roles("doctor")),
    db: Session = Depends(get_db),
):
    """Doctor-only (assigned doctor): list daily check-ins translated to doctor's language."""
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    is_plan_reviewer = (
        db.query(CarePlan.id)
        .filter(CarePlan.patient_id == patient.id, CarePlan.reviewed_by == user.id)
        .first()
        is not None
    )
    has_doc_note = (
        db.query(DoctorNote.id)
        .filter(DoctorNote.patient_id == patient.id, DoctorNote.doctor_id == user.id)
        .first()
        is not None
    )
    if not is_plan_reviewer and not has_doc_note:
        raise HTTPException(status_code=403, detail="Access denied")
    return _list_checkins_for_patient(db, patient.id, days, target_lang=target_lang or user.preferred_language or "en")


def _create_visits_for_care_request(db: Session, row: CareRequest, nurse: User) -> list[int]:
    """Create normal Visit row(s) in the Visits tab when an extra care request is confirmed."""
    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == row.patient_id)
        .order_by(CarePlan.id.desc())
        .first()
    )
    start_d = date.fromisoformat(row.start_date)
    num_days = row.duration_value if row.duration_unit == "days" and row.duration_value >= 1 else 1
    visit_time = (getattr(row, "start_time", None) or "").strip() or ("09:00 AM" if row.duration_unit == "days" else "10:00 AM")
    visit_ids: list[int] = []
    for offset in range(num_days):
        vdate = (start_d + timedelta(days=offset)).isoformat()
        v = Visit(
            patient_id=row.patient_id,
            plan_id=plan.id if plan else None,
            nurse_id=nurse.id,
            care_request_id=row.id,
            staff_type=getattr(row, "staff_type", "nursing") or "nursing",
            visit_date=vdate,
            visit_time=visit_time,
            status="CONFIRMED",
            nurse_accepted=True,
            patient_accepted=True,
        )
        db.add(v)
        db.flush()
        visit_ids.append(v.id)
    return visit_ids


@app.post("/patient/care-requests", status_code=status.HTTP_201_CREATED)
def create_care_request(
    body: CareRequestCreate,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or permitted family: submit an extra care request (synced both ways)."""
    patient = _get_patient_for_user(db, user)
    pat_user = (
        db.query(User).filter(User.id == patient.patient_user_id).first()
        if patient.patient_user_id
        else user
    )
    pat_loc = (
        db.query(PatientLocation)
        .filter(PatientLocation.patient_id == patient.id)
        .order_by(PatientLocation.id.desc())
        .first()
    )

    in_name = (body.patient_name or "").strip()
    in_phone = (body.patient_phone or "").strip()
    in_email = (body.patient_email or "").strip()
    in_address = (body.patient_address or "").strip()

    if in_name and pat_user and pat_user.full_name != in_name:
        pat_user.full_name = in_name
    if in_phone:
        if pat_user:
            pat_user.phone = in_phone
        if not (patient.emergency_contact_phone or "").strip():
            patient.emergency_contact_phone = in_phone
    if in_email and pat_user and not (pat_user.email or "").strip():
        existing_e = db.query(User.id).filter(User.email == in_email, User.id != pat_user.id).first()
        if not existing_e:
            pat_user.email = in_email
    if in_address:
        if pat_loc:
            pat_loc.label = in_address
        else:
            pat_loc = PatientLocation(patient_id=patient.id, label=in_address)
            db.add(pat_loc)

    resolved_name = (in_name or (pat_user.full_name if pat_user else "") or "").strip()
    resolved_phone = (in_phone or (pat_user.phone if pat_user else "") or (patient.emergency_contact_phone or "") or "").strip()
    resolved_email = (in_email or (pat_user.email if pat_user else "") or "").strip()
    resolved_address = (in_address or (pat_loc.label if pat_loc else "") or "").strip()

    if (
        len(resolved_name) < 2
        or len(re.sub(r"\D", "", resolved_phone)) < 10
        or "@" not in resolved_email
        or len(resolved_address) < 4
    ):
        raise HTTPException(
            status_code=422,
            detail="Full name, valid 10-digit phone number, email address, and full location/address are required before sending an Extra Care request.",
        )
    try:
        parsed_start = date.fromisoformat(body.start_date)
    except ValueError:
        raise HTTPException(status_code=422, detail="start_date must be YYYY-MM-DD")
    tomorrow_local = datetime.now(CLINIC_TZ).date() + timedelta(days=1)
    if parsed_start < tomorrow_local:
        raise HTTPException(
            status_code=422,
            detail="Requests need at least 1 day's notice. Care cannot start today.",
        )

    if body.duration_value is not None and body.duration_unit is not None:
        if body.duration_value < 1:
            raise HTTPException(status_code=422, detail="duration_value must be at least 1")
        dur_val = body.duration_value
        dur_unit = body.duration_unit
        hpd = body.hours_per_day
        if dur_unit == "24h":
            hpd = 24
            unit_lbl = "day" if dur_val == 1 else "days"
            duration_clean = f"{dur_val} {unit_lbl} · 24 hrs (full day & night)"
        elif dur_unit == "night":
            hpd = 8
            unit_lbl = "night" if dur_val == 1 else "nights"
            duration_clean = f"{dur_val} {unit_lbl} · Night shift"
        elif dur_unit == "days":
            if hpd is not None and hpd not in (4, 8, 12, 24):
                raise HTTPException(status_code=422, detail="hours_per_day must be 4, 8, 12, or 24")
            hpd = hpd or 8
            unit_lbl = "day" if dur_val == 1 else "days"
            duration_clean = f"{dur_val} {unit_lbl} · {hpd} hrs/day"
        else:
            hpd = None
            unit_lbl = "hour" if dur_val == 1 else "hours"
            duration_clean = f"{dur_val} {unit_lbl}"
    else:
        duration_clean = (body.duration_text or "").strip()
        if not duration_clean:
            raise HTTPException(status_code=422, detail="Duration is required")
        parts = duration_clean.lower().split()
        dur_val = int(parts[0]) if parts and parts[0].isdigit() else 2
        dur_unit = "days" if "day" in duration_clean.lower() else "hours"
        hpd = 8 if dur_unit == "days" else None

    clean_orig = (body.original_text if body.original_text is not None else body.note or "").strip()
    clean_note = (body.note or clean_orig).strip()
    if len(clean_note) < 10:
        raise HTTPException(status_code=422, detail="Please describe what help is needed (minimum 10 characters).")

    detected_lang = _detect_lang_from_text(clean_orig, body.original_lang)
    tr = get_translator().translate_to_english(clean_orig, detected_lang)

    gender_pref = "" if body.care_type == "CHECKUP_VISIT" else (body.gender_preference or "")

    if body.staff_type in ("nursing", "non_nursing") and not body.request_only:
        if not body.terms_accepted:
            raise HTTPException(
                status_code=422,
                detail="Please accept the terms and cancellation policy before continuing.",
            )
        quote = _compute_extra_care_quote(
            db,
            staff_type=body.staff_type,
            care_type=body.care_type,
            start_date=body.start_date,
            start_time=body.start_time,
            duration_value=dur_val,
            duration_unit=dur_unit,
            hours_per_day=hpd,
        )
        row = CareRequest(
            patient_id=patient.id,
            care_type=body.care_type,
            staff_type=body.staff_type,
            gender_preference=gender_pref,
            start_date=body.start_date,
            start_time=body.start_time,
            duration_text=duration_clean,
            duration_value=dur_val,
            duration_unit=dur_unit,
            hours_per_day=hpd,
            note=clean_note,
            input_method=body.input_method,
            original_text=clean_orig,
            original_lang=detected_lang,
            translated_en=tr.translated_en,
            translation_status=tr.status,
            status="awaiting_payment",
            payment_status="pending",
            price_total_paise=quote["total_paise"],
            price_total=quote["total_paise"] // 100,
            rate_snapshot_json=json.dumps(quote["rate_snapshot"]),
            terms_accepted_at=datetime.now(timezone.utc),
            terms_version=quote["terms_version"],
        )
    else:
        row = CareRequest(
            patient_id=patient.id,
            care_type=body.care_type,
            staff_type="not_sure",
            gender_preference=gender_pref,
            start_date=body.start_date,
            start_time=body.start_time,
            duration_text=duration_clean,
            duration_value=dur_val,
            duration_unit=dur_unit,
            hours_per_day=hpd,
            note=clean_note,
            input_method=body.input_method,
            original_text=clean_orig,
            original_lang=detected_lang,
            translated_en=tr.translated_en,
            translation_status=tr.status,
            status="sent",
            payment_status="none",
        )
    db.add(row)
    db.flush()

    _notify_admins(
        db,
        f"New extra care request #{row.id} ({row.staff_type}, {row.care_type}, start {row.start_date}, {row.duration_text}) from {user.full_name}.",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_created",
        user_id=user.id,
        resource=f"care_request:{row.id}",
        details=f"patient_id={patient.id}, care_type={row.care_type}, start_date={row.start_date}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


@app.post("/patient/speech-to-text")
async def patient_speech_to_text(
    file: UploadFile = File(...),
    _user: User = Depends(require_roles("patient")),
):
    """Transcribe short patient voice input with auto-detect language; audio is never stored."""
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty audio")
    api_key = (settings.stt_api_key or "").strip()
    if not api_key:
        raise HTTPException(status_code=503, detail="Speech-to-text service is not configured")
    try:
        async with httpx.AsyncClient(timeout=20.0) as client_http:
            resp = await client_http.post(
                "https://api.openai.com/v1/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                data={"model": "whisper-1", "response_format": "verbose_json"},
                files={"file": (file.filename or "voice.m4a", raw, file.content_type or "audio/m4a")},
            )
            resp.raise_for_status()
            data = resp.json()
            text_out = str(data.get("text") or "").strip()
            lang_out = str(data.get("language") or "").strip().lower()[:16] or _detect_lang_from_text(text_out, "auto")
            return {"text": text_out, "language_code": lang_out}
    except Exception:
        raise HTTPException(status_code=502, detail="Could not transcribe audio")


@app.get("/patient/care-requests")
def list_my_care_requests(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient and permitted family (synchronized): list extra care requests."""
    _sync_care_request_reminders_and_expiry(db)
    patient = _get_patient_for_user(db, user)
    can_act = True

    rows = (
        db.query(CareRequest)
        .filter(CareRequest.patient_id == patient.id)
        .order_by(CareRequest.id.desc())
        .all()
    )
    return [_serialize_care_request(db, r, can_act=can_act) for r in rows]


@app.post("/patient/care-requests/{request_id}/agree")
def patient_agree_care_request(
    request_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: agree to the admin's offered price."""
    patient = _get_patient_for_user(db, user)
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if row.status != "price_offered":
        raise HTTPException(status_code=400, detail="Only price_offered requests can be agreed to")

    now = datetime.now(timezone.utc)
    row.status = "patient_agreed"
    row.responded_at = now
    row.updated_at = now
    _notify_admins(
        db,
        f"Patient {user.full_name} agreed to ₹{row.price_total} for extra care request #{row.id}. Please assign a care provider.",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_agreed",
        user_id=user.id,
        resource=f"care_request:{row.id}",
        details=f"patient_id={patient.id}, price_total={row.price_total}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


@app.post("/patient/care-requests/{request_id}/decline")
def patient_decline_care_request(
    request_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: decline the admin's offered price."""
    patient = _get_patient_for_user(db, user)
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if row.status != "price_offered":
        raise HTTPException(status_code=400, detail="Only price_offered requests can be declined")

    now = datetime.now(timezone.utc)
    row.status = "patient_declined"
    row.responded_at = now
    row.updated_at = now
    _notify_admins(
        db,
        f"Patient {user.full_name} declined the price for extra care request #{row.id}.",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_declined",
        user_id=user.id,
        resource=f"care_request:{row.id}",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


class CareRequestEditBody(BaseModel):
    start_date: str | None = None
    start_time: str | None = None
    duration_value: int | None = Field(default=None, ge=1)
    duration_unit: Literal["hours", "days", "24h", "night"] | None = None
    note: str | None = None


@app.patch("/patient/care-requests/{request_id}")
def edit_my_care_request(
    request_id: int,
    body: CareRequestEditBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or family: edit an unpaid extra care request and recalculate quote."""
    patient = _get_patient_for_user(db, user)
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if row.payment_status == "paid" or row.status in ("paid", "matching", "assigned", "confirmed", "in_progress", "completed", "cancelled", "refunded"):
        raise HTTPException(status_code=400, detail="Paid or completed requests cannot be edited; cancel instead.")

    if body.start_date:
        try:
            date.fromisoformat(body.start_date)
        except ValueError:
            raise HTTPException(status_code=422, detail="start_date must be YYYY-MM-DD")
        row.start_date = body.start_date
    if body.start_time:
        row.start_time = body.start_time
    if body.duration_value is not None:
        row.duration_value = body.duration_value
    if body.duration_unit is not None:
        row.duration_unit = body.duration_unit
    if body.note is not None:
        clean_note = body.note.strip()
        if len(clean_note) < 10:
            raise HTTPException(status_code=422, detail="Please describe what help is needed (minimum 10 characters).")
        row.note = clean_note
        row.original_text = clean_note

    dur_val = row.duration_value or 2
    dur_unit = row.duration_unit or "hours"
    hpd = 8 if dur_unit in ("days", "night") else (24 if dur_unit == "24h" else None)
    if dur_unit == "24h":
        row.duration_text = f"{dur_val} {'day' if dur_val == 1 else 'days'} · 24 hrs (full day & night)"
    elif dur_unit == "night":
        row.duration_text = f"{dur_val} {'night' if dur_val == 1 else 'nights'} · Night shift"
    elif dur_unit == "days":
        row.duration_text = f"{dur_val} {'day' if dur_val == 1 else 'days'} · 8 hrs/day"
    else:
        row.duration_text = f"{dur_val} {'hour' if dur_val == 1 else 'hours'}"

    if row.staff_type in ("nursing", "non_nursing"):
        quote = _compute_extra_care_quote(
            db,
            staff_type=row.staff_type,
            care_type=row.care_type,
            start_date=row.start_date,
            start_time=row.start_time or "09:00 AM",
            duration_value=dur_val,
            duration_unit=dur_unit,
            hours_per_day=hpd,
        )
        row.price_total_paise = quote["total_paise"]
        row.price_total = int(round(quote["total_paise"] / 100))

    row.updated_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(row)
    _notify_patient_and_family_care_request(db, patient.id, f"Extra care request #{row.id} was updated by {user.full_name}.")
    log_audit(
        db,
        action="care_request_edited",
        user_id=user.id,
        resource=f"care_request:{row.id}",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row, can_act=True)


@app.delete("/patient/care-requests/{request_id}")
def delete_my_care_request(
    request_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or family: delete an unpaid or cancelled extra care request."""
    patient = _get_patient_for_user(db, user)
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if row.payment_status == "paid" or row.status in ("paid", "matching", "assigned", "confirmed", "in_progress", "completed"):
        raise HTTPException(status_code=400, detail="Paid or active requests cannot be deleted; cancel for a refund instead.")

    db.query(StaffOffer).filter(StaffOffer.care_request_id == row.id).delete(synchronize_session=False)
    db.query(ExtraCarePayment).filter(ExtraCarePayment.care_request_id == row.id).delete(synchronize_session=False)
    db.delete(row)
    db.commit()
    log_audit(
        db,
        action="care_request_deleted",
        user_id=user.id,
        resource=f"care_request:{request_id}",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "deleted_id": request_id}


@app.patch("/patient/care-requests/{request_id}/cancel")
def cancel_my_care_request(
    request_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or family: cancel care request; applies 100% refund (>=24h) or 80% refund / 20% fee (<24h) if paid."""
    patient = _get_patient_for_user(db, user)
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")
    if row.status in ("cancelled", "refunded", "completed", "in_progress"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel request in status {row.status}")

    now = datetime.now(timezone.utc)
    is_paid = row.payment_status == "paid" or row.status in ("paid", "matching", "assigned", "confirmed")
    refund_percent = 100
    refund_paise = 0

    if is_paid:
        try:
            start_utc = _parse_start_dt(row.start_date, row.start_time or "09:00 AM")
            hours_before = (start_utc - now).total_seconds() / 3600.0
        except Exception:
            hours_before = 24.0
        refund_percent = 100 if hours_before >= 24.0 else 80
        pay = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.care_request_id == row.id, ExtraCarePayment.status == "paid")
            .order_by(ExtraCarePayment.id.desc())
            .first()
        )
        paid_paise = pay.amount_paise if pay else (row.price_total_paise or ((row.price_total or 0) * 100))
        refund_paise = (int(paid_paise) * refund_percent) // 100
        if pay and refund_paise > 0:
            pay.status = "refund_pending"
            pay.refund_amount_paise = refund_paise
            pay.refund_reason = (
                f"Cancelled by {user.full_name} ({refund_percent}% refund; {100 - refund_percent}% cancellation fee)"
            )
        row.status = "cancelled"
        row.payment_status = "refund_pending"
        row.admin_message = f"Refund requested ({refund_percent}% refund; {100 - refund_percent}% cancellation fee)"
        _notify_admins(
            db,
            f"[REFUND REQUESTED] Extra Care #{row.id}: {refund_percent}% refund (Rs {refund_paise // 100}), {100 - refund_percent}% fee retained (Rs {(int(paid_paise) - refund_paise) // 100}). Confirm in /admin/payments.",
        )
    else:
        row.status = "cancelled"
        if row.payment_status == "pending":
            row.payment_status = "cancelled"

    row.updated_at = now
    db.query(StaffOffer).filter(StaffOffer.care_request_id == row.id, StaffOffer.status == "open").update(
        {"status": "cancelled"}, synchronize_session=False
    )
    if row.assigned_nurse_id:
        _notify(db, row.assigned_nurse_id, f"Extra care request #{row.id} was cancelled by the patient/family.")
    _notify_patient_and_family_care_request(
        db,
        patient.id,
        f"Extra care request #{row.id} cancelled."
        + (f" Refund of ₹{refund_paise / 100:.0f} ({refund_percent}%) initiated." if is_paid else ""),
    )
    _notify_admins(
        db,
        f"Care request #{row.id} cancelled by {user.full_name}."
        + (f" Refund: ₹{refund_paise / 100:.0f} ({refund_percent}%)." if is_paid else ""),
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_cancelled",
        user_id=user.id,
        resource=f"care_request:{row.id}",
        details=f"patient_id={patient.id}, is_paid={is_paid}, refund_percent={refund_percent}, refund_paise={refund_paise}",
        ip_address=request.client.host if request.client else "",
    )
    out = _serialize_care_request(db, row, can_act=True)
    out["refund_percent"] = refund_percent if is_paid else None
    out["refund_amount_paise"] = refund_paise if is_paid else 0
    return out


@app.get("/admin/care-requests")
def admin_list_care_requests(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all extra care requests."""
    _sync_care_request_reminders_and_expiry(db)
    rows = db.query(CareRequest).order_by(CareRequest.id.desc()).all()
    return [_serialize_care_request(db, r) for r in rows]


@app.post("/admin/care-requests/{request_id}/review")
def admin_mark_care_request_reviewing(
    request_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.status in ("sent", "REQUESTED"):
        row.status = "admin_reviewing"
        row.updated_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(row)
    return _serialize_care_request(db, row)


@app.post("/admin/care-requests/{request_id}/offer-price")
def admin_offer_care_request_price(
    request_id: int,
    body: AdminOfferPriceRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: send a price offer to the patient (before any provider is assigned)."""
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.status not in ("sent", "admin_reviewing", "REQUESTED"):
        raise HTTPException(status_code=400, detail=f"Cannot offer price for request in status {row.status}")
    if body.price_total <= 0:
        raise HTTPException(status_code=422, detail="price_total must be greater than 0")

    now = datetime.now(timezone.utc)
    row.price_total = body.price_total
    row.price_per_day = body.price_per_day
    row.admin_message = (body.admin_message or "").strip() or None
    row.price_offered_at = now
    row.price_reminder_sent_at = None
    row.status = "price_offered"
    row.assigned_nurse_id = None
    row.updated_at = now

    _notify_patient_and_family_care_request(
        db,
        row.patient_id,
        "Your extra care price is ready. Tap to review.",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_price_offered",
        user_id=admin.id,
        resource=f"care_request:{row.id}",
        details=f"price_total={body.price_total}, price_per_day={body.price_per_day}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


@app.post("/admin/care-requests/{request_id}/decline")
def admin_decline_care_request(
    request_id: int,
    body: AdminDeclineCareRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: decline a care request with a reason."""
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.status in ("confirmed", "cancelled", "patient_declined", "admin_declined"):
        raise HTTPException(status_code=400, detail=f"Cannot decline request in status {row.status}")
    reason = (body.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=422, detail="Decline reason is required")

    now = datetime.now(timezone.utc)
    row.status = "admin_declined"
    row.decline_reason = reason
    row.admin_message = reason
    row.assigned_nurse_id = None
    row.updated_at = now

    _notify_patient_and_family_care_request(
        db,
        row.patient_id,
        f"Update on your extra care request #{row.id}: {reason}",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_admin_declined",
        user_id=admin.id,
        resource=f"care_request:{row.id}",
        details=f"reason={reason}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


@app.post("/admin/care-requests/{request_id}/assign")
def admin_assign_care_request(
    request_id: int,
    body: AdminAssignCareRequest,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: assign care provider ONLY after patient has agreed to the price, and schedule Visit(s)."""
    row = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Care request not found")
    if row.status not in ("patient_agreed", "paid", "matching", "unmatched"):
        raise HTTPException(
            status_code=400,
            detail="Care provider can only be assigned after the patient agrees to the price or pays",
        )

    nurse = (
        db.query(User)
        .options(joinedload(User.role))
        .filter(User.id == body.assigned_nurse_id, User.is_active.is_(True))
        .first()
    )
    if not nurse or nurse.role.name != "nurse":
        raise HTTPException(status_code=400, detail="assigned_nurse_id must be an active nurse")

    acquire_nurse_lock(db, nurse.id)
    r_start, r_end_buf = compute_care_request_window_utc(row)
    cv, cr = find_nurse_conflict(db, nurse.id, r_start, r_end_buf, exclude_care_request_id=row.id)
    if cv or cr:
        raise_nurse_conflict_409(
            db,
            "admin",
            nurse.id,
            row.start_date,
            conflict_visit=cv,
            conflict_care_req=cr,
        )
    raise_if_nurse_unavailable(db, nurse.id, r_start, r_end_buf, "admin", row.start_date)

    now = datetime.now(timezone.utc)
    for rem_offer in (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == row.id, StaffOffer.status == "open")
        .all()
    ):
        rem_offer.status = "cancelled"
        rem_offer.responded_at = now
    visit_ids = _create_visits_for_care_request(db, row, nurse)
    patient_price_paise = getattr(row, "price_total_paise", None) or ((row.price_total or 0) * 100)
    fee_pct, staff_amount_paise = compute_staff_amount_paise(db, getattr(row, "staff_type", "nursing") or "nursing", patient_price_paise)
    for vid in visit_ids:
        v_obj = db.query(Visit).filter(Visit.id == vid).first()
        if v_obj:
            v_obj.price_total_paise = patient_price_paise
            v_obj.rate_snapshot_json = getattr(row, "rate_snapshot_json", "{}") or "{}"
            v_obj.platform_fee_percent = fee_pct
            v_obj.staff_amount_paise = staff_amount_paise
            v_obj.assigned_at = now
        db.add(
            VisitAssignmentHistory(
                visit_id=vid,
                from_nurse=row.assigned_nurse_id,
                to_nurse=nurse.id,
                reason="Manual Admin assignment for Extra Care request",
                mode="ADMIN",
            )
        )
    _get_or_create_patient_nurse_conversation(db, row.patient_id, nurse.id)
    row.status = "confirmed"
    row.assigned_nurse_id = nurse.id
    if body.admin_message:
        row.admin_message = body.admin_message.strip()
    row.confirmed_visit_ids_json = json.dumps(visit_ids)
    row.updated_at = now

    _notify_patient_and_family_care_request(
        db,
        row.patient_id,
        f"Your extra care request #{row.id} is confirmed with Nurse {nurse.full_name} starting {row.start_date}.",
    )
    _notify(
        db,
        nurse.id,
        f"You have been assigned to extra care request #{row.id} starting {row.start_date} ({row.duration_text}).",
    )
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="care_request_confirmed",
        user_id=admin.id,
        resource=f"care_request:{row.id}",
        details=f"nurse_id={nurse.id}, visit_ids={visit_ids}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_care_request(db, row)


@app.patch("/admin/care-requests/{request_id}")
def admin_update_care_request(
    request_id: int,
    body: AdminCareRequestUpdate,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Legacy Admin endpoint: delegates to decline or assign (assign requires patient_agreed)."""
    if body.status == "NOT_AVAILABLE":
        return admin_decline_care_request(
            request_id=request_id,
            body=AdminDeclineCareRequest(reason=body.admin_message or "Not available"),
            request=request,
            admin=admin,
            db=db,
        )
    if not body.assigned_nurse_id:
        raise HTTPException(status_code=400, detail="assigned_nurse_id is required when assigning")
    return admin_assign_care_request(
        request_id=request_id,
        body=AdminAssignCareRequest(assigned_nurse_id=body.assigned_nurse_id, admin_message=body.admin_message),
        request=request,
        admin=admin,
        db=db,
    )


@app.get("/patient/visit-summary/latest")
def get_patient_latest_visit_summary(
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: latest completed visit vitals with doctor-configured out-of-range flags (no CARE URLs or internal notes)."""
    patient = _get_patient_for_user(db, user)
    visit = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id, Visit.status == "COMPLETED")
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .first()
    )
    if not visit:
        return {
            "visit": None,
            "vitals": [],
            "metrics": [],
            "answers": [],
            "disclaimer": "VivoQuest does not diagnose conditions.",
        }

    report = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not report:
        return {
            "visit": {
                "visit_id": visit.id,
                "visit_date": visit.visit_date,
                "visit_time": visit.visit_time,
            },
            "vitals": [],
            "metrics": [],
            "answers": [],
            "disclaimer": "VivoQuest does not diagnose conditions.",
        }

    snap = {}
    try:
        snap = json.loads(report.report_json or "{}")
    except json.JSONDecodeError:
        snap = {}
    try:
        payload = _build_report_from_care(db, visit, patient, report)
    except httpx.HTTPError:
        if not snap:
            raise HTTPException(
                status_code=502,
                detail="The visit summary could not be retrieved right now. Please try again shortly.",
            )
        nurse = db.query(User).filter(User.id == visit.nurse_id).first() if visit.nurse_id else None
        payload = {
            "visit_id": visit.id,
            "patient_id": patient.id,
            "visit_date": visit.visit_date,
            "visit_time": visit.visit_time,
            "nurse_name": nurse.full_name if nurse else "",
            "vitals": snap.get("vitals", []),
            "answers": snap.get("answers", []),
            "notes": snap.get("notes", ""),
        }

    from app.metrics_service import build_visit_metrics
    prev_payload = _get_previous_report_for_visit(db, visit, patient)
    metrics = build_visit_metrics(db, patient, payload, prev_payload)
    v_num, v_tot = ensure_visit_report_numbering(db, visit, report)

    vitals_out = []
    for m in metrics:
        if not m.get("measured_this_visit"):
            continue
        out_of_range = bool(m.get("out_of_range"))
        vitals_out.append({
            "key": m["key"],
            "name": m["label"],
            "value": m["current_value"] or "",
            "unit": m["unit"],
            "out_of_range": out_of_range,
            "needs_review": out_of_range,
            "status": m["status"],
            "status_label": m["status_label"],
        })

    log_audit(
        db,
        action="patient_visit_summary_viewed",
        user_id=user.id,
        resource=f"visit:{visit.id}:summary",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit": {
            "visit_id": visit.id,
            "visit_date": visit.visit_date,
            "visit_time": visit.visit_time,
            "nurse_name": payload.get("nurse_name", ""),
            "visit_number": v_num,
            "visits_in_plan": v_tot,
            "previous_visit_date": prev_payload["visit_date"] if prev_payload else None,
        },
        "vitals": vitals_out,
        "metrics": metrics,
        "answers": payload.get("answers", []),
        "disclaimer": "VivoQuest does not diagnose conditions.",
    }


def _slot_hour_minute_label(slot: str) -> tuple[int, int, str]:
    s = (slot or "").strip().lower()
    if s in MEDICINE_SLOT_SCHEDULE:
        return MEDICINE_SLOT_SCHEDULE[s]
    return (9, 0, "9:00 AM")


@app.get("/patient/medicine-history")
def get_patient_medicine_history(
    from_date: str | None = Query(default=None, alias="from"),
    to_date: str | None = Query(default=None, alias="to"),
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or permitted family (can_view_medication_records or can_tick_reminders): per-day medicine dose history & streak."""
    if user.role.name == "patient":
        pat = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        patient_id = pat.id if pat else None
    else:
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent or not (consent.can_view_medication_records or consent.can_tick_reminders):
            raise HTTPException(status_code=403, detail="Family member does not have permission for medication records")
        patient_id = consent.patient_id
    if not patient_id:
        raise HTTPException(status_code=404, detail="No patient record linked to this login")

    now_local = datetime.now(CLINIC_TZ)
    today_local = now_local.date()

    try:
        to_dt = date.fromisoformat(to_date) if to_date else today_local
        from_dt = date.fromisoformat(from_date) if from_date else (to_dt - timedelta(days=6))
    except ValueError:
        raise HTTPException(status_code=422, detail="from and to must be YYYY-MM-DD")

    if from_dt > to_dt:
        raise HTTPException(status_code=422, detail="from date cannot be after to date")
    if (to_dt - from_dt).days > 90:
        raise HTTPException(status_code=422, detail="Date range cannot exceed 90 days")

    plan = (
        db.query(CarePlan)
        .filter(CarePlan.patient_id == patient_id, CarePlan.status == "APPROVED")
        .order_by(CarePlan.id.desc())
        .first()
    )

    schedule_warnings: list[str] = []
    if not plan:
        days_empty = []
        cur = from_dt
        while cur <= to_dt:
            days_empty.append({"date": cur.isoformat(), "taken": 0, "expected": 0, "doses": []})
            cur += timedelta(days=1)
        return {
            "from": from_dt.isoformat(),
            "to": to_dt.isoformat(),
            "streak": 0,
            "schedule_warnings": ["No approved care plan found."],
            "days": days_empty,
        }

    raw_start_dt = plan.reviewed_at or plan.created_at
    if raw_start_dt is None:
        plan_start_date: date | None = None
        schedule_warnings.append("Approved care plan start date is missing.")
    else:
        plan_start_date = (
            raw_start_dt.astimezone(CLINIC_TZ).date()
            if raw_start_dt.tzinfo
            else raw_start_dt.replace(tzinfo=timezone.utc).astimezone(CLINIC_TZ).date()
        )

    plan_data = json.loads(plan.plan_json or "{}")
    plan_meds = plan_data.get("medicines", [])

    reminders = (
        db.query(Reminder)
        .filter(Reminder.patient_id == patient_id, Reminder.reminder_type == "medicine")
        .order_by(Reminder.id.asc())
        .all()
    )
    rem_by_key: dict[tuple[str, str], Reminder] = {}
    for r in reminders:
        k = (r.title.strip().lower(), (r.time_of_day or "daily").strip().lower())
        if k not in rem_by_key or r.is_active:
            rem_by_key[k] = r

    ticks = (
        db.query(ReminderTick)
        .filter(ReminderTick.patient_id == patient_id)
        .all()
    )
    tick_map: dict[tuple[int, str], ReminderTick] = {
        (t.reminder_id, t.tick_date): t for t in ticks
    }
    earliest_tick_date: date | None = min(
        (date.fromisoformat(t.tick_date) for t in ticks),
        default=None,
    )
    tick_tracking_since = earliest_tick_date or today_local

    # Expand expected doses from approved plan
    expected_entries: list[dict] = []
    seen_entry_keys: set[tuple[str, str]] = set()
    for med in plan_meds:
        med_name = str(med.get("name", "")).strip()
        if not med_name:
            continue
        timing_raw = str(med.get("timing", "")).strip()
        duration_raw = str(med.get("duration", "")).strip()
        parsed_slots = parse_times_of_day(timing_raw)
        is_when_needed_med = bool(parsed_slots) and all(
            s.lower() in ("when needed", "as needed", "prn", "sos") for s in parsed_slots
        )
        is_continue = duration_raw.lower() in ("continue", "ongoing")
        end_date_dt: date | None = None
        if not is_continue and not is_when_needed_med:
            if raw_start_dt is not None:
                end_str = compute_end_date(duration_raw, raw_start_dt)
                if end_str:
                    end_date_dt = date.fromisoformat(end_str)
                else:
                    schedule_warnings.append(f"Duration missing or unparseable for {med_name}.")
            else:
                schedule_warnings.append(f"Start date missing for {med_name}.")

        for slot in parsed_slots:
            ek = (med_name.lower(), slot.lower())
            if ek in seen_entry_keys:
                continue
            seen_entry_keys.add(ek)
            rem = rem_by_key.get(ek)
            expected_entries.append({
                "medicine": med_name,
                "slot": slot,
                "is_when_needed": slot.lower() in ("when needed", "as needed", "prn", "sos"),
                "end_date_dt": end_date_dt,
                "reminder_id": rem.id if rem else None,
            })

    days_out: list[dict] = []
    cur = from_dt
    while cur <= to_dt:
        d_str = cur.isoformat()
        doses_out: list[dict] = []
        day_taken = 0
        day_expected = 0

        for entry in expected_entries:
            rem_id = entry["reminder_id"]
            tick = tick_map.get((rem_id, d_str)) if rem_id else None

            if entry["is_when_needed"]:
                if tick:
                    doses_out.append({
                        "medicine": entry["medicine"],
                        "slot": entry["slot"],
                        "scheduled_time": None,
                        "taken_at": tick.taken_at.isoformat() if tick.taken_at else None,
                        "status": "AS_NEEDED_TAKEN",
                        "taken_late": False,
                    })
                elif (
                    plan_start_date is not None
                    and cur >= plan_start_date
                    and cur >= tick_tracking_since
                    and (entry["end_date_dt"] is None or cur <= entry["end_date_dt"])
                ):
                    doses_out.append({
                        "medicine": entry["medicine"],
                        "slot": entry["slot"],
                        "scheduled_time": None,
                        "taken_at": None,
                        "status": "AS_NEEDED",
                        "taken_late": False,
                    })
                continue

            if entry["end_date_dt"] is not None and cur > entry["end_date_dt"]:
                continue

            hr, mn, sched_label = _slot_hour_minute_label(entry["slot"])

            if plan_start_date is None or cur < plan_start_date or (cur < tick_tracking_since and not tick):
                doses_out.append({
                    "medicine": entry["medicine"],
                    "slot": entry["slot"],
                    "scheduled_time": sched_label,
                    "taken_at": None,
                    "status": "NO_DATA",
                })
                continue

            day_expected += 1
            if tick:
                day_taken += 1
                taken_late = False
                if tick.taken_at:
                    taken_local = (
                        tick.taken_at.astimezone(CLINIC_TZ)
                        if tick.taken_at.tzinfo
                        else tick.taken_at.replace(tzinfo=timezone.utc).astimezone(CLINIC_TZ)
                    )
                    slot_dt = datetime(cur.year, cur.month, cur.day, hr, mn, tzinfo=CLINIC_TZ)
                    taken_late = taken_local >= (slot_dt + timedelta(hours=2))
                doses_out.append({
                    "medicine": entry["medicine"],
                    "slot": entry["slot"],
                    "scheduled_time": sched_label,
                    "taken_at": tick.taken_at.isoformat() if tick.taken_at else None,
                    "status": "TAKEN",
                    "taken_late": taken_late,
                })
            elif cur > today_local:
                doses_out.append({
                    "medicine": entry["medicine"],
                    "slot": entry["slot"],
                    "scheduled_time": sched_label,
                    "taken_at": None,
                    "status": "UPCOMING",
                })
            elif cur == today_local:
                slot_dt = datetime(cur.year, cur.month, cur.day, hr, mn, tzinfo=CLINIC_TZ)
                is_missed = now_local >= (slot_dt + timedelta(hours=2))
                doses_out.append({
                    "medicine": entry["medicine"],
                    "slot": entry["slot"],
                    "scheduled_time": sched_label,
                    "taken_at": None,
                    "status": "MISSED" if is_missed else "UPCOMING",
                })
            else:
                doses_out.append({
                    "medicine": entry["medicine"],
                    "slot": entry["slot"],
                    "scheduled_time": sched_label,
                    "taken_at": None,
                    "status": "MISSED",
                })

        days_out.append({
            "date": d_str,
            "taken": day_taken,
            "expected": day_expected,
            "doses": doses_out,
        })
        cur += timedelta(days=1)

    # Streak: consecutive days up to yesterday on which every scheduled dose was taken
    streak = 0
    if plan_start_date is not None:
        streak_floor = max(plan_start_date, tick_tracking_since)
        check_dt = today_local - timedelta(days=1)
        while check_dt >= streak_floor:
            d_str = check_dt.isoformat()
            d_exp = 0
            d_tak = 0
            for entry in expected_entries:
                if entry["is_when_needed"]:
                    continue
                if entry["end_date_dt"] is not None and check_dt > entry["end_date_dt"]:
                    continue
                d_exp += 1
                rem_id = entry["reminder_id"]
                if rem_id and tick_map.get((rem_id, d_str)):
                    d_tak += 1
            if d_exp == 0:
                check_dt -= timedelta(days=1)
                continue
            if d_tak == d_exp:
                streak += 1
                check_dt -= timedelta(days=1)
            else:
                break

    if schedule_warnings:
        import logging
        logging.getLogger("vivoquest.medicine").warning(
            "Patient %s medicine schedule warnings: %s",
            patient_id,
            "; ".join(list(dict.fromkeys(schedule_warnings))),
        )

    return {
        "from": from_dt.isoformat(),
        "to": to_dt.isoformat(),
        "streak": streak,
        "schedule_warnings": [],
        "days": days_out,
    }


@app.get("/patient/visits")
def patient_scoped_visits(
    scope: str = Query(default="current"),
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: scope=current returns only visits in the open CareEpisode ([] if none)."""
    patient = _get_patient_for_user(db, user)
    _require_patient_unlocked(db, user, patient)
    if scope.lower() == "current":
        open_ep = (
            db.query(CareEpisode)
            .filter(CareEpisode.patient_id == patient.id, CareEpisode.closed_at.is_(None))
            .order_by(CareEpisode.id.desc())
            .first()
        )
        if not open_ep:
            return []
        rows = (
            db.query(Visit)
            .filter(Visit.patient_id == patient.id, Visit.care_episode_id == open_ep.id)
            .order_by(Visit.visit_date.asc(), Visit.id.asc())
            .all()
        )
        return [_serialize_visit(db, v) for v in rows]

    rows = (
        db.query(Visit)
        .filter(Visit.patient_id == patient.id)
        .order_by(Visit.visit_date.asc(), Visit.id.asc())
        .all()
    )
    return [_serialize_visit(db, v) for v in rows]


@app.get("/patient/reports")
def patient_scoped_reports(
    scope: str = Query(default="history"),
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: scope=history returns reports of CLOSED episodes grouped by episode (excluding patient-hidden)."""
    patient = _get_patient_for_user(db, user)
    _require_patient_unlocked(db, user, patient)
    if scope.lower() != "history":
        raise HTTPException(status_code=422, detail="Supported scope is 'history'")

    closed_eps = (
        db.query(CareEpisode)
        .filter(CareEpisode.patient_id == patient.id, CareEpisode.closed_at.isnot(None))
        .order_by(CareEpisode.closed_at.desc(), CareEpisode.id.desc())
        .all()
    )
    out = []
    for ep in closed_eps:
        ep_visits = (
            db.query(Visit)
            .filter(Visit.patient_id == patient.id, Visit.care_episode_id == ep.id)
            .order_by(Visit.visit_date.asc(), Visit.id.asc())
            .all()
        )
        if not ep_visits:
            continue
        dates = [v.visit_date for v in ep_visits]
        reports_out = []
        for v in ep_visits:
            if v.status != "COMPLETED":
                continue
            rep = (
                db.query(VisitReport)
                .filter(VisitReport.visit_id == v.id, VisitReport.patient_hidden_at.is_(None))
                .first()
            )
            if not rep:
                continue
            nurse = db.query(User).filter(User.id == v.nurse_id).first() if v.nurse_id else None
            reports_out.append({
                "report_id": rep.id,
                "visit_id": v.id,
                "visit_date": v.visit_date,
                "visit_time": v.visit_time,
                "nurse_name": nurse.full_name if nurse else "",
                "created_at": rep.created_at.isoformat() if rep.created_at else None,
            })
        out.append({
            "episode_id": ep.id,
            "started_at": ep.started_at.isoformat() if ep.started_at else None,
            "closed_at": ep.closed_at.isoformat() if ep.closed_at else None,
            "date_range": {"from": min(dates), "to": max(dates)},
            "visit_count": len(ep_visits),
            "reports": reports_out,
        })
    return out


@app.delete("/patient/reports/{report_id}")
def patient_soft_delete_report(
    report_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only soft delete: hide a report for patient & family once its episode is closed."""
    patient = _get_patient_for_user(db, user)
    report = db.query(VisitReport).filter(VisitReport.id == report_id).first()
    if not report:
        raise HTTPException(status_code=404, detail="Visit report not found")
    visit = db.query(Visit).filter(Visit.id == report.visit_id).first()
    if not visit or visit.patient_id != patient.id:
        raise HTTPException(status_code=403, detail="Access denied")

    ep = (
        db.query(CareEpisode).filter(CareEpisode.id == visit.care_episode_id).first()
        if visit.care_episode_id
        else None
    )
    if not ep or ep.closed_at is None:
        raise HTTPException(
            status_code=409,
            detail="You can remove reports after all visits in this care period are complete.",
        )

    if report.patient_hidden_at is None:
        report.patient_hidden_at = datetime.now(timezone.utc)
        db.commit()

    log_audit(
        db,
        action="patient_report_hidden",
        user_id=user.id,
        resource=f"visit_report:{report.id}",
        details=f"patient_id={patient.id}, visit_id={visit.id}, episode_id={ep.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"id": report.id, "hidden": True}


# ---------------------------------------------------------------------------
# Patient Profile (backed by CARE EMR), Family v2 Invite/Preview, Privacy & Notification Prefs
# ---------------------------------------------------------------------------


class AddressSchema(BaseModel):
    line: str = ""
    city: str = ""
    state: str = ""
    pincode: str = ""


class PatientProfileUpdateRequest(BaseModel):
    full_name: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    address: AddressSchema | None = None
    date_of_birth: str | None = None
    gender: Literal["male", "female", "other"] | None = None
    emergency_contact_name: str | None = None
    emergency_contact_phone: str | None = None
    preferred_language: Literal["en", "hi", "mr"] | None = None
    role: str | None = None


class VerifyContactChangeRequest(BaseModel):
    change_type: Literal["email", "phone"]
    otp_code: str


class PatientFamilyInviteV2Request(BaseModel):
    full_name: str
    email: EmailStr | None = None
    phone: str | None = None
    relation: str = "Other"
    is_emergency_contact: bool = False
    emergency_contact_consent: bool = False
    can_view_visits: bool = False
    can_view_care_plan: bool = False
    can_view_medication_records: bool = False
    can_view_reports: bool = False
    can_view_checkins: bool = False
    can_tick_reminders: bool = False
    can_view_charges: bool = False


class FamilyAccessRequestBody(BaseModel):
    email: EmailStr | None = None
    note: str = ""


class AcceptFamilyInviteRequest(BaseModel):
    invite_token: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    otp_code: str | None = None
    new_password: str


class PrivacyDeleteCreateRequest(BaseModel):
    reason: str = ""


class NotificationPrefsUpdateRequest(BaseModel):
    medicine_reminders: bool | None = None
    visit_updates: bool | None = None
    alerts: bool | None = None
    urgent_health_alerts: bool | None = None
    daily_checkin_reminder: bool | None = None
    daily_checkin_reminder_time: str | None = None


def _parse_care_address(raw_addr: str, pincode_val: object) -> dict:
    parts = [p.strip() for p in (raw_addr or "").splitlines() if p.strip()]
    line = parts[0] if parts else ""
    city = ""
    state = ""
    if len(parts) > 1:
        cs = [x.strip() for x in parts[1].split(",")]
        city = cs[0] if cs else ""
        state = cs[1] if len(cs) > 1 else ""
    return {
        "line": line,
        "city": city,
        "state": state,
        "pincode": str(pincode_val) if pincode_val else "",
    }


def _build_patient_profile_response(db: Session, user: User, patient: Patient) -> dict:
    try:
        care_pat = care_client.get_patient(patient.care_patient_id)
    except httpx.HTTPError:
        care_pat = {}

    pending_rows = (
        db.query(PendingContactChange)
        .filter(
            PendingContactChange.user_id == user.id,
            PendingContactChange.verified_at.is_(None),
            PendingContactChange.expires_at >= datetime.now(timezone.utc),
        )
        .order_by(PendingContactChange.id.desc())
        .all()
    )
    pending_map: dict[str, str] = {}
    for pr in pending_rows:
        if pr.change_type not in pending_map:
            pending_map[pr.change_type] = pr.new_value

    phone_val = user.phone or care_pat.get("phone_number") or ""
    addr_obj = _parse_care_address(care_pat.get("address", ""), care_pat.get("pincode"))
    if not addr_obj.get("line") and not addr_obj.get("city"):
        ploc = db.query(PatientLocation).filter(PatientLocation.patient_id == patient.id).order_by(PatientLocation.id.desc()).first()
        lbl = (ploc.label if ploc and ploc.label else "").strip()
        parts = [p.strip() for p in lbl.split(",") if p.strip()]
        pin_guess = parts[-1] if parts and parts[-1].isdigit() and len(parts[-1]) in (5, 6) else ""
        addr_obj = {
            "line": parts[0] if parts else "",
            "city": (getattr(patient, "city", "") or "").strip() or (parts[1] if len(parts) > 1 else ""),
            "state": (getattr(patient, "state", "") or "").strip() or (parts[2] if len(parts) > 2 else ""),
            "pincode": pin_guess,
        }
    return {
        "patient_id": patient.id,
        "full_name": care_pat.get("name") or user.full_name,
        "email": user.email,
        "phone": phone_val,
        "role": user.role.name,
        "address": addr_obj,
        "date_of_birth": care_pat.get("date_of_birth") or "",
        "gender": care_pat.get("gender") or "",
        "emergency_contact_name": patient.emergency_contact_name or "",
        "emergency_contact_phone": care_pat.get("emergency_phone_number") or "",
        "preferred_language": user.preferred_language or "en",
        "pending_changes": pending_map,
    }


@app.get("/patient/profile")
def get_patient_profile(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: read profile combining CARE EMR demographics and VivoQuest account preferences."""
    patient = _get_patient_for_user(db, user)
    return _build_patient_profile_response(db, user, patient)


@app.patch("/patient/profile")
def update_patient_profile(
    body: PatientProfileUpdateRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: update CARE EMR demographics & preferences; email/phone require verification."""
    if body.role is not None:
        raise HTTPException(status_code=422, detail="Role is read-only and cannot be changed")

    patient = _get_patient_for_user(db, user)
    changed_fields: list[str] = []
    care_patch: dict[str, object] = {}

    if body.full_name is not None:
        fn = body.full_name.strip()
        if not fn:
            raise HTTPException(status_code=422, detail="full_name cannot be empty")
        user.full_name = fn
        care_patch["name"] = fn
        changed_fields.append("full_name")

    if body.address is not None:
        city_val = body.address.city.strip()
        state_val = body.address.state.strip()
        line_val = body.address.line.strip()
        pin = body.address.pincode.strip()
        city_state = ", ".join(x for x in [city_val, state_val] if x)
        addr_lines = "\n".join(x for x in [line_val, city_state] if x)
        care_patch["address"] = addr_lines
        if pin:
            if not pin.isdigit() or len(pin) not in (5, 6):
                raise HTTPException(status_code=422, detail="Invalid pincode format")
            care_patch["pincode"] = int(pin)
        if city_val:
            patient.city = city_val
        if state_val:
            patient.state = state_val
        full_label = ", ".join(x for x in [line_val, city_val, state_val, pin] if x)
        if full_label:
            ploc = db.query(PatientLocation).filter(PatientLocation.patient_id == patient.id).order_by(PatientLocation.id.desc()).first()
            if ploc:
                ploc.label = full_label
            else:
                db.add(PatientLocation(patient_id=patient.id, label=full_label, home_lat=0.0, home_lng=0.0))
        changed_fields.append("address")

    if body.date_of_birth is not None:
        dob_s = body.date_of_birth.strip()
        if dob_s:
            try:
                date.fromisoformat(dob_s)
            except ValueError:
                raise HTTPException(status_code=422, detail="date_of_birth must be YYYY-MM-DD")
            care_patch["date_of_birth"] = dob_s
            changed_fields.append("date_of_birth")

    if body.gender is not None:
        care_patch["gender"] = body.gender
        changed_fields.append("gender")

    if body.emergency_contact_name is not None:
        patient.emergency_contact_name = body.emergency_contact_name.strip()
        changed_fields.append("emergency_contact_name")

    if body.emergency_contact_phone is not None:
        ecp = body.emergency_contact_phone.strip()
        care_patch["emergency_phone_number"] = ecp
        changed_fields.append("emergency_contact_phone")

    if body.preferred_language is not None:
        user.preferred_language = body.preferred_language
        changed_fields.append("preferred_language")

    if care_patch:
        try:
            care_client.update_patient(patient.care_patient_id, care_patch)
        except httpx.HTTPError as exc:
            logging.getLogger("vivoquest").warning("CARE EMR demographics sync skipped for patient %s: %s", patient.id, exc)

    verification_info: dict[str, dict] = {}
    if body.email is not None and body.email.lower() != user.email.lower():
        if db.query(User).filter(User.email == body.email.lower(), User.id != user.id).first():
            raise HTTPException(status_code=409, detail="Email is already in use")
        otp = f"{secrets.randbelow(900000) + 100000}"
        db.add(
            PendingContactChange(
                user_id=user.id,
                change_type="email",
                new_value=body.email.lower(),
                otp_code=otp,
                expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
            )
        )
        verification_info["email"] = {"status": "pending_verification", "dev_otp": otp}
        changed_fields.append("pending_email")

    if body.phone is not None:
        ph = body.phone.strip()
        if not ph or len(ph) < 8:
            raise HTTPException(status_code=422, detail="Invalid phone format")
        if ph != (user.phone or ""):
            otp = f"{secrets.randbelow(900000) + 100000}"
            db.add(
                PendingContactChange(
                    user_id=user.id,
                    change_type="phone",
                    new_value=ph,
                    otp_code=otp,
                    expires_at=datetime.now(timezone.utc) + timedelta(minutes=15),
                )
            )
            sms_res = get_sms_provider().send_otp(ph, f"Your VivoQuest verification code is {otp}")
            verification_info["phone"] = {
                "status": "pending_verification",
                "sms_sent": sms_res.sent,
                "sms_provider": sms_res.provider,
                "dev_otp": otp,
            }
            changed_fields.append("pending_phone")

    db.commit()

    if changed_fields:
        log_audit(
            db,
            action="patient_profile_updated",
            user_id=user.id,
            resource=f"patient:{patient.id}:profile",
            details=f"fields={','.join(changed_fields)}",
            ip_address=request.client.host if request.client else "",
        )

    res = _build_patient_profile_response(db, user, patient)
    if verification_info:
        res["verification"] = verification_info
    return res


@app.post("/patient/profile/verify-contact")
def verify_contact_change(
    body: VerifyContactChangeRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Verify pending email or phone change OTP and apply the new contact value."""
    patient = _get_patient_for_user(db, user)
    pending = (
        db.query(PendingContactChange)
        .filter(
            PendingContactChange.user_id == user.id,
            PendingContactChange.change_type == body.change_type,
            PendingContactChange.verified_at.is_(None),
        )
        .order_by(PendingContactChange.id.desc())
        .first()
    )
    if not pending or pending.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="No valid pending verification found")
    if pending.otp_code != body.otp_code.strip():
        raise HTTPException(status_code=400, detail="Invalid verification code")

    if body.change_type == "email":
        user.email = pending.new_value
    else:
        user.phone = pending.new_value
        try:
            care_client.update_patient(patient.care_patient_id, {"phone_number": pending.new_value})
        except httpx.HTTPError:
            pass
    pending.verified_at = datetime.now(timezone.utc)
    db.commit()

    log_audit(
        db,
        action="patient_contact_verified",
        user_id=user.id,
        resource=f"patient:{patient.id}:profile",
        details=f"field={body.change_type}",
        ip_address=request.client.host if request.client else "",
    )
    return _build_patient_profile_response(db, user, patient)


@app.post("/patient/family/invite", status_code=status.HTTP_201_CREATED)
def invite_family_member_v2(
    body: PatientFamilyInviteV2Request,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: invite a family member by email (legacy phone supported); patient never sets password."""
    patient = _get_patient_for_user(db, user)
    if not body.email and not body.phone:
        raise HTTPException(status_code=422, detail="Email is required")
    clean_name = (body.full_name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="full_name is required")
    relation_val = _normalize_family_relation(body.relation)
    if body.is_emergency_contact and not body.emergency_contact_consent:
        raise HTTPException(status_code=422, detail="Patient consent is required to designate an emergency contact")

    active_count = (
        db.query(FamilyConsent)
        .filter(FamilyConsent.patient_id == patient.id, FamilyConsent.is_active.is_(True))
        .count()
    )
    if active_count >= 6:
        raise HTTPException(status_code=400, detail="Maximum 6 family members allowed per patient")

    email_val = body.email.lower() if body.email else f"fam_{secrets.token_hex(6)}@phone.vivoquest.local"
    phone_val = body.phone.strip() if body.phone else None

    existing_user = None
    if body.email:
        existing_user = db.query(User).options(joinedload(User.role)).filter(User.email == email_val).first()
    elif phone_val:
        existing_user = db.query(User).options(joinedload(User.role)).filter(User.phone == phone_val).first()

    if existing_user:
        if existing_user.role.name != "family":
            raise HTTPException(status_code=400, detail="Contact already belongs to a non-family account")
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
        existing_user.full_name = clean_name
        fam_user = existing_user
    else:
        family_role = db.query(Role).filter(Role.name == "family").first()
        if not family_role:
            raise HTTPException(status_code=500, detail="Family role not seeded")
        fam_user = User(
            email=email_val,
            phone=phone_val,
            full_name=clean_name,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role_id=family_role.id,
            is_active=True,
        )
        db.add(fam_user)
        db.flush()

    consent = FamilyConsent(
        patient_id=patient.id,
        family_user_id=fam_user.id,
        granted_by_user_id=user.id,
        can_view_plan=body.can_view_care_plan,
        can_tick_reminders=body.can_tick_reminders,
        can_view_visits=body.can_view_visits,
        can_view_care_plan=body.can_view_care_plan,
        can_view_medication_records=body.can_view_medication_records,
        can_view_reports=body.can_view_reports,
        can_view_checkins=body.can_view_checkins,
        can_view_charges=body.can_view_charges,
        relation=relation_val,
        is_emergency_contact=bool(body.is_emergency_contact),
        emergency_contact_consent=bool(body.emergency_contact_consent),
        invite_status="PENDING",
        is_active=True,
    )
    db.add(consent)
    db.flush()

    inv_token = secrets.token_urlsafe(24)
    otp = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.now(timezone.utc) + timedelta(hours=48)
    db.add(
        FamilyInviteToken(
            consent_id=consent.id,
            family_user_id=fam_user.id,
            invite_token=inv_token,
            otp_code=otp,
            expires_at=expires_at,
        )
    )
    db.commit()
    db.refresh(consent)

    invite_link = f"vivoquest://accept-invite?token={inv_token}"
    if body.email:
        send_family_invite_email(
            to_email=fam_user.email,
            family_name=fam_user.full_name,
            patient_name=user.full_name or "Your family member",
            relation=relation_val,
            invite_link=invite_link,
            invite_token=inv_token,
            otp_code=otp,
            app_download_url=settings.app_download_url,
        )

    log_audit(
        db,
        action="family_invited",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_user_id={fam_user.id}, relation={relation_val}, emergency={consent.is_emergency_contact}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "family_user_id": fam_user.id,
        "full_name": fam_user.full_name,
        "email": fam_user.email if body.email else None,
        "phone": fam_user.phone,
        "relation": consent.relation,
        "is_emergency_contact": consent.is_emergency_contact,
        "emergency_contact_consent": consent.emergency_contact_consent,
        "invite_status": consent.invite_status,
        "invite_token": inv_token,
        "invite_link": invite_link,
        "app_download_url": settings.app_download_url,
        "expires_at": expires_at.isoformat(),
        "otp_code": otp,
        "can_view_visits": consent.can_view_visits,
        "can_view_care_plan": consent.can_view_care_plan,
        "can_view_medication_records": consent.can_view_medication_records,
        "can_view_reports": consent.can_view_reports,
        "can_view_checkins": consent.can_view_checkins,
        "can_tick_reminders": consent.can_tick_reminders,
        "can_view_charges": bool(getattr(consent, "can_view_charges", False)),
        "created_at": consent.created_at.isoformat(),
    }


@app.post("/patient/family/{consent_id}/resend")
def resend_family_invite(
    consent_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: invalidate prior pending tokens and resend a fresh 48h invite link."""
    patient = _get_patient_for_user(db, user)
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
        raise HTTPException(status_code=404, detail="Active family invite not found")
    if getattr(consent, "is_legal_guardian", False):
        raise HTTPException(
            status_code=403,
            detail="Legal guardian / authorised representative can only be removed by an admin",
        )
    if getattr(consent, "invite_status", "ACCEPTED") == "ACCEPTED":
        raise HTTPException(status_code=400, detail="Family member has already accepted the invite")

    fam_user = db.query(User).filter(User.id == consent.family_user_id).first()
    if not fam_user:
        raise HTTPException(status_code=404, detail="Family user not found")

    now = datetime.now(timezone.utc)
    (
        db.query(FamilyInviteToken)
        .filter(FamilyInviteToken.consent_id == consent.id, FamilyInviteToken.accepted_at.is_(None))
        .update({"accepted_at": now}, synchronize_session=False)
    )

    inv_token = secrets.token_urlsafe(24)
    otp = f"{secrets.randbelow(900000) + 100000}"
    expires_at = now + timedelta(hours=48)
    db.add(
        FamilyInviteToken(
            consent_id=consent.id,
            family_user_id=fam_user.id,
            invite_token=inv_token,
            otp_code=otp,
            expires_at=expires_at,
        )
    )
    consent.invite_status = "PENDING"
    db.commit()

    invite_link = f"vivoquest://accept-invite?token={inv_token}"
    if fam_user.email and not fam_user.email.endswith("@phone.vivoquest.local"):
        send_family_invite_email(
            to_email=fam_user.email,
            family_name=fam_user.full_name,
            patient_name=user.full_name or "Your family member",
            relation=getattr(consent, "relation", "Other") or "Other",
            invite_link=invite_link,
            invite_token=inv_token,
            otp_code=otp,
            app_download_url=settings.app_download_url,
        )

    log_audit(
        db,
        action="family_invite_resent",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_user_id={fam_user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "invite_status": consent.invite_status,
        "invite_token": inv_token,
        "invite_link": invite_link,
        "otp_code": otp,
        "expires_at": expires_at.isoformat(),
    }


@app.post("/patient/family/{consent_id}/cancel")
def cancel_family_invite(
    consent_id: int,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: cancel a pending family invite and invalidate its tokens."""
    patient = _get_patient_for_user(db, user)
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
        raise HTTPException(status_code=404, detail="Active family invite not found")
    if getattr(consent, "is_legal_guardian", False):
        raise HTTPException(
            status_code=403,
            detail="Legal guardian / authorised representative can only be removed by an admin",
        )
    if getattr(consent, "invite_status", "ACCEPTED") == "ACCEPTED":
        raise HTTPException(status_code=400, detail="Invite already accepted; use remove instead")

    now = datetime.now(timezone.utc)
    consent.is_active = False
    consent.invite_status = "CANCELLED"
    consent.revoked_at = now
    (
        db.query(FamilyInviteToken)
        .filter(FamilyInviteToken.consent_id == consent.id, FamilyInviteToken.accepted_at.is_(None))
        .update({"accepted_at": now}, synchronize_session=False)
    )
    fam_user = db.query(User).filter(User.id == consent.family_user_id).first()
    if fam_user:
        fam_user.token_version = int(getattr(fam_user, "token_version", 0)) + 1
        db.query(DeviceToken).filter(DeviceToken.user_id == fam_user.id).delete(synchronize_session=False)
    db.commit()

    log_audit(
        db,
        action="family_invite_cancelled",
        user_id=user.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_user_id={consent.family_user_id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"cancelled": True, "id": consent.id}


@app.post("/family/accept-invite")
def accept_family_invite(
    body: AcceptFamilyInviteRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Family member sets their own password using invite_token or email/phone + OTP."""
    if len(body.new_password or "") < 8:
        raise HTTPException(status_code=422, detail="Password must be at least 8 characters")

    inv: FamilyInviteToken | None = None
    if body.invite_token:
        inv = (
            db.query(FamilyInviteToken)
            .filter(
                FamilyInviteToken.invite_token == body.invite_token.strip(),
                FamilyInviteToken.accepted_at.is_(None),
            )
            .first()
        )
    elif (body.email or body.phone) and body.otp_code:
        q = db.query(User)
        fam_u = q.filter(User.email == body.email.lower()).first() if body.email else q.filter(User.phone == body.phone.strip()).first()
        if fam_u:
            inv = (
                db.query(FamilyInviteToken)
                .filter(
                    FamilyInviteToken.family_user_id == fam_u.id,
                    FamilyInviteToken.otp_code == body.otp_code.strip(),
                    FamilyInviteToken.accepted_at.is_(None),
                )
                .order_by(FamilyInviteToken.id.desc())
                .first()
            )
    if not inv or inv.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=400, detail="Invalid or expired invite")

    consent = db.query(FamilyConsent).filter(FamilyConsent.id == inv.consent_id, FamilyConsent.is_active.is_(True)).first()
    if not consent:
        raise HTTPException(status_code=403, detail="Your access was ended by the patient")

    fam_user = db.query(User).options(joinedload(User.role)).filter(User.id == inv.family_user_id).first()
    if not fam_user:
        raise HTTPException(status_code=404, detail="User not found")

    now = datetime.now(timezone.utc)
    fam_user.password_hash = hash_password(body.new_password)
    inv.accepted_at = now
    consent.invite_status = "ACCEPTED"
    if not getattr(consent, "chat_joined_at", None):
        consent.chat_joined_at = now
    consent.join_notice_shown_to_patient = False
    db.commit()

    token = create_access_token(fam_user.id, fam_user.role.name, fam_user.token_version)
    log_audit(
        db,
        action="family_invite_accepted",
        user_id=fam_user.id,
        resource=f"consent:{consent.id}",
        details="",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": fam_user.id, "email": fam_user.email, "full_name": fam_user.full_name, "role": fam_user.role.name},
    }


@app.post("/family/request-access")
def request_family_access_to_admin(
    body: FamilyAccessRequestBody,
    request: Request,
    db: Session = Depends(get_db),
):
    """Removed family member requests access / contacts admin support."""
    fam_user: User | None = None
    auth_header = request.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        raw_tok = auth_header.split(" ", 1)[1].strip()
        try:
            payload = jwt.decode(raw_tok, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
            uid = int(payload.get("sub", 0))
            if uid:
                fam_user = db.query(User).options(joinedload(User.role)).filter(User.id == uid).first()
        except Exception:
            fam_user = None
    if not fam_user and body.email:
        fam_user = (
            db.query(User)
            .options(joinedload(User.role))
            .filter(User.email == body.email.strip().lower())
            .first()
        )
    if not fam_user or fam_user.role.name != "family":
        raise HTTPException(status_code=404, detail="Family account not found")

    admin_role = db.query(Role).filter(Role.name == "admin").first()
    if admin_role:
        admins = db.query(User).filter(User.role_id == admin_role.id, User.is_active.is_(True)).all()
        note_part = f" Note: {body.note.strip()}" if (body.note or "").strip() else ""
        msg = f"Removed family member {fam_user.full_name} ({fam_user.email}) requested access.{note_part}"
        for adm in admins:
            _notify(db, adm.id, msg)

    log_audit(
        db,
        action="family_access_requested",
        user_id=fam_user.id,
        resource=f"user:{fam_user.id}",
        details=(body.note or "").strip() or "Requested access / contacted support",
        ip_address=request.client.host if request.client else "",
    )
    db.commit()
    return {"requested": True, "message": "Your request has been sent to VivoQuest support."}


class AdminLegalGuardianCreateBody(BaseModel):
    full_name: str
    email: EmailStr
    relation: str = "Other"
    document_ref: str
    documents_checked: bool = False
    can_view_visits: bool = True
    can_view_care_plan: bool = True
    can_view_medication_records: bool = True
    can_view_reports: bool = True
    can_view_checkins: bool = True


class AdminLegalGuardianUpdateBody(BaseModel):
    relation: str | None = None
    document_ref: str | None = None
    can_view_visits: bool | None = None
    can_view_care_plan: bool | None = None
    can_view_medication_records: bool | None = None
    can_view_reports: bool | None = None
    can_view_checkins: bool | None = None


class AdminEmergencyContactUpdateBody(BaseModel):
    emergency_contact_name: str = ""
    emergency_contact_phone: str = ""
    emergency_contact_email: EmailStr | None = None
    emergency_contact_relation: str = ""
    emergency_contact_consent: bool = False


@app.post("/admin/patients/{patient_id}/legal-guardian", status_code=status.HTTP_201_CREATED)
def admin_add_legal_guardian(
    patient_id: int,
    body: AdminLegalGuardianCreateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: designate a verified legal guardian / authorised representative after checking documents."""
    if not body.documents_checked or not (body.document_ref or "").strip():
        raise HTTPException(
            status_code=422,
            detail="Document verification (documents_checked and document_ref) is required",
        )
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    relation_val = _normalize_family_relation(body.relation)
    email_val = body.email.lower()
    clean_name = (body.full_name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=422, detail="full_name is required")

    fam_user = db.query(User).options(joinedload(User.role)).filter(User.email == email_val).first()
    if fam_user:
        if fam_user.role.name != "family":
            raise HTTPException(status_code=400, detail="Email already belongs to a non-family account")
        fam_user.full_name = clean_name
    else:
        family_role = db.query(Role).filter(Role.name == "family").first()
        if not family_role:
            raise HTTPException(status_code=500, detail="Family role not seeded")
        fam_user = User(
            email=email_val,
            full_name=clean_name,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            role_id=family_role.id,
            is_active=True,
        )
        db.add(fam_user)
        db.flush()

    existing_consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient.id,
            FamilyConsent.family_user_id == fam_user.id,
            FamilyConsent.is_active.is_(True),
        )
        .first()
    )
    now = datetime.now(timezone.utc)
    if existing_consent:
        existing_consent.is_legal_guardian = True
        existing_consent.guardian_document_ref = body.document_ref.strip()
        existing_consent.guardian_verified_by_user_id = admin.id
        existing_consent.guardian_verified_at = now
        existing_consent.relation = relation_val
        existing_consent.can_view_visits = body.can_view_visits
        existing_consent.can_view_care_plan = body.can_view_care_plan
        existing_consent.can_view_plan = body.can_view_care_plan
        existing_consent.can_view_medication_records = body.can_view_medication_records
        existing_consent.can_view_reports = body.can_view_reports
        existing_consent.can_view_checkins = body.can_view_checkins
        consent = existing_consent
        inv_token = None
        invite_link = None
    else:
        active_count = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.patient_id == patient.id, FamilyConsent.is_active.is_(True))
            .count()
        )
        if active_count >= 6:
            raise HTTPException(status_code=400, detail="Maximum 6 family members allowed per patient")
        consent = FamilyConsent(
            patient_id=patient.id,
            family_user_id=fam_user.id,
            granted_by_user_id=admin.id,
            can_view_plan=body.can_view_care_plan,
            can_tick_reminders=False,
            can_view_visits=body.can_view_visits,
            can_view_care_plan=body.can_view_care_plan,
            can_view_medication_records=body.can_view_medication_records,
            can_view_reports=body.can_view_reports,
            can_view_checkins=body.can_view_checkins,
            relation=relation_val,
            is_legal_guardian=True,
            guardian_document_ref=body.document_ref.strip(),
            guardian_verified_by_user_id=admin.id,
            guardian_verified_at=now,
            invite_status="PENDING",
            is_active=True,
        )
        db.add(consent)
        db.flush()
        inv_token = secrets.token_urlsafe(24)
        otp = f"{secrets.randbelow(900000) + 100000}"
        db.add(
            FamilyInviteToken(
                consent_id=consent.id,
                family_user_id=fam_user.id,
                invite_token=inv_token,
                otp_code=otp,
                expires_at=now + timedelta(hours=48),
            )
        )
        invite_link = f"vivoquest://accept-invite?token={inv_token}"
        send_family_invite_email(
            to_email=fam_user.email,
            family_name=fam_user.full_name,
            patient_name=f"Patient #{patient.id}",
            relation=f"Legal Guardian ({relation_val})",
            invite_link=invite_link,
            invite_token=inv_token,
            otp_code=otp,
            app_download_url=settings.app_download_url,
        )

    db.commit()
    db.refresh(consent)
    log_audit(
        db,
        action="admin_guardian_added",
        user_id=admin.id,
        resource=f"patient:{patient.id}:consent:{consent.id}",
        details=f"family_user_id={fam_user.id}, doc={consent.guardian_document_ref}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "family_user_id": fam_user.id,
        "full_name": fam_user.full_name,
        "email": fam_user.email,
        "relation": consent.relation,
        "is_legal_guardian": True,
        "guardian_document_ref": consent.guardian_document_ref,
        "guardian_verified_at": consent.guardian_verified_at.isoformat() if consent.guardian_verified_at else None,
        "invite_status": consent.invite_status,
        "invite_token": inv_token,
        "invite_link": invite_link,
    }


@app.patch("/admin/patients/{patient_id}/legal-guardian/{consent_id}")
def admin_update_legal_guardian(
    patient_id: int,
    consent_id: int,
    body: AdminLegalGuardianUpdateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: update a verified legal guardian's details or permissions."""
    consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.id == consent_id,
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.is_legal_guardian.is_(True),
        )
        .first()
    )
    if not consent:
        raise HTTPException(status_code=404, detail="Active legal guardian not found")
    if body.relation is not None:
        consent.relation = _normalize_family_relation(body.relation)
    if body.document_ref is not None:
        if not body.document_ref.strip():
            raise HTTPException(status_code=422, detail="document_ref cannot be empty")
        consent.guardian_document_ref = body.document_ref.strip()
        consent.guardian_verified_by_user_id = admin.id
        consent.guardian_verified_at = datetime.now(timezone.utc)
    if body.can_view_visits is not None:
        consent.can_view_visits = body.can_view_visits
    if body.can_view_care_plan is not None:
        consent.can_view_care_plan = body.can_view_care_plan
        consent.can_view_plan = body.can_view_care_plan
    if body.can_view_medication_records is not None:
        consent.can_view_medication_records = body.can_view_medication_records
    if body.can_view_reports is not None:
        consent.can_view_reports = body.can_view_reports
    if body.can_view_checkins is not None:
        consent.can_view_checkins = body.can_view_checkins
    db.commit()
    log_audit(
        db,
        action="admin_guardian_updated",
        user_id=admin.id,
        resource=f"patient:{patient_id}:consent:{consent.id}",
        details=f"doc={consent.guardian_document_ref}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": consent.id,
        "relation": consent.relation,
        "is_legal_guardian": consent.is_legal_guardian,
        "guardian_document_ref": consent.guardian_document_ref,
        "can_view_visits": consent.can_view_visits,
        "can_view_care_plan": consent.can_view_care_plan,
        "can_view_medication_records": consent.can_view_medication_records,
        "can_view_reports": consent.can_view_reports,
        "can_view_checkins": consent.can_view_checkins,
    }


@app.delete("/admin/patients/{patient_id}/legal-guardian/{consent_id}")
def admin_remove_legal_guardian(
    patient_id: int,
    consent_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: remove a legal guardian / authorised representative."""
    consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.id == consent_id,
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.is_legal_guardian.is_(True),
        )
        .first()
    )
    if not consent:
        raise HTTPException(status_code=404, detail="Active legal guardian not found")
    consent.is_active = False
    consent.revoked_at = datetime.now(timezone.utc)
    fam_user = db.query(User).filter(User.id == consent.family_user_id).first()
    if fam_user:
        fam_user.token_version = int(getattr(fam_user, "token_version", 0)) + 1
        db.query(DeviceToken).filter(DeviceToken.user_id == fam_user.id).delete(synchronize_session=False)
    db.commit()
    log_audit(
        db,
        action="admin_guardian_removed",
        user_id=admin.id,
        resource=f"patient:{patient_id}:consent:{consent.id}",
        details=f"family_user_id={consent.family_user_id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"removed": True, "id": consent.id}


@app.get("/admin/patients/{patient_id}/emergency-contact")
def admin_get_emergency_contact(
    patient_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    return {
        "patient_id": patient.id,
        "emergency_contact_name": patient.emergency_contact_name or "",
        "emergency_contact_phone": getattr(patient, "emergency_contact_phone", "") or "",
        "emergency_contact_email": getattr(patient, "emergency_contact_email", "") or "",
        "emergency_contact_relation": getattr(patient, "emergency_contact_relation", "") or "",
        "emergency_contact_consent": bool(getattr(patient, "emergency_contact_consent", False)),
    }


@app.patch("/admin/patients/{patient_id}/emergency-contact")
def admin_update_emergency_contact(
    patient_id: int,
    body: AdminEmergencyContactUpdateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    has_info = bool(
        (body.emergency_contact_name or "").strip()
        or (body.emergency_contact_phone or "").strip()
        or body.emergency_contact_email
    )
    if has_info and not body.emergency_contact_consent:
        raise HTTPException(status_code=422, detail="Patient consent is required to store an emergency contact")
    patient.emergency_contact_name = (body.emergency_contact_name or "").strip()
    patient.emergency_contact_phone = (body.emergency_contact_phone or "").strip()
    patient.emergency_contact_email = body.emergency_contact_email.lower() if body.emergency_contact_email else ""
    patient.emergency_contact_relation = (body.emergency_contact_relation or "").strip()
    patient.emergency_contact_consent = bool(body.emergency_contact_consent)
    db.commit()
    log_audit(
        db,
        action="patient_emergency_contact_updated",
        user_id=admin.id,
        resource=f"patient:{patient.id}",
        details=f"consent={patient.emergency_contact_consent}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "patient_id": patient.id,
        "emergency_contact_name": patient.emergency_contact_name,
        "emergency_contact_phone": patient.emergency_contact_phone,
        "emergency_contact_email": patient.emergency_contact_email,
        "emergency_contact_relation": patient.emergency_contact_relation,
        "emergency_contact_consent": patient.emergency_contact_consent,
    }


@app.get("/family/patients/{patient_id}/checkins")
def family_get_patient_checkins(
    patient_id: int,
    days: int = 14,
    target_lang: str | None = None,
    user: User = Depends(require_roles("family")),
    db: Session = Depends(get_db),
):
    """Family-only: list patient check-ins if active consent has can_view_checkins."""
    consent = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.family_user_id == user.id,
            FamilyConsent.is_active.is_(True),
        )
        .first()
    )
    if not consent:
        raise HTTPException(status_code=403, detail="Family access has been revoked or not granted")
    if not consent.can_view_checkins:
        raise HTTPException(status_code=403, detail="Family member does not have permission to view check-ins")
    return _list_checkins_for_patient(db, patient_id, days, target_lang=target_lang or user.preferred_language or "en")


@app.get("/patient/family/{consent_id}/preview")
def preview_family_member_access(
    consent_id: int,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: preview exactly what the given family member can currently see."""
    patient = _get_patient_for_user(db, user)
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
    if user.role.name == "patient" and getattr(consent, "is_legal_guardian", False):
        raise HTTPException(
            status_code=403,
            detail="Legal guardian / authorised representative can only be removed by an admin",
        )

    visits_data = None
    if consent.can_view_visits:
        vrows = db.query(Visit).filter(Visit.patient_id == patient.id).order_by(Visit.visit_date.asc(), Visit.id.asc()).all()
        visits_data = [
            _serialize_visit(db, v, include_pricing=bool(getattr(consent, "can_view_charges", False)))
            for v in vrows
        ]

    care_plan_data = None
    if consent.can_view_care_plan or consent.can_view_plan:
        plans = (
            db.query(CarePlan)
            .filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED")
            .order_by(CarePlan.id.desc())
            .all()
        )
        care_plan_data = [_serialize_plan(p) for p in plans]

    meds_data = None
    if consent.can_view_medication_records or consent.can_tick_reminders:
        rems = db.query(Reminder).filter(Reminder.patient_id == patient.id, Reminder.is_active.is_(True)).all()
        meds_data = [{"id": r.id, "title": r.title, "slot": r.time_of_day, "last_done_date": r.last_done_date} for r in rems]

    reports_data = None
    if consent.can_view_reports:
        rep_rows = (
            db.query(VisitReport, Visit)
            .join(Visit, VisitReport.visit_id == Visit.id)
            .filter(Visit.patient_id == patient.id, Visit.status == "COMPLETED", VisitReport.patient_hidden_at.is_(None))
            .order_by(Visit.visit_date.desc())
            .all()
        )
        reports_data = [{"report_id": rep.id, "visit_id": v.id, "visit_date": v.visit_date} for rep, v in rep_rows]

    checkins_data = _list_checkins_for_patient(db, patient.id, 14) if consent.can_view_checkins else None

    return {
        "consent_id": consent.id,
        "permissions": {
            "can_view_visits": consent.can_view_visits,
            "can_view_care_plan": consent.can_view_care_plan or consent.can_view_plan,
            "can_view_medication_records": consent.can_view_medication_records or consent.can_tick_reminders,
            "can_view_reports": consent.can_view_reports,
            "can_view_checkins": consent.can_view_checkins,
            "can_tick_reminders": consent.can_tick_reminders,
            "can_view_charges": bool(getattr(consent, "can_view_charges", False)),
        },
        "visits": visits_data,
        "care_plan": care_plan_data,
        "medication_records": meds_data,
        "reports": reports_data,
        "checkins": checkins_data,
    }


@app.post("/patient/privacy/delete-request", status_code=status.HTTP_201_CREATED)
def create_privacy_delete_request(
    body: PrivacyDeleteCreateRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: create an account/data deletion request for admin review (does not delete anything)."""
    patient = _get_patient_for_user(db, user)
    row = PrivacyDeleteRequest(
        patient_id=patient.id,
        user_id=user.id,
        reason=(body.reason or "").strip(),
        status="PENDING",
    )
    db.add(row)
    db.flush()
    _notify_admins(db, f"Privacy delete request #{row.id} submitted by {user.full_name} (patient #{patient.id}).")
    db.commit()
    db.refresh(row)

    log_audit(
        db,
        action="privacy_delete_requested",
        user_id=user.id,
        resource=f"privacy_delete_request:{row.id}",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": row.id,
        "patient_id": row.patient_id,
        "status": row.status,
        "reason": row.reason,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


@app.get("/patient/privacy/delete-request")
def get_my_privacy_delete_requests(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: get status of own privacy deletion requests."""
    patient = _get_patient_for_user(db, user)
    rows = (
        db.query(PrivacyDeleteRequest)
        .filter(PrivacyDeleteRequest.patient_id == patient.id)
        .order_by(PrivacyDeleteRequest.id.desc())
        .all()
    )
    return [
        {
            "id": r.id,
            "status": r.status,
            "reason": r.reason,
            "admin_note": r.admin_note,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.get("/admin/privacy/delete-requests")
def admin_list_privacy_delete_requests(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: list all patient privacy deletion requests."""
    rows = db.query(PrivacyDeleteRequest).order_by(PrivacyDeleteRequest.id.desc()).all()
    return [
        {
            "id": r.id,
            "patient_id": r.patient_id,
            "user_id": r.user_id,
            "status": r.status,
            "reason": r.reason,
            "admin_note": r.admin_note,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]


@app.get("/patient/notification-preferences")
def get_notification_preferences(
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: read notification preferences (urgent health alerts are always locked ON)."""
    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    return {
        "medicine_reminders": pref.medicine_reminders if pref else True,
        "visit_updates": pref.visit_updates if pref else True,
        "alerts": pref.alerts if pref else True,
        "daily_checkin_reminder": pref.daily_checkin_reminder if pref else True,
        "daily_checkin_reminder_time": pref.daily_checkin_reminder_time if pref else "09:00",
        "urgent_health_alerts": True,
        "urgent_health_alerts_locked": True,
    }


@app.patch("/patient/notification-preferences")
def update_notification_preferences(
    body: NotificationPrefsUpdateRequest,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    """Patient-only: update notification preferences (urgent health alerts cannot be disabled)."""
    if body.urgent_health_alerts is False:
        raise HTTPException(status_code=422, detail="Urgent health alerts are locked and cannot be turned off")

    pref = db.query(NotificationPreference).filter(NotificationPreference.user_id == user.id).first()
    if not pref:
        pref = NotificationPreference(user_id=user.id)
        db.add(pref)
    if body.medicine_reminders is not None:
        pref.medicine_reminders = body.medicine_reminders
    if body.visit_updates is not None:
        pref.visit_updates = body.visit_updates
    if body.alerts is not None:
        pref.alerts = body.alerts
    if body.daily_checkin_reminder is not None:
        pref.daily_checkin_reminder = body.daily_checkin_reminder
    if body.daily_checkin_reminder_time is not None:
        pref.daily_checkin_reminder_time = body.daily_checkin_reminder_time
    db.commit()
    db.refresh(pref)

    log_audit(
        db,
        action="notification_preferences_updated",
        user_id=user.id,
        resource=f"user:{user.id}:notification_preferences",
        details="",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "medicine_reminders": pref.medicine_reminders,
        "visit_updates": pref.visit_updates,
        "alerts": pref.alerts,
        "daily_checkin_reminder": pref.daily_checkin_reminder,
        "daily_checkin_reminder_time": pref.daily_checkin_reminder_time,
        "urgent_health_alerts": True,
        "urgent_health_alerts_locked": True,
    }


# ---------------------------------------------------------------------------
# Phase 18: Arrive/Finish, Overdue Reports, Extra Tests, Extra Items, Handover, Wound Photos & Access End
# ---------------------------------------------------------------------------


class VisitArriveFinishBody(BaseModel):
    client_time: datetime | None = None
    offline: bool = False
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0)
    location_status: Literal["ok", "unavailable"] = "ok"


@app.post("/nurse/visits/{visit_id}/arrive")
def nurse_arrive_visit(
    visit_id: int,
    request: Request,
    body: VisitArriveFinishBody = VisitArriveFinishBody(),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the current assigned nurse can mark arrival")
    if visit.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(status_code=409, detail=f"Visit is {visit.status}")

    now = datetime.now(timezone.utc)
    v_start, v_end, _ = compute_visit_window_utc(
        visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
    )
    win_start = v_start - timedelta(minutes=settings.arrive_early_minutes)
    win_end = v_end + timedelta(hours=4)
    if not (win_start <= now <= win_end):
        raise HTTPException(
            status_code=403,
            detail="Arrival can only be marked from 2 hours before start until 4 hours after visit end",
        )

    ev = db.query(VisitEvent).filter(VisitEvent.visit_id == visit.id).first()
    if not ev:
        ev = VisitEvent(visit_id=visit.id, nurse_id=user.id)
        db.add(ev)
    ev.nurse_id = user.id
    if not ev.arrived_at:
        ev.arrived_at = now
    if body.client_time:
        ev.arrived_client_time = (
            body.client_time if body.client_time.tzinfo else body.client_time.replace(tzinfo=timezone.utc)
        )
    ev.arrived_offline = bool(body.offline)
    has_coords = body.lat is not None and body.lng is not None and body.location_status != "unavailable"
    if has_coords:
        ev.arrive_lat = float(body.lat)
        ev.arrive_lng = float(body.lng)
        ev.arrive_accuracy_m = float(body.accuracy_m) if body.accuracy_m is not None else None
        ev.arrive_location_status = "ok"
        pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == visit.patient_id).first()
        if pat_loc and pat_loc.home_lat is not None and pat_loc.home_lng is not None:
            dist_m = round(_haversine_km(ev.arrive_lat, ev.arrive_lng, pat_loc.home_lat, pat_loc.home_lng) * 1000.0, 1)
            ev.arrive_distance_m = dist_m
            cfg = get_matching_config(db)
            threshold_m = int(getattr(cfg, "arrive_distance_threshold_m", 300) or 300)
            if dist_m > threshold_m:
                ev.arrive_distance_flagged = True
                notify_admins(
                    db,
                    f"Location flag: {user.full_name} arrived {int(round(dist_m))}m from patient address for visit #{visit.id}.",
                )
    else:
        ev.arrive_location_status = "unavailable"
        ev.arrive_distance_flagged = True
        notify_admins(
            db,
            f"Location unavailable: {user.full_name} marked arrival for visit #{visit.id} without GPS.",
        )
    visit.in_progress = True
    visit.updated_at = now

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if patient and patient.patient_user_id:
        _notify(db, patient.patient_user_id, "Your nurse has arrived")
    if patient:
        notify_permitted_family(db, patient.id, "Your nurse has arrived")

    db.commit()
    db.refresh(ev)
    log_audit(
        db,
        action="visit_arrived",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"offline={ev.arrived_offline}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "arrived_at": ev.arrived_at.isoformat(),
        "arrived_offline": ev.arrived_offline,
        "arrive_location_status": ev.arrive_location_status,
        "arrive_distance_m": ev.arrive_distance_m,
        "arrive_distance_flagged": ev.arrive_distance_flagged,
    }


@app.post("/nurse/visits/{visit_id}/finish")
def nurse_finish_visit(
    visit_id: int,
    request: Request,
    body: VisitArriveFinishBody = VisitArriveFinishBody(),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the current assigned nurse can finish this visit")
    ev = db.query(VisitEvent).filter(VisitEvent.visit_id == visit.id).first()
    if not ev or not ev.arrived_at:
        raise HTTPException(status_code=409, detail="Visit must be marked arrived before finishing")

    now = datetime.now(timezone.utc)
    if not ev.finished_at:
        ev.finished_at = now
    if body.client_time:
        ev.finished_client_time = (
            body.client_time if body.client_time.tzinfo else body.client_time.replace(tzinfo=timezone.utc)
        )
    if body.lat is not None and body.lng is not None and body.location_status != "unavailable":
        ev.finish_lat = float(body.lat)
        ev.finish_lng = float(body.lng)
        ev.finish_accuracy_m = float(body.accuracy_m) if body.accuracy_m is not None else None
        ev.finish_location_status = "ok"
    else:
        ev.finish_location_status = "unavailable"
    visit.in_progress = False
    visit.updated_at = now
    db.commit()
    db.refresh(ev)

    a = ev.arrived_at if ev.arrived_at.tzinfo else ev.arrived_at.replace(tzinfo=timezone.utc)
    f = ev.finished_at if ev.finished_at.tzinfo else ev.finished_at.replace(tzinfo=timezone.utc)
    dur_mins = max(0, int((f - a).total_seconds() // 60))
    log_audit(
        db,
        action="visit_finished",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"duration_minutes={dur_mins}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "arrived_at": a.isoformat(),
        "finished_at": f.isoformat(),
        "actual_duration_minutes": dur_mins,
        "finish_location_status": ev.finish_location_status,
    }


class StaffVisitCompleteBody(BaseModel):
    tasks_done: list[str] = Field(default_factory=list)
    notes: str = ""


@app.post("/staff/visits/{visit_id}/complete")
def staff_complete_non_nursing_visit(
    visit_id: int,
    body: StaffVisitCompleteBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Non-clinical visit completion for non_nursing staff (tasks checklist + notes, no vitals)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned staff member can complete this visit")
    if visit.status == "CANCELLED":
        raise HTTPException(status_code=409, detail="Visit is CANCELLED")
    now = datetime.now(timezone.utc)
    ev = db.query(VisitEvent).filter(VisitEvent.visit_id == visit.id).first()
    if not ev or not ev.arrived_at:
        raise HTTPException(status_code=409, detail="Visit must be marked arrived before completing")
    if not ev.finished_at:
        ev.finished_at = now
    visit.in_progress = False
    visit.status = "COMPLETED"
    visit.completed_at = now
    visit.updated_at = now
    summary_parts = []
    if body.tasks_done:
        summary_parts.append("Tasks: " + ", ".join(t.strip() for t in body.tasks_done if t.strip()))
    if body.notes.strip():
        summary_parts.append(body.notes.strip())
    if summary_parts:
        visit.handover_note = " | ".join(summary_parts)
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if patient and patient.patient_user_id:
        _notify(db, patient.patient_user_id, f"{user.full_name} completed your care visit on {visit.visit_date}.")
    db.commit()
    log_audit(
        db,
        action="staff_visit_completed",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"tasks={len(body.tasks_done)}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "status": visit.status,
        "completed_at": visit.completed_at.isoformat(),
    }


@app.post("/admin/jobs/check-overdue-reports")
def admin_run_overdue_report_check(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return check_overdue_reports(db)


class HandoverNoteBody(BaseModel):
    handover_note: str


@app.patch("/nurse/visits/{visit_id}/handover-note")
def nurse_set_handover_note(
    visit_id: int,
    body: HandoverNoteBody,
    request: Request,
    user: User = Depends(require_roles("nurse", "admin")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if user.role.name == "nurse" and visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned nurse can update the handover note")
    visit.handover_note = (body.handover_note or "").strip()
    visit.updated_at = datetime.now(timezone.utc)
    db.commit()
    log_audit(
        db,
        action="visit_handover_note_updated",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details="",
        ip_address=request.client.host if request.client else "",
    )
    return {"visit_id": visit.id, "handover_note": visit.handover_note}


# --- Extra Test Catalog & Extra Tests ---

class ExtraTestCatalogCreateBody(BaseModel):
    name: str
    unit: str = ""
    normal_low: float | None = None
    normal_high: float | None = None
    default_price: int | None = None
    is_active: bool = False
    needs_clinical_review: bool = True


class ExtraTestCatalogPatchBody(BaseModel):
    unit: str | None = None
    normal_low: float | None = None
    normal_high: float | None = None
    default_price: int | None = None
    is_active: bool | None = None
    needs_clinical_review: bool | None = None


@app.get("/extra-test-catalog")
def list_active_extra_test_catalog(
    _user: User = Depends(require_roles("admin", "doctor", "nurse")),
    db: Session = Depends(get_db),
):
    rows = db.query(ExtraTestCatalog).filter(ExtraTestCatalog.is_active.is_(True)).order_by(ExtraTestCatalog.name.asc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "unit": r.unit,
            "normal_low": r.normal_low,
            "normal_high": r.normal_high,
            "default_price": r.default_price,
            "is_active": r.is_active,
            "needs_clinical_review": r.needs_clinical_review,
        }
        for r in rows
    ]


@app.get("/admin/extra-test-catalog")
def admin_list_extra_test_catalog(
    _admin: User = Depends(require_roles("admin", "doctor")),
    db: Session = Depends(get_db),
):
    rows = db.query(ExtraTestCatalog).order_by(ExtraTestCatalog.id.asc()).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "unit": r.unit,
            "normal_low": r.normal_low,
            "normal_high": r.normal_high,
            "default_price": r.default_price,
            "is_active": r.is_active,
            "needs_clinical_review": r.needs_clinical_review,
        }
        for r in rows
    ]


@app.post("/admin/extra-test-catalog", status_code=status.HTTP_201_CREATED)
def admin_create_extra_test_catalog(
    body: ExtraTestCatalogCreateBody,
    request: Request,
    _admin: User = Depends(require_roles("admin", "doctor")),
    db: Session = Depends(get_db),
):
    if body.default_price is not None and (body.default_price < 0 or body.default_price > 1_000_000):
        raise HTTPException(status_code=400, detail="Price must be between 0 and 1,000,000 INR")
    row = ExtraTestCatalog(
        name=body.name.strip(),
        unit=body.unit.strip(),
        normal_low=body.normal_low,
        normal_high=body.normal_high,
        default_price=body.default_price,
        is_active=body.is_active,
        needs_clinical_review=body.needs_clinical_review,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="extra_test_catalog_created",
        user_id=_admin.id,
        resource=f"extra_test_catalog:{row.id}",
        details=f"name={row.name}, old=None -> new_price={row.default_price}, is_active={row.is_active}",
        ip_address=_get_real_client_ip(request),
    )
    return {
        "id": row.id,
        "name": row.name,
        "unit": row.unit,
        "normal_low": row.normal_low,
        "normal_high": row.normal_high,
        "default_price": row.default_price,
        "is_active": row.is_active,
        "needs_clinical_review": row.needs_clinical_review,
    }


@app.patch("/admin/extra-test-catalog/{item_id}")
def admin_patch_extra_test_catalog(
    item_id: int,
    body: ExtraTestCatalogPatchBody,
    request: Request,
    _admin: User = Depends(require_roles("admin", "doctor")),
    db: Session = Depends(get_db),
):
    row = db.query(ExtraTestCatalog).filter(ExtraTestCatalog.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Catalog item not found")
    if body.default_price is not None and (body.default_price < 0 or body.default_price > 1_000_000):
        raise HTTPException(status_code=400, detail="Price must be between 0 and 1,000,000 INR")
    old_snapshot = f"default_price={row.default_price}, is_active={row.is_active}"
    for field in ("unit", "normal_low", "normal_high", "default_price", "is_active", "needs_clinical_review"):
        val = getattr(body, field)
        if val is not None:
            setattr(row, field, val)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="extra_test_catalog_updated",
        user_id=_admin.id,
        resource=f"extra_test_catalog:{row.id}",
        details=f"old=({old_snapshot}) -> new=(default_price={row.default_price}, is_active={row.is_active})",
        ip_address=_get_real_client_ip(request),
    )
    return {
        "id": row.id,
        "name": row.name,
        "unit": row.unit,
        "normal_low": row.normal_low,
        "normal_high": row.normal_high,
        "default_price": row.default_price,
        "is_active": row.is_active,
        "needs_clinical_review": row.needs_clinical_review,
    }


class ExtraTestCreateBody(BaseModel):
    catalog_id: int | None = None
    test_name: str = ""
    result_value: float | None = None
    unit: str = ""
    result_text: str = ""
    status: Literal["RESULT_READY", "AWAITING_RESULT"] = "RESULT_READY"
    source: Literal["DOCTOR_ADVISED", "FAMILY_REQUESTED", "NURSE_JUDGEMENT"] = "NURSE_JUDGEMENT"
    advised_by_name: str = ""
    advised_doctor_id: int | None = None
    source_note: str = ""
    photos: list[str] = []
    note: str = ""
    original_text: str = ""
    language: str = "en"
    edit_reason: str = ""
    price: int | None = None


def _evaluate_extra_test_flag(cat: ExtraTestCatalog | None, result_value: float | None) -> str:
    if not cat:
        return "NOT_INTERPRETED"
    if cat.normal_low is None and cat.normal_high is None:
        return "NOT_INTERPRETED"
    if result_value is None:
        return "NOT_INTERPRETED"
    if (cat.normal_low is not None and result_value < cat.normal_low) or (
        cat.normal_high is not None and result_value > cat.normal_high
    ):
        return "NEEDS_REVIEW"
    return "NORMAL"


def _sync_extra_test_to_care(db: Session, visit: Visit | None, patient: Patient, et: ExtraTest) -> None:
    if et.status != "RESULT_READY":
        return
    try:
        enc_id = visit.care_encounter_id if visit else None
        if not enc_id:
            enc = care_client.create_encounter(patient.care_patient_id)
            enc_id = enc["id"]
            if visit:
                visit.care_encounter_id = enc_id
                db.commit()
        obs_payload: dict = {
            "encounter": enc_id,
            "status": "final",
            "category": {
                "system": "http://terminology.hl7.org/CodeSystem/observation-category",
                "code": "laboratory",
                "display": "Laboratory",
            },
            "main_code": {
                "system": "http://loinc.org",
                "code": "718-7",
                "display": et.test_name,
            },
            "effective_datetime": et.performed_at.isoformat(),
        }
        if et.result_value is not None:
            obs_payload["value_type"] = "quantity"
            obs_payload["value"] = {
                "value": str(et.result_value),
                "unit": {"system": "http://unitsofmeasure.org", "code": et.unit or "unit", "display": et.unit or "unit"},
            }
        else:
            obs_payload["value_type"] = "string"
            obs_payload["value"] = {"value": et.result_text or et.test_name}
        care_client.create_observation(patient.care_patient_id, obs_payload)
    except Exception:
        pass


def _create_extra_test_record(
    db: Session,
    *,
    visit: Visit | None,
    patient: Patient,
    nurse: User,
    body: ExtraTestCreateBody,
    ip_address: str,
) -> ExtraTest:
    if len(body.photos) > 3:
        raise HTTPException(status_code=400, detail="Maximum 3 photos allowed per extra test")
    cat = db.query(ExtraTestCatalog).filter(ExtraTestCatalog.id == body.catalog_id).first() if body.catalog_id else None
    if body.catalog_id and not cat:
        raise HTTPException(status_code=404, detail="Extra test catalog item not found")
    t_name = cat.name if cat else body.test_name.strip()
    if not t_name:
        raise HTTPException(status_code=400, detail="test_name is required when catalog_id is omitted")
    unit = body.unit.strip() or (cat.unit if cat else "")
    flag = _evaluate_extra_test_flag(cat, body.result_value) if body.status == "RESULT_READY" else "NOT_INTERPRETED"

    advised_doc_id = body.advised_doctor_id
    if body.source == "DOCTOR_ADVISED" and not advised_doc_id:
        plan = db.query(CarePlan).filter(CarePlan.patient_id == patient.id, CarePlan.status == "APPROVED").order_by(CarePlan.id.desc()).first()
        if plan and plan.reviewed_by:
            advised_doc_id = plan.reviewed_by
        else:
            doc_role = db.query(Role).filter(Role.name == "doctor").first()
            doc = db.query(User).filter(User.role_id == doc_role.id, User.is_active.is_(True)).first() if doc_role else None
            advised_doc_id = doc.id if doc else None

    doc_conf = "PENDING" if body.source == "DOCTOR_ADVISED" else "NOT_NEEDED"
    et = ExtraTest(
        visit_id=visit.id if visit else None,
        patient_id=patient.id,
        nurse_id=nurse.id,
        catalog_id=cat.id if cat else None,
        test_name=t_name,
        result_value=body.result_value,
        unit=unit,
        result_text=body.result_text.strip(),
        price=body.price if body.price is not None else (cat.default_price if cat else None),
        status=body.status,
        source=body.source,
        advised_by_name=body.advised_by_name.strip(),
        advised_doctor_id=advised_doc_id,
        source_note=body.source_note.strip(),
        doctor_confirmation=doc_conf,
        photos_json=json.dumps(body.photos),
        note=body.note.strip(),
        original_text=body.original_text.strip() or body.note.strip(),
        language=body.language.strip() or "en",
        flag=flag,
    )
    db.add(et)
    db.commit()
    db.refresh(et)

    if body.source == "DOCTOR_ADVISED" and advised_doc_id:
        pat_name, _ = get_patient_meta(patient)
        _notify(
            db,
            advised_doc_id,
            f"Extra test done on your advice: {et.test_name}, {pat_name}. Confirm",
        )
        db.commit()

    _sync_extra_test_to_care(db, visit, patient, et)
    log_audit(
        db,
        action="extra_test_created",
        user_id=nurse.id,
        resource=f"extra_test:{et.id}",
        details=f"visit_id={visit.id if visit else None}, patient_id={patient.id}, source={et.source}",
        ip_address=ip_address,
    )
    return et


def _assert_inside_visit_edit_window(db: Session, visit: Visit) -> None:
    if visit.status != "COMPLETED":
        return
    rep = db.query(VisitReport).filter(VisitReport.visit_id == visit.id).first()
    if not rep:
        return
    ca = rep.created_at if rep.created_at.tzinfo else rep.created_at.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > ca + timedelta(hours=settings.report_edit_window_hours):
        raise HTTPException(status_code=403, detail="Report edit window has expired")


@app.post("/nurse/visits/{visit_id}/extra-tests", status_code=status.HTTP_201_CREATED)
def nurse_add_visit_extra_test(
    visit_id: int,
    body: ExtraTestCreateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the current nurse of this visit can add extra tests")
    _assert_inside_visit_edit_window(db, visit)
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    et = _create_extra_test_record(
        db, visit=visit, patient=patient, nurse=user, body=body, ip_address=request.client.host if request.client else ""
    )
    return _serialize_extra_test(et)


@app.post("/nurse/patients/{patient_id}/extra-tests", status_code=status.HTTP_201_CREATED)
def nurse_add_patient_extra_test(
    patient_id: int,
    body: ExtraTestCreateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    if not _nurse_has_active_patient_access(db, user.id, patient_id):
        raise HTTPException(status_code=403, detail="Access denied")
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found")
    et = _create_extra_test_record(
        db, visit=None, patient=patient, nurse=user, body=body, ip_address=request.client.host if request.client else ""
    )
    return _serialize_extra_test(et)


@app.put("/nurse/visits/{visit_id}/extra-tests/{test_id}")
def nurse_update_visit_extra_test(
    visit_id: int,
    test_id: int,
    body: ExtraTestCreateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    et = db.query(ExtraTest).filter(ExtraTest.id == test_id, ExtraTest.visit_id == visit.id).first()
    if not et:
        raise HTTPException(status_code=404, detail="Extra test not found")
    _assert_inside_visit_edit_window(db, visit)
    cat = db.query(ExtraTestCatalog).filter(ExtraTestCatalog.id == et.catalog_id).first() if et.catalog_id else None
    et.result_value = body.result_value
    et.result_text = body.result_text.strip()
    if body.unit.strip():
        et.unit = body.unit.strip()
    et.status = body.status
    et.note = body.note.strip() or et.note
    if len(body.photos) <= 3 and body.photos:
        et.photos_json = json.dumps(body.photos)
    et.flag = _evaluate_extra_test_flag(cat, et.result_value) if et.status == "RESULT_READY" else "NOT_INTERPRETED"
    et.version = (et.version or 1) + 1
    et.edited_at = datetime.now(timezone.utc)
    et.edited_by = user.id
    et.edit_reason = body.edit_reason.strip() or "Updated result"
    db.commit()
    db.refresh(et)
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if patient:
        _sync_extra_test_to_care(db, visit, patient, et)
    log_audit(
        db,
        action="extra_test_updated",
        user_id=user.id,
        resource=f"extra_test:{et.id}",
        details=f"version={et.version}, status={et.status}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_extra_test(et)


@app.get("/nurse/extra-tests")
def nurse_list_extra_tests(
    status_filter: str = Query("", alias="status"),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    q = db.query(ExtraTest).filter(ExtraTest.nurse_id == user.id)
    if status_filter.lower() == "awaiting":
        q = q.filter(ExtraTest.status == "AWAITING_RESULT")
    rows = q.order_by(ExtraTest.id.desc()).all()
    out = []
    for et in rows:
        if not _nurse_has_active_patient_access(db, user.id, et.patient_id):
            continue
        out.append(_serialize_extra_test(et))
    return out


@app.get("/doctor/extra-tests")
def doctor_list_extra_tests(
    confirmation: str = Query(""),
    _doctor: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    q = db.query(ExtraTest)
    if confirmation:
        q = q.filter(ExtraTest.doctor_confirmation == confirmation.upper())
    return [_serialize_extra_test(et) for et in q.order_by(ExtraTest.id.desc()).all()]


class DoctorExtraTestDecisionBody(BaseModel):
    doctor_confirmation: Literal["CONFIRMED", "DISPUTED"]
    doctor_note: str = ""


@app.patch("/doctor/extra-tests/{test_id}")
def doctor_decide_extra_test(
    test_id: int,
    body: DoctorExtraTestDecisionBody,
    request: Request,
    doctor: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    et = db.query(ExtraTest).filter(ExtraTest.id == test_id).first()
    if not et:
        raise HTTPException(status_code=404, detail="Extra test not found")
    et.doctor_confirmation = body.doctor_confirmation
    et.doctor_note = body.doctor_note.strip()
    db.commit()
    db.refresh(et)
    log_audit(
        db,
        action="extra_test_doctor_decided",
        user_id=doctor.id,
        resource=f"extra_test:{et.id}",
        details=f"confirmation={et.doctor_confirmation}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_extra_test(et)


# --- Supply Catalog & Visit Extra Items ---

class SupplyCatalogCreateBody(BaseModel):
    name: str
    unit: str = "unit"
    price: int
    is_active: bool = True


@app.get("/supply-catalog")
def list_active_supply_catalog(
    _user: User = Depends(require_roles("admin", "nurse")),
    db: Session = Depends(get_db),
):
    rows = db.query(SupplyCatalog).filter(SupplyCatalog.is_active.is_(True)).order_by(SupplyCatalog.name.asc()).all()
    return [{"id": r.id, "name": r.name, "unit": r.unit, "price": r.price, "is_active": r.is_active} for r in rows]


@app.get("/admin/supply-catalog")
def admin_list_supply_catalog(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(SupplyCatalog).order_by(SupplyCatalog.id.asc()).all()
    return [{"id": r.id, "name": r.name, "unit": r.unit, "price": r.price, "is_active": r.is_active} for r in rows]


@app.post("/admin/supply-catalog", status_code=status.HTTP_201_CREATED)
def admin_create_supply_catalog(
    body: SupplyCatalogCreateBody,
    request: Request,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.price < 0 or body.price > 1_000_000:
        raise HTTPException(status_code=400, detail="Price must be between 0 and 1,000,000 INR")
    row = SupplyCatalog(name=body.name.strip(), unit=body.unit.strip(), price=body.price, is_active=body.is_active)
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="supply_catalog_created",
        user_id=_admin.id,
        resource=f"supply_catalog:{row.id}",
        details=f"name={row.name}, old=None -> new_price={row.price}",
        ip_address=_get_real_client_ip(request),
    )
    return {"id": row.id, "name": row.name, "unit": row.unit, "price": row.price, "is_active": row.is_active}


class ExtraItemCreateBody(BaseModel):
    catalog_id: int | None = None
    name: str = ""
    quantity: float = 1.0
    unit_price: int | None = None
    reason: str = ""
    receipt_photo: str | None = None
    is_reimbursable: bool = True
    patient_ack: bool = False


@app.post("/nurse/visits/{visit_id}/extra-items", status_code=status.HTTP_201_CREATED)
def nurse_add_visit_extra_item(
    visit_id: int,
    body: ExtraItemCreateBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    if not body.patient_ack:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="patient_ack must be true (patient or family agreed to the extra cost)",
        )
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the assigned nurse can add extra items")
    _assert_inside_visit_edit_window(db, visit)

    if body.catalog_id:
        cat = db.query(SupplyCatalog).filter(SupplyCatalog.id == body.catalog_id, SupplyCatalog.is_active.is_(True)).first()
        if not cat:
            raise HTTPException(status_code=404, detail="Supply catalog item not found")
        name = cat.name
        unit_price = cat.price  # Catalog price is locked and not editable by nurse
    else:
        name = body.name.strip()
        if not name or body.unit_price is None or body.unit_price < 0:
            raise HTTPException(status_code=400, detail="Custom item requires name, quantity, and unit_price")
        unit_price = body.unit_price
    qty = max(0.1, float(body.quantity))
    total = int(round(qty * unit_price))
    if not body.catalog_id and total > settings.custom_item_review_limit and not (body.receipt_photo or "").strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Receipt photo is required for custom items above {settings.custom_item_review_limit}",
        )

    item = VisitExtraItem(
        visit_id=visit.id,
        nurse_id=user.id,
        catalog_id=body.catalog_id,
        name=name,
        quantity=qty,
        unit_price=unit_price,
        total=total,
        original_total=total,
        reason=body.reason.strip(),
        receipt_photo=(body.receipt_photo or "").strip() or None,
        is_reimbursable=body.is_reimbursable,
        status="PENDING_REVIEW",
        patient_ack=True,
        patient_visible=True,
    )
    db.add(item)
    db.flush()
    notify_admins(db, f"New pending extra item for Visit #{visit.id} (Rs {total}).")
    _notify_visit_pending_batch(db, visit)
    db.commit()
    db.refresh(item)
    log_audit(
        db,
        action="visit_extra_item_created",
        user_id=user.id,
        resource=f"visit:{visit.id}:extra_item:{item.id}",
        details=f"total={item.total}, catalog_id={item.catalog_id}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_extra_item(item, include_admin_note=False)


@app.put("/nurse/visits/{visit_id}/extra-items/{item_id}")
def nurse_update_visit_extra_item(
    visit_id: int,
    item_id: int,
    body: ExtraItemCreateBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit or visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _assert_inside_visit_edit_window(db, visit)
    item = db.query(VisitExtraItem).filter(VisitExtraItem.id == item_id, VisitExtraItem.visit_id == visit.id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Extra item not found")
    if item.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the nurse who added this item can edit it")
    if item.status not in EXTRA_PENDING_STATUSES:
        raise HTTPException(status_code=409, detail="Only pending extra items can be edited")
    if not body.patient_ack:
        raise HTTPException(status_code=422, detail="patient_ack must be true")
    if item.catalog_id:
        cat = db.query(SupplyCatalog).filter(SupplyCatalog.id == item.catalog_id).first()
        item.unit_price = cat.price if cat else item.unit_price
    elif body.unit_price is not None:
        item.unit_price = body.unit_price
    if body.name.strip() and not item.catalog_id:
        item.name = body.name.strip()
    item.quantity = max(0.1, float(body.quantity))
    item.total = int(round(item.quantity * item.unit_price))
    item.original_total = item.total
    item.reason = body.reason.strip() or item.reason
    _notify_visit_pending_batch(db, visit)
    db.commit()
    db.refresh(item)
    return _serialize_extra_item(item, include_admin_note=False)


@app.delete("/nurse/visits/{visit_id}/extra-items/{item_id}")
def nurse_delete_visit_extra_item(
    visit_id: int,
    item_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit or visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    _assert_inside_visit_edit_window(db, visit)
    item = db.query(VisitExtraItem).filter(VisitExtraItem.id == item_id, VisitExtraItem.visit_id == visit.id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Extra item not found")
    if item.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Only the nurse who added this item can delete it")
    if item.status not in EXTRA_PENDING_STATUSES:
        raise HTTPException(status_code=409, detail="Only pending extra items can be deleted")
    db.delete(item)
    db.commit()
    return {"deleted": True}


@app.get("/nurse/visits/{visit_id}/extra-items")
def nurse_list_visit_extra_items(
    visit_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if not _nurse_has_active_patient_access(db, user.id, visit.patient_id):
        return []
    items = (
        db.query(VisitExtraItem)
        .filter(VisitExtraItem.visit_id == visit.id, VisitExtraItem.nurse_id == user.id)
        .order_by(VisitExtraItem.id.asc())
        .all()
    )
    return [_serialize_extra_item(it, include_admin_note=False) for it in items]


@app.get("/admin/extra-items")
def admin_list_extra_items(
    status_filter: str = Query("", alias="status"),
    grouped: bool = False,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(VisitExtraItem)
    if status_filter:
        sf = status_filter.upper()
        if sf in ("PENDING", "PENDING_REVIEW"):
            q = q.filter(VisitExtraItem.status.in_(EXTRA_PENDING_STATUSES))
        else:
            q = q.filter(VisitExtraItem.status == sf)
    items = q.order_by(VisitExtraItem.id.desc()).all()
    if not grouped:
        return [_serialize_extra_item(it, include_admin_note=True) for it in items]
    by_visit: dict[int, list[VisitExtraItem]] = {}
    for it in items:
        by_visit.setdefault(it.visit_id, []).append(it)
    out = []
    for vid, v_items in by_visit.items():
        v = db.query(Visit).filter(Visit.id == vid).first()
        out.append({
            "visit_id": vid,
            "visit_date": v.visit_date if v else None,
            "patient_id": v.patient_id if v else None,
            "charges_status": (getattr(v, "charges_status", "OPEN") or "OPEN") if v else "OPEN",
            "pending_total": sum(i.total for i in v_items if i.status in EXTRA_PENDING_STATUSES),
            "confirmed_total": sum(i.total for i in v_items if i.status in EXTRA_CONFIRMED_STATUSES),
            "items": [_serialize_extra_item(i, include_admin_note=True) for i in v_items],
        })
    return out


class AdminExtraItemDecisionBody(BaseModel):
    status: Literal["CONFIRMED", "ADJUSTED", "APPROVED", "REJECTED", "WITHDRAWN", "SETTLED"]
    admin_note: str = ""
    patient_update_note: str = ""
    adjusted_total: int | None = None


def _notify_patient_and_charges_family(db: Session, patient_id: int, text_msg: str) -> None:
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if pat and pat.patient_user_id:
        _notify(db, pat.patient_user_id, text_msg)
    consents = (
        db.query(FamilyConsent)
        .filter(
            FamilyConsent.patient_id == patient_id,
            FamilyConsent.is_active.is_(True),
            FamilyConsent.can_view_charges.is_(True),
        )
        .all()
    )
    for c in consents:
        _notify(db, c.family_user_id, text_msg)


def _notify_visit_pending_batch(db: Session, visit: Visit) -> None:
    # Notification MUST NOT include item names; send at most once per visit per change batch.
    msg = f"Extra charges noted for your visit on {visit.visit_date}. VivoQuest will confirm them."
    pat = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=120)
    if pat and pat.patient_user_id:
        recent = (
            db.query(Notification)
            .filter(
                Notification.user_id == pat.patient_user_id,
                Notification.text == msg,
                Notification.created_at >= cutoff,
            )
            .first()
        )
        if recent:
            return
    _notify_patient_and_charges_family(db, visit.patient_id, msg)


@app.patch("/admin/extra-items/{item_id}")
def admin_decide_extra_item(
    item_id: int,
    body: AdminExtraItemDecisionBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    item = db.query(VisitExtraItem).filter(VisitExtraItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Extra item not found")
    note_text = body.patient_update_note.strip() or body.admin_note.strip()
    if body.status == "ADJUSTED":
        if body.adjusted_total is None or body.adjusted_total < 0:
            raise HTTPException(status_code=422, detail="adjusted_total is required when adjusting an item")
        if not note_text:
            raise HTTPException(status_code=422, detail="A note is required when adjusting an extra item")
    if body.status == "WITHDRAWN" and not note_text:
        raise HTTPException(status_code=422, detail="A note is required when withdrawing an extra item")

    prev_status = item.status
    prev_total = item.total
    if item.original_total is None:
        item.original_total = prev_total
    item.status = body.status
    item.admin_note = body.admin_note.strip()
    if body.patient_update_note.strip():
        item.patient_update_note = body.patient_update_note.strip()
    item.decided_by = admin.id
    item.decided_at = datetime.now(timezone.utc)
    if body.adjusted_total is not None and body.adjusted_total >= 0:
        item.total = body.adjusted_total
    item.patient_visible = body.status in ("CONFIRMED", "ADJUSTED", "APPROVED", "WITHDRAWN", "SETTLED")

    was_previously_decided = prev_status not in EXTRA_PENDING_STATUSES
    if (
        body.status == "ADJUSTED"
        or (body.adjusted_total is not None and body.adjusted_total != prev_total)
        or (was_previously_decided and body.status in ("CONFIRMED", "APPROVED", "WITHDRAWN", "REJECTED"))
    ):
        item.updated_by_vivoquest = True
        if not item.patient_update_note:
            item.patient_update_note = f"Updated by VivoQuest (Rs {item.total})"
    elif body.status == "WITHDRAWN" and not item.patient_update_note:
        item.patient_update_note = "Withdrawn by VivoQuest"

    db.flush()
    visit = db.query(Visit).filter(Visit.id == item.visit_id).first()
    if visit:
        if body.status in ("CONFIRMED", "ADJUSTED", "APPROVED"):
            confirmed_sum = (
                db.query(func.coalesce(func.sum(VisitExtraItem.total), 0))
                .filter(
                    VisitExtraItem.visit_id == visit.id,
                    VisitExtraItem.status.in_(EXTRA_CONFIRMED_STATUSES),
                )
                .scalar()
            ) or 0
            # Notification MUST NOT include item names
            msg = f"Extra charges for your visit on {visit.visit_date} are confirmed: Rs {int(confirmed_sum)}"
            if body.status == "ADJUSTED" or item.updated_by_vivoquest:
                msg += " (Updated by VivoQuest)"
            _notify_patient_and_charges_family(db, visit.patient_id, msg)
        elif body.status == "WITHDRAWN":
            _notify_patient_and_charges_family(
                db,
                visit.patient_id,
                f"An extra charge for your visit on {visit.visit_date} was withdrawn.",
            )

    db.commit()
    db.refresh(item)
    log_audit(
        db,
        action="visit_extra_item_decided",
        user_id=admin.id,
        resource=f"visit:{item.visit_id}:extra_item:{item.id}",
        details=f"prev_status={prev_status}, status={item.status}, prev_total={prev_total}, total={item.total}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_extra_item(item, include_admin_note=True)


# --- Wound Photo Comparison & Signed Media ---

class WoundPhotoTagBody(BaseModel):
    care_file_id: str
    wound_site: str
    note: str = ""


@app.post("/nurse/visits/{visit_id}/wound-photos", status_code=status.HTTP_201_CREATED)
def nurse_tag_wound_photo(
    visit_id: int,
    body: WoundPhotoTagBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit or visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    tag = WoundPhotoTag(
        visit_id=visit.id,
        patient_id=visit.patient_id,
        nurse_id=user.id,
        care_file_id=body.care_file_id.strip(),
        wound_site=body.wound_site.strip(),
        note=body.note.strip(),
    )
    db.add(tag)
    db.commit()
    db.refresh(tag)
    return {
        "id": tag.id,
        "visit_id": tag.visit_id,
        "patient_id": tag.patient_id,
        "wound_site": tag.wound_site,
        "signed_url": f"/media/signed/{_sign_media_token(tag.care_file_id, tag.visit_id, user.id)}",
    }


def _build_wound_photo_comparison(db: Session, patient_id: int, viewer_id: int, limit: int) -> dict:
    rows = (
        db.query(WoundPhotoTag)
        .filter(WoundPhotoTag.patient_id == patient_id)
        .order_by(WoundPhotoTag.created_at.desc(), WoundPhotoTag.id.desc())
        .limit(max(1, min(limit, 10)))
        .all()
    )
    items = [
        {
            "id": r.id,
            "visit_id": r.visit_id,
            "wound_site": r.wound_site,
            "note": r.note,
            "created_at": r.created_at.isoformat(),
            "signed_url": f"/media/signed/{_sign_media_token(r.care_file_id, r.visit_id, viewer_id)}",
        }
        for r in rows
    ]
    return {
        "latest": items[0] if len(items) >= 1 else None,
        "previous": items[1] if len(items) >= 2 else None,
        "items": items,
    }


@app.get("/nurse/patients/{patient_id}/wound-photos")
def nurse_get_wound_photos(
    patient_id: int,
    limit: int = Query(2, ge=1, le=10),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    _require_nursing_staff(db, user)
    if not _nurse_has_active_patient_access(db, user.id, patient_id):
        raise HTTPException(status_code=403, detail="Access denied")
    return _build_wound_photo_comparison(db, patient_id, user.id, limit)


@app.get("/doctor/patients/{patient_id}/wound-photos")
def doctor_get_wound_photos(
    patient_id: int,
    limit: int = Query(2, ge=1, le=10),
    user: User = Depends(require_roles("doctor", "admin")),
    db: Session = Depends(get_db),
):
    return _build_wound_photo_comparison(db, patient_id, user.id, limit)


@app.get("/patient/wound-photos")
def patient_get_wound_photos(
    limit: int = Query(2, ge=1, le=10),
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient record not found")
    return _build_wound_photo_comparison(db, patient.id, user.id, limit)


@app.get("/media/signed/{token}")
def serve_signed_media(
    token: str,
    user: User = Depends(require_roles("admin", "doctor", "nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    parsed = _verify_media_token(token)
    if not parsed:
        raise HTTPException(status_code=403, detail="Media link expired or invalid")
    care_file_id, visit_id, _owner_id = parsed
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if user.role.name == "nurse" and not _nurse_has_active_patient_access(db, user.id, visit.patient_id):
        raise HTTPException(status_code=403, detail="Access denied")
    if user.role.name == "patient":
        pat = db.query(Patient).filter(Patient.id == visit.patient_id).first()
        if not pat or pat.patient_user_id != user.id:
            raise HTTPException(status_code=403, detail="Access denied")
    try:
        content, mime_type = care_client.download_file_bytes(care_file_id)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not download photo: {exc}")
    return Response(content=content, media_type=mime_type)


@app.get("/nurse/wipe-local")
def nurse_get_wipe_local(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    return {"wipe_local": _get_nurse_wipe_local_ids(db, user.id)}


# ── Nurse Profile Contact Settings & Nurse-to-Nurse Chat ─────────────────────

class NurseSelfProfilePatch(BaseModel):
    full_name: str | None = None
    work_phone: str | None = None
    share_phone_with_colleagues: bool | None = None
    home_address: str | None = None
    photo_data_url: str | None = None
    languages: list[str] | None = None
    service_zones: list[str] | None = None
    education: list[dict] | None = None
    certificates: list[dict] | None = None
    weekly_availability: dict | None = None


DEFAULT_WEEKLY_AVAILABILITY = {
    "mon": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
    "tue": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
    "wed": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
    "thu": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
    "fri": {"enabled": True, "start": "8:00 AM", "end": "5:00 PM"},
    "sat": {"enabled": False, "start": "8:00 AM", "end": "5:00 PM"},
    "sun": {"enabled": False, "start": "8:00 AM", "end": "5:00 PM"},
}


def _safe_json_list(raw: str | None) -> list[dict]:
    try:
        parsed = json.loads(raw or "[]")
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


def _safe_weekly_avail(raw: str | None) -> dict:
    try:
        parsed = json.loads(raw or "{}")
        if isinstance(parsed, dict) and parsed:
            return parsed
    except Exception:
        pass
    return dict(DEFAULT_WEEKLY_AVAILABILITY)


def _compute_profile_completeness(user: User, prof: NurseProfile | None) -> int:
    checks = [
        bool((user.full_name or "").strip()),
        bool(prof and prof.work_phone),
        bool(prof and (prof.home_address or "").strip()),
        bool(prof and prof.languages),
        bool(prof and prof.service_zones),
        bool(prof and _safe_json_list(getattr(prof, "education_json", "[]"))),
        bool(prof and _safe_json_list(getattr(prof, "certificates_json", "[]"))),
        bool(prof and getattr(prof, "photo_data_url", None)),
    ]
    return int(round((sum(1 for c in checks if c) / len(checks)) * 100))


def _serialize_nurse_self_profile(user: User, prof: NurseProfile | None) -> dict:
    work_phone = prof.work_phone if prof else None
    edu = _safe_json_list(getattr(prof, "education_json", "[]")) if prof else []
    certs = _safe_json_list(getattr(prof, "certificates_json", "[]")) if prof else []
    avail = _safe_weekly_avail(getattr(prof, "weekly_availability_json", "{}")) if prof else dict(DEFAULT_WEEKLY_AVAILABILITY)
    return {
        "nurse_id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": "Care Nurse",
        "work_phone": work_phone,
        "home_address": (getattr(prof, "home_address", "") or "") if prof else "",
        "photo_data_url": getattr(prof, "photo_data_url", None) if prof else None,
        "share_phone_with_colleagues": True,
        "profile_complete": bool(work_phone),
        "completeness_pct": _compute_profile_completeness(user, prof),
        "phone_shared_consent_at": (
            prof.phone_shared_consent_at.isoformat() if prof and prof.phone_shared_consent_at else None
        ),
        "organization_id": prof.organization_id if prof else "default",
        "service_zones": prof.service_zones if prof else [],
        "city": prof.city if prof else "Mumbai",
        "skills": prof.skills if prof else [],
        "languages": prof.languages if prof else [],
        "max_visits_per_day": prof.max_visits_per_day if prof else 6,
        "education": edu,
        "certificates": certs,
        "weekly_availability": avail,
        "staff_type": (getattr(prof, "staff_type", None) or "nursing") if prof else "nursing",
        "gender": prof.gender if prof else "",
        "id_verification_status": (getattr(prof, "id_verification_status", None) or "UNVERIFIED") if prof else "UNVERIFIED",
        "id_rejection_reason": getattr(prof, "id_rejection_reason", "") if prof else "",
        "id_documents": _serialize_id_docs(user.id, getattr(prof, "id_documents_json", "[]")) if prof else [],
        "has_payout_details": _has_payout_details(prof),
        "payout_upi_masked": getattr(prof, "payout_upi_masked", "") if prof else "",
        "payout_bank_last4": getattr(prof, "payout_bank_last4", "") if prof else "",
        "payout_ifsc": getattr(prof, "payout_ifsc", "") if prof else "",
        "payout_account_name": getattr(prof, "payout_account_name", "") if prof else "",
    }


@app.get("/nurse/me")
def nurse_get_me(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    work_phone = prof.work_phone if prof else None
    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role.name,
        "staff_type": (getattr(prof, "staff_type", None) or "nursing") if prof else "nursing",
        "id_verification_status": (getattr(prof, "id_verification_status", None) or "UNVERIFIED") if prof else "UNVERIFIED",
        "work_phone": work_phone,
        "profile_complete": bool(work_phone),
        "phone_shared_consent_at": (
            prof.phone_shared_consent_at.isoformat() if prof and prof.phone_shared_consent_at else None
        ),
    }


def _sanitize_nurse_items(incoming: list[dict], existing: list[dict]) -> list[dict]:
    existing_by_id = {str(item.get("id")): item for item in existing if item.get("id")}
    result: list[dict] = []
    for idx, raw in enumerate(incoming):
        if not isinstance(raw, dict):
            continue
        item_id = str(raw.get("id") or f"item-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{idx}")
        title = str(raw.get("title") or raw.get("name") or "").strip()
        institute = str(raw.get("institute") or "").strip()
        year = str(raw.get("year") or "").strip()
        photo = raw.get("photo_data_url")
        if not title:
            continue
        prev = existing_by_id.get(item_id)
        if (
            prev
            and prev.get("title") == title
            and prev.get("institute") == institute
            and prev.get("year") == year
            and prev.get("photo_data_url") == photo
        ):
            status = prev.get("status") or "Waiting for admin"
            rejection_reason = prev.get("rejection_reason")
        else:
            status = "Waiting for admin"
            rejection_reason = None
        result.append(
            {
                "id": item_id,
                "title": title,
                "institute": institute,
                "year": year,
                "photo_data_url": photo,
                "status": status,
                "rejection_reason": rejection_reason,
            }
        )
    return result


@app.get("/nurse/profile")
def nurse_get_own_profile(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    return _serialize_nurse_self_profile(user, prof)


@app.patch("/nurse/profile")
def nurse_patch_own_profile(
    body: NurseSelfProfilePatch,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    if not prof:
        prof = NurseProfile(nurse_id=user.id, share_phone_with_colleagues=True)
        db.add(prof)
    old_phone = prof.work_phone
    if "full_name" in body.model_fields_set and body.full_name is not None:
        cleaned_name = body.full_name.strip()
        if not cleaned_name:
            raise HTTPException(status_code=400, detail="Full name cannot be empty")
        user.full_name = cleaned_name
    if "work_phone" in body.model_fields_set:
        prof.work_phone = _normalize_india_mobile(body.work_phone, required=True)
    if "home_address" in body.model_fields_set and body.home_address is not None:
        prof.home_address = body.home_address.strip()
    if "photo_data_url" in body.model_fields_set:
        prof.photo_data_url = body.photo_data_url
    if "languages" in body.model_fields_set and body.languages is not None:
        prof.languages = [str(x).strip() for x in body.languages if str(x).strip()]
    if "service_zones" in body.model_fields_set and body.service_zones is not None:
        prof.service_zones = [str(x).strip() for x in body.service_zones if str(x).strip()]
    if "education" in body.model_fields_set and body.education is not None:
        existing_edu = _safe_json_list(getattr(prof, "education_json", "[]"))
        prof.education_json = json.dumps(_sanitize_nurse_items(body.education, existing_edu))
    if "certificates" in body.model_fields_set and body.certificates is not None:
        existing_certs = _safe_json_list(getattr(prof, "certificates_json", "[]"))
        prof.certificates_json = json.dumps(_sanitize_nurse_items(body.certificates, existing_certs))
    if "weekly_availability" in body.model_fields_set and body.weekly_availability is not None:
        merged = dict(DEFAULT_WEEKLY_AVAILABILITY)
        for day_key in DEFAULT_WEEKLY_AVAILABILITY:
            val = body.weekly_availability.get(day_key)
            if isinstance(val, dict):
                merged[day_key] = {
                    "enabled": bool(val.get("enabled", False)),
                    "start": str(val.get("start") or "8:00 AM").strip(),
                    "end": str(val.get("end") or "5:00 PM").strip(),
                }
        prof.weekly_availability_json = json.dumps(merged)
    # Phone is always shared with colleagues in the same organization
    prof.share_phone_with_colleagues = True
    phone_changed = old_phone != prof.work_phone
    if phone_changed:
        notify_admins(
            db,
            f"Nurse {user.full_name} updated their work phone ({_mask_phone(old_phone)} -> {_mask_phone(prof.work_phone)}).",
        )
    db.commit()
    db.refresh(prof)
    db.refresh(user)
    if phone_changed:
        log_audit(
            db,
            action="nurse_phone_changed",
            user_id=user.id,
            resource=f"nurse:{user.id}",
            details=f"old={_mask_phone(old_phone)}, new={_mask_phone(prof.work_phone)}",
            ip_address=request.client.host if request.client else "",
        )
    return _serialize_nurse_self_profile(user, prof)


@app.get("/nurse/colleagues/{nurse_id}/profile")
def nurse_get_colleague_profile(
    nurse_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Nurse not found")
    caller_prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    target_prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    caller_org = caller_prof.organization_id if caller_prof else "default"
    target_org = target_prof.organization_id if target_prof else "default"
    if caller_org != target_org:
        raise HTTPException(status_code=403, detail="Not authorized to view this nurse")
    certs = _safe_json_list(getattr(target_prof, "certificates_json", "[]")) if target_prof else []
    verified_certs = [c for c in certs if c.get("status") == "Verified"]
    return {
        "nurse_id": target.id,
        "full_name": target.full_name,
        "photo_data_url": getattr(target_prof, "photo_data_url", None) if target_prof else None,
        "languages": target_prof.languages if target_prof else [],
        "service_zones": target_prof.service_zones if target_prof else [],
        "city": target_prof.city if target_prof else "Mumbai",
        "work_phone": target_prof.work_phone if target_prof else None,
        "weekly_availability": _safe_weekly_avail(getattr(target_prof, "weekly_availability_json", "{}")) if target_prof else dict(DEFAULT_WEEKLY_AVAILABILITY),
        "verified_certificates": verified_certs,
    }


@app.get("/admin/nurses/{nurse_id}/profile")
def admin_get_nurse_profile(
    nurse_id: int,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Nurse not found")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    out = _serialize_nurse_self_profile(target, prof)
    out["phone"] = target.phone or ""
    out["is_active"] = bool(target.is_active)
    out["home_lat"] = getattr(prof, "home_lat", None) if prof else None
    out["home_lng"] = getattr(prof, "home_lng", None) if prof else None
    return out


@app.get("/admin/nurses/{nurse_id}/schedule-profile")
def admin_get_nurse_schedule_profile(
    nurse_id: int,
    date: str = Query(""),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Staff member not found")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    out = _serialize_nurse_self_profile(target, prof)
    out["phone"] = target.phone or ""
    out["email"] = target.email or ""
    out["is_active"] = bool(target.is_active)
    out["home_lat"] = getattr(prof, "home_lat", None) if prof else None
    out["home_lng"] = getattr(prof, "home_lng", None) if prof else None

    today_ist = datetime.now(CLINIC_TZ).date()
    target_date = (date or "").strip() or today_ist.isoformat()
    cutoff_end = (today_ist + timedelta(days=14)).isoformat()

    active_visit = (
        db.query(Visit)
        .filter(
            Visit.nurse_id == nurse_id,
            Visit.status.in_(("ON_THE_WAY", "ARRIVED", "IN_PROGRESS")),
        )
        .order_by(Visit.id.desc())
        .first()
    )
    current_visit = None
    if active_visit:
        pat = db.query(Patient).filter(Patient.id == active_visit.patient_id).first()
        pat_name, pat_addr = get_patient_meta(pat) if pat else ("Patient", "")
        current_visit = {
            "id": active_visit.id,
            "scheduled_date": active_visit.visit_date,
            "scheduled_time": active_visit.visit_time,
            "status": active_visit.status,
            "patient_name": pat_name,
            "area": (pat.city if pat and pat.city else "") or pat_addr,
        }

    visits = (
        db.query(Visit)
        .filter(
            Visit.nurse_id == nurse_id,
            Visit.status != "CANCELLED",
            or_(
                Visit.visit_date == target_date,
                and_(Visit.visit_date >= today_ist.isoformat(), Visit.visit_date <= cutoff_end),
            ),
        )
        .order_by(Visit.visit_date.asc(), Visit.visit_time.asc())
        .all()
    )
    care_jobs = (
        db.query(CareRequest)
        .filter(
            CareRequest.assigned_nurse_id == nurse_id,
            CareRequest.status.in_(("assigned", "accepted", "confirmed", "in_progress")),
            or_(
                CareRequest.start_date == target_date,
                and_(CareRequest.start_date >= today_ist.isoformat(), CareRequest.start_date <= cutoff_end),
            ),
        )
        .order_by(CareRequest.start_date.asc(), CareRequest.start_time.asc())
        .all()
    )

    schedule = []
    for v in visits:
        pat = db.query(Patient).filter(Patient.id == v.patient_id).first()
        pat_name, pat_addr = get_patient_meta(pat) if pat else ("Patient", "")
        schedule.append(
            {
                "kind": "visit",
                "id": v.id,
                "date": v.visit_date,
                "time": v.visit_time,
                "status": v.status,
                "patient_name": pat_name,
                "area": (pat.city if pat and pat.city else "") or pat_addr,
                "is_target_date": v.visit_date == target_date,
            }
        )
    for cr in care_jobs:
        pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
        pat_name, pat_addr = get_patient_meta(pat) if pat else ("Patient", "")
        schedule.append(
            {
                "kind": "care_request",
                "id": cr.id,
                "date": cr.start_date,
                "time": cr.start_time,
                "status": cr.status,
                "patient_name": pat_name,
                "area": cr.service_area or (pat.city if pat and pat.city else "") or pat_addr,
                "is_target_date": cr.start_date == target_date,
            }
        )
    schedule.sort(key=lambda s: (s["date"] or "", s["time"] or ""))

    unavail_rows = (
        db.query(NurseUnavailability)
        .filter(
            NurseUnavailability.nurse_id == nurse_id,
            NurseUnavailability.end_at >= datetime.now(timezone.utc),
        )
        .order_by(NurseUnavailability.start_at.asc())
        .all()
    )
    unavailability = [
        {
            "id": u.id,
            "start_at": u.start_at.isoformat() if u.start_at else None,
            "end_at": u.end_at.isoformat() if u.end_at else None,
            "reason": u.reason or "Unavailable",
        }
        for u in unavail_rows
    ]

    out["target_date"] = target_date
    out["current_visit"] = current_visit
    out["schedule"] = schedule
    out["unavailability"] = unavailability
    out["completed_stats"] = _compute_nurse_completed_summary(db, nurse_id, include_items=False)
    return out


def _compute_nurse_completed_summary(db: Session, nurse_id: int, *, include_items: bool = True) -> dict:
    """Return nurse's completed visit counts split by Home Nursing and Extra Care (no private report contents)."""
    completed_visits = (
        db.query(Visit)
        .filter(Visit.nurse_id == nurse_id, Visit.status == "COMPLETED")
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .all()
    )
    completed_crs = (
        db.query(CareRequest)
        .filter(CareRequest.assigned_nurse_id == nurse_id, CareRequest.status == "completed")
        .order_by(CareRequest.completed_at.desc(), CareRequest.id.desc())
        .all()
    )
    home_count = sum(1 for v in completed_visits if not getattr(v, "care_request_id", None))
    ec_ids_from_cr = {cr.id for cr in completed_crs}
    extra_from_visits = sum(
        1 for v in completed_visits
        if getattr(v, "care_request_id", None) and v.care_request_id not in ec_ids_from_cr
    )
    extra_count = len(completed_crs) + extra_from_visits

    items: list[dict] = []
    if include_items:
        pat_name_cache: dict[int, tuple[str, str]] = {}
        def _pat_info(pid: int) -> tuple[str, str]:
            if pid not in pat_name_cache:
                p = db.query(Patient).filter(Patient.id == pid).first()
                pu = db.query(User).filter(User.id == p.patient_user_id).first() if (p and p.patient_user_id) else None
                m_name, m_addr = get_patient_meta(p) if p else ("", "")
                pname = (pu.full_name if (pu and pu.full_name) else "") or m_name or f"Patient #{pid}"
                ploc = db.query(PatientLocation).filter(PatientLocation.patient_id == pid).first()
                parea = (ploc.label if (ploc and ploc.label) else "") or (p.service_zone if p else "") or (p.city if p else "") or m_addr or "Mumbai"
                pat_name_cache[pid] = (pname, parea)
            return pat_name_cache[pid]

        for v in completed_visits:
            if getattr(v, "care_request_id", None) in ec_ids_from_cr:
                continue
            pname, parea = _pat_info(v.patient_id)
            items.append(
                {
                    "kind": "extra_care" if getattr(v, "care_request_id", None) else "home_nursing",
                    "id": v.id,
                    "patient_name": pname,
                    "date": v.visit_date,
                    "area": v.service_city or parea,
                    "care_type": "Extra Care" if getattr(v, "care_request_id", None) else "Home Nursing",
                }
            )
        for cr in completed_crs:
            pname, parea = _pat_info(cr.patient_id)
            items.append(
                {
                    "kind": "extra_care",
                    "id": cr.id,
                    "patient_name": pname,
                    "date": cr.start_date,
                    "area": cr.service_area or parea,
                    "care_type": (cr.care_type or "Extra Care").replace("_", " ").title(),
                }
            )
        items.sort(key=lambda x: (x["date"] or "", x["id"]), reverse=True)

    return {
        "home_nursing_count": home_count,
        "extra_care_count": extra_count,
        "total_count": home_count + extra_count,
        "items": items[:100],
    }


@app.get("/nurse/completed-summary")
def nurse_get_completed_summary(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Return nurse's lifetime completed visit counts (Home Nursing + Extra Care) and basic visit log."""
    return _compute_nurse_completed_summary(db, user.id, include_items=True)


class AdminCertVerifyBody(BaseModel):
    kind: str = "certificate"
    status: str
    rejection_reason: str | None = None


@app.patch("/admin/nurses/{nurse_id}/certificates/{item_id}")
def admin_verify_nurse_certificate(
    nurse_id: int,
    item_id: str,
    body: AdminCertVerifyBody,
    request: Request,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.status not in ("Waiting for admin", "Verified", "Rejected"):
        raise HTTPException(status_code=400, detail="Invalid status")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    if not prof:
        raise HTTPException(status_code=404, detail="Nurse profile not found")
    field = "education_json" if body.kind == "education" else "certificates_json"
    items = _safe_json_list(getattr(prof, field, "[]"))
    updated_item = None
    for item in items:
        if str(item.get("id")) == item_id:
            item["status"] = body.status
            item["rejection_reason"] = (body.rejection_reason or "").strip() if body.status == "Rejected" else None
            updated_item = item
            break
    if not updated_item:
        raise HTTPException(status_code=404, detail="Item not found")
    setattr(prof, field, json.dumps(items))
    _notify(
        db,
        nurse_id,
        f"{'Education' if body.kind == 'education' else 'Certificate'} {body.status}: {updated_item.get('title')}.",
    )
    db.commit()
    log_audit(
        db,
        action="admin_verify_nurse_credential",
        user_id=user.id,
        resource=f"nurse:{nurse_id}:{item_id}",
        details=f"kind={body.kind}, status={body.status}",
        ip_address=request.client.host if request.client else "",
    )
    return updated_item


@app.get("/nurse/unavailability")
def nurse_list_unavailability(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(NurseUnavailability)
        .filter(NurseUnavailability.nurse_id == user.id)
        .order_by(NurseUnavailability.created_at.desc())
        .all()
    )
    return {
        "items": [
            {
                "id": r.id,
                "type": r.type,
                "start_at": r.start_at.isoformat() if r.start_at else None,
                "end_at": r.end_at.isoformat() if r.end_at else None,
                "reason": r.reason,
                "status": r.status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


class NurseProblemReportBody(BaseModel):
    note: str
    screenshot_data_url: str | None = None
    build_label: str | None = None
    device_info: str | None = None


@app.post("/nurse/report-problem")
def nurse_report_problem(
    body: NurseProblemReportBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    note = (body.note or "").strip()
    if not note and not body.screenshot_data_url:
        raise HTTPException(status_code=400, detail="Please add a note or screenshot.")
    meta = f"{body.build_label or ''} · {body.device_info or ''}".strip(" ·")
    notify_admins(
        db,
        f"Problem reported by {user.full_name}: {note[:180]}" + (f" ({meta})" if meta else ""),
    )
    db.commit()
    log_audit(
        db,
        action="nurse_problem_reported",
        user_id=user.id,
        resource=f"nurse:{user.id}",
        details=f"note={note[:200]}, meta={meta}, has_screenshot={bool(body.screenshot_data_url)}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True}


@app.post("/admin/users/{user_id}/revoke-sessions")
def admin_revoke_user_sessions(
    user_id: int,
    request: Request,
    user: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    log_audit(
        db,
        action="admin_revoke_sessions",
        user_id=user.id,
        resource=f"user:{user_id}",
        details=f"revoked_by={user.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "user_id": user_id, "revoked_at": datetime.now(timezone.utc).isoformat()}


# ── Phase A: Platform Fees, Staff ID Verification & Payout Details ───────────

class PlatformFeeCreateBody(BaseModel):
    staff_type: Literal["nursing", "non_nursing"]
    fee_percent: int = Field(ge=0, le=100)
    effective_from: str | None = None
    note: str = ""


def _serialize_fee_row(r: PlatformFeeConfig) -> dict:
    return {
        "id": r.id,
        "staff_type": r.staff_type,
        "fee_percent": r.fee_percent,
        "effective_from": r.effective_from.isoformat() if r.effective_from else None,
        "note": r.note,
        "created_by": r.created_by,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


def _get_active_platform_fee(db: Session, staff_type: str, at_dt: datetime | None = None) -> PlatformFeeConfig | None:
    ref = at_dt or datetime.now(timezone.utc)
    return (
        db.query(PlatformFeeConfig)
        .filter(
            PlatformFeeConfig.staff_type == staff_type,
            PlatformFeeConfig.effective_from <= ref,
        )
        .order_by(PlatformFeeConfig.effective_from.desc(), PlatformFeeConfig.id.desc())
        .first()
    )


@app.get("/admin/platform-fees")
def admin_list_platform_fees(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    history = (
        db.query(PlatformFeeConfig)
        .order_by(PlatformFeeConfig.effective_from.desc(), PlatformFeeConfig.id.desc())
        .all()
    )
    current_non_nursing = _get_active_platform_fee(db, "non_nursing")
    current_nursing = _get_active_platform_fee(db, "nursing")
    return {
        "current": {
            "non_nursing": _serialize_fee_row(current_non_nursing) if current_non_nursing else None,
            "nursing": _serialize_fee_row(current_nursing) if current_nursing else None,
        },
        "nursing_fee_unset": current_nursing is None,
        "history": [_serialize_fee_row(r) for r in history],
    }


@app.post("/admin/platform-fees", status_code=status.HTTP_201_CREATED)
def admin_create_platform_fee(
    body: PlatformFeeCreateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.fee_percent < 0 or body.fee_percent > 100:
        raise HTTPException(status_code=400, detail="Fee percent must be between 0 and 100")
    prev_row = (
        db.query(PlatformFeeConfig)
        .filter(PlatformFeeConfig.staff_type == body.staff_type)
        .order_by(PlatformFeeConfig.id.desc())
        .first()
    )
    old_pct = prev_row.fee_percent if prev_row else None
    eff = datetime.now(timezone.utc)
    if body.effective_from:
        try:
            eff = datetime.fromisoformat(body.effective_from.replace("Z", "+00:00"))
            if eff.tzinfo is None:
                eff = eff.replace(tzinfo=timezone.utc)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid effective_from ISO timestamp")
    row = PlatformFeeConfig(
        staff_type=body.staff_type,
        fee_percent=body.fee_percent,
        effective_from=eff,
        note=(body.note or "").strip(),
        created_by=admin.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="platform_fee_updated",
        user_id=admin.id,
        resource=f"platform_fee:{row.staff_type}",
        details=f"old_fee_percent={old_pct} -> new_fee_percent={row.fee_percent}, effective_from={row.effective_from.isoformat()}",
        ip_address=_get_real_client_ip(request),
    )
    return _serialize_fee_row(row)


class IdDocumentTypeBody(BaseModel):
    code: str
    label: str
    requires_last4: bool = True
    is_optional: bool = False
    is_active: bool = True


class IdDocumentTypePatch(BaseModel):
    label: str | None = None
    requires_last4: bool | None = None
    is_optional: bool | None = None
    is_active: bool | None = None


def _serialize_doc_type(d: IdDocumentType) -> dict:
    return {
        "id": d.id,
        "code": d.code,
        "label": d.label,
        "requires_last4": d.requires_last4,
        "is_optional": d.is_optional,
        "is_active": d.is_active,
    }


@app.get("/admin/id-document-types")
def admin_list_id_doc_types(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = db.query(IdDocumentType).order_by(IdDocumentType.id.asc()).all()
    return {"items": [_serialize_doc_type(r) for r in rows]}


@app.post("/admin/id-document-types", status_code=status.HTTP_201_CREATED)
def admin_create_id_doc_type(
    body: IdDocumentTypeBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    code = re.sub(r"[^a-z0-9_]+", "_", body.code.strip().lower()).strip("_")
    label = body.label.strip()
    if not code or not label:
        raise HTTPException(status_code=400, detail="code and label are required")
    if db.query(IdDocumentType).filter(IdDocumentType.code == code).first():
        raise HTTPException(status_code=409, detail="Document type code already exists")
    row = IdDocumentType(
        code=code,
        label=label,
        requires_last4=body.requires_last4,
        is_optional=body.is_optional,
        is_active=body.is_active,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="id_doc_type_created",
        user_id=admin.id,
        resource=f"id_doc_type:{row.code}",
        details=f"label={row.label}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_doc_type(row)


@app.patch("/admin/id-document-types/{doc_type_id}")
def admin_patch_id_doc_type(
    doc_type_id: int,
    body: IdDocumentTypePatch,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(IdDocumentType).filter(IdDocumentType.id == doc_type_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Document type not found")
    if body.label is not None and body.label.strip():
        row.label = body.label.strip()
    if body.requires_last4 is not None:
        row.requires_last4 = body.requires_last4
    if body.is_optional is not None:
        row.is_optional = body.is_optional
    if body.is_active is not None:
        row.is_active = body.is_active
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="id_doc_type_updated",
        user_id=admin.id,
        resource=f"id_doc_type:{row.code}",
        details=f"is_active={row.is_active}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_doc_type(row)


@app.get("/staff/id-document-types")
def staff_list_id_doc_types(
    _user: User = Depends(require_roles("nurse", "admin")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(IdDocumentType)
        .filter(IdDocumentType.is_active.is_(True))
        .order_by(IdDocumentType.id.asc())
        .all()
    )
    return {"items": [_serialize_doc_type(r) for r in rows]}


class StaffIdDocumentUploadBody(BaseModel):
    doc_type: str
    last4: str = ""
    image_base64: str


def _save_private_id_doc(
    db: Session,
    nurse_id: int,
    body: StaffIdDocumentUploadBody,
    uploaded_by_role: str,
) -> dict:
    doc_type_row = (
        db.query(IdDocumentType)
        .filter(IdDocumentType.code == body.doc_type.strip().lower(), IdDocumentType.is_active.is_(True))
        .first()
    )
    if not doc_type_row:
        raise HTTPException(status_code=400, detail="Unsupported or inactive ID document type")

    raw_last4 = (body.last4 or "").strip()
    digits = re.sub(r"\D+", "", raw_last4)
    if len(digits) > 4:
        raise HTTPException(
            status_code=400,
            detail="Store only the last 4 digits of the ID number, never the full number.",
        )
    if doc_type_row.requires_last4 and len(digits) != 4:
        raise HTTPException(status_code=400, detail="Please enter the last 4 digits of the ID.")

    b64 = (body.image_base64 or "").strip()
    ext = "jpg"
    if b64.startswith("data:"):
        header, _, b64_part = b64.partition(",")
        if "png" in header.lower():
            ext = "png"
        elif "pdf" in header.lower():
            ext = "pdf"
        b64 = b64_part
    try:
        file_bytes = base64.b64decode(b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 document image")
    if not file_bytes or len(file_bytes) > 6 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Document file must be non-empty and <= 6 MB")

    PRIVATE_ID_DOCS_DIR.mkdir(parents=True, exist_ok=True)
    file_key = f"n{nurse_id}_{doc_type_row.code}_{int(datetime.now(timezone.utc).timestamp())}_{secrets.token_hex(6)}.{ext}"
    (PRIVATE_ID_DOCS_DIR / file_key).write_bytes(file_bytes)

    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    if not prof:
        prof = NurseProfile(nurse_id=nurse_id)
        db.add(prof)
    docs = _safe_json_list(getattr(prof, "id_documents_json", "[]"))
    entry = {
        "id": f"doc-{secrets.token_hex(6)}",
        "doc_type": doc_type_row.code,
        "doc_label": doc_type_row.label,
        "last4": digits,
        "file_key": file_key,
        "uploaded_at": datetime.now(timezone.utc).isoformat(),
        "uploaded_by_role": uploaded_by_role,
    }
    docs.append(entry)
    prof.id_documents_json = json.dumps(docs)
    if (getattr(prof, "id_verification_status", None) or "UNVERIFIED") in ("UNVERIFIED", "REJECTED"):
        prof.id_verification_status = "PENDING"
    db.commit()
    db.refresh(prof)
    return {
        **{k: v for k, v in entry.items() if k != "file_key"},
        "view_url": f"/files/signed-id-doc?token={_sign_id_doc_token(nurse_id, file_key)}",
    }


@app.post("/nurse/id-documents", status_code=status.HTTP_201_CREATED)
def nurse_upload_id_document(
    body: StaffIdDocumentUploadBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    saved = _save_private_id_doc(db, user.id, body, "staff")
    log_audit(
        db,
        action="staff_id_document_uploaded",
        user_id=user.id,
        resource=f"nurse:{user.id}",
        details=f"doc_type={saved['doc_type']}, last4={saved['last4']}",
        ip_address=request.client.host if request.client else "",
    )
    return saved


@app.post("/admin/nurses/{nurse_id}/id-documents", status_code=status.HTTP_201_CREATED)
def admin_upload_nurse_id_document(
    nurse_id: int,
    body: StaffIdDocumentUploadBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Staff member not found")
    saved = _save_private_id_doc(db, nurse_id, body, "admin")
    log_audit(
        db,
        action="admin_id_document_uploaded",
        user_id=admin.id,
        resource=f"nurse:{nurse_id}",
        details=f"doc_type={saved['doc_type']}, last4={saved['last4']}",
        ip_address=request.client.host if request.client else "",
    )
    return saved


@app.get("/files/signed-id-doc")
def get_signed_id_document(
    token: str = Query(...),
):
    parsed = _verify_id_doc_token(token)
    if not parsed:
        raise HTTPException(status_code=403, detail="Invalid or expired document link")
    _nurse_id, file_key = parsed
    fpath = PRIVATE_ID_DOCS_DIR / file_key
    if not fpath.is_file():
        raise HTTPException(status_code=404, detail="Document not found")
    ext = fpath.suffix.lower()
    media = "image/png" if ext == ".png" else "application/pdf" if ext == ".pdf" else "image/jpeg"
    return Response(
        content=fpath.read_bytes(),
        media_type=media,
        headers={"Cache-Control": "no-store"},
    )


class AdminIdVerificationBody(BaseModel):
    status: Literal["UNVERIFIED", "PENDING", "VERIFIED", "REJECTED"]
    rejection_reason: str = ""


@app.patch("/admin/nurses/{nurse_id}/id-verification")
def admin_verify_staff_id(
    nurse_id: int,
    body: AdminIdVerificationBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Staff member not found")
    if body.status == "REJECTED" and not body.rejection_reason.strip():
        raise HTTPException(status_code=400, detail="rejection_reason is required when rejecting")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    if not prof:
        prof = NurseProfile(nurse_id=nurse_id)
        db.add(prof)
    prof.id_verification_status = body.status
    prof.id_verified_by = admin.id if body.status == "VERIFIED" else None
    prof.id_verified_at = datetime.now(timezone.utc) if body.status == "VERIFIED" else None
    prof.id_rejection_reason = body.rejection_reason.strip() if body.status == "REJECTED" else ""
    _notify(
        db,
        nurse_id,
        (
            "Your ID verification has been approved."
            if body.status == "VERIFIED"
            else f"ID verification status updated to {body.status}."
        ),
    )
    db.commit()
    db.refresh(prof)
    if body.status == "VERIFIED":
        refresh_open_requests_for_staff(db, nurse_id)
    log_audit(
        db,
        action="staff_id_verification_updated",
        user_id=admin.id,
        resource=f"nurse:{nurse_id}",
        details=f"status={body.status}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "nurse_id": nurse_id,
        "id_verification_status": prof.id_verification_status,
        "id_verified_at": prof.id_verified_at.isoformat() if prof.id_verified_at else None,
        "id_rejection_reason": prof.id_rejection_reason,
    }


class StaffPayoutDetailsBody(BaseModel):
    upi_id: str | None = None
    bank_account_number: str | None = None
    ifsc: str | None = None
    account_name: str | None = None


@app.get("/nurse/payout-details")
def nurse_get_payout_details(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    return {
        "has_payout_details": _has_payout_details(prof),
        "upi_masked": getattr(prof, "payout_upi_masked", "") if prof else "",
        "bank_last4": getattr(prof, "payout_bank_last4", "") if prof else "",
        "ifsc": getattr(prof, "payout_ifsc", "") if prof else "",
        "account_name": getattr(prof, "payout_account_name", "") if prof else "",
    }


@app.patch("/nurse/payout-details")
def nurse_update_payout_details(
    body: StaffPayoutDetailsBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    upi = (body.upi_id or "").strip()
    acct = re.sub(r"\s+", "", (body.bank_account_number or "").strip())
    ifsc = (body.ifsc or "").strip().upper()
    acct_name = (body.account_name or "").strip()

    has_upi = bool(upi)
    has_bank = bool(acct or ifsc or acct_name)
    if not has_upi and not has_bank:
        raise HTTPException(status_code=400, detail="Provide either a UPI ID or bank account details.")
    if has_upi and ("@" not in upi or len(upi) < 5):
        raise HTTPException(status_code=400, detail="Enter a valid UPI ID (e.g. name@bank).")
    if has_bank:
        if len(acct) < 6 or not acct.isdigit():
            raise HTTPException(status_code=400, detail="Enter a valid numeric bank account number.")
        if len(ifsc) != 11:
            raise HTTPException(status_code=400, detail="Enter a valid 11-character IFSC code.")
        if not acct_name:
            raise HTTPException(status_code=400, detail="Account holder name is required.")

    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    if not prof:
        prof = NurseProfile(nurse_id=user.id)
        db.add(prof)
    if has_upi:
        prof.payout_upi_id_enc = _encrypt_secret(upi)
        prof.payout_upi_masked = _mask_upi(upi)
    if has_bank:
        prof.payout_bank_account_enc = _encrypt_secret(acct)
        prof.payout_bank_last4 = acct[-4:]
        prof.payout_ifsc = ifsc
        prof.payout_account_name = acct_name
    db.commit()
    db.refresh(prof)
    log_audit(
        db,
        action="staff_payout_details_updated",
        user_id=user.id,
        resource=f"nurse:{user.id}",
        details=f"has_upi={bool(prof.payout_upi_masked)}, bank_last4={prof.payout_bank_last4}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "has_payout_details": _has_payout_details(prof),
        "upi_masked": prof.payout_upi_masked,
        "bank_last4": prof.payout_bank_last4,
        "ifsc": prof.payout_ifsc,
        "account_name": prof.payout_account_name,
    }


@app.get("/admin/nurses/{nurse_id}/payout-details")
def admin_view_nurse_payout_details(
    nurse_id: int,
    request: Request,
    reveal: bool = Query(default=False),
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    target = db.query(User).options(joinedload(User.role)).filter(User.id == nurse_id).first()
    if not target or not target.role or target.role.name != "nurse":
        raise HTTPException(status_code=404, detail="Staff member not found")
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    log_audit(
        db,
        action="admin_viewed_staff_payout",
        user_id=admin.id,
        resource=f"nurse:{nurse_id}",
        details=f"reveal={reveal}",
        ip_address=request.client.host if request.client else "",
    )
    out = {
        "nurse_id": nurse_id,
        "has_payout_details": _has_payout_details(prof),
        "upi_masked": getattr(prof, "payout_upi_masked", "") if prof else "",
        "bank_last4": getattr(prof, "payout_bank_last4", "") if prof else "",
        "ifsc": getattr(prof, "payout_ifsc", "") if prof else "",
        "account_name": getattr(prof, "payout_account_name", "") if prof else "",
    }
    if reveal and prof:
        out["upi_id"] = _decrypt_secret(getattr(prof, "payout_upi_id_enc", ""))
        out["bank_account_number"] = _decrypt_secret(getattr(prof, "payout_bank_account_enc", ""))
    return out


# ── Phase B: Extra Care Rate Card, Quote, Refund Policy & UPI Payments ───────

class RateCardCreateBody(BaseModel):
    staff_type: Literal["nursing", "non_nursing"]
    day_hourly_rate_paise: int = Field(gt=0)
    night_hourly_rate_paise: int = Field(gt=0)
    night_start_hour: int = Field(ge=0, le=23, default=22)
    night_end_hour: int = Field(ge=0, le=23, default=6)
    minimum_hours: int = Field(ge=1, le=24, default=2)
    full_day_rate_paise: int | None = Field(default=None, gt=0)
    flat_24h_rate_paise: int | None = Field(default=None, gt=0)
    night_shift_rate_paise: int | None = Field(default=None, gt=0)
    currency: str = "INR"
    effective_from: str | None = None
    note: str = ""


def _serialize_rate_card(r: ExtraCareRateCard) -> dict:
    return {
        "id": r.id,
        "staff_type": r.staff_type,
        "day_hourly_rate_paise": r.day_hourly_rate_paise,
        "night_hourly_rate_paise": r.night_hourly_rate_paise,
        "night_start_hour": r.night_start_hour,
        "night_end_hour": r.night_end_hour,
        "minimum_hours": r.minimum_hours,
        "full_day_rate_paise": getattr(r, "full_day_rate_paise", None),
        "flat_24h_rate_paise": r.flat_24h_rate_paise,
        "night_shift_rate_paise": getattr(r, "night_shift_rate_paise", None),
        "currency": r.currency,
        "is_active": r.is_active,
        "effective_from": r.effective_from.isoformat() if r.effective_from else None,
        "note": r.note,
        "created_at": r.created_at.isoformat() if r.created_at else None,
    }


def _get_active_rate_card(db: Session, staff_type: str) -> ExtraCareRateCard | None:
    now = datetime.now(timezone.utc)
    return (
        db.query(ExtraCareRateCard)
        .filter(
            ExtraCareRateCard.staff_type == staff_type,
            ExtraCareRateCard.is_active.is_(True),
            ExtraCareRateCard.effective_from <= now,
        )
        .order_by(ExtraCareRateCard.effective_from.desc(), ExtraCareRateCard.id.desc())
        .first()
    )


@app.get("/extra-care/rate-cards")
def get_public_extra_care_rate_cards(
    _user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    """Return active Nursing and Non-Nursing rate cards (Hourly, Full Day, 24h, Night) for Patient/Family app."""
    n_cur = _get_active_rate_card(db, "nursing")
    nn_cur = _get_active_rate_card(db, "non_nursing")
    return {
        "nursing": _serialize_rate_card(n_cur) if n_cur else None,
        "non_nursing": _serialize_rate_card(nn_cur) if nn_cur else None,
    }


@app.get("/admin/extra-care/rate-cards")
def admin_list_rate_cards(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    history = (
        db.query(ExtraCareRateCard)
        .order_by(ExtraCareRateCard.effective_from.desc(), ExtraCareRateCard.id.desc())
        .all()
    )
    n_cur = _get_active_rate_card(db, "nursing")
    nn_cur = _get_active_rate_card(db, "non_nursing")
    return {
        "current": {
            "nursing": _serialize_rate_card(n_cur) if n_cur else None,
            "non_nursing": _serialize_rate_card(nn_cur) if nn_cur else None,
        },
        "history": [_serialize_rate_card(r) for r in history],
    }


@app.post("/admin/extra-care/rate-cards", status_code=status.HTTP_201_CREATED)
def admin_create_rate_card(
    body: RateCardCreateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    eff = datetime.now(timezone.utc)
    if body.effective_from:
        try:
            eff = datetime.fromisoformat(body.effective_from.replace("Z", "+00:00"))
            if eff.tzinfo is None:
                eff = eff.replace(tzinfo=timezone.utc)
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid effective_from ISO timestamp")
    row = ExtraCareRateCard(
        staff_type=body.staff_type,
        day_hourly_rate_paise=body.day_hourly_rate_paise,
        night_hourly_rate_paise=body.night_hourly_rate_paise,
        night_start_hour=body.night_start_hour,
        night_end_hour=body.night_end_hour,
        minimum_hours=body.minimum_hours,
        full_day_rate_paise=body.full_day_rate_paise,
        flat_24h_rate_paise=body.flat_24h_rate_paise,
        night_shift_rate_paise=body.night_shift_rate_paise,
        currency=body.currency.strip().upper() or "INR",
        is_active=True,
        effective_from=eff,
        note=(body.note or "").strip(),
        created_by=admin.id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="rate_card_created",
        user_id=admin.id,
        resource=f"rate_card:{row.staff_type}",
        details=f"day={row.day_hourly_rate_paise}, night={row.night_hourly_rate_paise}, min_h={row.minimum_hours}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_rate_card(row)


@app.patch("/admin/extra-care/rate-cards/{card_id}")
def admin_update_rate_card(
    card_id: int,
    body: RateCardCreateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(ExtraCareRateCard).filter(ExtraCareRateCard.id == card_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Rate card not found")
    row.staff_type = body.staff_type
    row.day_hourly_rate_paise = body.day_hourly_rate_paise
    row.night_hourly_rate_paise = body.night_hourly_rate_paise
    row.night_start_hour = body.night_start_hour
    row.night_end_hour = body.night_end_hour
    row.minimum_hours = body.minimum_hours
    row.full_day_rate_paise = body.full_day_rate_paise
    row.flat_24h_rate_paise = body.flat_24h_rate_paise
    row.night_shift_rate_paise = body.night_shift_rate_paise
    row.note = (body.note or "").strip()
    db.commit()
    db.refresh(row)
    log_audit(
        db,
        action="rate_card_updated",
        user_id=admin.id,
        resource=f"rate_card:{row.id}",
        details=f"staff_type={row.staff_type}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_rate_card(row)


@app.delete("/admin/extra-care/rate-cards/{card_id}")
def admin_delete_rate_card(
    card_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    row = db.query(ExtraCareRateCard).filter(ExtraCareRateCard.id == card_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Rate card not found")
    st = row.staff_type
    db.delete(row)
    db.commit()
    log_audit(
        db,
        action="rate_card_deleted",
        user_id=admin.id,
        resource=f"rate_card:{card_id}",
        details=f"staff_type={st}",
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "deleted_id": card_id}


@app.get("/extra-care/availability")
def get_extra_care_availability(
    _user: User = Depends(require_roles("patient", "family", "nurse", "admin")),
    db: Session = Depends(get_db),
):
    n_cur = _get_active_rate_card(db, "nursing")
    nn_cur = _get_active_rate_card(db, "non_nursing")
    return {
        "nursing_available": n_cur is not None,
        "non_nursing_available": nn_cur is not None,
        "nursing_minimum_hours": n_cur.minimum_hours if n_cur else None,
        "non_nursing_minimum_hours": nn_cur.minimum_hours if nn_cur else None,
        "nursing_has_24h": bool(n_cur and n_cur.flat_24h_rate_paise),
        "non_nursing_has_24h": bool(nn_cur and nn_cur.flat_24h_rate_paise),
    }


class RefundPolicyTierInput(BaseModel):
    min_hours_before_start: int = Field(ge=0)
    refund_percent: int = Field(ge=0, le=100)
    deduction_paise: int = Field(ge=0, default=0)
    label: str


class RefundPolicyUpdateBody(BaseModel):
    scope: Literal["extra_care", "care_cases", "store"] = "extra_care"
    enabled: bool = True
    tiers: list[RefundPolicyTierInput]


_REFUND_SCOPE_DEFAULTS: dict[str, list[dict]] = {
    "extra_care": [
        {"min_hours_before_start": 24, "refund_percent": 100, "deduction_paise": 0, "label": "At least 24 hours before start: 100% refund"},
        {"min_hours_before_start": 0, "refund_percent": 80, "deduction_paise": 0, "label": "Less than 24 hours before start (same day / tomorrow): 80% refund (20% cancellation fee)"},
    ],
    "care_cases": [
        {"min_hours_before_start": 24, "refund_percent": 100, "deduction_paise": 0, "label": "At least 24 hours before scheduled visit: 100% refund"},
    ],
    "store": [
        {"min_hours_before_start": 24, "refund_percent": 100, "deduction_paise": 0, "label": "Before dispatch or within 24 hours of delivery (unopened): 100% refund"},
    ],
}


def _ensure_scope_tiers_seeded(db: Session, scope: str) -> None:
    existing = (
        db.query(RefundPolicyTier)
        .filter(RefundPolicyTier.scope == scope)
        .first()
    )
    if existing:
        return
    defaults = _REFUND_SCOPE_DEFAULTS.get(scope) or _REFUND_SCOPE_DEFAULTS["extra_care"]
    for d in defaults:
        db.add(
            RefundPolicyTier(
                scope=scope,
                scope_enabled=True,
                min_hours_before_start=d["min_hours_before_start"],
                refund_percent=d["refund_percent"],
                deduction_paise=d["deduction_paise"],
                label=d["label"],
                version=1,
                is_active=True,
            )
        )
    db.commit()


def _serialize_active_refund_policy(db: Session, scope: str = "extra_care") -> dict:
    _ensure_scope_tiers_seeded(db, scope)
    active = (
        db.query(RefundPolicyTier)
        .filter(RefundPolicyTier.scope == scope, RefundPolicyTier.is_active.is_(True))
        .order_by(RefundPolicyTier.min_hours_before_start.desc())
        .all()
    )
    enabled = bool(active[0].scope_enabled) if active else False
    terms_text, version = _build_terms_summary(db, scope=scope)
    scopes_summary = {}
    for sc in ("extra_care", "care_cases", "store"):
        _ensure_scope_tiers_seeded(db, sc)
        rows = db.query(RefundPolicyTier).filter(RefundPolicyTier.scope == sc, RefundPolicyTier.is_active.is_(True)).all()
        scopes_summary[sc] = {
            "enabled": bool(rows[0].scope_enabled) if rows else False,
            "tier_count": len(rows),
            "version": rows[0].version if rows else 1,
        }
    return {
        "scope": scope,
        "enabled": enabled,
        "version": active[0].version if active else version,
        "terms_text": terms_text if enabled else "",
        "tiers": [
            {
                "id": t.id,
                "min_hours_before_start": t.min_hours_before_start,
                "refund_percent": t.refund_percent,
                "deduction_paise": t.deduction_paise,
                "label": t.label,
            }
            for t in active
        ],
        "scopes_summary": scopes_summary,
    }


@app.get("/admin/refund-policy")
def admin_get_refund_policy(
    scope: Literal["extra_care", "care_cases", "store"] = "extra_care",
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return _serialize_active_refund_policy(db, scope=scope)


@app.get("/refund-policy")
def get_public_refund_policy(
    scope: Literal["extra_care", "care_cases", "store"] = "extra_care",
    _user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    """Return active cancellation & refund policy tiers for patient/family pre-payment display."""
    data = _serialize_active_refund_policy(db, scope=scope)
    if not data["enabled"]:
        data["tiers"] = []
        data["terms_text"] = ""
    return data


@app.put("/admin/refund-policy")
def admin_update_refund_policy(
    body: RefundPolicyUpdateBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    if body.enabled and not body.tiers:
        raise HTTPException(status_code=400, detail="At least one refund policy tier is required when policy is active")
    for t in body.tiers:
        if t.refund_percent < 0 or t.refund_percent > 100:
            raise HTTPException(status_code=400, detail="Refund percent must be between 0 and 100")
        if t.deduction_paise < 0 or t.deduction_paise > 100_000_000:
            raise HTTPException(status_code=400, detail="Deduction amount is out of range")
        if t.min_hours_before_start < 0:
            raise HTTPException(status_code=400, detail="Hours before start cannot be negative")
    cur_max = (
        db.query(func.max(RefundPolicyTier.version))
        .filter(RefundPolicyTier.scope == body.scope)
        .scalar()
        or 0
    )
    new_ver = int(cur_max) + 1
    db.query(RefundPolicyTier).filter(
        RefundPolicyTier.scope == body.scope,
        RefundPolicyTier.is_active.is_(True),
    ).update({"is_active": False})
    for t in body.tiers:
        db.add(
            RefundPolicyTier(
                scope=body.scope,
                scope_enabled=bool(body.enabled),
                min_hours_before_start=t.min_hours_before_start,
                refund_percent=t.refund_percent,
                deduction_paise=t.deduction_paise,
                label=t.label.strip(),
                version=new_ver,
                is_active=True,
                created_by=admin.id,
            )
        )
    db.commit()
    log_audit(
        db,
        action="refund_policy_updated",
        user_id=admin.id,
        resource=f"refund_policy:{body.scope}:v{new_ver}",
        details=f"scope={body.scope}, enabled={body.enabled}, old_version=v{int(cur_max)} -> new_version=v{new_ver}, tiers={len(body.tiers)}",
        ip_address=_get_real_client_ip(request),
    )
    return _serialize_active_refund_policy(db, scope=body.scope)


def _is_night_hour(hour_24: int, night_start: int, night_end: int) -> bool:
    if night_start > night_end:
        return hour_24 >= night_start or hour_24 < night_end
    return night_start <= hour_24 < night_end


def _parse_start_dt(start_date_s: str, start_time_s: str) -> datetime:
    try:
        d = date.fromisoformat(start_date_s.strip())
    except ValueError:
        raise HTTPException(status_code=422, detail="start_date must be YYYY-MM-DD")
    s = (start_time_s or "10:00 AM").strip().upper()
    m = re.match(r"^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$", s)
    if not m:
        raise HTTPException(status_code=422, detail="start_time must be HH:MM AM/PM")
    hr = int(m.group(1))
    mn = int(m.group(2))
    ap = m.group(3)
    if ap == "PM" and hr < 12:
        hr += 12
    elif ap == "AM" and hr == 12:
        hr = 0
    if hr < 0 or hr > 23 or mn < 0 or mn > 59:
        raise HTTPException(status_code=422, detail="Invalid start_time")
    local_dt = datetime(d.year, d.month, d.day, hr, mn, tzinfo=CLINIC_TZ)
    return local_dt.astimezone(timezone.utc)


def _build_terms_summary(db: Session, scope: str = "extra_care") -> tuple[str, int]:
    tiers = (
        db.query(RefundPolicyTier)
        .filter(RefundPolicyTier.scope == scope, RefundPolicyTier.is_active.is_(True))
        .order_by(RefundPolicyTier.min_hours_before_start.desc())
        .all()
    )
    version = tiers[0].version if tiers else 1
    lines = ["Cancellation & Refund Policy:"]
    for t in tiers:
        extra = f" (deduction Rs {t.deduction_paise / 100:.0f})" if t.deduction_paise else ""
        lines.append(f"• {t.label}{extra}")
    lines.append("• Bookings require at least 24 hours advance notice.")
    return "\n".join(lines), version


def _compute_extra_care_quote(
    db: Session,
    *,
    staff_type: str,
    care_type: str,
    start_date: str,
    start_time: str,
    duration_value: int,
    duration_unit: str,
    hours_per_day: int | None = None,
) -> dict:
    rate = _get_active_rate_card(db, staff_type)
    if not rate:
        raise HTTPException(status_code=400, detail="Not available right now")

    cfg = get_matching_config(db)
    max_hours = max(1, int(getattr(cfg, "max_hours_per_request", 24) or 24))
    max_days = max(1, int(getattr(cfg, "max_days_per_request", 30) or 30))
    if duration_unit == "hours" and duration_value > max_hours:
        raise HTTPException(status_code=422, detail=f"Maximum {max_hours} hours per request.")
    if duration_unit in ("days", "24h", "night") and duration_value > max_days:
        raise HTTPException(status_code=422, detail=f"Maximum {max_days} days per request.")

    start_utc = _parse_start_dt(start_date, start_time)
    now_utc = datetime.now(timezone.utc)
    if start_utc < now_utc + timedelta(hours=24) - timedelta(minutes=1):
        raise HTTPException(
            status_code=422,
            detail="Start date and time must be at least 24 hours from now.",
        )

    day_hours = 0
    night_hours = 0
    total_paise = 0

    if duration_unit == "24h":
        days = max(1, duration_value)
        if rate.flat_24h_rate_paise:
            total_paise = days * rate.flat_24h_rate_paise
            day_hours = days * 12
            night_hours = days * 12
        else:
            start_local = start_utc.astimezone(CLINIC_TZ)
            for h_idx in range(24):
                cur_hr = (start_local.hour + h_idx) % 24
                if _is_night_hour(cur_hr, rate.night_start_hour, rate.night_end_hour):
                    night_hours += 1
                    total_paise += rate.night_hourly_rate_paise
                else:
                    day_hours += 1
                    total_paise += rate.day_hourly_rate_paise
            day_hours *= days
            night_hours *= days
            total_paise *= days
    elif duration_unit == "night" or care_type == "NIGHT_SHIFT":
        nights = max(1, duration_value)
        n_shift_paise = getattr(rate, "night_shift_rate_paise", None)
        if n_shift_paise:
            total_paise = nights * n_shift_paise
            night_hours = nights * 8
        else:
            night_hours = nights * 8
            total_paise = night_hours * rate.night_hourly_rate_paise
    elif duration_unit == "days":
        days = max(1, duration_value)
        f_day_paise = getattr(rate, "full_day_rate_paise", None)
        if f_day_paise and (hours_per_day is None or hours_per_day in (8, 12)):
            total_paise = days * f_day_paise
            day_hours = days * (hours_per_day or 12)
        else:
            per_day_hrs = max(rate.minimum_hours, hours_per_day or 8)
            start_local = start_utc.astimezone(CLINIC_TZ)
            d_hrs = 0
            n_hrs = 0
            d_paise = 0
            for h_idx in range(per_day_hrs):
                cur_hr = (start_local.hour + h_idx) % 24
                if _is_night_hour(cur_hr, rate.night_start_hour, rate.night_end_hour):
                    n_hrs += 1
                    d_paise += rate.night_hourly_rate_paise
                else:
                    d_hrs += 1
                    d_paise += rate.day_hourly_rate_paise
            day_hours = d_hrs * days
            night_hours = n_hrs * days
            total_paise = d_paise * days
    else:
        hrs = max(rate.minimum_hours, duration_value)
        start_local = start_utc.astimezone(CLINIC_TZ)
        for h_idx in range(hrs):
            cur_hr = (start_local.hour + h_idx) % 24
            if _is_night_hour(cur_hr, rate.night_start_hour, rate.night_end_hour):
                night_hours += 1
                total_paise += rate.night_hourly_rate_paise
            else:
                day_hours += 1
                total_paise += rate.day_hourly_rate_paise

    terms_text, terms_version = _build_terms_summary(db)
    return {
        "staff_type": staff_type,
        "care_type": care_type,
        "day_hours": day_hours,
        "night_hours": night_hours,
        "total_hours": day_hours + night_hours,
        "total_paise": total_paise,
        "currency": rate.currency,
        "minimum_hours_applied": rate.minimum_hours,
        "rate_snapshot": _serialize_rate_card(rate),
        "terms_text": terms_text,
        "terms_version": terms_version,
    }


class ExtraCareQuoteBody(BaseModel):
    staff_type: Literal["nursing", "non_nursing"]
    care_type: Literal["CHECKUP_VISIT", "FEW_HOURS", "FULL_DAY", "NIGHT_SHIFT", "BED_CARE", "OTHER"] = "FEW_HOURS"
    start_date: str
    start_time: str = "10:00 AM"
    duration_value: int = Field(ge=1, default=2)
    duration_unit: Literal["hours", "days", "24h", "night"] = "hours"
    hours_per_day: int | None = None


@app.post("/extra-care/quote")
def compute_extra_care_quote(
    body: ExtraCareQuoteBody,
    user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    if user.role.name == "family":
        fc = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not fc or not fc.can_view_charges:
            raise HTTPException(status_code=403, detail="Family charges permission required")
    return _compute_extra_care_quote(
        db,
        staff_type=body.staff_type,
        care_type=body.care_type,
        start_date=body.start_date,
        start_time=body.start_time,
        duration_value=body.duration_value,
        duration_unit=body.duration_unit,
        hours_per_day=body.hours_per_day,
    )


def _authorize_care_request_payer(db: Session, user: User, patient_id: int) -> None:
    if user.role.name == "patient":
        pat = _get_patient_for_user(db, user)
        if pat.id != patient_id:
            raise HTTPException(status_code=403, detail="Not authorized for this patient")
        return
    if user.role.name == "family":
        fc = (
            db.query(FamilyConsent)
            .filter(
                FamilyConsent.family_user_id == user.id,
                FamilyConsent.patient_id == patient_id,
                FamilyConsent.is_active.is_(True),
            )
            .first()
        )
        if not fc or not fc.can_view_charges:
            raise HTTPException(status_code=403, detail="Family member is not permitted to view or pay charges")
        return
    if user.role.name != "admin":
        raise HTTPException(status_code=403, detail="Not authorized")


def _create_provider_upi_order(care_req: CareRequest, amount_paise: int) -> dict:
    provider = (settings.payment_provider or "mock").strip().lower()
    rupees_str = f"{amount_paise / 100:.2f}"
    if provider == "razorpay":
        if not settings.razorpay_key_id or not settings.razorpay_key_secret:
            raise HTTPException(status_code=503, detail="Razorpay credentials are not configured")
        try:
            with httpx.Client(timeout=10.0) as hc:
                res = hc.post(
                    "https://api.razorpay.com/v1/orders",
                    auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                    json={
                        "amount": amount_paise,
                        "currency": "INR",
                        "receipt": f"vq_cr_{care_req.id}",
                        "notes": {"care_request_id": str(care_req.id)},
                    },
                )
                if res.status_code not in (200, 201):
                    raise HTTPException(
                        status_code=502,
                        detail=f"Razorpay order creation failed ({res.status_code})",
                    )
                order_id = res.json().get("id")
                if not order_id:
                    raise HTTPException(status_code=502, detail="Razorpay did not return an order id")

                qr_id = ""
                qr_image_url = ""
                try:
                    close_by_ts = int(datetime.now(timezone.utc).timestamp()) + max(2, settings.payment_expiry_minutes) * 60
                    qr_res = hc.post(
                        "https://api.razorpay.com/v1/payments/qr_codes",
                        auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                        json={
                            "type": "upi_qr",
                            "name": f"VivoQuest Request #{care_req.id}",
                            "usage": "single_use",
                            "fixed_amount": True,
                            "payment_amount": amount_paise,
                            "description": f"Extra Care #{care_req.id}",
                            "close_by": close_by_ts,
                            "notes": {"care_request_id": str(care_req.id), "order_id": order_id},
                        },
                    )
                    if qr_res.status_code in (200, 201):
                        qdata = qr_res.json()
                        qr_id = str(qdata.get("id") or "")
                        qr_image_url = str(qdata.get("image_url") or "")
                except httpx.HTTPError:
                    qr_id = ""
                    qr_image_url = ""
        except HTTPException:
            raise
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=f"Razorpay unreachable: {exc}")

        return {
            "provider": "razorpay",
            "gateway_order_id": order_id,
            "qr_id": qr_id,
            "qr_image_url": qr_image_url,
            "upi_qr_payload": qr_image_url,
            "upi_intent_url": "",
        }

    if settings.env.lower() == "production" or not settings.payment_test_mode:
        raise HTTPException(status_code=503, detail="Mock payment provider is disabled")
    order_id = f"order_{care_req.id}_{secrets.token_hex(6)}"
    upi_intent = f"upi://pay?pa=vivoquest@upi&pn=VivoQuest&tr={order_id}&am={rupees_str}&cu=INR"
    return {
        "provider": "mock",
        "gateway_order_id": order_id,
        "qr_id": "",
        "qr_image_url": "",
        "upi_qr_payload": upi_intent,
        "upi_intent_url": upi_intent,
    }


def _apply_payment_transition(
    db: Session,
    payment: ExtraCarePayment,
    *,
    new_status: Literal["paid", "failed", "expired"],
    gateway_payment_id: str = "",
    failure_reason: str = "",
    actor_user_id: int | None = None,
    ip_address: str = "",
) -> ExtraCarePayment:
    # Idempotent: already paid or flagged for late-payment review
    if payment.status in ("paid", "late_paid_review"):
        return payment
    now = datetime.now(timezone.utc)
    cr = db.query(CareRequest).filter(CareRequest.id == payment.care_request_id).first()

    if new_status == "paid":
        # Late payment after expiry: do NOT silently lose money; flag for Admin review
        if payment.status == "expired" or (payment.expires_at and payment.expires_at <= now):
            payment.status = "late_paid_review"
            payment.paid_at = now
            if gateway_payment_id:
                payment.gateway_payment_id = gateway_payment_id
            payment.failure_reason = "Late payment received after session expiry; Admin review required."
            if cr:
                cr.status = "admin_reviewing"
                cr.payment_status = "late_review"
                cr.updated_at = now
            _notify_admins(
                db,
                f"URGENT: Late payment (Rs {payment.amount_paise / 100:.2f}, ref {payment.gateway_payment_id}) received after expiry for Care Request #{payment.care_request_id}. Please review.",
            )
            _notify_patient_and_family_care_request(
                db,
                payment.patient_id,
                f"Payment for extra care request #{payment.care_request_id} was received after expiry and is under Admin review.",
            )
            db.commit()
            db.refresh(payment)
            log_audit(
                db,
                action="extra_care_late_payment_review",
                user_id=actor_user_id,
                resource=f"care_request:{payment.care_request_id}",
                details=f"payment_id={payment.id}, amount_paise={payment.amount_paise}, ref={payment.gateway_payment_id}",
                ip_address=ip_address,
            )
            return payment

        payment.status = "paid"
        payment.paid_at = now
        if gateway_payment_id:
            payment.gateway_payment_id = gateway_payment_id
        if not payment.receipt_number:
            payment.receipt_number = f"VQ-EC-{payment.care_request_id}-{payment.id}"
        if cr:
            cr.status = "paid"
            cr.payment_status = "paid"
            cr.updated_at = now
        _notify_patient_and_family_care_request(
            db,
            payment.patient_id,
            f"Payment received for extra care request #{payment.care_request_id}. Receipt {payment.receipt_number} is ready.",
        )
        _notify_admins(
            db,
            f"[RED ALERT] Extra care request #{payment.care_request_id} PAID (Rs {payment.amount_paise / 100:.2f}). Ready for assignment.",
        )
        try:
            from app.email_service import send_admin_extra_care_payment_alert
            admin_role = db.query(Role).filter(Role.name == "admin").first()
            admin_emails = (
                [u.email for u in db.query(User).filter(User.role_id == admin_role.id, User.is_active.is_(True)).all()]
                if admin_role
                else []
            )
            pat = db.query(Patient).filter(Patient.id == payment.patient_id).first()
            pat_name, _ = get_patient_meta(pat) if pat else (f"Patient #{payment.patient_id}", None)
            pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == payment.patient_id).first()
            area = (getattr(cr, "service_area", None) if cr else None) or (pat_loc.label if pat_loc and pat_loc.label else "Patient area")
            send_admin_extra_care_payment_alert(
                admin_emails,
                care_request_id=payment.care_request_id,
                patient_name=pat_name,
                area=area,
                staff_type=cr.staff_type if cr else "nursing",
                amount_rupees=payment.amount_paise / 100.0,
                receipt_number=payment.receipt_number or "",
                gateway_payment_id=payment.gateway_payment_id or "",
            )
        except Exception:
            pass
        db.commit()
        db.refresh(payment)
        log_audit(
            db,
            action="extra_care_payment_paid",
            user_id=actor_user_id,
            resource=f"care_request:{payment.care_request_id}",
            details=f"payment_id={payment.id}, amount_paise={payment.amount_paise}, ref={payment.gateway_payment_id}",
            ip_address=ip_address,
        )
        if cr and cr.status == "paid":
            broadcast_offers_for_care_request(db, cr, actor_user_id=actor_user_id)
        return payment

    payment.status = new_status
    payment.failure_reason = failure_reason
    if cr and cr.payment_status != "paid":
        cr.payment_status = new_status
        cr.updated_at = now
    if new_status == "failed":
        _notify_patient_and_family_care_request(
            db,
            payment.patient_id,
            f"Payment failed for extra care request #{payment.care_request_id}. Please try again.",
        )
    db.commit()
    db.refresh(payment)
    log_audit(
        db,
        action=f"extra_care_payment_{new_status}",
        user_id=actor_user_id,
        resource=f"care_request:{payment.care_request_id}",
        details=f"payment_id={payment.id}, reason={failure_reason}",
        ip_address=ip_address,
    )
    return payment


def _serialize_payment(p: ExtraCarePayment) -> dict:
    is_rzp = p.provider == "razorpay"
    test_flag = (
        bool((settings.razorpay_key_id or "").startswith("rzp_test_"))
        if is_rzp
        else bool(p.test_mode and settings.payment_test_mode and settings.env.lower() != "production")
    )
    return {
        "id": p.id,
        "care_request_id": p.care_request_id,
        "patient_id": p.patient_id,
        "provider": p.provider,
        "key_id": settings.razorpay_key_id if is_rzp else "",
        "order_id": p.gateway_order_id,
        "gateway_order_id": p.gateway_order_id,
        "gateway_payment_id": p.gateway_payment_id,
        "qr_id": getattr(p, "qr_id", "") or "",
        "qr_image_url": getattr(p, "qr_image_url", "") or "",
        "upi_qr_payload": p.upi_qr_payload,
        "upi_intent_url": p.upi_intent_url,
        "amount_paise": p.amount_paise,
        "currency": p.currency,
        "status": p.status,
        "payment_status": p.status,
        "expires_at": p.expires_at.isoformat() if p.expires_at else None,
        "paid_at": p.paid_at.isoformat() if p.paid_at else None,
        "failure_reason": p.failure_reason,
        "test_mode": test_flag,
        "receipt_number": p.receipt_number,
    }


def _auto_refund_duplicate_payment(
    db: Session,
    payment: ExtraCarePayment,
    duplicate_payment_id: str,
    amount_paise: int,
    ip_address: str = "",
) -> None:
    """Automatically refund a second successful payment on an already-paid CareRequest and log it."""
    refund_id = ""
    if payment.provider == "razorpay" and duplicate_payment_id and settings.razorpay_key_id and settings.razorpay_key_secret:
        try:
            with httpx.Client(timeout=10.0) as hc:
                r = hc.post(
                    f"https://api.razorpay.com/v1/payments/{duplicate_payment_id}/refund",
                    auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                    json={
                        "amount": amount_paise,
                        "notes": {
                            "care_request_id": str(payment.care_request_id),
                            "reason": "Duplicate payment for already-paid request",
                        },
                    },
                )
                if r.status_code in (200, 201):
                    refund_id = str(r.json().get("id") or "")
        except httpx.HTTPError:
            pass
    log_audit(
        db,
        action="extra_care_duplicate_payment_refunded",
        user_id=None,
        resource=f"care_request:{payment.care_request_id}",
        details=f"duplicate_payment_id={duplicate_payment_id}, amount_paise={amount_paise}, refund_id={refund_id}",
        ip_address=ip_address,
    )
    _notify_admins(
        db,
        f"Duplicate payment {duplicate_payment_id} (Rs {amount_paise / 100:.2f}) for Care Request #{payment.care_request_id} was auto-refunded.",
    )
    db.commit()


@app.post("/patient/care-requests/{request_id}/pay")
def initiate_care_request_payment(
    request_id: int,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    _authorize_care_request_payer(db, user, cr.patient_id)
    if cr.status in ("paid", "matching", "confirmed"):
        existing_paid = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
            .order_by(ExtraCarePayment.id.desc())
            .first()
        )
        if existing_paid:
            return _serialize_payment(existing_paid)
    if cr.status not in ("awaiting_payment", "price_offered"):
        raise HTTPException(status_code=400, detail="This request is not awaiting payment")

    amount_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
    if amount_paise <= 0:
        raise HTTPException(status_code=400, detail="Request price is not set")

    now = datetime.now(timezone.utc)
    # Expire stale pending payments for this request
    stale = (
        db.query(ExtraCarePayment)
        .filter(
            ExtraCarePayment.care_request_id == cr.id,
            ExtraCarePayment.status == "pending",
            ExtraCarePayment.expires_at <= now,
        )
        .all()
    )
    for sp in stale:
        _apply_payment_transition(db, sp, new_status="expired")

    active_pending = (
        db.query(ExtraCarePayment)
        .filter(
            ExtraCarePayment.care_request_id == cr.id,
            ExtraCarePayment.status == "pending",
            ExtraCarePayment.expires_at > now,
        )
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    desired_provider = (settings.payment_provider or "mock").strip().lower()
    if active_pending:
        if active_pending.amount_paise == amount_paise and active_pending.provider == desired_provider:
            return _serialize_payment(active_pending)
        # Amount or provider changed: close old pending order/QR before creating a new one
        if active_pending.provider == "razorpay" and getattr(active_pending, "qr_id", ""):
            try:
                httpx.post(
                    f"https://api.razorpay.com/v1/payments/qr_codes/{active_pending.qr_id}/close",
                    auth=(settings.razorpay_key_id, settings.razorpay_key_secret),
                    timeout=5.0,
                )
            except httpx.HTTPError:
                pass
        _apply_payment_transition(
            db,
            active_pending,
            new_status="expired",
            failure_reason="Superseded by updated amount or provider",
            actor_user_id=user.id,
            ip_address=request.client.host if request.client else "",
        )

    order_info = _create_provider_upi_order(cr, amount_paise)
    p = ExtraCarePayment(
        care_request_id=cr.id,
        patient_id=cr.patient_id,
        initiated_by=user.id,
        provider=order_info["provider"],
        gateway_order_id=order_info["gateway_order_id"],
        qr_id=order_info.get("qr_id", ""),
        qr_image_url=order_info.get("qr_image_url", ""),
        upi_qr_payload=order_info["upi_qr_payload"],
        upi_intent_url=order_info["upi_intent_url"],
        amount_paise=amount_paise,
        currency="INR",
        status="pending",
        expires_at=now + timedelta(minutes=max(1, settings.payment_expiry_minutes)),
        test_mode=settings.payment_test_mode,
    )
    db.add(p)
    cr.payment_status = "pending"
    db.commit()
    db.refresh(p)
    log_audit(
        db,
        action="extra_care_payment_initiated",
        user_id=user.id,
        resource=f"care_request:{cr.id}",
        details=f"payment_id={p.id}, amount_paise={amount_paise}",
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_payment(p)


@app.get("/patient/care-requests/{request_id}/payment-status")
def get_care_request_payment_status(
    request_id: int,
    user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    _authorize_care_request_payer(db, user, cr.patient_id)
    p = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id)
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    if not p:
        return {"status": cr.payment_status or "none", "care_request_id": cr.id}
    if p.status == "pending" and p.expires_at <= datetime.now(timezone.utc):
        _apply_payment_transition(db, p, new_status="expired")
    return _serialize_payment(p)


class MockPayBody(BaseModel):
    outcome: Literal["paid", "failed"] = "paid"
    reason: str = "Simulated failure"


@app.post("/patient/care-requests/{request_id}/mock-pay")
def mock_pay_care_request(
    request_id: int,
    body: MockPayBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if (
        (settings.payment_provider or "mock").strip().lower() != "mock"
        or settings.env.lower() == "production"
        or not settings.payment_test_mode
    ):
        raise HTTPException(status_code=403, detail="Mock payment is disabled")
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    _authorize_care_request_payer(db, user, cr.patient_id)
    p = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id)
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    if not p:
        raise HTTPException(status_code=404, detail="No payment initiated for this request")
    if p.status == "pending" and p.expires_at <= datetime.now(timezone.utc):
        _apply_payment_transition(db, p, new_status="expired")
        raise HTTPException(status_code=400, detail="Payment session expired; please start a new payment")
    updated = _apply_payment_transition(
        db,
        p,
        new_status=body.outcome,
        gateway_payment_id=f"mock_pay_{secrets.token_hex(5)}" if body.outcome == "paid" else "",
        failure_reason=body.reason if body.outcome == "failed" else "",
        actor_user_id=user.id,
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_payment(updated)


class VerifyRazorpayPaymentBody(BaseModel):
    razorpay_payment_id: str = Field(..., min_length=4, max_length=128)
    razorpay_order_id: str = Field(..., min_length=4, max_length=128)
    razorpay_signature: str = Field(..., min_length=8, max_length=256)


@app.post("/patient/care-requests/{request_id}/payment/verify")
def verify_care_request_razorpay_payment(
    request_id: int,
    body: VerifyRazorpayPaymentBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    _authorize_care_request_payer(db, user, cr.patient_id)

    secret = (settings.razorpay_key_secret or "").strip()
    if not secret:
        raise HTTPException(status_code=503, detail="Razorpay secret is not configured")
    msg = f"{body.razorpay_order_id.strip()}|{body.razorpay_payment_id.strip()}".encode("utf-8")
    expected_sig = hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(body.razorpay_signature.strip(), expected_sig):
        log_audit(
            db,
            action="extra_care_verify_invalid_signature",
            user_id=user.id,
            resource=f"care_request:{cr.id}",
            details=f"order_id={body.razorpay_order_id}",
            ip_address=request.client.host if request.client else "",
        )
        raise HTTPException(status_code=403, detail="Invalid Razorpay payment signature")

    p = (
        db.query(ExtraCarePayment)
        .filter(
            ExtraCarePayment.care_request_id == cr.id,
            ExtraCarePayment.gateway_order_id == body.razorpay_order_id.strip(),
        )
        .first()
    )
    if not p:
        raise HTTPException(status_code=404, detail="Payment order not found for this request")

    already_paid = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    if already_paid:
        if already_paid.gateway_payment_id == body.razorpay_payment_id.strip():
            return _serialize_payment(already_paid)
        _auto_refund_duplicate_payment(
            db,
            already_paid,
            body.razorpay_payment_id.strip(),
            already_paid.amount_paise,
            ip_address=request.client.host if request.client else "",
        )
        return _serialize_payment(already_paid)

    updated = _apply_payment_transition(
        db,
        p,
        new_status="paid",
        gateway_payment_id=body.razorpay_payment_id.strip(),
        actor_user_id=user.id,
        ip_address=request.client.host if request.client else "",
    )
    return _serialize_payment(updated)


@app.post("/payments/webhook", include_in_schema=False)
def payment_gateway_webhook_redirect():
    """Redirect legacy webhook path to the single canonical Razorpay webhook route."""
    return RedirectResponse(url="/api/payments/webhook/razorpay", status_code=307)


@app.post("/api/payments/webhook/razorpay")
async def payment_gateway_webhook(
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    sig_header = request.headers.get("X-Razorpay-Signature") or request.headers.get("X-Webhook-Signature") or ""
    if not get_payment_gateway().verify_webhook(raw_body, sig_header):
        raise HTTPException(status_code=403, detail="Invalid webhook signature")

    try:
        payload = json.loads(raw_body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON payload")

    rzp_event = str(payload.get("event") or "").lower()
    if rzp_event in ("payment_link.paid", "payment_link.expired", "payment_link.cancelled"):
        pl_top = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
        link_ent = (pl_top.get("payment_link") or {}).get("entity") if isinstance(pl_top, dict) else None
        ref_id = str((link_ent or {}).get("reference_id") or "")
        if ref_id.startswith("visit-"):
            parts = ref_id.split("-")
            visit_id_val = int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None
            visit = db.query(Visit).filter(Visit.id == visit_id_val).first() if visit_id_val else None
            if not visit:
                raise HTTPException(status_code=404, detail="Visit not found for payment link")
            if rzp_event == "payment_link.paid":
                now = datetime.now(timezone.utc)
                if visit.charges_status != "SETTLED":
                    visit.charges_status = "SETTLED"
                    visit.charges_settled_at = now
                    if visit.nurse_id:
                        _notify(
                            db,
                            visit.nurse_id,
                            f"Extra charges payment received for Visit #{visit.id}. You can now complete the visit.",
                        )
                    pat = db.query(Patient).filter(Patient.id == visit.patient_id).first()
                    if pat and pat.patient_user_id:
                        _notify(
                            db,
                            pat.patient_user_id,
                            f"Extra charges payment received for Visit #{visit.id}. Thank you!",
                        )
                    db.commit()
                    log_audit(
                        db,
                        action="visit_extra_charges_paid_webhook",
                        user_id=None,
                        resource=f"visit:{visit.id}",
                        details=f"link_id={(link_ent or {}).get('id')}, ref={ref_id}",
                        ip_address=request.client.host if request.client else "",
                    )
                return {"ok": True, "visit_id": visit.id, "charges_status": visit.charges_status}
            return {"ok": True, "visit_id": visit.id, "event": rzp_event}

        return handle_care_case_payment_link_webhook(
            db,
            rzp_event=rzp_event,
            payload=payload,
            ip_address=request.client.host if request.client else "",
        )
    pl = payload.get("payload") if isinstance(payload.get("payload"), dict) else {}
    pay_entity = (pl.get("payment") or {}).get("entity") if isinstance(pl, dict) else None
    ord_entity = (pl.get("order") or {}).get("entity") if isinstance(pl, dict) else None
    qr_entity = (pl.get("qr_code") or {}).get("entity") if isinstance(pl, dict) else None
    ref_entity = (pl.get("refund") or {}).get("entity") if isinstance(pl, dict) else None

    # Handle refund webhooks
    if rzp_event in ("refund.processed", "refund.failed") and isinstance(ref_entity, dict):
        ref_id = str(ref_entity.get("id") or "")
        pay_id = str(ref_entity.get("payment_id") or "")
        p_ref = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.gateway_payment_id == pay_id)
            .first()
            if pay_id
            else None
        )
        if p_ref and rzp_event == "refund.processed":
            p_ref.gateway_refund_id = ref_id or p_ref.gateway_refund_id
            if not p_ref.refunded_at:
                p_ref.refunded_at = datetime.now(timezone.utc)
            db.commit()
        log_audit(
            db,
            action=f"extra_care_webhook_{rzp_event.replace('.', '_')}",
            user_id=None,
            resource=f"payment:{pay_id or ref_id}",
            details=f"refund_id={ref_id}, status={ref_entity.get('status')}",
            ip_address=request.client.host if request.client else "",
        )
        return {"ok": True, "event": rzp_event}

    # Handle qr_code.closed
    if rzp_event == "qr_code.closed" and isinstance(qr_entity, dict):
        q_id = str(qr_entity.get("id") or "")
        p_qr = db.query(ExtraCarePayment).filter(ExtraCarePayment.qr_id == q_id).first() if q_id else None
        if p_qr and p_qr.status == "pending":
            _apply_payment_transition(
                db,
                p_qr,
                new_status="expired",
                failure_reason="QR code closed",
                ip_address=request.client.host if request.client else "",
            )
        return {"ok": True, "event": rzp_event}

    # Handle qr_code.credited
    if rzp_event == "qr_code.credited" and isinstance(qr_entity, dict):
        q_id = str(qr_entity.get("id") or "")
        payment_id = str((pay_entity or {}).get("id") or "")
        paid_amount_raw = (pay_entity or {}).get("amount") or qr_entity.get("payments_amount_received")
        p = db.query(ExtraCarePayment).filter(ExtraCarePayment.qr_id == q_id).first() if q_id else None
        if not p:
            raise HTTPException(status_code=404, detail="QR payment order not found")
        if paid_amount_raw is None or int(paid_amount_raw) != p.amount_paise:
            raise HTTPException(status_code=400, detail="Paid amount does not match order amount")
        already_paid = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.care_request_id == p.care_request_id, ExtraCarePayment.status == "paid")
            .first()
        )
        if already_paid:
            if payment_id and already_paid.gateway_payment_id != payment_id:
                _auto_refund_duplicate_payment(db, already_paid, payment_id, int(paid_amount_raw), ip_address=request.client.host if request.client else "")
                return {"ok": True, "duplicate_refunded": True, "status": already_paid.status}
            return {"ok": True, "duplicate": True, "status": already_paid.status}
        _apply_payment_transition(
            db,
            p,
            new_status="paid",
            gateway_payment_id=payment_id,
            ip_address=request.client.host if request.client else "",
        )
        return {"ok": True, "status": p.status}

    # Handle payment.captured / payment.failed / order.paid / flat test payload
    if isinstance(pay_entity, dict) or isinstance(ord_entity, dict):
        order_id = str((pay_entity or {}).get("order_id") or (ord_entity or {}).get("id") or "")
        payment_id = str((pay_entity or {}).get("id") or "")
        paid_amount_raw = (pay_entity or {}).get("amount") if isinstance(pay_entity, dict) else (ord_entity or {}).get("amount_paid")
        event_status = (
            "paid"
            if rzp_event in ("payment.captured", "order.paid") or str((pay_entity or {}).get("status") or "").lower() == "captured"
            else ("failed" if rzp_event == "payment.failed" or str((pay_entity or {}).get("status") or "").lower() == "failed" else "")
        )
        fail_reason = str((pay_entity or {}).get("error_description") or "")
    else:
        order_id = str(payload.get("gateway_order_id") or payload.get("order_id") or "")
        payment_id = str(payload.get("gateway_payment_id") or payload.get("payment_id") or "")
        paid_amount_raw = payload.get("amount_paise") if "amount_paise" in payload else payload.get("amount")
        event_status = str(payload.get("status") or "").lower()
        fail_reason = str(payload.get("failure_reason") or "")

    if event_status not in ("paid", "failed"):
        return {"ok": True, "ignored": True}

    notes = ((pay_entity or {}).get("notes") or (ord_entity or {}).get("notes") or {}) if (isinstance(pay_entity, dict) or isinstance(ord_entity, dict)) else {}
    case_num = str(notes.get("case_number") or "") if isinstance(notes, dict) else ""
    cc_pay = None
    if order_id:
        cc_pay = db.query(CareCasePayment).filter(CareCasePayment.gateway_order_id == order_id).first()
    if not cc_pay and case_num:
        case_row = db.query(CareCase).filter(CareCase.case_number == case_num).first()
        if case_row:
            cc_pay = (
                db.query(CareCasePayment)
                .filter(CareCasePayment.care_case_id == case_row.id)
                .order_by(CareCasePayment.id.desc())
                .first()
            )
    if cc_pay:
        return handle_care_case_webhook_event(
                    db,
                    pay=cc_pay,
                    event_status=event_status,
                    payment_id=payment_id,
                    paid_amount_raw=paid_amount_raw,
                    fail_reason=fail_reason,
                    ip_address=request.client.host if request.client else "",
                )

    if not order_id:
        raise HTTPException(status_code=400, detail="order_id is required")

    p = db.query(ExtraCarePayment).filter(ExtraCarePayment.gateway_order_id == order_id).first()
    if not p:
        cc_pay = db.query(CareCasePayment).filter(CareCasePayment.gateway_order_id == order_id).first()
        if not cc_pay:
            notes = ((pay_entity or {}).get("notes") or (ord_entity or {}).get("notes") or {}) if (isinstance(pay_entity, dict) or isinstance(ord_entity, dict)) else {}
            case_num = str(notes.get("case_number") or "") if isinstance(notes, dict) else ""
            if case_num:
                case_row = db.query(CareCase).filter(CareCase.case_number == case_num).first()
                if case_row:
                    cc_pay = (
                        db.query(CareCasePayment)
                        .filter(CareCasePayment.care_case_id == case_row.id)
                        .order_by(CareCasePayment.id.desc())
                        .first()
                    )
        if cc_pay:
            return handle_care_case_webhook_event(
                db,
                pay=cc_pay,
                event_status=event_status,
                payment_id=payment_id,
                paid_amount_raw=paid_amount_raw,
                fail_reason=fail_reason,
                ip_address=request.client.host if request.client else "",
            )
        raise HTTPException(status_code=404, detail="Payment order not found")

    already_paid = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == p.care_request_id, ExtraCarePayment.status == "paid")
        .first()
    )
    if already_paid:
        if event_status == "paid" and payment_id and already_paid.gateway_payment_id != payment_id:
            _auto_refund_duplicate_payment(
                db,
                already_paid,
                payment_id,
                int(paid_amount_raw or already_paid.amount_paise),
                ip_address=request.client.host if request.client else "",
            )
            return {"ok": True, "duplicate_refunded": True, "status": already_paid.status}
        return {"ok": True, "duplicate": True, "status": already_paid.status}

    if event_status == "paid":
        if paid_amount_raw is None or int(paid_amount_raw) != p.amount_paise:
            log_audit(
                db,
                action="extra_care_webhook_amount_mismatch",
                user_id=None,
                resource=f"care_request:{p.care_request_id}",
                details=f"expected={p.amount_paise}, got={paid_amount_raw}, order_id={order_id}",
                ip_address=request.client.host if request.client else "",
            )
            raise HTTPException(status_code=400, detail="Paid amount does not match order amount")

    _apply_payment_transition(
        db,
        p,
        new_status="paid" if event_status == "paid" else "failed",
        gateway_payment_id=payment_id,
        failure_reason=fail_reason,
        ip_address=request.client.host if request.client else "",
    )
    return {"ok": True, "status": p.status}


@app.get("/patient/care-requests/{request_id}/receipt.pdf")
def download_care_request_receipt_pdf(
    request_id: int,
    user: User = Depends(require_roles("patient", "family", "admin")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    _authorize_care_request_payer(db, user, cr.patient_id)
    p = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    if not p:
        raise HTTPException(status_code=404, detail="No paid receipt found for this request")
    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pat_user = db.query(User).filter(User.id == pat.patient_user_id).first() if pat and pat.patient_user_id else None
    terms_txt, _ = _build_terms_summary(db)
    pdf_bytes = generate_extra_care_receipt_pdf_bytes(
        receipt_number=p.receipt_number,
        patient_name=pat_user.full_name if pat_user else f"Patient #{cr.patient_id}",
        care_request_id=cr.id,
        staff_type=getattr(cr, "staff_type", "nursing") or "nursing",
        care_type=cr.care_type,
        start_date=cr.start_date,
        start_time=getattr(cr, "start_time", "10:00 AM") or "10:00 AM",
        duration_text=cr.duration_text,
        amount_paise=p.amount_paise,
        currency=p.currency,
        gateway_payment_id=p.gateway_payment_id,
        provider=p.provider,
        paid_at_str=p.paid_at.strftime("%d %b %Y, %I:%M %p UTC") if p.paid_at else "",
        terms_text=terms_txt,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="receipt-{p.receipt_number}.pdf"'},
    )


@app.get("/admin/payments")
def admin_list_payments(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Unified Admin Payments: Scheduled Visits (CareCasePayment), Extra Care, Store Orders, Extra Charges, and Refunds."""
    _sync_patient_assigned_nurse_to_visits(db)
    now_ist = datetime.now(CLINIC_TZ)
    today_d = now_ist.date()
    week_start_d = today_d - timedelta(days=today_d.weekday())
    month_prefix = today_d.strftime("%Y-%m")

    patients_by_id = {p.id: p for p in db.query(Patient).all()}
    users_by_id = {u.id: u for u in db.query(User).all()}
    cases_by_id = {c.id: c for c in db.query(CareCase).all()}
    visits_by_id = {v.id: v for v in db.query(Visit).all()}

    def _pat_name(pid: int | None, fallback: str = "") -> str:
        if pid and pid in patients_by_id:
            pat = patients_by_id[pid]
            u = users_by_id.get(pat.patient_user_id) if pat.patient_user_id else None
            if u and u.full_name:
                return u.full_name
        return fallback or (f"Patient #{pid}" if pid else "Patient")

    def _to_ist_date(dt: datetime | None) -> str:
        if not dt:
            return ""
        d = dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        return d.astimezone(CLINIC_TZ).date().isoformat()

    unified: list[dict] = []

    # 1. Extra Care Payments
    for p in db.query(ExtraCarePayment).order_by(ExtraCarePayment.id.desc()).all():
        ser = _serialize_payment(p)
        st = (p.status or "pending").lower()
        amt = int(p.amount_paise or 0)
        ref_amt = int(p.refund_amount_paise or amt) if st == "refunded" else 0
        pend_ref_amt = int(p.refund_amount_paise or amt) if st == "refund_pending" else 0
        retained_fee = max(0, amt - (ref_amt if st == "refunded" else pend_ref_amt)) if st in ("refunded", "refund_pending") else 0
        dt_ref = p.paid_at or p.created_at
        unified.append({
            **ser,
            "uid": f"ec-{p.id}",
            "source": "extra_care",
            "source_label": "Extra Care",
            "title": f"Extra Care Request #{p.care_request_id}",
            "patient_name": _pat_name(p.patient_id),
            "refund_amount_paise": ref_amt,
            "pending_refund_paise": pend_ref_amt,
            "retained_fee_paise": retained_fee,
            "refund_reason": getattr(p, "refund_reason", "") or "",
            "net_paise": (amt - ref_amt) if st in ("paid", "refunded", "refund_pending") else 0,
            "date_ist": _to_ist_date(dt_ref),
            "refund_date_ist": _to_ist_date(p.refunded_at) if st == "refunded" else "",
            "created_at": p.created_at.isoformat() if p.created_at else None,
        })

    # 2. Scheduled Visits / Care Plan Payments
    for cp in db.query(CareCasePayment).order_by(CareCasePayment.id.desc()).all():
        cc = cases_by_id.get(cp.care_case_id)
        st = (cp.status or "active").lower()
        norm_st = "paid" if st in ("paid", "late_paid_review") else ("refunded" if st == "refunded" else ("failed" if st in ("failed", "expired", "cancelled") else "pending"))
        amt = int(cp.amount_paise or 0)
        ref_amt = int(cp.refund_amount_paise or (amt if norm_st == "refunded" else 0))
        dt_ref = cp.paid_at or cp.created_at
        unified.append({
            "id": cp.id,
            "uid": f"cc-{cp.id}",
            "care_request_id": 0,
            "care_case_id": cp.care_case_id,
            "source": "scheduled_visits",
            "source_label": "Scheduled Visits",
            "title": f"Care Plan {cc.case_number}" if cc else f"Care Case #{cp.care_case_id}",
            "patient_name": cp.payer_name or (cc.full_name if cc else f"Care Case #{cp.care_case_id}"),
            "provider": (cp.provider or "razorpay").lower(),
            "gateway_order_id": cp.gateway_order_id or cp.gateway_link_id or "",
            "gateway_payment_id": cp.gateway_payment_id or "",
            "amount_paise": amt,
            "refund_amount_paise": ref_amt,
            "net_paise": (amt - ref_amt) if norm_st in ("paid", "refunded") else 0,
            "currency": cp.currency or "INR",
            "status": norm_st,
            "receipt_number": cp.receipt_number or "",
            "paid_at": cp.paid_at.isoformat() if cp.paid_at else None,
            "refunded_at": cp.refunded_at.isoformat() if cp.refunded_at else None,
            "date_ist": _to_ist_date(dt_ref),
            "refund_date_ist": _to_ist_date(cp.refunded_at) if (norm_st == "refunded" or ref_amt > 0) else "",
            "created_at": cp.created_at.isoformat() if cp.created_at else None,
        })

    # 3. Store Orders
    for so in db.query(StoreOrder).order_by(StoreOrder.id.desc()).all():
        st = (so.status or "pending_payment").lower()
        norm_st = "paid" if st in ("paid", "confirmed", "packed", "dispatched", "delivered") else ("refunded" if st == "refunded" else ("failed" if st in ("cancelled", "failed") else "pending"))
        amt = int(so.total_paise or 0)
        ref_amt = int(so.refund_amount_paise or (amt if norm_st == "refunded" else 0))
        dt_ref = so.paid_at or so.created_at
        unified.append({
            "id": so.id,
            "uid": f"st-{so.id}",
            "care_request_id": 0,
            "source": "store",
            "source_label": "Store",
            "title": f"Store Order #{so.id}",
            "patient_name": _pat_name(so.patient_id, so.ordered_by_name),
            "provider": (so.provider or "razorpay").lower(),
            "gateway_order_id": so.gateway_order_id or "",
            "gateway_payment_id": so.gateway_payment_id or "",
            "amount_paise": amt,
            "refund_amount_paise": ref_amt,
            "net_paise": (amt - ref_amt) if norm_st in ("paid", "refunded") else 0,
            "currency": so.currency or "INR",
            "status": norm_st,
            "receipt_number": so.receipt_number or "",
            "paid_at": so.paid_at.isoformat() if so.paid_at else None,
            "refunded_at": so.refunded_at.isoformat() if so.refunded_at else None,
            "date_ist": _to_ist_date(dt_ref),
            "refund_date_ist": _to_ist_date(so.refunded_at) if (norm_st == "refunded" or ref_amt > 0) else "",
            "created_at": so.created_at.isoformat() if so.created_at else None,
        })

    # 4. Extra Charges (VisitExtraItem)
    for xc in db.query(VisitExtraItem).order_by(VisitExtraItem.id.desc()).all():
        v = visits_by_id.get(xc.visit_id)
        st = (xc.status or "PENDING").upper()
        norm_st = "paid" if st == "APPROVED" else ("failed" if st == "REJECTED" else "pending")
        amt = int(xc.total or 0) * 100
        dt_ref = xc.decided_at or xc.created_at
        unified.append({
            "id": xc.id,
            "uid": f"xc-{xc.id}",
            "care_request_id": 0,
            "source": "extra_charges",
            "source_label": "Extra Charges",
            "title": f"Extra Charge · {xc.name} (Visit #{xc.visit_id})",
            "patient_name": _pat_name(v.patient_id if v else None),
            "provider": "razorpay",
            "gateway_order_id": f"visit-{xc.visit_id}",
            "gateway_payment_id": "",
            "amount_paise": amt,
            "refund_amount_paise": 0,
            "net_paise": amt if norm_st == "paid" else 0,
            "currency": "INR",
            "status": norm_st,
            "receipt_number": f"XC-{xc.id}",
            "paid_at": xc.decided_at.isoformat() if (norm_st == "paid" and xc.decided_at) else None,
            "refunded_at": None,
            "date_ist": _to_ist_date(dt_ref),
            "refund_date_ist": "",
            "created_at": xc.created_at.isoformat() if xc.created_at else None,
        })

    unified.sort(key=lambda x: (x.get("created_at") or "", x["id"]), reverse=True)

    today_s = today_d.isoformat()
    week_start_s = week_start_d.isoformat()

    summary = {
        "today_gross_paise": 0, "today_refund_paise": 0, "today_net_paise": 0,
        "week_gross_paise": 0, "week_refund_paise": 0, "week_net_paise": 0,
        "month_gross_paise": 0, "month_refund_paise": 0, "month_net_paise": 0,
        "total_gross_paise": 0, "total_refund_paise": 0, "total_net_paise": 0,
        "pending_refund_paise": 0, "total_retained_fee_paise": 0,
        "by_source": {
            "scheduled_visits": {"gross_paise": 0, "refund_paise": 0, "net_paise": 0, "count": 0},
            "extra_care": {"gross_paise": 0, "refund_paise": 0, "net_paise": 0, "count": 0},
            "store": {"gross_paise": 0, "refund_paise": 0, "net_paise": 0, "count": 0},
            "extra_charges": {"gross_paise": 0, "refund_paise": 0, "net_paise": 0, "count": 0},
        },
    }

    # Build daily (14 days), weekly (8 weeks), monthly (6 months) buckets
    daily_map: dict[str, dict] = {}
    for i in range(-13, 1):
        d = today_d + timedelta(days=i)
        ds = d.isoformat()
        daily_map[ds] = {"label": d.strftime("%d %b"), "date": ds, "scheduled_visits": 0, "extra_care": 0, "store": 0, "extra_charges": 0, "refunds": 0, "net": 0}

    weekly_keys: list[tuple[str, str, str]] = []
    for w in range(-7, 1):
        ws = week_start_d + timedelta(days=w * 7)
        we = ws + timedelta(days=6)
        weekly_keys.append((ws.isoformat(), we.isoformat(), ws.strftime("%d %b")))
    weekly_map = {lbl: {"label": lbl, "scheduled_visits": 0, "extra_care": 0, "store": 0, "extra_charges": 0, "refunds": 0, "net": 0} for _, _, lbl in weekly_keys}

    monthly_keys: list[tuple[str, str]] = []
    for m in range(-5, 1):
        yr = today_d.year
        mo = today_d.month + m
        while mo <= 0:
            mo += 12
            yr -= 1
        ym = f"{yr:04d}-{mo:02d}"
        lbl = datetime(yr, mo, 1).strftime("%b %Y")
        monthly_keys.append((ym, lbl))
    monthly_map = {ym: {"label": lbl, "scheduled_visits": 0, "extra_care": 0, "store": 0, "extra_charges": 0, "refunds": 0, "net": 0} for ym, lbl in monthly_keys}

    for row in unified:
        src = row["source"]
        st = row["status"]
        amt = int(row["amount_paise"] or 0)
        ref_amt = int(row["refund_amount_paise"] or 0)
        d_ist = row["date_ist"]
        r_ist = row["refund_date_ist"] or d_ist

        summary["by_source"][src]["count"] += 1
        if st in ("paid", "refunded", "refund_pending"):
            summary["total_gross_paise"] += amt
            summary["by_source"][src]["gross_paise"] += amt
            if d_ist == today_s:
                summary["today_gross_paise"] += amt
            if week_start_s <= d_ist <= today_s:
                summary["week_gross_paise"] += amt
            if d_ist.startswith(month_prefix):
                summary["month_gross_paise"] += amt

            rupees = round(amt / 100, 2)
            if d_ist in daily_map:
                daily_map[d_ist][src] += rupees
                daily_map[d_ist]["net"] += rupees
            for ws, we, lbl in weekly_keys:
                if ws <= d_ist <= we:
                    weekly_map[lbl][src] += rupees
                    weekly_map[lbl]["net"] += rupees
            ym = d_ist[:7]
            if ym in monthly_map:
                monthly_map[ym][src] += rupees
                monthly_map[ym]["net"] += rupees

        if ref_amt > 0:
            summary["total_refund_paise"] += ref_amt
            summary["total_retained_fee_paise"] += int(row.get("retained_fee_paise") or 0)
            summary["by_source"][src]["refund_paise"] += ref_amt
            if r_ist == today_s:
                summary["today_refund_paise"] += ref_amt
            if week_start_s <= r_ist <= today_s:
                summary["week_refund_paise"] += ref_amt
            if r_ist.startswith(month_prefix):
                summary["month_refund_paise"] += ref_amt

            ref_r = round(ref_amt / 100, 2)
            if r_ist in daily_map:
                daily_map[r_ist]["refunds"] += ref_r
                daily_map[r_ist]["net"] -= ref_r
            for ws, we, lbl in weekly_keys:
                if ws <= r_ist <= we:
                    weekly_map[lbl]["refunds"] += ref_r
                    weekly_map[lbl]["net"] -= ref_r
            ym_r = r_ist[:7]
            if ym_r in monthly_map:
                monthly_map[ym_r]["refunds"] += ref_r
                monthly_map[ym_r]["net"] -= ref_r
        elif int(row.get("pending_refund_paise") or 0) > 0:
            summary["pending_refund_paise"] += int(row.get("pending_refund_paise") or 0)

    summary["today_net_paise"] = summary["today_gross_paise"] - summary["today_refund_paise"]
    summary["week_net_paise"] = summary["week_gross_paise"] - summary["week_refund_paise"]
    summary["month_net_paise"] = summary["month_gross_paise"] - summary["month_refund_paise"]
    summary["total_net_paise"] = summary["total_gross_paise"] - summary["total_refund_paise"]
    for src_d in summary["by_source"].values():
        src_d["net_paise"] = src_d["gross_paise"] - src_d["refund_paise"]

    return {
        "items": unified,
        "summary": summary,
        "charts": {
            "daily": list(daily_map.values()),
            "weekly": [weekly_map[lbl] for _, _, lbl in weekly_keys],
            "monthly": [monthly_map[ym] for ym, _ in monthly_keys],
        },
    }


@app.post("/admin/extra-care-payments/{payment_id}/confirm-refund")
def admin_confirm_extra_care_refund(
    payment_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin confirms and processes a pending Extra Care refund; only then deducts from payment totals."""
    pay = db.query(ExtraCarePayment).filter(ExtraCarePayment.id == payment_id).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment not found")
    if (pay.status or "").lower() not in ("refund_pending", "paid"):
        raise HTTPException(status_code=400, detail=f"Payment cannot be refunded from status {pay.status}")

    now = datetime.now(timezone.utc)
    refund_paise = int(pay.refund_amount_paise or pay.amount_paise or 0)
    if pay.gateway_payment_id and refund_paise > 0:
        try:
            gw_ref = get_payment_gateway().refund(
                payment_id=pay.gateway_payment_id,
                amount_paise=refund_paise,
                notes={"care_request_id": str(pay.care_request_id), "confirmed_by": str(admin.id)},
            )
            pay.gateway_refund_id = gw_ref.refund_id
        except Exception:
            pass
    pay.status = "refunded"
    pay.refunded_at = now
    pay.refund_amount_paise = refund_paise

    cr = db.query(CareRequest).filter(CareRequest.id == pay.care_request_id).first()
    if cr:
        cr.status = "refunded"
        cr.payment_status = "refunded"
        retained = max(0, int(pay.amount_paise or 0) - refund_paise)
        cr.admin_message = f"Refund confirmed: Rs {refund_paise // 100} refunded" + (
            f" (Rs {retained // 100} cancellation fee retained)" if retained > 0 else " (100%)"
        )
        cr.updated_at = now
        notify_patient_and_family_safe(
            db,
            cr.patient_id,
            f"Your refund of Rs {refund_paise // 100} for Extra Care #{cr.id} has been processed.",
            "VivoQuest",
            "Your Extra Care refund has been processed.",
            cr.id,
        )

    log_audit(
        db,
        action="admin_extra_care_refund_confirmed",
        user_id=admin.id,
        resource=f"payment:{pay.id}",
        details=f"refund_paise={refund_paise}",
    )
    db.commit()
    return {
        "ok": True,
        "payment_id": pay.id,
        "care_request_id": pay.care_request_id,
        "status": "refunded",
        "refund_amount_paise": refund_paise,
        "retained_fee_paise": max(0, int(pay.amount_paise or 0) - refund_paise),
    }


@app.post("/nurse/profile/consent")
def nurse_record_phone_consent(
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Record first-time consent that the nurse's work phone is visible to nurses in their team."""
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == user.id).first()
    if not prof:
        prof = NurseProfile(nurse_id=user.id, share_phone_with_colleagues=True)
        db.add(prof)
    first_time = prof.phone_shared_consent_at is None
    if first_time:
        prof.phone_shared_consent_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(prof)
        log_audit(
            db,
            action="nurse_phone_consent_recorded",
            user_id=user.id,
            resource=f"nurse:{user.id}",
            details="consent_confirmed=true",
            ip_address=request.client.host if request.client else "",
        )
    return {
        "nurse_id": user.id,
        "phone_shared_consent_at": prof.phone_shared_consent_at.isoformat(),
        "already_consented": not first_time,
    }


NURSE_CHAT_RATE_LIMIT_PER_MINUTE = 20
NURSE_THREAD_CLOSE_AFTER_DAYS = 7


def _nurse_org(db: Session, nurse_id: int) -> str:
    prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == nurse_id).first()
    return ((prof.organization_id if prof else "default") or "default").strip().lower()


def _auto_close_nurse_threads(db: Session, threads: list[NurseThread]) -> None:
    """Close threads 7 days after their related visit ends."""
    now = datetime.now(timezone.utc)
    changed = False
    for th in threads:
        if th.closed_at is not None or th.visit_id is None:
            continue
        visit = db.query(Visit).filter(Visit.id == th.visit_id).first()
        if not visit:
            continue
        _, end_utc, _ = compute_visit_window_utc(
            visit.visit_date, visit.visit_time, getattr(visit, "duration_minutes", 60)
        )
        ev = db.query(VisitEvent).filter(VisitEvent.visit_id == visit.id).first()
        ref_end = ev.finished_at if (ev and ev.finished_at) else end_utc
        if now >= ref_end + timedelta(days=NURSE_THREAD_CLOSE_AFTER_DAYS):
            th.closed_at = now
            changed = True
    if changed:
        db.commit()


class CreateNurseThreadBody(BaseModel):
    other_nurse_id: int
    cover_request_id: int | None = None
    visit_id: int | None = None


class CreateNurseMessageBody(BaseModel):
    text: str


def _merge_duplicate_nurse_threads(db: Session) -> None:
    """Merge any duplicate NurseThread rows for the same (nurse_a, nurse_b) pair without deleting messages."""
    all_threads = db.query(NurseThread).order_by(NurseThread.id.asc()).all()
    by_pair: dict[tuple[int, int], list[NurseThread]] = {}
    for th in all_threads:
        pair = (min(th.nurse_a, th.nurse_b), max(th.nurse_a, th.nurse_b))
        by_pair.setdefault(pair, []).append(th)
    changed = False
    for (a, b), group in by_pair.items():
        if len(group) == 1:
            th = group[0]
            if th.nurse_a != a or th.nurse_b != b:
                th.nurse_a, th.nurse_b = a, b
                changed = True
            continue
        canonical = group[-1]
        canonical.nurse_a, canonical.nurse_b = a, b
        if any(g.closed_at is None for g in group):
            canonical.closed_at = None
        if any(not g.deleted_by_nurse_a for g in group):
            canonical.deleted_by_nurse_a = False
        if any(not g.deleted_by_nurse_b for g in group):
            canonical.deleted_by_nurse_b = False
        if not canonical.visit_id:
            canonical.visit_id = next((g.visit_id for g in reversed(group) if g.visit_id), None)
        if not canonical.cover_request_id:
            canonical.cover_request_id = next((g.cover_request_id for g in reversed(group) if g.cover_request_id), None)
        dup_ids = [g.id for g in group if g.id != canonical.id]
        if dup_ids:
            db.query(NurseMessage).filter(NurseMessage.thread_id.in_(dup_ids)).update(
                {"thread_id": canonical.id}, synchronize_session=False
            )
            db.query(NurseThread).filter(NurseThread.id.in_(dup_ids)).delete(synchronize_session=False)
            changed = True
    if changed:
        db.commit()


def _get_or_create_pair_nurse_thread(
    db: Session,
    u1_id: int,
    u2_id: int,
    visit_id: int | None = None,
    cover_request_id: int | None = None,
) -> tuple[NurseThread, bool]:
    """Always return the single canonical NurseThread for (min(u1, u2), max(u1, u2))."""
    a, b = min(u1_id, u2_id), max(u1_id, u2_id)
    candidates = (
        db.query(NurseThread)
        .filter(NurseThread.nurse_a == a, NurseThread.nurse_b == b)
        .order_by(NurseThread.id.desc())
        .all()
    )
    if candidates:
        canonical = candidates[0]
        if len(candidates) > 1:
            dup_ids = [c.id for c in candidates[1:]]
            db.query(NurseMessage).filter(NurseMessage.thread_id.in_(dup_ids)).update(
                {"thread_id": canonical.id}, synchronize_session=False
            )
            db.query(NurseThread).filter(NurseThread.id.in_(dup_ids)).delete(synchronize_session=False)
        canonical.closed_at = None
        if visit_id is not None:
            canonical.visit_id = visit_id
        if cover_request_id is not None:
            canonical.cover_request_id = cover_request_id
        return canonical, True
    th = NurseThread(
        nurse_a=a,
        nurse_b=b,
        visit_id=visit_id,
        cover_request_id=cover_request_id,
    )
    db.add(th)
    db.flush()
    return th, False


@app.post("/nurse/threads")
def nurse_create_or_get_thread(
    body: CreateNurseThreadBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    if body.other_nurse_id == user.id:
        raise HTTPException(status_code=400, detail="Cannot start a thread with yourself")

    other = db.query(User).options(joinedload(User.role)).filter(User.id == body.other_nurse_id).first()
    if not other or not other.is_active or not other.role or other.role.name != "nurse":
        raise HTTPException(status_code=403, detail="Can only message an active nurse")

    if _nurse_org(db, user.id) != _nurse_org(db, other.id):
        raise HTTPException(status_code=403, detail="Cannot message a nurse from another organization")

    visit_id = body.visit_id
    if body.cover_request_id is not None:
        cr = db.query(CoverRequest).filter(CoverRequest.id == body.cover_request_id).first()
        if not cr:
            raise HTTPException(status_code=404, detail="Cover request not found")
        if {cr.from_nurse, cr.to_nurse} != {user.id, other.id}:
            raise HTTPException(status_code=403, detail="Cover request does not match these nurses")
        if visit_id is None:
            visit_id = cr.visit_id

    existing, reused = _get_or_create_pair_nurse_thread(
        db,
        user.id,
        other.id,
        visit_id=visit_id,
        cover_request_id=body.cover_request_id,
    )
    if user.id == existing.nurse_a and existing.deleted_by_nurse_a:
        existing.deleted_by_nurse_a = False
    elif user.id == existing.nurse_b and existing.deleted_by_nurse_b:
        existing.deleted_by_nurse_b = False
    db.commit()
    db.refresh(existing)
    if not reused:
        log_audit(
            db,
            action="nurse_thread_created",
            user_id=user.id,
            resource=f"nurse_thread:{existing.id}",
            details=f"other_nurse_id={other.id}, cover_request_id={existing.cover_request_id}",
            ip_address=request.client.host if request.client else "",
        )
    return {
        "id": existing.id,
        "nurse_a": existing.nurse_a,
        "nurse_b": existing.nurse_b,
        "cover_request_id": existing.cover_request_id,
        "visit_id": existing.visit_id,
        "created_at": existing.created_at.isoformat(),
        "closed_at": existing.closed_at.isoformat() if existing.closed_at else None,
        "reused": reused,
    }


def _nurse_thread_meta(db: Session, th: NurseThread, user: User) -> dict:
    other_id = th.nurse_b if th.nurse_a == user.id else th.nurse_a
    other_u = db.query(User).filter(User.id == other_id).first() if user.role.name == "nurse" else None
    other_prof = db.query(NurseProfile).filter(NurseProfile.nurse_id == other_id).first() if user.role.name == "nurse" else None
    cov_req = None
    if th.visit_id:
        cov_req = (
            db.query(CoverRequest)
            .filter(
                CoverRequest.visit_id == th.visit_id,
                or_(
                    and_(CoverRequest.from_nurse == th.nurse_a, CoverRequest.to_nurse == th.nurse_b),
                    and_(CoverRequest.from_nurse == th.nurse_b, CoverRequest.to_nurse == th.nurse_a),
                ),
            )
            .order_by(CoverRequest.id.desc())
            .first()
        )
    if not cov_req and th.cover_request_id:
        cov_req = db.query(CoverRequest).filter(CoverRequest.id == th.cover_request_id).first()
    cov_visit = (
        db.query(Visit).filter(Visit.id == th.visit_id).first()
        if th.visit_id
        else None
    )
    active_visit_pending = (
        db.query(CoverRequest)
        .filter(CoverRequest.visit_id == th.visit_id, CoverRequest.status == "PENDING")
        .first()
        if th.visit_id
        else None
    )
    cov_pat = (
        db.query(Patient).filter(Patient.id == cov_visit.patient_id).first()
        if cov_visit
        else None
    )
    cov_area = (
        (getattr(cov_pat, "city", "") or getattr(cov_pat, "service_zone", "") or "Mumbai")
        if cov_pat
        else ""
    )
    care_types: list[str] = []
    if cov_pat:
        try:
            tpls, _ = get_combined_fields_for_patient(db, cov_pat)
            care_types = [t.name for t in tpls if getattr(t, "name", None)]
        except Exception:
            care_types = sorted(get_required_skills(db, cov_pat))
    can_assign = bool(
        user.role.name == "nurse"
        and cov_visit
        and cov_visit.nurse_id == user.id
        and cov_visit.status not in ("COMPLETED", "CANCELLED")
        and not active_visit_pending
    )
    main_nid = (cov_visit.main_nurse_id or (cov_pat.assigned_nurse_id if cov_pat else None) or cov_visit.nurse_id) if cov_visit else None
    cur_nid = cov_visit.nurse_id if cov_visit else None
    cur_u = db.query(User).filter(User.id == cur_nid).first() if (cur_nid and user.role.name == "nurse") else None
    return {
        "id": th.id,
        "nurse_a": th.nurse_a,
        "nurse_b": th.nurse_b,
        "other_nurse_id": other_id if user.role.name == "nurse" else None,
        "other_nurse_name": (other_u.full_name if other_u else "Nurse") if user.role.name == "nurse" else None,
        "other_nurse_phone": (other_prof.work_phone if other_prof and other_prof.work_phone else None) if user.role.name == "nurse" else None,
        "cover_request_id": cov_req.id if cov_req else th.cover_request_id,
        "cover_request_status": cov_req.status if cov_req else None,
        "cover_request_created_at": cov_req.created_at.isoformat() if cov_req and cov_req.created_at else None,
        "cover_request_expires_at": cov_req.expires_at.isoformat() if cov_req and cov_req.expires_at else None,
        "server_now": datetime.now(timezone.utc).isoformat(),
        "cover_visit_date": cov_visit.visit_date if cov_visit else None,
        "cover_visit_time": cov_visit.visit_time if cov_visit else None,
        "cover_visit_duration_minutes": getattr(cov_visit, "duration_minutes", 60) if cov_visit else None,
        "cover_area": cov_area,
        "cover_care_type": care_types,
        "is_incoming": bool(cov_req and cov_req.to_nurse == user.id and cov_req.status == "PENDING"),
        "can_assign": can_assign,
        "current_nurse_id": cur_nid if user.role.name == "nurse" else None,
        "current_nurse_name": (cur_u.full_name if cur_u else None) if user.role.name == "nurse" else None,
        "main_nurse_id": main_nid if user.role.name == "nurse" else None,
        "is_other_main_nurse": bool(main_nid and other_id == main_nid) if user.role.name == "nurse" else False,
        "is_back_with_main": bool(main_nid and cur_nid == main_nid) if user.role.name == "nurse" else False,
        "visit_id": th.visit_id,
        "created_at": th.created_at.isoformat(),
        "closed_at": th.closed_at.isoformat() if th.closed_at else None,
    }


@app.get("/nurse/threads")
def nurse_list_threads(
    user: User = Depends(require_roles("nurse", "admin")),
    db: Session = Depends(get_db),
):
    expire_stale_cover_requests(db)
    q = db.query(NurseThread)
    if user.role.name == "nurse":
        q = q.filter(
            or_(
                and_(NurseThread.nurse_a == user.id, NurseThread.deleted_by_nurse_a.is_(False)),
                and_(NurseThread.nurse_b == user.id, NurseThread.deleted_by_nurse_b.is_(False)),
            )
        )
    threads = q.order_by(NurseThread.id.desc()).all()
    _auto_close_nurse_threads(db, threads)

    out = []
    for th in threads:
        last_msg = (
            db.query(NurseMessage)
            .filter(NurseMessage.thread_id == th.id)
            .order_by(NurseMessage.id.desc())
            .first()
        )
        unread_count = (
            db.query(NurseMessage)
            .filter(
                NurseMessage.thread_id == th.id,
                NurseMessage.sender_id != user.id,
                NurseMessage.read_at.is_(None),
            )
            .count()
            if user.role.name == "nurse"
            else 0
        )
        meta = _nurse_thread_meta(db, th, user)
        meta["unread_count"] = unread_count
        meta["last_message"] = (
            {
                "id": last_msg.id,
                "sender_id": last_msg.sender_id,
                "text": last_msg.text,
                "created_at": last_msg.created_at.isoformat(),
            }
            if last_msg
            else None
        )
        out.append(meta)
    return out


@app.get("/nurse/threads/{thread_id}/messages")
def nurse_get_thread_messages(
    thread_id: int,
    user: User = Depends(require_roles("nurse", "admin")),
    db: Session = Depends(get_db),
):
    expire_stale_cover_requests(db)
    th = db.query(NurseThread).filter(NurseThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Thread not found")
    if user.role.name == "nurse" and user.id not in (th.nurse_a, th.nurse_b):
        raise HTTPException(status_code=403, detail="Access denied")
    _auto_close_nurse_threads(db, [th])

    if user.role.name == "nurse":
        now = datetime.now(timezone.utc)
        unread = (
            db.query(NurseMessage)
            .filter(
                NurseMessage.thread_id == th.id,
                NurseMessage.sender_id != user.id,
                NurseMessage.read_at.is_(None),
            )
            .all()
        )
        if unread:
            for m in unread:
                m.read_at = now
            db.commit()

    msgs = (
        db.query(NurseMessage)
        .filter(NurseMessage.thread_id == th.id)
        .order_by(NurseMessage.id.asc())
        .all()
    )
    pair_reqs = (
        db.query(CoverRequest)
        .filter(
            or_(
                and_(CoverRequest.from_nurse == th.nurse_a, CoverRequest.to_nurse == th.nurse_b),
                and_(CoverRequest.from_nurse == th.nurse_b, CoverRequest.to_nurse == th.nurse_a),
            )
        )
        .order_by(CoverRequest.id.asc())
        .all()
    )
    cov_reqs_out = []
    for cr in pair_reqs:
        cv = db.query(Visit).filter(Visit.id == cr.visit_id).first()
        cp = db.query(Patient).filter(Patient.id == cv.patient_id).first() if cv else None
        c_area = (getattr(cp, "city", "") or getattr(cp, "service_zone", "") or "Mumbai") if cp else ""
        c_types: list[str] = []
        if cp:
            try:
                tpls, _ = get_combined_fields_for_patient(db, cp)
                c_types = [t.name for t in tpls if getattr(t, "name", None)]
            except Exception:
                c_types = sorted(get_required_skills(db, cp))
        main_id = (cv.main_nurse_id or (cp.assigned_nurse_id if cp else None) or cv.nurse_id) if cv else None
        cur_id = cv.nurse_id if cv else None
        cur_user = db.query(User).filter(User.id == cur_id).first() if cur_id else None
        cov_reqs_out.append(
            {
                "id": cr.id,
                "visit_id": cr.visit_id,
                "from_nurse": cr.from_nurse,
                "to_nurse": cr.to_nurse,
                "status": cr.status,
                "created_at": cr.created_at.isoformat() if cr.created_at else None,
                "expires_at": cr.expires_at.isoformat() if cr.expires_at else None,
                "decided_at": cr.decided_at.isoformat() if cr.decided_at else None,
                "visit_date": cv.visit_date if cv else None,
                "visit_time": cv.visit_time if cv else None,
                "duration_minutes": getattr(cv, "duration_minutes", 60) if cv else None,
                "area": c_area,
                "care_type": c_types,
                "is_incoming": bool(cr.to_nurse == user.id and cr.status == "PENDING"),
                "is_transferred_back": bool(cr.status == "ACCEPTED" and main_id and cr.to_nurse == main_id),
                "current_nurse_name": cur_user.full_name if cur_user else None,
            }
        )

    return {
        "thread": _nurse_thread_meta(db, th, user),
        "cover_requests": cov_reqs_out,
        "messages": [
            {
                "id": m.id,
                "thread_id": m.thread_id,
                "sender_id": m.sender_id,
                "text": m.text,
                "created_at": m.created_at.isoformat(),
                "read_at": m.read_at.isoformat() if m.read_at else None,
            }
            for m in msgs
        ],
    }


@app.post("/nurse/threads/{thread_id}/messages", status_code=status.HTTP_201_CREATED)
def nurse_post_thread_message(
    thread_id: int,
    body: CreateNurseMessageBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    th = db.query(NurseThread).filter(NurseThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Thread not found")
    if user.id not in (th.nurse_a, th.nurse_b):
        raise HTTPException(status_code=403, detail="Access denied")
    _auto_close_nurse_threads(db, [th])
    if th.closed_at is not None:
        raise HTTPException(status_code=409, detail="This thread is closed")

    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Message text cannot be empty")
    if len(text_clean) > 2000:
        raise HTTPException(status_code=400, detail="Message text is too long (max 2000 characters)")

    since = datetime.now(timezone.utc) - timedelta(minutes=1)
    recent_count = (
        db.query(NurseMessage)
        .filter(NurseMessage.sender_id == user.id, NurseMessage.created_at >= since)
        .count()
    )
    if recent_count >= NURSE_CHAT_RATE_LIMIT_PER_MINUTE:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Rate limit exceeded. Please wait before sending more messages.",
        )

    msg = NurseMessage(thread_id=th.id, sender_id=user.id, text=text_clean)
    db.add(msg)
    th.deleted_by_nurse_a = False
    th.deleted_by_nurse_b = False
    recipient_id = th.nurse_b if user.id == th.nurse_a else th.nurse_a
    _notify(db, recipient_id, f"New message from {user.full_name} about a cover request.")
    db.commit()
    db.refresh(msg)
    return {
        "id": msg.id,
        "thread_id": msg.thread_id,
        "sender_id": msg.sender_id,
        "text": msg.text,
        "created_at": msg.created_at.isoformat(),
        "read_at": None,
    }


class DeleteNurseThreadsBody(BaseModel):
    thread_ids: list[int]


@app.post("/nurse/threads/delete")
def nurse_delete_threads(
    body: DeleteNurseThreadsBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Per-user soft delete of nurse-to-nurse chat threads. Preserves other nurse's copy and all clinical/visit records."""
    ids = list(dict.fromkeys(int(tid) for tid in (body.thread_ids or []) if tid is not None))
    if not ids:
        raise HTTPException(status_code=400, detail="thread_ids is required")

    threads = db.query(NurseThread).filter(NurseThread.id.in_(ids)).all()
    if len(threads) != len(ids):
        raise HTTPException(status_code=404, detail="One or more conversations were not found")

    for th in threads:
        if user.id not in (th.nurse_a, th.nurse_b):
            raise HTTPException(status_code=403, detail="Access denied")
        if user.id == th.nurse_a:
            th.deleted_by_nurse_a = True
        else:
            th.deleted_by_nurse_b = True

    db.commit()
    log_audit(
        db,
        action="nurse_threads_deleted",
        user_id=user.id,
        resource=f"nurse:{user.id}",
        details=f"thread_ids={ids}",
        ip_address=request.client.host if request.client else "",
    )
    return {"deleted_ids": ids}


# ── Charges Statement & Patient-to-VivoQuest Support Threads ─────────────────

def _resolve_charges_patient(db: Session, user: User, patient_id: int | None = None) -> Patient:
    if user.role.name == "patient":
        pat = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient record not found")
        return pat
    if user.role.name == "family":
        q = db.query(FamilyConsent).filter(
            FamilyConsent.family_user_id == user.id,
            FamilyConsent.is_active.is_(True),
        )
        if patient_id is not None:
            q = q.filter(FamilyConsent.patient_id == patient_id)
        consent = q.first()
        if not consent:
            raise HTTPException(status_code=403, detail="Access denied")
        if not getattr(consent, "can_view_charges", False):
            raise HTTPException(status_code=403, detail="Family member does not have permission to view charges")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
        return pat
    raise HTTPException(status_code=403, detail="Access denied")


def _build_visit_charge_entry(db: Session, v: Visit) -> dict:
    nurse = db.query(User).filter(User.id == v.nurse_id).first() if v.nurse_id else None
    nurse_first_name = (
        (nurse.full_name or "").strip().split()[0] if (nurse and nurse.full_name) else "Nurse"
    )
    visible_statuses = EXTRA_PENDING_STATUSES + EXTRA_CONFIRMED_STATUSES + ("WITHDRAWN",)
    visible_items = (
        db.query(VisitExtraItem)
        .filter(VisitExtraItem.visit_id == v.id, VisitExtraItem.status.in_(visible_statuses))
        .order_by(VisitExtraItem.id.asc())
        .all()
    )

    def _charge_item_dict(it: VisitExtraItem) -> dict:
        note = getattr(it, "patient_update_note", "") or ""
        if it.status == "WITHDRAWN" and not note:
            note = getattr(it, "admin_note", "") or ""
        return {
            "id": it.id,
            "name": it.name,
            "quantity": it.quantity,
            "unit_price": it.unit_price,
            "total": it.total,
            "original_total": getattr(it, "original_total", None),
            "status": it.status,
            "is_pending": it.status in EXTRA_PENDING_STATUSES,
            "is_withdrawn": it.status == "WITHDRAWN",
            "updated_by_vivoquest": bool(getattr(it, "updated_by_vivoquest", False)),
            "patient_update_note": note,
        }

    confirmed_items = [it for it in visible_items if it.status in EXTRA_CONFIRMED_STATUSES]
    pending_items = [it for it in visible_items if it.status in EXTRA_PENDING_STATUSES]
    items_out = [_charge_item_dict(it) for it in visible_items]
    approved_out = [_charge_item_dict(it) for it in confirmed_items]
    extras_subtotal = sum(it.total for it in confirmed_items)
    pending_subtotal = sum(it.total for it in pending_items)
    fixed_fee = (v.price or 0) if settings.show_fixed_fee_to_patient else None
    subtotal = extras_subtotal + (fixed_fee or 0)
    out = {
        "visit_id": v.id,
        "visit_date": v.visit_date,
        "original_visit_date": getattr(v, "original_visit_date", None),
        "visit_time": v.visit_time,
        "nurse_first_name": nurse_first_name,
        "items": items_out,
        "approved_extra_items": approved_out,
        "extras_subtotal": extras_subtotal,
        "pending_subtotal": pending_subtotal,
        "subtotal": subtotal,
        "status": getattr(v, "charges_status", "OPEN") or "OPEN",
        "settled_at": v.charges_settled_at.isoformat() if getattr(v, "charges_settled_at", None) else None,
        "settled_note": getattr(v, "charges_settled_note", "") or "",
    }
    if settings.show_fixed_fee_to_patient:
        out["fixed_visit_fee"] = fixed_fee
    return out


@app.get("/patient/charges")
def patient_get_charges_statement(
    scope: Literal["current", "history"] = "current",
    patient_id: int | None = None,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    pat = _resolve_charges_patient(db, user, patient_id=patient_id)
    episodes = (
        db.query(CareEpisode)
        .filter(CareEpisode.patient_id == pat.id)
        .order_by(CareEpisode.id.desc())
        .all()
    )
    ep_by_id = {ep.id: ep for ep in episodes}
    visits = (
        db.query(Visit)
        .filter(Visit.patient_id == pat.id, Visit.status != "CANCELLED")
        .order_by(Visit.visit_date.desc(), Visit.id.desc())
        .all()
    )

    grouped: dict[int, list[dict]] = {}
    for v in visits:
        ep_id = v.care_episode_id or 0
        ep = ep_by_id.get(ep_id)
        is_closed = bool(ep and ep.closed_at is not None)
        if scope == "current" and is_closed:
            continue
        if scope == "history" and not is_closed:
            continue
        entry = _build_visit_charge_entry(db, v)
        if not entry["items"] and not settings.show_fixed_fee_to_patient:
            continue
        grouped.setdefault(ep_id, []).append(entry)

    out_episodes = []
    for ep_id, v_entries in grouped.items():
        ep = ep_by_id.get(ep_id)
        out_episodes.append({
            "episode_id": ep_id,
            "started_at": ep.started_at.isoformat() if ep else None,
            "closed_at": ep.closed_at.isoformat() if (ep and ep.closed_at) else None,
            "episode_subtotal": sum(e["subtotal"] for e in v_entries),
            "visits": v_entries,
        })
    return {
        "patient_id": pat.id,
        "scope": scope,
        "show_fixed_fee": settings.show_fixed_fee_to_patient,
        "disclaimer": "VivoQuest does not process payments.",
        "episodes": out_episodes,
    }


@app.get("/patient/visits/{visit_id}/charges")
def patient_get_visit_charges(
    visit_id: int,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    pat = _resolve_charges_patient(db, user, patient_id=visit.patient_id)
    if visit.patient_id != pat.id:
        raise HTTPException(status_code=403, detail="Access denied")
    entry = _build_visit_charge_entry(db, visit)
    entry["disclaimer"] = "VivoQuest does not process payments."
    return entry


class SettleVisitChargesBody(BaseModel):
    status: Literal["OPEN", "SETTLED"] = "SETTLED"
    settled_at: str | None = None
    note: str = ""


@app.patch("/admin/visits/{visit_id}/charges/settle")
def admin_settle_visit_charges(
    visit_id: int,
    body: SettleVisitChargesBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    visit.charges_status = body.status
    if body.status == "SETTLED":
        if body.settled_at:
            try:
                visit.charges_settled_at = datetime.fromisoformat(body.settled_at.replace("Z", "+00:00"))
            except ValueError:
                raise HTTPException(status_code=422, detail="Invalid settled_at ISO timestamp")
        else:
            visit.charges_settled_at = datetime.now(timezone.utc)
    else:
        visit.charges_settled_at = None
    visit.charges_settled_note = (body.note or "").strip()
    db.commit()
    db.refresh(visit)
    log_audit(
        db,
        action="visit_charges_settled",
        user_id=admin.id,
        resource=f"visit:{visit.id}",
        details=f"status={visit.charges_status}, note={visit.charges_settled_note}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "charges_status": visit.charges_status,
        "settled_at": visit.charges_settled_at.isoformat() if visit.charges_settled_at else None,
        "settled_note": visit.charges_settled_note,
    }


def _create_visit_extra_charges_payment_link(
    db: Session,
    *,
    visit: Visit,
    total_rupees: int,
    actor: User,
    sender_label: str,
    ip_address: str,
) -> dict:
    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    pat_user = db.query(User).filter(User.id == patient.patient_user_id).first() if (patient and patient.patient_user_id) else None
    pat_name = (pat_user.full_name if pat_user else "") or f"Patient #{visit.patient_id}"
    pat_phone = (pat_user.phone if pat_user and pat_user.phone else "") or (getattr(patient, "emergency_contact_phone", "") or "9800000000")
    pat_email = (pat_user.email if pat_user and pat_user.email else "") or "patient@vivoquest.com"

    now = datetime.now(timezone.utc)
    gw = get_payment_gateway()
    gw_res = gw.create_payment_link(
        amount_paise=total_rupees * 100,
        reference_id=f"visit-{visit.id}-extras-{int(now.timestamp())}",
        description=f"VivoQuest Visit #{visit.id} Extra Charges",
        customer_name=pat_name,
        customer_phone=pat_phone,
        customer_email=pat_email,
        expire_by_epoch=int((now + timedelta(days=3)).timestamp()),
    )

    msg = (
        f"Extra charges payment link for Visit #{visit.id} (₹{total_rupees}): {gw_res.short_url} — "
        "Please pay via Razorpay / UPI QR to settle your visit charges."
    )
    if patient:
        th = (
            db.query(SupportThread)
            .filter(SupportThread.patient_id == patient.id, SupportThread.visit_id == visit.id, SupportThread.status == "OPEN")
            .order_by(SupportThread.id.desc())
            .first()
        )
        if not th:
            th = SupportThread(patient_id=patient.id, topic="EXTRA_CHARGES", visit_id=visit.id, status="OPEN")
            db.add(th)
            db.flush()
        db.add(SupportMessage(thread_id=th.id, sender=sender_label, sender_user_id=actor.id, text=msg))
        if patient.patient_user_id:
            _notify(db, patient.patient_user_id, msg)
        for fc in db.query(FamilyConsent).filter(FamilyConsent.patient_id == patient.id, FamilyConsent.is_active.is_(True)).all():
            if fc.family_user_id and fc.family_user_id != patient.patient_user_id:
                _notify(db, fc.family_user_id, msg)

    db.commit()
    log_audit(
        db,
        action="extra_charges_payment_link_sent",
        user_id=actor.id,
        resource=f"visit:{visit.id}",
        details=f"amount_rupees={total_rupees}, link_id={gw_res.link_id}",
        ip_address=ip_address,
    )
    return {
        "ok": True,
        "visit_id": visit.id,
        "amount_paise": total_rupees * 100,
        "amount_rupees": total_rupees,
        "payment_link_id": gw_res.link_id,
        "payment_url": gw_res.short_url,
        "provider": gw.provider_name,
    }


@app.post("/admin/visits/{visit_id}/extra-charges/payment-link")
def admin_generate_extra_charges_payment_link(
    visit_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Generate a Razorpay payment link / QR target for approved extra charges on a visit and send to patient app."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    items = (
        db.query(VisitExtraItem)
        .filter(
            VisitExtraItem.visit_id == visit.id,
            VisitExtraItem.status.in_(("CONFIRMED", "ADJUSTED", "APPROVED")),
        )
        .all()
    )
    total_rupees = sum(int(i.total or 0) for i in items)
    if total_rupees <= 0:
        raise HTTPException(status_code=422, detail="No confirmed extra charges due for this visit")

    return _create_visit_extra_charges_payment_link(
        db,
        visit=visit,
        total_rupees=total_rupees,
        actor=admin,
        sender_label="ADMIN",
        ip_address=request.client.host if request.client else "",
    )


class NurseExtraPayLinkBody(BaseModel):
    amount_rupees: int | None = Field(default=None, gt=0)


@app.post("/nurse/visits/{visit_id}/extra-charges/payment-link")
def nurse_generate_extra_charges_payment_link(
    visit_id: int,
    request: Request,
    body: NurseExtraPayLinkBody | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Generate a Razorpay payment link / QR code directly from the nurse visit form for extra charges."""
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Visit not assigned to you")

    items = (
        db.query(VisitExtraItem)
        .filter(
            VisitExtraItem.visit_id == visit.id,
            VisitExtraItem.status != "WITHDRAWN",
        )
        .all()
    )
    tests = (
        db.query(ExtraTest)
        .filter(ExtraTest.visit_id == visit.id, ExtraTest.price.isnot(None))
        .all()
    )
    computed_rupees = sum(int(i.total or 0) for i in items) + sum(int(t.price or 0) for t in tests)
    total_rupees = body.amount_rupees if (body and body.amount_rupees is not None) else computed_rupees
    if total_rupees <= 0:
        raise HTTPException(status_code=422, detail="No extra charges found for this visit")

    return _create_visit_extra_charges_payment_link(
        db,
        visit=visit,
        total_rupees=total_rupees,
        actor=user,
        sender_label="NURSE",
        ip_address=request.client.host if request.client else "",
    )


@app.get("/nurse/visits/{visit_id}/extra-charges/payment-status")
def nurse_get_extra_charges_payment_status(
    visit_id: int,
    request: Request,
    link_id: str | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Check whether extra charges on a visit have been paid via Razorpay."""
    _require_nursing_staff(db, user)
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="Visit not assigned to you")

    if visit.charges_status == "SETTLED":
        return {"ok": True, "visit_id": visit.id, "settled": True, "charges_status": "SETTLED"}

    if link_id:
        try:
            res = get_payment_gateway().get_status(link_id)
            if str(res.get("status") or "").lower() == "paid":
                visit.charges_status = "SETTLED"
                visit.charges_settled_at = datetime.now(timezone.utc)
                db.commit()
                log_audit(
                    db,
                    action="visit_extra_charges_settled_via_poll",
                    user_id=user.id,
                    resource=f"visit:{visit.id}",
                    details=f"link_id={link_id}",
                    ip_address=request.client.host if request.client else "",
                )
                return {"ok": True, "visit_id": visit.id, "settled": True, "charges_status": "SETTLED"}
        except Exception:
            pass

    return {
        "ok": True,
        "visit_id": visit.id,
        "settled": False,
        "charges_status": visit.charges_status or "OPEN",
    }


class ChargeQuestionBody(BaseModel):
    text: str


@app.post("/patient/charges/{item_id}/question", status_code=status.HTTP_201_CREATED)
def patient_ask_charge_question(
    item_id: int,
    body: ChargeQuestionBody,
    request: Request,
    user: User = Depends(require_roles("patient")),
    db: Session = Depends(get_db),
):
    pat = _resolve_charges_patient(db, user)
    item = db.query(VisitExtraItem).filter(VisitExtraItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Extra item not found")
    visit = db.query(Visit).filter(Visit.id == item.visit_id).first()
    if not visit or visit.patient_id != pat.id:
        raise HTTPException(status_code=403, detail="Access denied")
    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Question text cannot be empty")

    th = (
        db.query(SupportThread)
        .filter(
            SupportThread.patient_id == pat.id,
            SupportThread.linked_item_id == item.id,
            SupportThread.status == "OPEN",
        )
        .first()
    )
    if not th:
        th = SupportThread(
            patient_id=pat.id,
            topic="CHARGE",
            linked_item_id=item.id,
            visit_id=visit.id,
            status="OPEN",
        )
        db.add(th)
        db.flush()

    msg = SupportMessage(
        thread_id=th.id,
        sender="PATIENT",
        sender_user_id=user.id,
        text=text_clean,
    )
    db.add(msg)
    notify_admins(db, f"New charge question from Patient #{pat.id} (Visit #{visit.id}).")
    db.commit()
    db.refresh(th)
    db.refresh(msg)
    log_audit(
        db,
        action="charge_question_created",
        user_id=user.id,
        resource=f"support_thread:{th.id}",
        details=f"item_id={item.id}, visit_id={visit.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "thread_id": th.id,
        "topic": th.topic,
        "linked_item_id": th.linked_item_id,
        "visit_id": th.visit_id,
        "message": {
            "id": msg.id,
            "sender": msg.sender,
            "text": msg.text,
            "created_at": msg.created_at.isoformat(),
        },
    }


class CreateSupportMessageBody(BaseModel):
    topic: Literal["GENERAL", "CHARGE", "VISIT", "OTHER"] = "GENERAL"
    linked_item_id: int | None = None
    visit_id: int | None = None
    thread_id: int | None = None
    text: str


@app.post("/patient/support/messages", status_code=status.HTTP_201_CREATED)
def patient_send_support_message(
    body: CreateSupportMessageBody,
    request: Request,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Your access was ended by the patient")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
    else:
        pat = _resolve_charges_patient(db, user)
    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Message text cannot be empty")
    if len(text_clean) > 2000:
        raise HTTPException(status_code=400, detail="Message text is too long")

    th: SupportThread | None = None
    if body.thread_id is not None:
        th = db.query(SupportThread).filter(SupportThread.id == body.thread_id).first()
        if not th:
            raise HTTPException(status_code=404, detail="Support thread not found")
        if th.patient_id != pat.id:
            raise HTTPException(status_code=403, detail="Access denied")
        if th.status == "CLOSED":
            raise HTTPException(status_code=409, detail="This support thread is closed")
    else:
        th = SupportThread(
            patient_id=pat.id,
            topic=body.topic,
            linked_item_id=body.linked_item_id,
            visit_id=body.visit_id,
            status="OPEN",
        )
        db.add(th)
        db.flush()

    msg = SupportMessage(
        thread_id=th.id,
        sender="PATIENT",
        sender_user_id=user.id,
        text=text_clean,
    )
    db.add(msg)
    notify_admins(db, f"New support message from Patient #{pat.id} ({th.topic}).")
    db.commit()
    db.refresh(th)
    db.refresh(msg)
    log_audit(
        db,
        action="support_message_created",
        user_id=user.id,
        resource=f"support_thread:{th.id}",
        details=f"topic={th.topic}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "thread_id": th.id,
        "topic": th.topic,
        "status": th.status,
        "message": {
            "id": msg.id,
            "sender": msg.sender,
            "text": msg.text,
            "created_at": msg.created_at.isoformat(),
            "read_at": None,
        },
    }


@app.get("/patient/support/threads")
def patient_list_support_threads(
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Your access was ended by the patient")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
    else:
        pat = _resolve_charges_patient(db, user)
    rows = (
        db.query(SupportThread)
        .filter(SupportThread.patient_id == pat.id)
        .order_by(SupportThread.id.desc())
        .all()
    )
    out = []
    for th in rows:
        last_msg = (
            db.query(SupportMessage)
            .filter(SupportMessage.thread_id == th.id)
            .order_by(SupportMessage.id.desc())
            .first()
        )
        unread = (
            db.query(SupportMessage)
            .filter(
                SupportMessage.thread_id == th.id,
                SupportMessage.sender == "ADMIN",
                SupportMessage.read_at.is_(None),
            )
            .count()
        )
        out.append({
            "id": th.id,
            "topic": th.topic,
            "linked_item_id": th.linked_item_id,
            "visit_id": th.visit_id,
            "status": th.status,
            "created_at": th.created_at.isoformat(),
            "closed_at": th.closed_at.isoformat() if th.closed_at else None,
            "unread_count": unread,
            "last_message": {
                "id": last_msg.id,
                "sender": last_msg.sender,
                "text": last_msg.text,
                "created_at": last_msg.created_at.isoformat(),
            } if last_msg else None,
        })
    return out


@app.get("/patient/support/threads/{thread_id}")
def patient_get_support_thread(
    thread_id: int,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    if user.role.name == "family":
        consent = (
            db.query(FamilyConsent)
            .filter(FamilyConsent.family_user_id == user.id, FamilyConsent.is_active.is_(True))
            .first()
        )
        if not consent:
            raise HTTPException(status_code=403, detail="Your access was ended by the patient")
        pat = db.query(Patient).filter(Patient.id == consent.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
    else:
        pat = _resolve_charges_patient(db, user)
    th = db.query(SupportThread).filter(SupportThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Support thread not found")
    if th.patient_id != pat.id:
        raise HTTPException(status_code=403, detail="Access denied")
    now = datetime.now(timezone.utc)
    unread = (
        db.query(SupportMessage)
        .filter(
            SupportMessage.thread_id == th.id,
            SupportMessage.sender == "ADMIN",
            SupportMessage.read_at.is_(None),
        )
        .all()
    )
    if unread:
        for m in unread:
            m.read_at = now
        db.commit()
    msgs = (
        db.query(SupportMessage)
        .filter(SupportMessage.thread_id == th.id)
        .order_by(SupportMessage.id.asc())
        .all()
    )
    return {
        "thread": {
            "id": th.id,
            "topic": th.topic,
            "linked_item_id": th.linked_item_id,
            "visit_id": th.visit_id,
            "status": th.status,
            "created_at": th.created_at.isoformat(),
            "closed_at": th.closed_at.isoformat() if th.closed_at else None,
        },
        "messages": [
            {
                "id": m.id,
                "sender": m.sender,
                "text": m.text,
                "created_at": m.created_at.isoformat(),
                "read_at": m.read_at.isoformat() if m.read_at else None,
            }
            for m in msgs
        ],
    }


@app.get("/admin/support/threads")
def admin_list_support_threads(
    status_filter: str | None = Query(default=None, alias="status"),
    topic: str | None = None,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(SupportThread)
    if status_filter:
        q = q.filter(SupportThread.status == status_filter.upper())
    if topic:
        q = q.filter(SupportThread.topic == topic.upper())
    rows = q.order_by(SupportThread.id.desc()).all()
    out = []
    for th in rows:
        item = (
            db.query(VisitExtraItem).filter(VisitExtraItem.id == th.linked_item_id).first()
            if th.linked_item_id
            else None
        )
        last_msg = (
            db.query(SupportMessage)
            .filter(SupportMessage.thread_id == th.id)
            .order_by(SupportMessage.id.desc())
            .first()
        )
        out.append({
            "id": th.id,
            "patient_id": th.patient_id,
            "topic": th.topic,
            "linked_item_id": th.linked_item_id,
            "linked_item_context": {
                "id": item.id,
                "name": item.name,
                "total": item.total,
                "status": item.status,
                "admin_note": item.admin_note,
            } if item else None,
            "visit_id": th.visit_id,
            "status": th.status,
            "created_at": th.created_at.isoformat(),
            "closed_at": th.closed_at.isoformat() if th.closed_at else None,
            "last_message": {
                "id": last_msg.id,
                "sender": last_msg.sender,
                "text": last_msg.text,
                "created_at": last_msg.created_at.isoformat(),
            } if last_msg else None,
        })
    return out


@app.get("/admin/support/threads/{thread_id}")
def admin_get_support_thread(
    thread_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    th = db.query(SupportThread).filter(SupportThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Support thread not found")
    item = (
        db.query(VisitExtraItem).filter(VisitExtraItem.id == th.linked_item_id).first()
        if th.linked_item_id
        else None
    )
    msgs = (
        db.query(SupportMessage)
        .filter(SupportMessage.thread_id == th.id)
        .order_by(SupportMessage.id.asc())
        .all()
    )
    return {
        "thread": {
            "id": th.id,
            "patient_id": th.patient_id,
            "topic": th.topic,
            "linked_item_id": th.linked_item_id,
            "linked_item_context": {
                "id": item.id,
                "name": item.name,
                "total": item.total,
                "status": item.status,
                "admin_note": item.admin_note,
            } if item else None,
            "visit_id": th.visit_id,
            "status": th.status,
            "created_at": th.created_at.isoformat(),
            "closed_at": th.closed_at.isoformat() if th.closed_at else None,
        },
        "messages": [
            {
                "id": m.id,
                "sender": m.sender,
                "text": m.text,
                "created_at": m.created_at.isoformat(),
                "read_at": m.read_at.isoformat() if m.read_at else None,
            }
            for m in msgs
        ],
    }


class AdminSupportReplyBody(BaseModel):
    text: str


@app.post("/admin/support/threads/{thread_id}/reply", status_code=status.HTTP_201_CREATED)
def admin_reply_support_thread(
    thread_id: int,
    body: AdminSupportReplyBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    th = db.query(SupportThread).filter(SupportThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Support thread not found")
    if th.status == "CLOSED":
        raise HTTPException(status_code=409, detail="Support thread is closed")
    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Reply text cannot be empty")
    msg = SupportMessage(
        thread_id=th.id,
        sender="ADMIN",
        sender_user_id=admin.id,
        text=text_clean,
    )
    db.add(msg)
    pat = db.query(Patient).filter(Patient.id == th.patient_id).first()
    if pat and pat.patient_user_id:
        _notify(db, pat.patient_user_id, "New reply from VivoQuest Support.")
    db.commit()
    db.refresh(msg)
    log_audit(
        db,
        action="support_reply_sent",
        user_id=admin.id,
        resource=f"support_thread:{th.id}",
        details=f"patient_id={th.patient_id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": msg.id,
        "thread_id": msg.thread_id,
        "sender": msg.sender,
        "text": msg.text,
        "created_at": msg.created_at.isoformat(),
    }


@app.patch("/admin/support/threads/{thread_id}/close")
def admin_close_support_thread(
    thread_id: int,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    th = db.query(SupportThread).filter(SupportThread.id == thread_id).first()
    if not th:
        raise HTTPException(status_code=404, detail="Support thread not found")
    th.status = "CLOSED"
    th.closed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(th)
    log_audit(
        db,
        action="support_thread_closed",
        user_id=admin.id,
        resource=f"support_thread:{th.id}",
        details=f"patient_id={th.patient_id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": th.id,
        "status": th.status,
        "closed_at": th.closed_at.isoformat(),
    }


class AdminSettingsPatchBody(BaseModel):
    show_fixed_fee_to_patient: bool | None = None
    concern_retention_days: int | None = None


@app.get("/admin/settings")
def admin_get_settings(_admin: User = Depends(require_roles("admin"))):
    rzp_key = (settings.razorpay_key_id or "").strip()
    return {
        "show_fixed_fee_to_patient": bool(settings.show_fixed_fee_to_patient),
        "concern_retention_days": _CONCERN_RETENTION_DAYS,
        "payment_provider": settings.payment_provider,
        "razorpay_key_last4": rzp_key[-4:] if len(rzp_key) >= 4 else "",
    }


@app.patch("/admin/settings")
def admin_patch_settings(
    body: AdminSettingsPatchBody,
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    global _CONCERN_RETENTION_DAYS
    changes: list[str] = []
    if body.show_fixed_fee_to_patient is not None:
        old_fee = bool(settings.show_fixed_fee_to_patient)
        settings.show_fixed_fee_to_patient = bool(body.show_fixed_fee_to_patient)
        changes.append(f"show_fixed_fee_to_patient: {old_fee} -> {settings.show_fixed_fee_to_patient}")
    if body.concern_retention_days is not None:
        if body.concern_retention_days < 30 or body.concern_retention_days > 3650:
            raise HTTPException(status_code=400, detail="Retention days must be between 30 and 3650")
        old_ret = _CONCERN_RETENTION_DAYS
        _CONCERN_RETENTION_DAYS = int(body.concern_retention_days)
        changes.append(f"concern_retention_days: {old_ret} -> {_CONCERN_RETENTION_DAYS}")
    if changes:
        log_audit(
            db,
            action="admin_settings_updated",
            user_id=admin.id,
            resource="admin:settings",
            details="; ".join(changes),
            ip_address=_get_real_client_ip(request),
        )
    rzp_key = (settings.razorpay_key_id or "").strip()
    return {
        "show_fixed_fee_to_patient": bool(settings.show_fixed_fee_to_patient),
        "concern_retention_days": _CONCERN_RETENTION_DAYS,
        "payment_provider": settings.payment_provider,
        "razorpay_key_last4": rzp_key[-4:] if len(rzp_key) >= 4 else "",
    }


class NurseAdminChatBody(BaseModel):
    text: str


@app.get("/nurse/admin-chat")
def nurse_get_admin_chat(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Fetch messages between the current nurse and the VivoQuest admin team."""
    rows = (
        db.query(NurseAdminMessage)
        .filter(NurseAdminMessage.nurse_id == user.id)
        .order_by(NurseAdminMessage.id.asc())
        .all()
    )
    now = datetime.now(timezone.utc)
    changed = False
    for r in rows:
        if r.sender_role == "ADMIN" and r.read_at is None:
            r.read_at = now
            changed = True
    if changed:
        db.commit()
    return {
        "nurse_id": user.id,
        "messages": [
            {
                "id": r.id,
                "nurse_id": r.nurse_id,
                "sender_id": r.sender_id,
                "sender_role": r.sender_role,
                "text": r.text,
                "created_at": r.created_at.isoformat(),
                "read_at": r.read_at.isoformat() if r.read_at else None,
            }
            for r in rows
        ],
    }


@app.post("/nurse/admin-chat", status_code=status.HTTP_201_CREATED)
def nurse_post_admin_chat(
    body: NurseAdminChatBody,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Send a message from a nurse to the VivoQuest admin team."""
    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Message text cannot be empty")
    if len(text_clean) > 2000:
        raise HTTPException(status_code=400, detail="Message is too long (max 2000 characters)")

    msg = NurseAdminMessage(
        nurse_id=user.id,
        sender_id=user.id,
        sender_role="NURSE",
        text=text_clean,
    )
    db.add(msg)
    notify_admins(db, f"Message from {user.full_name}: {text_clean[:120]}")
    db.commit()
    db.refresh(msg)
    log_audit(
        db,
        action="nurse_admin_message_sent",
        user_id=user.id,
        resource=f"nurse:{user.id}",
        details=f"msg_id={msg.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "id": msg.id,
        "nurse_id": msg.nurse_id,
        "sender_id": msg.sender_id,
        "sender_role": msg.sender_role,
        "text": msg.text,
        "created_at": msg.created_at.isoformat(),
        "read_at": None,
    }


@app.get("/admin/nurse-chats/{nurse_id}")
def admin_get_nurse_chat(
    nurse_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(NurseAdminMessage)
        .filter(NurseAdminMessage.nurse_id == nurse_id)
        .order_by(NurseAdminMessage.id.asc())
        .all()
    )
    return {
        "nurse_id": nurse_id,
        "messages": [
            {
                "id": r.id,
                "nurse_id": r.nurse_id,
                "sender_id": r.sender_id,
                "sender_role": r.sender_role,
                "text": r.text,
                "created_at": r.created_at.isoformat(),
                "read_at": r.read_at.isoformat() if r.read_at else None,
            }
            for r in rows
        ],
    }


@app.post("/admin/nurse-chats/{nurse_id}", status_code=status.HTTP_201_CREATED)
def admin_post_nurse_chat(
    nurse_id: int,
    body: NurseAdminChatBody,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    text_clean = (body.text or "").strip()
    if not text_clean:
        raise HTTPException(status_code=400, detail="Message text cannot be empty")
    msg = NurseAdminMessage(
        nurse_id=nurse_id,
        sender_id=admin.id,
        sender_role="ADMIN",
        text=text_clean,
    )
    db.add(msg)
    _notify(db, nurse_id, f"Admin replied: {text_clean[:120]}")
    db.commit()
    db.refresh(msg)
    return {
        "id": msg.id,
        "nurse_id": msg.nurse_id,
        "sender_id": msg.sender_id,
        "sender_role": msg.sender_role,
        "text": msg.text,
        "created_at": msg.created_at.isoformat(),
        "read_at": None,
    }


@app.post("/admin/dev/seed-missing-test-reports")
def admin_seed_missing_test_reports(
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Development-only: create clearly labelled SYNTHETIC TEST DATA reports for completed test visits missing reports."""
    if settings.env == "production":
        raise HTTPException(status_code=403, detail="Not available in production")
    reported_vids = {row[0] for row in db.query(VisitReport.visit_id).all()}
    completed_visits = (
        db.query(Visit)
        .filter(Visit.status == "COMPLETED", Visit.id.notin_(reported_vids) if reported_vids else True)
        .all()
    )
    created_ids: list[int] = []
    for v in completed_visits:
        sub_id = v.nurse_id or admin.id
        snap = {
            "is_synthetic": True,
            "test_data_label": "SYNTHETIC TEST DATA",
            "notes": "SYNTHETIC TEST DATA — Sample report for development testing only.",
            "cleaned": {"notes": "SYNTHETIC TEST DATA"},
        }
        rep = VisitReport(
            visit_id=v.id,
            submitted_by=sub_id,
            is_synthetic=True,
            sync_status="SYNCED",
            report_json=json.dumps(snap),
        )
        db.add(rep)
        db.flush()
        db.add(
            VisitReportVersion(
                visit_report_id=rep.id,
                visit_id=v.id,
                version=1,
                snapshot_json=json.dumps(snap),
                submitted_by=sub_id,
                edit_reason="Synthetic dev test data",
            )
        )
        created_ids.append(v.id)
    db.commit()
    log_audit(
        db,
        action="dev_synthetic_reports_seeded",
        user_id=admin.id,
        resource="visit_reports",
        details=f"visit_ids={created_ids}",
        ip_address=request.client.host if request.client else "",
    )
    return {"seeded_visit_ids": created_ids, "count": len(created_ids)}


@app.delete("/admin/dev/cleanup-test-reports")
def admin_cleanup_test_reports(
    request: Request,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Development-only: remove all SYNTHETIC TEST DATA reports without touching real clinical reports."""
    if settings.env == "production":
        raise HTTPException(status_code=403, detail="Not available in production")
    syn_ids = [row[0] for row in db.query(VisitReport.id).filter(VisitReport.is_synthetic.is_(True)).all()]
    if syn_ids:
        db.query(VisitReportVersion).filter(VisitReportVersion.visit_report_id.in_(syn_ids)).delete(synchronize_session=False)
        db.query(VisitReport).filter(VisitReport.id.in_(syn_ids)).delete(synchronize_session=False)
        db.commit()
    log_audit(
        db,
        action="dev_synthetic_reports_cleaned",
        user_id=admin.id,
        resource="visit_reports",
        details=f"removed_count={len(syn_ids)}",
        ip_address=request.client.host if request.client else "",
    )
    return {"removed_count": len(syn_ids)}


@app.post("/nurse/visits/{visit_id}/remind-patient")
def nurse_remind_patient_visit(
    visit_id: int,
    request: Request,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Send a patient confirmation reminder for a visit waiting for patient acceptance (6h cooldown)."""
    visit = db.query(Visit).filter(Visit.id == visit_id).first()
    if not visit:
        raise HTTPException(status_code=404, detail="Visit not found")
    if visit.nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You can only remind patients for your own visits")
    if visit.status in ("COMPLETED", "CANCELLED", "CONFIRMED", "PATIENT_ACCEPTED") or (visit.nurse_accepted and visit.patient_accepted):
        raise HTTPException(status_code=409, detail="This visit does not need patient confirmation")

    now = datetime.now(timezone.utc)
    last_rem = getattr(visit, "last_patient_reminder_at", None)
    if last_rem is not None:
        if last_rem.tzinfo is None:
            last_rem = last_rem.replace(tzinfo=timezone.utc)
        if (now - last_rem) < timedelta(hours=6):
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Reminder already sent within the last 6 hours.",
            )

    patient = db.query(Patient).filter(Patient.id == visit.patient_id).first()
    if not patient or not patient.patient_user_id:
        raise HTTPException(status_code=400, detail="Patient account is not linked yet")

    friendly_d = _friendly_visit_date(visit.visit_date)
    _notify(
        db,
        patient.patient_user_id,
        f"Please confirm your visit on {friendly_d} · {visit.visit_time}.",
    )
    visit.last_patient_reminder_at = now
    db.commit()
    log_audit(
        db,
        action="nurse_sent_patient_reminder",
        user_id=user.id,
        resource=f"visit:{visit.id}",
        details=f"patient_id={patient.id}",
        ip_address=request.client.host if request.client else "",
    )
    return {
        "visit_id": visit.id,
        "reminded_at": now.isoformat(),
        "disabled_until": (now + timedelta(hours=6)).isoformat(),
    }


@app.post("/admin/cleanup/run")
def admin_run_cleanup_engine(
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Manually trigger the idempotent access cleanup and cover request expiry engine."""
    return run_access_cleanup_engine(db)


# ---------------------------------------------------------------------------
# Phase C: Broadcast Staff Requests, First-Accept-Wins, Admin Queue & Auto-Refund
# ---------------------------------------------------------------------------


class StaffOfferDeclineRequest(BaseModel):
    reason: str = ""


class ExtraCareMatchingConfigUpdate(BaseModel):
    matching_deadline_hours: int = Field(..., ge=1, le=23)
    reminder_after_minutes: int = Field(120, ge=1, le=720)
    max_reminders: int = Field(2, ge=0, le=2)
    service_areas: list[str] = Field(default_factory=lambda: ["Mumbai"])
    arrive_distance_threshold_m: int = Field(300, ge=50, le=5000)
    staff_response_timeout_minutes: int = Field(30, ge=5, le=240)
    max_hours_per_request: int = Field(24, ge=1, le=72)
    max_days_per_request: int = Field(30, ge=1, le=90)


@app.get("/staff/requests/open")
def list_open_staff_requests(
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Staff-only (nursing & non_nursing): list open broadcast Extra Care requests with area & net earnings only."""
    now = datetime.now(timezone.utc)
    offers = (
        db.query(StaffOffer)
        .filter(StaffOffer.staff_id == user.id, StaffOffer.status == "open")
        .order_by(StaffOffer.notified_at.desc())
        .all()
    )
    out = []
    marked_seen = False
    for o in offers:
        cr = db.query(CareRequest).filter(CareRequest.id == o.care_request_id).first()
        if not cr or cr.status != "matching":
            continue
        if cr.matching_deadline_at and cr.matching_deadline_at <= now:
            continue
        if not o.seen_at:
            o.seen_at = now
            marked_seen = True
        pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == cr.patient_id).first()
        area = pat_loc.label if (pat_loc and pat_loc.label) else "Service area"
        out.append(
            {
                "offer_id": o.id,
                "care_request_id": cr.id,
                "status": o.status,
                "staff_type": cr.staff_type,
                "care_type": cr.care_type,
                "start_date": cr.start_date,
                "start_time": cr.start_time,
                "duration_text": cr.duration_text,
                "duration_value": cr.duration_value,
                "duration_unit": cr.duration_unit,
                "gender_preference": cr.gender_preference,
                "area": area,
                "staff_amount_paise": o.staff_amount_paise,
                "currency": "INR",
                "notified_at": o.notified_at.isoformat() if o.notified_at else None,
            }
        )
    if marked_seen:
        db.commit()
    return out


@app.post("/staff/requests/{request_id}/accept")
def staff_accept_broadcast_request(
    request_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    return accept_care_request_by_staff(
        db,
        request_id,
        user,
        _create_visits_for_care_request,
        _get_or_create_patient_nurse_conversation,
    )


@app.post("/staff/requests/{request_id}/decline")
def staff_decline_broadcast_request(
    request_id: int,
    body: StaffOfferDeclineRequest | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    return decline_care_request_by_staff(db, request_id, user, reason=body.reason if body else "")


@app.post("/staff/care-requests/{request_id}/cancel")
def staff_cancel_accepted_care_request(
    request_id: int,
    body: StaffOfferDeclineRequest | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Assigned staff cancels after accepting -> reopen broadcast matching, notify patient neutrally."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.assigned_nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You are not assigned to this request")
    new_offers = handle_staff_cancel_after_accept(db, cr, user, reason=body.reason if body else "")
    return {
        "ok": True,
        "care_request_id": cr.id,
        "status": cr.status,
        "broadcast_count": len(new_offers),
    }


@app.get("/admin/extra-care-matching-config")
def admin_get_matching_config(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cfg = get_matching_config(db)
    db.commit()
    return {
        "matching_deadline_hours": cfg.matching_deadline_hours,
        "reminder_after_minutes": cfg.reminder_after_minutes,
        "max_reminders": cfg.max_reminders,
        "service_areas": get_configured_service_areas(cfg),
        "arrive_distance_threshold_m": int(getattr(cfg, "arrive_distance_threshold_m", 300) or 300),
        "staff_response_timeout_minutes": int(getattr(cfg, "staff_response_timeout_minutes", 30) or 30),
        "max_hours_per_request": int(getattr(cfg, "max_hours_per_request", 24) or 24),
        "max_days_per_request": int(getattr(cfg, "max_days_per_request", 30) or 30),
        "updated_at": cfg.updated_at.isoformat() if cfg.updated_at else None,
    }


@app.put("/admin/extra-care-matching-config")
def admin_update_matching_config(
    body: ExtraCareMatchingConfigUpdate,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cfg = get_matching_config(db)
    cfg.matching_deadline_hours = body.matching_deadline_hours
    cfg.reminder_after_minutes = body.reminder_after_minutes
    cfg.max_reminders = body.max_reminders
    clean_areas = [a.strip() for a in body.service_areas if a.strip()] or ["Mumbai"]
    cfg.service_areas_json = json.dumps(clean_areas)
    cfg.arrive_distance_threshold_m = body.arrive_distance_threshold_m
    cfg.staff_response_timeout_minutes = body.staff_response_timeout_minutes
    cfg.max_hours_per_request = body.max_hours_per_request
    cfg.max_days_per_request = body.max_days_per_request
    cfg.updated_by = admin.id
    db.commit()
    db.refresh(cfg)
    log_audit(
        db,
        action="extra_care_matching_config_updated",
        user_id=admin.id,
        resource="extra_care_matching_config",
        details=f"deadline={cfg.matching_deadline_hours}h, rem={cfg.reminder_after_minutes}m, timeout={cfg.staff_response_timeout_minutes}m, areas={clean_areas}",
    )
    return {
        "matching_deadline_hours": cfg.matching_deadline_hours,
        "reminder_after_minutes": cfg.reminder_after_minutes,
        "max_reminders": cfg.max_reminders,
        "service_areas": clean_areas,
        "arrive_distance_threshold_m": cfg.arrive_distance_threshold_m,
        "staff_response_timeout_minutes": cfg.staff_response_timeout_minutes,
        "max_hours_per_request": cfg.max_hours_per_request,
        "max_days_per_request": cfg.max_days_per_request,
        "updated_at": cfg.updated_at.isoformat() if cfg.updated_at else None,
    }


class PushTokenRegisterBody(BaseModel):
    token: str = Field(..., min_length=5, max_length=255)
    platform: str = Field("unknown", max_length=24)
    device_id: str = Field("", max_length=128)


class PushTokenRemoveBody(BaseModel):
    token: str | None = None
    device_id: str | None = None


@app.post("/auth/push-token")
@app.post("/staff/push-token")
def register_staff_push_token(
    body: PushTokenRegisterBody,
    user: User = Depends(require_roles("nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    tok = body.token.strip()
    existing = (
        db.query(DeviceToken)
        .filter(DeviceToken.user_id == user.id, DeviceToken.token == tok)
        .first()
    )
    if existing:
        existing.platform = body.platform or existing.platform
        existing.device_id = body.device_id or existing.device_id
        existing.updated_at = datetime.now(timezone.utc)
    else:
        db.add(
            DeviceToken(
                user_id=user.id,
                token=tok,
                platform=body.platform or "unknown",
                device_id=body.device_id or "",
            )
        )
    db.commit()
    return {"ok": True}


@app.delete("/auth/push-token")
@app.delete("/staff/push-token")
def remove_staff_push_token(
    body: PushTokenRemoveBody | None = None,
    user: User = Depends(require_roles("nurse", "patient", "family")),
    db: Session = Depends(get_db),
):
    q = db.query(DeviceToken).filter(DeviceToken.user_id == user.id)
    if body and body.token:
        q = q.filter(DeviceToken.token == body.token.strip())
    elif body and body.device_id:
        q = q.filter(DeviceToken.device_id == body.device_id.strip())
    deleted = q.delete(synchronize_session=False)
    db.commit()
    return {"ok": True, "deleted": deleted}


def _serialize_staff_care_job(db: Session, cr: CareRequest, staff_id: int, offer: StaffOffer | None = None) -> dict:
    """Privacy-preserving serializer for staff: hides patient name, exact address, and phone until accepted."""
    stage = map_care_request_stage(db, cr)
    is_accepted = stage in ("accepted", "in_progress", "completed") and cr.assigned_nurse_id == staff_id
    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pat_user = db.query(User).filter(User.id == pat.patient_user_id).first() if (pat and pat.patient_user_id) else None
    pat_loc = db.query(PatientLocation).filter(PatientLocation.patient_id == cr.patient_id).first()
    area = getattr(cr, "service_area", None) or (pat_loc.label if (pat_loc and pat_loc.label) else "Service area")
    patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
    _, computed_staff_paise = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)
    staff_amount_paise = offer.staff_amount_paise if (offer and offer.staff_amount_paise) else computed_staff_paise

    payload = {
        "care_request_id": cr.id,
        "offer_id": offer.id if offer else None,
        "stage": stage,
        "status": cr.status,
        "staff_type": cr.staff_type,
        "care_type": cr.care_type,
        "gender_preference": cr.gender_preference or "",
        "start_date": cr.start_date,
        "start_time": cr.start_time,
        "duration_text": cr.duration_text,
        "duration_value": cr.duration_value,
        "duration_unit": cr.duration_unit,
        "hours_per_day": getattr(cr, "hours_per_day", None) or 8,
        "note": getattr(cr, "translated_en", None) or getattr(cr, "note", None) or getattr(cr, "original_text", None) or "",
        "admin_message": getattr(cr, "admin_message", None) or "",
        "start_photo_data_url": getattr(cr, "start_photo_data_url", None),
        "completion_photo_data_url": getattr(cr, "completion_photo_data_url", None),
        "visit_summary": (
            json.loads(getattr(cr, "visit_summary_json", "{}") or "{}")
            if (getattr(cr, "visit_summary_json", None) or "").startswith("{")
            else {}
        ),
        "area": area,
        "staff_amount_paise": staff_amount_paise,
        "currency": "INR",
        "assignment_expires_at": cr.assignment_expires_at.isoformat() if getattr(cr, "assignment_expires_at", None) else None,
        "notified_at": offer.notified_at.isoformat() if (offer and offer.notified_at) else (cr.assigned_nurse_at.isoformat() if cr.assigned_nurse_at else None),
        "patient_name": None,
        "patient_address": None,
        "patient_phone": None,
    }
    if is_accepted and pat:
        meta_name, meta_addr = get_patient_meta(pat)
        payload["patient_id"] = pat.id
        payload["patient_name"] = (
            (pat_user.full_name if (pat_user and pat_user.full_name) else "")
            or (meta_name if meta_name and not meta_name.startswith("Patient #") else "")
            or f"Patient #{pat.id}"
        )
        addr_parts = [
            p.strip()
            for p in [
                pat_loc.label if (pat_loc and pat_loc.label) else "",
                meta_addr if isinstance(meta_addr, str) else "",
                getattr(pat, "service_zone", "") or "",
                getattr(pat, "city", "") or "",
            ]
            if isinstance(p, str) and p.strip()
        ]
        # Deduplicate preserving order
        seen_addr: list[str] = []
        for part in addr_parts:
            if not any(part.lower() in s.lower() for s in seen_addr):
                seen_addr.append(part)
        payload["patient_address"] = ", ".join(seen_addr) if seen_addr else area
        payload["patient_phone"] = (
            (pat_user.phone if (pat_user and pat_user.phone) else "")
            or getattr(pat, "emergency_contact_phone", "")
            or ""
        )
        payload["patient_lat"] = pat_loc.home_lat if pat_loc else None
        payload["patient_lng"] = pat_loc.home_lng if pat_loc else None
    return payload


@app.get("/staff/care-requests")
def list_staff_my_care_jobs(
    tab: Literal["pending", "accepted", "done"] = Query("pending"),
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Staff-only (nursing & non_nursing): My extra-care jobs grouped by pending, accepted, done."""
    rows = (
        db.query(CareRequest)
        .filter(
            (CareRequest.assigned_nurse_id == user.id)
            | (
                CareRequest.id.in_(
                    db.query(StaffOffer.care_request_id).filter(
                        StaffOffer.staff_id == user.id,
                        StaffOffer.status == "open",
                    )
                )
            )
        )
        .order_by(CareRequest.id.desc())
        .limit(100)
        .all()
    )
    out = []
    for cr in rows:
        stage = map_care_request_stage(db, cr)
        offer = (
            db.query(StaffOffer)
            .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == user.id)
            .first()
        )
        if tab == "pending":
            if (stage == "assigned" and cr.assigned_nurse_id == user.id) or (
                stage == "paid" and offer and offer.status == "open"
            ):
                out.append(_serialize_staff_care_job(db, cr, user.id, offer))
        elif tab == "accepted":
            if stage in ("accepted", "in_progress") and cr.assigned_nurse_id == user.id:
                out.append(_serialize_staff_care_job(db, cr, user.id, offer))
        elif tab == "done":
            if stage in ("completed", "cancelled", "refunded") and cr.assigned_nurse_id == user.id:
                if cr.completed_at and cr.completed_at < datetime.now(timezone.utc) - timedelta(hours=24):
                    continue
                out.append(_serialize_staff_care_job(db, cr, user.id, offer))
    return out


@app.post("/staff/care-requests/{request_id}/accept")
def staff_accept_care_request_v2(
    request_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    return accept_care_request_by_staff(
        db,
        request_id,
        user,
        _create_visits_for_care_request,
        _get_or_create_patient_nurse_conversation,
    )


@app.post("/staff/care-requests/{request_id}/decline")
def staff_decline_care_request_v2(
    request_id: int,
    body: StaffOfferDeclineRequest | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    return decline_care_request_by_staff(db, request_id, user, reason=body.reason if body else "")


class StaffStartCareJobBody(BaseModel):
    start_photo_data_url: str | None = None
    start_photo_2_data_url: str | None = None
    start_photo_taken_at: str = Field(default="", max_length=64)
    start_photo_2_taken_at: str = Field(default="", max_length=64)
    patient_age: str = Field(default="", max_length=16)
    patient_gender: str = Field(default="", max_length=32)
    health_overview: str = Field(default="", max_length=500)
    disease_details: str = Field(default="", max_length=500)
    needs_extra_care: str = Field(default="", max_length=200)
    start_notes: str = Field(default="", max_length=1000)


@app.post("/staff/care-requests/{request_id}/start")
def staff_start_care_request(
    request_id: int,
    body: StaffStartCareJobBody | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Assigned staff starts visit with optional start photo & patient health overview -> notifies patient & family safely."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.assigned_nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    stage = map_care_request_stage(db, cr)
    if stage != "accepted":
        raise HTTPException(status_code=400, detail=f"Cannot start from stage {stage}")
    now = datetime.now(timezone.utc)
    cr.status = "in_progress"
    cr.started_at = now
    if body:
        if body.start_photo_data_url and body.start_photo_data_url.startswith("data:image/"):
            cr.start_photo_data_url = body.start_photo_data_url[:3_000_000]
        try:
            summary = json.loads(getattr(cr, "visit_summary_json", "{}") or "{}")
            if not isinstance(summary, dict):
                summary = {}
        except Exception:
            summary = {}
        if body.patient_age.strip():
            summary["patient_age"] = body.patient_age.strip()
        if body.patient_gender.strip():
            summary["patient_gender"] = body.patient_gender.strip()
        if body.health_overview.strip():
            summary["health_overview"] = body.health_overview.strip()
        if body.disease_details.strip():
            summary["disease_details"] = body.disease_details.strip()
        if body.needs_extra_care.strip():
            summary["needs_extra_care"] = body.needs_extra_care.strip()
        if body.start_notes.strip():
            summary["start_notes"] = body.start_notes.strip()
        if body.start_photo_taken_at.strip():
            summary["start_photo_taken_at"] = body.start_photo_taken_at.strip()
        elif body.start_photo_data_url:
            summary["start_photo_taken_at"] = now.astimezone(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p")
        if body.start_photo_2_data_url and body.start_photo_2_data_url.startswith("data:image/"):
            summary["start_photo_2_data_url"] = body.start_photo_2_data_url[:3_000_000]
            summary["start_photo_2_taken_at"] = (
                body.start_photo_2_taken_at.strip()
                or now.astimezone(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p")
            )
        summary["started_at_iso"] = now.isoformat()
        cr.visit_summary_json = json.dumps(summary)
    cr.updated_at = now
    try:
        vids = json.loads(cr.confirmed_visit_ids_json or "[]")
    except Exception:
        vids = []
    if vids:
        db.query(Visit).filter(Visit.id.in_(vids), Visit.status.notin_(("COMPLETED", "CANCELLED"))).update(
            {"status": "IN_PROGRESS", "updated_at": now}, synchronize_session=False
        )
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"Your care provider has started Extra Care request #{cr.id}.",
        "VivoQuest",
        "Your care provider has started the visit. Open VivoQuest.",
        cr.id,
    )
    log_audit(db, action="extra_care_started", user_id=user.id, resource=f"care_request:{cr.id}", details="in_progress")
    db.commit()
    return {"ok": True, "care_request_id": cr.id, "stage": "in_progress"}


class StaffCompleteCareJobBody(BaseModel):
    care_notes: str = Field(default="", max_length=2000)
    completion_photo_data_url: str | None = None
    completion_photo_2_data_url: str | None = None
    completion_photo_taken_at: str = Field(default="", max_length=64)
    completion_photo_2_taken_at: str = Field(default="", max_length=64)
    stay_duration_text: str = Field(default="", max_length=100)
    final_health_status: str = Field(default="", max_length=500)
    visit_feedback: str = Field(default="", max_length=1000)


@app.post("/staff/care-requests/{request_id}/complete")
def staff_complete_care_request(
    request_id: int,
    body: StaffCompleteCareJobBody | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Assigned staff completes care job with stay duration, health summary, feedback & live photos."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.assigned_nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    stage = map_care_request_stage(db, cr)
    if stage not in ("accepted", "in_progress"):
        raise HTTPException(status_code=400, detail=f"Cannot complete from stage {stage}")
    now = datetime.now(timezone.utc)
    cr.status = "completed"
    cr.completed_at = now
    try:
        summary = json.loads(getattr(cr, "visit_summary_json", "{}") or "{}")
        if not isinstance(summary, dict):
            summary = {}
    except Exception:
        summary = {}
    if body:
        if body.care_notes.strip():
            cr.staff_care_notes = body.care_notes.strip()
        if body.completion_photo_data_url and body.completion_photo_data_url.startswith("data:image/"):
            cr.completion_photo_data_url = body.completion_photo_data_url[:3_000_000]
            summary["completion_photo_taken_at"] = (
                body.completion_photo_taken_at.strip()
                or now.astimezone(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p")
            )
        if body.stay_duration_text.strip():
            summary["stay_duration_text"] = body.stay_duration_text.strip()
        if body.final_health_status.strip():
            summary["final_health_status"] = body.final_health_status.strip()
        if body.visit_feedback.strip():
            summary["visit_feedback"] = body.visit_feedback.strip()
        if body.completion_photo_2_data_url and body.completion_photo_2_data_url.startswith("data:image/"):
            summary["completion_photo_2_data_url"] = body.completion_photo_2_data_url[:3_000_000]
            summary["completion_photo_2_taken_at"] = (
                body.completion_photo_2_taken_at.strip()
                or now.astimezone(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p")
            )
    summary["completed_at_iso"] = now.isoformat()
    cr.visit_summary_json = json.dumps(summary)
    cr.updated_at = now
    try:
        vids = json.loads(cr.confirmed_visit_ids_json or "[]")
    except Exception:
        vids = []
    if vids:
        db.query(Visit).filter(Visit.id.in_(vids), Visit.status != "CANCELLED").update(
            {"status": "COMPLETED", "completed_at": now, "updated_at": now}, synchronize_session=False
        )
        # Ensure VisitReport exists so nurse/admin PDF download (/visits/{id}/report/pdf) works
        for vid in vids:
            existing_rep = db.query(VisitReport).filter(VisitReport.visit_id == vid).first()
            if not existing_rep:
                rep_payload = {
                    "nurse_name": user.full_name,
                    "vitals": [],
                    "answers": [
                        {"question": "Health Overview", "answer": summary.get("health_overview", "") or summary.get("final_health_status", "")},
                        {"question": "Disease / Condition", "answer": summary.get("disease_details", "") or "None reported"},
                        {"question": "Stay Duration", "answer": summary.get("stay_duration_text", cr.duration_text or "")},
                        {"question": "Final Health Status", "answer": summary.get("final_health_status", "")},
                    ],
                    "notes": summary.get("visit_feedback", "") or cr.staff_care_notes or "",
                    "photo_urls": [
                        p for p in [
                            cr.start_photo_data_url,
                            summary.get("start_photo_2_data_url"),
                            cr.completion_photo_data_url,
                            summary.get("completion_photo_2_data_url"),
                        ] if p
                    ],
                }
                db.add(
                    VisitReport(
                        visit_id=vid,
                        submitted_by=user.id,
                        version=1,
                        sync_status="SYNCED",
                        report_json=json.dumps(rep_payload),
                    )
                )
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"Your Extra Care visit #{cr.id} is completed.",
        "VivoQuest",
        "Your care visit is completed.",
        cr.id,
    )
    log_audit(db, action="extra_care_completed", user_id=user.id, resource=f"care_request:{cr.id}", details="completed")
    db.commit()
    return {"ok": True, "care_request_id": cr.id, "stage": "completed"}


class StaffEditCareReportBody(BaseModel):
    stay_duration_text: str = Field(default="", max_length=100)
    final_health_status: str = Field(default="", max_length=500)
    visit_feedback: str = Field(default="", max_length=1000)
    care_notes: str = Field(default="", max_length=2000)


@app.patch("/staff/care-requests/{request_id}/edit-report")
def staff_edit_completed_care_report(
    request_id: int,
    body: StaffEditCareReportBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Allow assigned nurse to edit completed visit report within 24 hours of completion."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.assigned_nurse_id != user.id:
        raise HTTPException(status_code=403, detail="You are not assigned to this job")
    if cr.status != "completed" or not cr.completed_at:
        raise HTTPException(status_code=400, detail="Visit is not completed yet")
    now = datetime.now(timezone.utc)
    if cr.completed_at < now - timedelta(hours=24):
        raise HTTPException(status_code=403, detail="24-hour edit window has expired")
    try:
        summary = json.loads(getattr(cr, "visit_summary_json", "{}") or "{}")
        if not isinstance(summary, dict):
            summary = {}
    except Exception:
        summary = {}
    if body.stay_duration_text.strip():
        summary["stay_duration_text"] = body.stay_duration_text.strip()
    if body.final_health_status.strip():
        summary["final_health_status"] = body.final_health_status.strip()
    if body.visit_feedback.strip():
        summary["visit_feedback"] = body.visit_feedback.strip()
    if body.care_notes.strip():
        cr.staff_care_notes = body.care_notes.strip()
    summary["edited_at_iso"] = now.isoformat()
    cr.visit_summary_json = json.dumps(summary)
    cr.updated_at = now
    db.commit()
    return {"ok": True, "care_request_id": cr.id}


@app.get("/admin/extra-care-requests/{request_id}/report.pdf")
def admin_download_extra_care_report_pdf(
    request_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Download a formatted PDF report of an Extra Care visit (with start/end forms, feedback & live photos)."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    pat = db.query(Patient).filter(Patient.id == cr.patient_id).first()
    pat_user = db.query(User).filter(User.id == pat.patient_user_id).first() if (pat and pat.patient_user_id) else None
    pat_name = (pat_user.full_name if pat_user else None) or f"Patient #{cr.patient_id}"
    nurse = db.query(User).filter(User.id == cr.assigned_nurse_id).first() if cr.assigned_nurse_id else None
    try:
        summary = json.loads(getattr(cr, "visit_summary_json", "{}") or "{}")
        if not isinstance(summary, dict):
            summary = {}
    except Exception:
        summary = {}

    age_val: int | None = None
    try:
        if summary.get("patient_age"):
            age_val = int(str(summary["patient_age"]).strip())
    except Exception:
        age_val = None

    answers = [
        {"question": "Care Type & Schedule", "answer": f"{cr.care_type} · {cr.start_date} {cr.start_time} ({cr.duration_text})"},
        {"question": "Patient Request", "answer": cr.translated_en or cr.note or cr.original_text or "—"},
        {"question": "Start Health Overview", "answer": summary.get("health_overview", "—")},
        {"question": "Disease / Condition", "answer": summary.get("disease_details", "None reported")},
        {"question": "Extra Care Needed", "answer": summary.get("needs_extra_care", "—")},
        {"question": "Time Stayed", "answer": summary.get("stay_duration_text", cr.duration_text or "—")},
        {"question": "Final Health Status", "answer": summary.get("final_health_status", "—")},
        {"question": "Start Photo Time", "answer": summary.get("start_photo_taken_at", "—")},
        {"question": "Completion Photo Time", "answer": summary.get("completion_photo_taken_at", "—")},
    ]
    photo_blobs: list[tuple[str, bytes]] = []
    for p_url in [
        cr.start_photo_data_url,
        summary.get("start_photo_2_data_url"),
        cr.completion_photo_data_url,
        summary.get("completion_photo_2_data_url"),
    ]:
        if isinstance(p_url, str) and "base64," in p_url:
            try:
                mime = p_url.split(":", 1)[1].split(";", 1)[0] if ":" in p_url and ";" in p_url else "image/jpeg"
                photo_blobs.append((mime, base64.b64decode(p_url.split("base64,", 1)[1])))
            except Exception:
                pass

    pdf_bytes = build_visit_report_pdf(
        visit_id=cr.id,
        visit_number=1,
        visit_total=1,
        patient_id=cr.patient_id,
        patient_name=pat_name,
        patient_age=age_val,
        patient_sex=summary.get("patient_gender", ""),
        visit_date=cr.start_date,
        visit_time=cr.start_time,
        nurse_name=nurse.full_name if nurse else "Assigned Nurse",
        treating_doctor="",
        doctor_review_status="",
        follow_up_date=None,
        completed_at=cr.completed_at.isoformat() if cr.completed_at else None,
        vitals=[],
        comparisons=[],
        answers=answers,
        notes=summary.get("visit_feedback", "") or cr.staff_care_notes or "",
        photo_count=len(photo_blobs),
        photo_blobs=photo_blobs,
        extra_tests=[],
        metrics={},
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="VivoQuest_ExtraCare_{cr.id}_Report.pdf"'},
    )


class StaffTransferCareJobBody(BaseModel):
    target_staff_id: int
    reason: str = Field(default="", max_length=500)


@app.get("/staff/care-requests/{request_id}/colleagues")
def staff_list_colleagues_for_transfer(
    request_id: int,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """List other active area nurses so an assigned nurse can transfer a visit if unable to attend."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    rows = get_matching_staff_for_care_request(db, cr, sort_by="name", availability="all")
    return [r for r in rows if r["id"] != user.id]


@app.post("/staff/care-requests/{request_id}/transfer")
def staff_transfer_care_request(
    request_id: int,
    body: StaffTransferCareJobBody,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Allow an assigned/offered nurse who cannot attend to assign/transfer the request to another nurse."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.assigned_nurse_id != user.id:
        offer = (
            db.query(StaffOffer)
            .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == user.id, StaffOffer.status == "open")
            .first()
        )
        if not offer:
            raise HTTPException(status_code=403, detail="You are not assigned to this request")
    if body.target_staff_id == user.id:
        raise HTTPException(status_code=400, detail="Please choose another nurse")

    target = (
        db.query(User)
        .join(Role, User.role_id == Role.id)
        .filter(User.id == body.target_staff_id, Role.name == "nurse", User.is_active.is_(True))
        .first()
    )
    if not target:
        raise HTTPException(status_code=404, detail="Target nurse not found or inactive")

    now = datetime.now(timezone.utc)
    # Close current nurse's open offer if any
    db.query(StaffOffer).filter(
        StaffOffer.care_request_id == cr.id,
        StaffOffer.staff_id == user.id,
        StaffOffer.status == "open",
    ).update({"status": "declined", "responded_at": now}, synchronize_session=False)

    # Cancel any confirmed visits if previously accepted and reset to assigned for target nurse
    try:
        vids = json.loads(cr.confirmed_visit_ids_json or "[]")
    except Exception:
        vids = []
    if vids:
        db.query(Visit).filter(Visit.id.in_(vids), Visit.status != "COMPLETED").update(
            {"nurse_id": target.id, "updated_at": now}, synchronize_session=False
        )

    cr.assigned_nurse_id = target.id
    cr.assigned_nurse_at = now
    cr.status = "assigned"
    cr.assignment_expires_at = now + timedelta(minutes=30)
    cr.admin_message = f"Transferred by {user.full_name}" + (f": {body.reason.strip()}" if body.reason.strip() else "")
    cr.updated_at = now

    # Ensure StaffOffer exists for target nurse
    target_offer = (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.staff_id == target.id)
        .first()
    )
    if not target_offer:
        patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
        _, staff_amt = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)
        db.add(
            StaffOffer(
                care_request_id=cr.id,
                staff_id=target.id,
                status="open",
                staff_amount_paise=staff_amt,
                notified_at=now,
            )
        )
    else:
        target_offer.status = "open"
        target_offer.notified_at = now

    _notify(
        db,
        target.id,
        f"{user.full_name} transferred Extra Care request #{cr.id} ({cr.start_date} {cr.start_time}) to you. Open VivoQuest to accept.",
    )
    _notify_admins(
        db,
        f"Extra Care #{cr.id} transferred by {user.full_name} to {target.full_name}.",
    )
    log_audit(db, action="extra_care_transferred", user_id=user.id, resource=f"care_request:{cr.id}", details=f"to={target.id}")
    db.commit()
    return {"ok": True, "care_request_id": cr.id, "assigned_nurse_id": target.id, "assigned_nurse_name": target.full_name}


class StaffContactAdminBody(BaseModel):
    reason: str = Field(default="", max_length=500)


@app.post("/staff/care-requests/{request_id}/contact-admin")
def staff_contact_admin_for_care_request(
    request_id: int,
    body: StaffContactAdminBody | None = None,
    user: User = Depends(require_roles("nurse")),
    db: Session = Depends(get_db),
):
    """Allow an assigned nurse who cannot attend to alert Admin for cover/reassignment."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    reason_txt = (body.reason.strip() if body and body.reason else "") or "Urgent personal emergency — cannot attend"
    _notify_admins(
        db,
        f"[COVER NEEDED] {user.full_name} cannot attend Extra Care #{cr.id} ({cr.start_date} {cr.start_time}): {reason_txt}",
    )
    cr.admin_message = f"{user.full_name} requested admin cover: {reason_txt}"
    cr.updated_at = datetime.now(timezone.utc)
    linked_visits = (
        db.query(Visit)
        .filter(Visit.care_request_id == cr.id, Visit.status.notin_(("COMPLETED", "CANCELLED")))
        .all()
    )
    for lv in linked_visits:
        lv.cover_needed = True
        lv.change_reason = reason_txt
    log_audit(db, action="extra_care_nurse_contact_admin", user_id=user.id, resource=f"care_request:{cr.id}", details=reason_txt)
    db.commit()
    return {"ok": True, "care_request_id": cr.id}


class AdminAssignStaffBody(BaseModel):
    staff_id: int
    admin_message: str = ""


class AdminCancelExtraCareBody(BaseModel):
    reason: str = ""


@app.get("/admin/extra-care-requests")
def admin_list_extra_care_matching_requests(
    stage: str | None = Query(default=None),
    care_type: str | None = Query(default=None),
    gender: str | None = Query(default=None),
    date_filter: str | None = Query(default=None),
    area: str | None = Query(default=None),
    q: str | None = Query(default=None),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cfg = get_matching_config(db)
    rows = db.query(CareRequest).order_by(CareRequest.id.desc()).limit(200).all()
    _sync_patient_assigned_nurse_to_visits(db)
    now_ist = datetime.now(CLINIC_TZ)
    today_ist = now_ist.date()
    week_end_ist = today_ist + timedelta(days=7)

    counts = {
        "requested": 0,
        "quote_sent": 0,
        "awaiting_payment": 0,
        "paid": 0,
        "assigned": 0,
        "in_progress": 0,
        "completed": 0,
        "cancelled_refunded": 0,
    }

    q_low = (q or "").strip().lower()
    items = []
    for cr in rows:
        st = map_care_request_stage(db, cr)
        if st == "requested":
            counts["requested"] += 1
        elif st == "quote_sent":
            counts["quote_sent"] += 1
        elif st == "awaiting_payment":
            counts["awaiting_payment"] += 1
        elif st in ("paid", "unmatched"):
            counts["paid"] += 1
        elif st in ("assigned", "accepted"):
            counts["assigned"] += 1
        elif st == "in_progress":
            counts["in_progress"] += 1
        elif st == "completed":
            counts["completed"] += 1
        elif st in ("cancelled", "refunded"):
            counts["cancelled_refunded"] += 1

        if stage:
            if stage == "cancelled_refunded":
                if st not in ("cancelled", "refunded"):
                    continue
            elif stage == "paid":
                if st not in ("paid", "unmatched"):
                    continue
            elif stage == "assigned":
                if st not in ("assigned", "accepted"):
                    continue
            elif st != stage:
                continue

        if care_type and care_type != "all" and (cr.staff_type or "nursing").lower() != care_type.lower():
            continue
        if gender and gender != "all" and (cr.gender_preference or "any").lower() != gender.lower():
            continue
        cr_area = getattr(cr, "service_area", None) or "Mumbai"
        if area and area != "all" and cr_area.lower() != area.lower():
            continue
        if date_filter and date_filter != "all":
            try:
                cr_d = date.fromisoformat(cr.start_date)
                if date_filter == "today" and cr_d != today_ist:
                    continue
                if date_filter == "this_week" and not (today_ist <= cr_d <= week_end_ist):
                    continue
            except ValueError:
                pass

        base = _serialize_care_request(db, cr, include_price=True)
        pat_name = base.get("patient_name") or f"Patient #{cr.patient_id}"
        parts = [p for p in pat_name.split() if p]
        pat_short = parts[0] if len(parts) <= 1 else f"{parts[0]} {parts[1][0].upper()}."

        if q_low and q_low not in pat_name.lower() and q_low not in f"#{cr.id}" and q_low not in str(cr.id):
            continue

        # Starts within 3 hours check (IST)
        starts_in_hours: float | None = None
        is_urgent = False
        try:
            start_utc = _parse_start_dt(cr.start_date, cr.start_time)
            diff_h = (start_utc - now_ist.astimezone(timezone.utc)).total_seconds() / 3600.0
            starts_in_hours = round(diff_h, 1)
            if 0 <= diff_h <= 3.0 and st in ("requested", "quote_sent", "awaiting_payment", "paid", "assigned", "unmatched"):
                is_urgent = True
        except Exception:
            pass

        patient_price_paise = getattr(cr, "price_total_paise", None) or ((cr.price_total or 0) * 100)
        fee_pct, staff_amount_paise = compute_staff_amount_paise(db, cr.staff_type, patient_price_paise)
        platform_fee_paise = (patient_price_paise - staff_amount_paise) if fee_pct is not None else None
        offers = (
            db.query(StaffOffer)
            .filter(StaffOffer.care_request_id == cr.id)
            .order_by(StaffOffer.notified_at.asc(), StaffOffer.id.asc())
            .all()
        )
        staff_ids = list({o.staff_id for o in offers})
        staff_map = (
            {u.id: u.full_name for u in db.query(User).filter(User.id.in_(staff_ids)).all()}
            if staff_ids
            else {}
        )
        accepted_offer = next((o for o in offers if o.status == "accepted"), None)
        pay = (
            db.query(ExtraCarePayment)
            .filter(ExtraCarePayment.care_request_id == cr.id)
            .order_by(ExtraCarePayment.id.desc())
            .first()
        )
        pat_row = db.query(Patient).filter(Patient.id == cr.patient_id).first()
        pat_u_row = (
            db.query(User).filter(User.id == pat_row.patient_user_id).first()
            if (pat_row and pat_row.patient_user_id)
            else None
        )
        pat_phone = (pat_u_row.phone if (pat_u_row and pat_u_row.phone) else (pat_row.emergency_contact_phone if pat_row else "")) or ""
        items.append(
            {
                **base,
                "stage": st,
                "patient_short_name": pat_short,
                "patient_phone": pat_phone,
                "service_area": cr_area,
                "starts_in_hours": starts_in_hours,
                "is_urgent": is_urgent,
                "patient_price_paise": patient_price_paise,
                "platform_fee_percent": fee_pct,
                "platform_fee_paise": platform_fee_paise,
                "staff_amount_paise": staff_amount_paise,
                "gateway_refund_id": pay.gateway_refund_id if pay else "",
                "notified_count": len(offers),
                "seen_count": sum(1 for o in offers if o.seen_at is not None),
                "accepted_by_name": staff_map.get(accepted_offer.staff_id) if accepted_offer else base.get("matched_staff_name"),
                "accepted_at": accepted_offer.responded_at.isoformat() if (accepted_offer and accepted_offer.responded_at) else base.get("accepted_at"),
                "reminder_count": getattr(cr, "reminder_count", 0) or 0,
                "offers": [
                    {
                        "id": o.id,
                        "staff_id": o.staff_id,
                        "staff_name": staff_map.get(o.staff_id, f"Staff #{o.staff_id}"),
                        "status": o.status,
                        "staff_amount_paise": o.staff_amount_paise,
                        "notified_at": o.notified_at.isoformat() if o.notified_at else None,
                        "seen_at": o.seen_at.isoformat() if o.seen_at else None,
                        "responded_at": o.responded_at.isoformat() if o.responded_at else None,
                        "decline_reason": o.decline_reason,
                    }
                    for o in offers
                ],
            }
        )
    return {
        "items": items,
        "counts": counts,
        "staff_response_timeout_minutes": int(getattr(cfg, "staff_response_timeout_minutes", 30) or 30),
        "service_areas": get_configured_service_areas(cfg),
    }


class AdminConfirmPaymentBody(BaseModel):
    amount_inr: float | None = Field(default=None, ge=0, le=500000)


@app.post("/admin/extra-care-requests/{request_id}/confirm-payment")
def admin_confirm_extra_care_payment(
    request_id: int,
    body: AdminConfirmPaymentBody | None = None,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: confirm WhatsApp/manual payment and move request to 'paid' ready for nurse assignment."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).with_for_update().first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    stage = map_care_request_stage(db, cr)
    if stage in ("completed", "cancelled", "refunded"):
        raise HTTPException(status_code=400, detail=f"Cannot confirm payment from stage {stage}")
    now = datetime.now(timezone.utc)
    if body and body.amount_inr is not None:
        paise = int(round(body.amount_inr * 100))
        cr.price_total_paise = paise
        cr.price_total = paise // 100
    cr.payment_status = "paid"
    if stage in ("requested", "quote_sent", "awaiting_payment"):
        cr.status = "paid"
    cr.updated_at = now
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"Payment confirmed for Extra Care request #{cr.id}. We are assigning your care provider now.",
        "VivoQuest",
        "Payment confirmed. We are assigning your care provider.",
        cr.id,
    )
    log_audit(
        db,
        action="extra_care_payment_confirmed_by_admin",
        user_id=admin.id,
        resource=f"care_request:{cr.id}",
        details=f"price_total_paise={cr.price_total_paise}",
    )
    db.commit()
    return _serialize_care_request(db, cr, include_price=True)


@app.post("/admin/extra-care-payments/{payment_id}/confirm-refund")
def admin_confirm_extra_care_refund(
    payment_id: int,
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin confirms refund has been paid -> deducts refund from net revenue and marks request refunded."""
    pay = db.query(ExtraCarePayment).filter(ExtraCarePayment.id == payment_id).first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment not found")
    if (pay.status or "").lower() == "refunded":
        return {"ok": True, "payment_id": pay.id, "status": "refunded"}
    if (pay.status or "").lower() not in ("refund_pending", "paid"):
        raise HTTPException(status_code=400, detail=f"Cannot refund payment with status {pay.status}")

    now = datetime.now(timezone.utc)
    amt = int(pay.amount_paise or 0)
    refund_paise = int(pay.refund_amount_paise or amt)
    refund_pct = round((refund_paise * 100) / amt) if amt > 0 else 100
    fee_pct = max(0, 100 - refund_pct)

    if pay.gateway_payment_id and refund_paise > 0:
        try:
            gw_ref = get_payment_gateway().refund(
                payment_id=pay.gateway_payment_id,
                amount_paise=refund_paise,
                notes={"care_request_id": str(pay.care_request_id), "refund_percent": str(refund_pct)},
            )
            pay.gateway_refund_id = gw_ref.refund_id
        except Exception:
            pass

    pay.status = "refunded"
    pay.refunded_at = now
    pay.refund_amount_paise = refund_paise
    pay.refund_reason = f"Refund confirmed by admin ({refund_pct}% refunded; {fee_pct}% fee retained)"

    cr = db.query(CareRequest).filter(CareRequest.id == pay.care_request_id).first()
    if cr:
        cr.status = "refunded"
        cr.payment_status = "refunded"
        cr.admin_message = f"Refunded ({refund_pct}% refunded; {fee_pct}% cancellation fee retained)"
        cr.updated_at = now
        notify_patient_and_family_safe(
            db,
            cr.patient_id,
            f"Your refund of Rs {refund_paise / 100:.2f} ({refund_pct}%) for Extra Care #{cr.id} has been processed.",
            "VivoQuest",
            "Your Extra Care refund has been processed.",
            cr.id,
        )
    db.commit()
    return {"ok": True, "payment_id": pay.id, "status": "refunded", "refund_amount_paise": refund_paise}


@app.post("/admin/extra-care-requests/{request_id}/confirm-refund")
def admin_confirm_extra_care_request_refund(
    request_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    pay = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == request_id)
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    if not pay:
        cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
        if not cr:
            raise HTTPException(status_code=404, detail="Care request not found")
        cr.status = "refunded"
        cr.payment_status = "refunded"
        cr.updated_at = datetime.now(timezone.utc)
        db.commit()
        return {"ok": True, "care_request_id": request_id, "status": "refunded"}
    return admin_confirm_extra_care_refund(pay.id, _admin=admin, db=db)


@app.delete("/admin/extra-care-requests/{request_id}")
def admin_delete_extra_care_request(
    request_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Admin-only: delete an uncompleted extra care request."""
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).with_for_update().first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    stage = map_care_request_stage(db, cr)
    if stage == "completed":
        raise HTTPException(status_code=400, detail="Completed requests cannot be deleted")
    db.query(StaffOffer).filter(StaffOffer.care_request_id == cr.id).delete(synchronize_session=False)
    db.query(ExtraCarePayment).filter(ExtraCarePayment.care_request_id == cr.id).delete(synchronize_session=False)
    db.query(Visit).filter(Visit.care_request_id == cr.id).update({"care_request_id": None}, synchronize_session=False)
    db.delete(cr)
    log_audit(
        db,
        action="extra_care_request_deleted",
        user_id=admin.id,
        resource=f"care_request:{request_id}",
        details=f"stage={stage}",
    )
    db.commit()
    return {"ok": True, "deleted_id": request_id}


@app.get("/admin/extra-care-requests/{request_id}/matching-staff")
def admin_get_matching_staff(
    request_id: int,
    sort_by: Literal["nearest", "name"] = Query("nearest"),
    free_only: bool = Query(False),
    q: str = Query(""),
    staff_type: Literal["", "all", "nursing", "non_nursing"] = Query(""),
    availability: Literal["all", "free_at_time", "free_now", "busy"] = Query("all"),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    return get_matching_staff_for_care_request(
        db,
        cr,
        sort_by=sort_by,
        free_only=free_only,
        q=q,
        staff_type=staff_type,
        availability=availability,
    )


@app.post("/admin/extra-care-requests/{request_id}/assign")
def admin_assign_extra_care_staff(
    request_id: int,
    body: AdminAssignStaffBody,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cr = admin_assign_staff_for_care_request(
        db, request_id, body.staff_id, admin, admin_message=body.admin_message, is_reassign=False
    )
    return _serialize_care_request(db, cr, include_price=True)


@app.post("/admin/extra-care-requests/{request_id}/reassign")
def admin_reassign_extra_care_staff(
    request_id: int,
    body: AdminAssignStaffBody,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cr = admin_assign_staff_for_care_request(
        db, request_id, body.staff_id, admin, admin_message=body.admin_message, is_reassign=True
    )
    return _serialize_care_request(db, cr, include_price=True)


@app.post("/admin/extra-care-requests/{request_id}/cancel")
def admin_cancel_extra_care_request(
    request_id: int,
    body: AdminCancelExtraCareBody | None = None,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).with_for_update().first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    stage = map_care_request_stage(db, cr)
    if stage in ("completed", "cancelled", "refunded"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel from stage {stage}")

    now = datetime.now(timezone.utc)
    reason = (body.reason if body else "").strip() or "Cancelled by admin"
    prev_staff_id = cr.assigned_nurse_id

    (
        db.query(StaffOffer)
        .filter(StaffOffer.care_request_id == cr.id, StaffOffer.status == "open")
        .update({"status": "cancelled", "responded_at": now}, synchronize_session=False)
    )
    try:
        vids = json.loads(cr.confirmed_visit_ids_json or "[]")
    except Exception:
        vids = []
    if vids:
        db.query(Visit).filter(Visit.id.in_(vids), Visit.status != "COMPLETED").update(
            {"status": "CANCELLED", "change_reason": reason, "updated_at": now}, synchronize_session=False
        )

    pay = (
        db.query(ExtraCarePayment)
        .filter(ExtraCarePayment.care_request_id == cr.id, ExtraCarePayment.status == "paid")
        .order_by(ExtraCarePayment.id.desc())
        .first()
    )
    refund_paise = 0
    if pay:
        # Compute refund tier based on hours before start
        try:
            hours_before = max(0.0, (_parse_start_dt(cr.start_date, cr.start_time) - now).total_seconds() / 3600.0)
        except Exception:
            hours_before = 24.0
        tier = (
            db.query(RefundPolicyTier)
            .filter(RefundPolicyTier.is_active.is_(True), RefundPolicyTier.min_hours_before_start <= hours_before)
            .order_by(RefundPolicyTier.min_hours_before_start.desc())
            .first()
        )
        pct = int(tier.refund_percent) if tier else 100
        ded = int(tier.deduction_paise) if tier else 0
        refund_paise = max(0, (pay.amount_paise * pct) // 100 - ded)
        pay.status = "refunded"
        pay.refunded_at = now
        pay.refund_amount_paise = refund_paise
        pay.refund_reason = reason
        pay.gateway_refund_id = pay.gateway_refund_id or f"rfnd_admin_{pay.id}_{cr.id}"
        cr.status = "refunded"
        cr.payment_status = "refunded"
    else:
        cr.status = "cancelled"

    cr.assigned_nurse_id = None
    cr.assignment_expires_at = None
    cr.decline_reason = reason
    cr.updated_at = now

    if prev_staff_id:
        db.add(Notification(user_id=prev_staff_id, text=f"Extra Care job #{cr.id} was cancelled."))
    notify_patient_and_family_safe(
        db,
        cr.patient_id,
        f"Extra Care request #{cr.id} has been cancelled.{f' Refund: ₹{refund_paise // 100}.' if pay else ''}",
        "VivoQuest",
        "An update is available for your care request. Open VivoQuest.",
        cr.id,
    )
    log_audit(
        db,
        action="extra_care_cancelled",
        user_id=admin.id,
        resource=f"care_request:{cr.id}",
        details=f"reason={reason}, refund_paise={refund_paise}",
    )
    db.commit()
    if prev_staff_id:
        send_push_to_user(
            db,
            prev_staff_id,
            "VivoQuest",
            "A care job was cancelled. Open VivoQuest.",
            data={"type": "extra_care_job", "care_request_id": cr.id},
        )
    return _serialize_care_request(db, cr, include_price=True)


# ---------------------------------------------------------------------------
# Discharge Summary Plans & Visits (Stage 1)
# ---------------------------------------------------------------------------

@app.get("/locations/catalog")
def get_location_catalog(_user: User = Depends(get_current_user)):
    """Controlled state -> city -> area catalog (no free-text cities)."""
    return LOCATION_CATALOG


def _resolve_patient_for_discharge(db: Session, user: User, patient_id: int | None = None) -> Patient:
    role_name = (user.role.name if user.role else "").lower()
    if role_name == "patient":
        pat = db.query(Patient).filter(Patient.patient_user_id == user.id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient profile not found")
        if patient_id is not None and pat.id != patient_id:
            raise HTTPException(status_code=403, detail="Access denied")
        return pat
    if role_name == "family":
        q = db.query(FamilyConsent).filter(FamilyConsent.family_user_id == user.id)
        if patient_id is not None:
            q = q.filter(FamilyConsent.patient_id == patient_id)
        fc = q.first()
        if not fc:
            raise HTTPException(status_code=403, detail="Not linked to this patient")
        pat = db.query(Patient).filter(Patient.id == fc.patient_id).first()
        if not pat:
            raise HTTPException(status_code=404, detail="Patient not found")
        return pat
    raise HTTPException(status_code=403, detail="Only patient or linked family can access this")


@app.post("/patient/discharge-plans", status_code=status.HTTP_201_CREATED)
async def upload_discharge_plan(
    file: UploadFile = File(...),
    state: str = Form("Maharashtra"),
    city: str = Form("Mumbai"),
    area: str = Form("Andheri West"),
    visit_count: int = Form(7),
    visit_pattern: str = Form("Once a day"),
    consent_accepted: bool = Form(False),
    patient_id: int | None = Form(None),
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or linked family uploads a private discharge summary for admin scheduling."""
    if not consent_accepted:
        raise HTTPException(status_code=422, detail="Please accept consent before uploading")
    pat = _resolve_patient_for_discharge(db, user, patient_id)
    st_clean, city_clean, area_clean = validate_controlled_location(state, city, area)

    allowed_mimes = {"application/pdf", "image/jpeg", "image/jpg", "image/png"}
    mime = (file.content_type or "").lower()
    if mime not in allowed_mimes:
        raise HTTPException(status_code=422, detail="Only PDF, JPG, or PNG files are allowed")

    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=422, detail="Uploaded file is empty")
    if len(raw) > 10 * 1024 * 1024:
        raise HTTPException(status_code=422, detail="File size must be 10 MB or less")

    now = datetime.now(timezone.utc)
    pat.state = st_clean
    pat.city = city_clean
    pat.service_zone = area_clean

    care_fid = f"local_ds_{pat.id}_{secrets.token_hex(6)}"
    pf = PatientFile(
        patient_id=pat.id,
        care_file_id=care_fid,
        file_name=(file.filename or "discharge_summary.pdf")[:255],
        mime_type=mime,
        size_bytes=len(raw),
        uploaded_by=user.id,
    )
    db.add(pf)
    db.flush()

    DISCHARGE_DOCS_DIR.mkdir(parents=True, exist_ok=True)
    ext = ".pdf" if "pdf" in mime else (".png" if "png" in mime else ".jpg")
    doc_path = DISCHARGE_DOCS_DIR / f"file_{pf.id}{ext}"
    doc_path.write_bytes(raw)

    vc = max(1, min(60, int(visit_count or 1)))
    tomorrow_ist = datetime.now(CLINIC_TZ).date() + timedelta(days=1)
    proposed = [
        {"visit_number": i + 1, "visit_date": (tomorrow_ist + timedelta(days=i)).isoformat(), "visit_time": "10:00 AM"}
        for i in range(vc)
    ]
    plan = CarePlan(
        patient_id=pat.id,
        file_id=pf.id,
        status="submitted",
        plan_json=json.dumps({"storage_rel": str(doc_path), "visit_count": vc, "pattern": visit_pattern}),
        created_by=user.id,
        uploaded_by_user_id=user.id,
        visit_count=vc,
        visit_pattern=(visit_pattern or "Once a day")[:128],
        proposed_schedule_json=json.dumps(proposed),
        service_state=st_clean,
        service_city=city_clean,
        service_area=area_clean,
        consent_accepted_at=now,
    )
    db.add(plan)
    db.flush()

    _notify_admins(db, f"New discharge summary #{plan.id} submitted in {city_clean}, {area_clean}.")
    log_audit(
        db,
        action="discharge_plan_submitted",
        user_id=user.id,
        resource=f"care_plan:{plan.id}",
        details=f"city={city_clean}, area={area_clean}, visits={vc}",
    )
    db.commit()
    db.refresh(plan)
    return {
        "id": plan.id,
        "patient_id": plan.patient_id,
        "status": plan.status,
        "visit_count": plan.visit_count,
        "visit_pattern": plan.visit_pattern,
        "service_state": plan.service_state,
        "service_city": plan.service_city,
        "service_area": plan.service_area,
        "created_at": plan.created_at.isoformat() if plan.created_at else None,
    }


@app.get("/patient/discharge-plans")
def list_patient_discharge_plans(
    patient_id: int | None = Query(default=None),
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    pat = _resolve_patient_for_discharge(db, user, patient_id)
    _require_patient_unlocked(db, user, pat)
    plans = db.query(CarePlan).filter(CarePlan.patient_id == pat.id).order_by(CarePlan.id.desc()).limit(50).all()
    out = []
    for p in plans:
        p_visits = db.query(Visit).filter(Visit.plan_id == p.id, Visit.status != "CANCELLED").all()
        pending_accept = sum(1 for v in p_visits if not getattr(v, "patient_accepted", True))
        out.append(
            {
                "id": p.id,
                "patient_id": p.patient_id,
                "status": p.status,
                "visit_count": getattr(p, "visit_count", len(p_visits)) or len(p_visits),
                "visit_pattern": getattr(p, "visit_pattern", "Once a day") or "Once a day",
                "service_state": getattr(p, "service_state", "Maharashtra"),
                "service_city": getattr(p, "service_city", pat.city),
                "service_area": getattr(p, "service_area", pat.service_zone),
                "scheduled_visits_count": len(p_visits),
                "pending_accept_count": pending_accept,
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
        )
    return out


@app.post("/patient/care-plans/{plan_id}/accept-all-visits")
def patient_accept_all_plan_visits(
    plan_id: int,
    user: User = Depends(require_roles("patient", "family")),
    db: Session = Depends(get_db),
):
    """Patient or linked family accepts all scheduled visits for a discharge plan in one tap."""
    plan = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Care plan not found")
    _resolve_patient_for_discharge(db, user, plan.patient_id)
    visits = (
        db.query(Visit)
        .filter(Visit.plan_id == plan.id, Visit.status != "CANCELLED", Visit.patient_accepted.is_(False))
        .all()
    )
    for v in visits:
        v.patient_accepted = True
        v.accepted_by_user_id = user.id
        v.accepted_by_name = user.full_name
    log_audit(
        db,
        action="patient_accepted_all_plan_visits",
        user_id=user.id,
        resource=f"care_plan:{plan.id}",
        details=f"accepted_count={len(visits)}",
    )
    db.commit()
    return {"ok": True, "plan_id": plan.id, "accepted_count": len(visits)}


class AdminPatientLocationPatch(BaseModel):
    state: str
    city: str
    area: str


@app.patch("/admin/patients/{patient_id}/location")
def admin_correct_patient_location(
    patient_id: int,
    body: AdminPatientLocationPatch,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    pat = db.query(Patient).filter(Patient.id == patient_id).first()
    if not pat:
        raise HTTPException(status_code=404, detail="Patient not found")
    st, city, area = validate_controlled_location(body.state, body.city, body.area)
    pat.state = st
    pat.city = city
    pat.service_zone = area
    db.query(Visit).filter(
        Visit.patient_id == pat.id,
        Visit.care_request_id.is_(None),
        Visit.status.notin_(("COMPLETED", "CANCELLED")),
    ).update({"service_state": st, "service_city": city, "service_area": area}, synchronize_session=False)
    log_audit(
        db,
        action="admin_corrected_patient_location",
        user_id=admin.id,
        resource=f"patient:{pat.id}",
        details=f"state={st}, city={city}, area={area}",
    )
    db.commit()
    return {"ok": True, "state": st, "city": city, "area": area}


@app.get("/admin/discharge-plans")
def admin_list_discharge_plans(
    status_filter: str | None = Query(default=None),
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    q = db.query(CarePlan).order_by(CarePlan.id.desc())
    if status_filter:
        q = q.filter(CarePlan.status == status_filter)
    plans = q.limit(50).all()
    out = []
    for p in plans:
        pat = db.query(Patient).filter(Patient.id == p.patient_id).first()
        pat_user = db.query(User).filter(User.id == pat.patient_user_id).first() if (pat and pat.patient_user_id) else None
        full_n = pat_user.full_name if pat_user else f"Patient #{p.patient_id}"
        parts = [x for x in full_n.split() if x]
        short_n = parts[0] if len(parts) <= 1 else f"{parts[0]} {parts[1][0].upper()}."
        try:
            proposed = json.loads(getattr(p, "proposed_schedule_json", "[]") or "[]")
        except Exception:
            proposed = []
        dates = [str(it.get("visit_date")) for it in proposed if it.get("visit_date")]
        city = getattr(p, "service_city", None) or (pat.city if pat else "Mumbai")
        area = getattr(p, "service_area", None) or (pat.service_zone if pat else "Andheri West")
        nurses = list_nurses_for_discharge_plan(db, city, area, dates)
        doc_token = create_signed_doc_token(p.id, admin.id, ttl_seconds=300)
        out.append(
            {
                "id": p.id,
                "patient_id": p.patient_id,
                "patient_short_name": short_n,
                "status": p.status,
                "visit_count": getattr(p, "visit_count", len(proposed)) or len(proposed),
                "visit_pattern": getattr(p, "visit_pattern", "Once a day") or "Once a day",
                "service_state": getattr(p, "service_state", "Maharashtra"),
                "service_city": city,
                "service_area": area,
                "proposed_schedule": proposed,
                "matching_nurses": nurses,
                "document_url": f"/admin/discharge-plans/{p.id}/document?token={doc_token}",
                "admin_notes": getattr(p, "admin_notes", "") or "",
                "created_at": p.created_at.isoformat() if p.created_at else None,
            }
        )
    return out


@app.get("/admin/discharge-plans/{plan_id}/document")
def admin_view_discharge_document(
    plan_id: int,
    token: str | None = Query(default=None),
    request: Request = None,
    db: Session = Depends(get_db),
):
    """Serve private discharge document via short-lived signed token or admin/doctor bearer auth; logs every view."""
    viewer_id: int | None = None
    if token:
        viewer_id = verify_signed_doc_token(token, plan_id)
    if viewer_id is None and request is not None:
        auth_h = request.headers.get("authorization", "")
        if auth_h.startswith("Bearer "):
            from app.auth import decode_access_token
            payload = decode_access_token(auth_h[7:].strip())
            if payload and payload.get("role") in ("admin", "doctor"):
                viewer_id = int(payload.get("sub") or 0) or None
    if viewer_id is None:
        raise HTTPException(status_code=401, detail="Valid short-lived link or admin/doctor auth required")

    plan = db.query(CarePlan).filter(CarePlan.id == plan_id).first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    pf = db.query(PatientFile).filter(PatientFile.id == plan.file_id).first()
    if not pf:
        raise HTTPException(status_code=404, detail="Document not found")

    try:
        meta = json.loads(plan.plan_json or "{}")
    except Exception:
        meta = {}
    storage_rel = meta.get("storage_rel", "")
    doc_path = Path(storage_rel) if storage_rel else None
    if not doc_path or not doc_path.exists():
        raise HTTPException(status_code=404, detail="Private document file not found")

    log_audit(
        db,
        action="discharge_plan_document_viewed",
        user_id=viewer_id,
        resource=f"care_plan:{plan.id}",
        details=f"file_id={pf.id}",
    )
    db.commit()
    return Response(content=doc_path.read_bytes(), media_type=pf.mime_type)


class ScheduleVisitItem(BaseModel):
    visit_date: str
    visit_time: str = "10:00 AM"
    nurse_id: int | None = None


class ScheduleDischargePlanBody(BaseModel):
    visits: list[ScheduleVisitItem]
    admin_notes: str = ""


@app.post("/admin/discharge-plans/{plan_id}/schedule")
def admin_schedule_discharge_plan(
    plan_id: int,
    body: ScheduleDischargePlanBody,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    created = schedule_discharge_plan_visits(
        db,
        plan_id,
        [it.model_dump() for it in body.visits],
        admin,
        admin_notes=body.admin_notes,
        acquire_lock_fn=acquire_nurse_lock,
    )
    return {
        "ok": True,
        "plan_id": plan_id,
        "created_count": len(created),
        "visit_ids": [v.id for v in created],
    }


class CancelDischargePlanBody(BaseModel):
    reason: str = Field(..., min_length=3)


@app.post("/admin/discharge-plans/{plan_id}/cancel")
def admin_cancel_discharge_plan(
    plan_id: int,
    body: CancelDischargePlanBody,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    plan = db.query(CarePlan).filter(CarePlan.id == plan_id).with_for_update().first()
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found")
    reason = body.reason.strip()
    if not reason:
        raise HTTPException(status_code=422, detail="Cancellation reason is required")
    plan.status = "cancelled"
    plan.cancelled_reason = reason
    plan.updated_at = datetime.now(timezone.utc)
    db.query(Visit).filter(Visit.plan_id == plan.id, Visit.status != "COMPLETED").update(
        {"status": "CANCELLED", "change_reason": reason}, synchronize_session=False
    )
    log_audit(
        db,
        action="discharge_plan_cancelled",
        user_id=admin.id,
        resource=f"care_plan:{plan.id}",
        details=f"reason={reason}",
    )
    db.commit()
    return {"ok": True, "plan_id": plan.id, "status": "cancelled"}


@app.get("/admin/visits/summary")
def admin_discharge_visits_summary(
    day_tab: str = Query("today"),
    date_str: str = Query(""),
    state: str = Query("all"),
    city: str = Query("all"),
    area: str = Query("all"),
    status_filter: str = Query("all"),
    staff_type: str = Query("all"),
    nurse_id: int | None = Query(default=None),
    doctor_id: int | None = Query(default=None),
    patient_id: int | None = Query(default=None),
    plan_id: int | None = Query(default=None),
    q: str = Query(""),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=500),
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Discharge-summary visits only (excludes extra-care visits), with IST date tabs, region/role filters, and 14-day chart."""
    _sync_patient_assigned_nurse_to_visits(db)
    now_ist = datetime.now(CLINIC_TZ)
    today_d = now_ist.date()
    yest_d = today_d - timedelta(days=1)
    tom_d = today_d + timedelta(days=1)
    day_after_d = today_d + timedelta(days=2)
    week_end_d = today_d + timedelta(days=7)
    month_prefix = today_d.strftime("%Y-%m")

    base_q = db.query(Visit)
    all_visits = base_q.order_by(Visit.visit_date.asc(), Visit.visit_time.asc(), Visit.id.asc()).all()

    visit_ids = [v.id for v in all_visits]
    events_map = (
        {e.visit_id: e for e in db.query(VisitEvent).filter(VisitEvent.visit_id.in_(visit_ids)).all()}
        if visit_ids
        else {}
    )
    report_ids = (
        {r[0] for r in db.query(VisitReport.visit_id).filter(VisitReport.visit_id.in_(visit_ids)).all()}
        if visit_ids
        else set()
    )
    pat_ids = list({v.patient_id for v in all_visits})
    pat_map = {p.id: p for p in db.query(Patient).filter(Patient.id.in_(pat_ids)).all()} if pat_ids else {}
    plan_ids = list({v.plan_id for v in all_visits if v.plan_id})
    plan_map = {cp.id: cp for cp in db.query(CarePlan).filter(CarePlan.id.in_(plan_ids)).all()} if plan_ids else {}
    nurse_ids_set = {v.nurse_id for v in all_visits if v.nurse_id}
    nurse_prof_map = (
        {np.nurse_id: np for np in db.query(NurseProfile).filter(NurseProfile.nurse_id.in_(nurse_ids_set)).all()}
        if nurse_ids_set
        else {}
    )
    doc_ids_set = {
        (cp.reviewed_by or cp.created_by)
        for cp in plan_map.values()
        if (cp.reviewed_by or cp.created_by)
    }
    user_ids = list(
        {p.patient_user_id for p in pat_map.values() if p.patient_user_id}
        | nurse_ids_set
        | doc_ids_set
    )
    user_map = {u.id: u for u in db.query(User).filter(User.id.in_(user_ids)).all()} if user_ids else {}
    case_by_plan_id = (
        {
            cc.care_plan_id: cc
            for cc in db.query(CareCase).filter(CareCase.care_plan_id.in_(plan_ids)).all()
            if cc.care_plan_id
        }
        if plan_ids
        else {}
    )

    to_schedule_count = db.query(CarePlan).filter(CarePlan.status.in_(("submitted", "in_review", "DRAFT"))).count()

    tab_counts = {
        "yesterday": 0,
        "today": 0,
        "tomorrow": 0,
        "day_after": 0,
        "this_week": 0,
        "this_month": 0,
        "later": 0,
        "past": 0,
        "completed": 0,
        "needs_attention": 0,
        "to_schedule": to_schedule_count,
        "all": len(all_visits),
    }
    completed_month = 0
    not_assigned_all = 0
    coming_days_map = {(today_d + timedelta(days=i)).isoformat(): 0 for i in range(7)}

    # 14-day breakdown: centered on date_str if selected, otherwise centered on today
    exact_date = (date_str or "").strip()
    chart_anchor_d = today_d
    if exact_date:
        try:
            chart_anchor_d = datetime.strptime(exact_date[:10], "%Y-%m-%d").date()
        except ValueError:
            chart_anchor_d = today_d

    chart_days_map: dict[str, dict] = {}
    for offset in range(-7, 7):
        d = chart_anchor_d + timedelta(days=offset)
        ds = d.isoformat()
        if ds == today_d.isoformat():
            lbl = "Today"
        elif ds == yest_d.isoformat():
            lbl = "Yest."
        elif ds == tom_d.isoformat():
            lbl = "Tom."
        else:
            lbl = d.strftime("%d %b")
        chart_days_map[ds] = {
            "date": ds,
            "label": lbl,
            "completed": 0,
            "ongoing": 0,
            "remaining": 0,
            "needs_nurse": 0,
            "problems": 0,
            "total": 0,
        }

    today_s = today_d.isoformat()
    yest_s = yest_d.isoformat()
    tom_s = tom_d.isoformat()
    day_after_s = day_after_d.isoformat()
    week_end_s = week_end_d.isoformat()

    yesterday_summary = {"total": 0, "completed": 0, "ongoing": 0, "remaining": 0, "needs_nurse": 0, "problems": 0}
    upcoming_dates_map: dict[str, int] = {}
    doctors_seen: dict[int, str] = {}
    patients_seen: dict[int, str] = {}

    enriched = []
    for v in all_visits:
        disp_st = map_discharge_visit_status(v, has_report=(v.id in report_ids), event=events_map.get(v.id))
        vd = v.visit_date
        if vd == yest_s:
            tab_counts["yesterday"] += 1
            yesterday_summary["total"] += 1
            if disp_st == "Completed":
                yesterday_summary["completed"] += 1
            elif disp_st == "Ongoing":
                yesterday_summary["ongoing"] += 1
            elif disp_st == "Needs nurse":
                yesterday_summary["needs_nurse"] += 1
                yesterday_summary["problems"] += 1
            elif disp_st == "Not completed":
                yesterday_summary["problems"] += 1
            elif disp_st != "Cancelled":
                yesterday_summary["remaining"] += 1
        elif vd == today_s:
            tab_counts["today"] += 1
        elif vd == tom_s:
            tab_counts["tomorrow"] += 1
        elif vd == day_after_s:
            tab_counts["day_after"] += 1
        if vd < today_s:
            tab_counts["past"] += 1
        if today_s <= vd <= week_end_s:
            tab_counts["this_week"] += 1
        if vd.startswith(month_prefix):
            tab_counts["this_month"] += 1
        if vd > week_end_s:
            tab_counts["later"] += 1
        if disp_st == "Completed":
            tab_counts["completed"] += 1
            if vd.startswith(month_prefix):
                completed_month += 1
        if disp_st in ("Needs nurse", "Not completed"):
            tab_counts["needs_attention"] += 1
        if disp_st == "Needs nurse":
            not_assigned_all += 1
        if vd >= today_s and disp_st not in ("Cancelled", "Completed"):
            upcoming_dates_map[vd] = upcoming_dates_map.get(vd, 0) + 1
        if vd in coming_days_map and disp_st != "Cancelled":
            coming_days_map[vd] += 1
        if vd in chart_days_map and disp_st != "Cancelled":
            cd = chart_days_map[vd]
            cd["total"] += 1
            if disp_st == "Completed":
                cd["completed"] += 1
            elif disp_st == "Ongoing":
                cd["ongoing"] += 1
            elif disp_st == "Needs nurse":
                cd["needs_nurse"] += 1
                cd["problems"] += 1
            elif disp_st == "Not completed":
                cd["problems"] += 1
            else:
                cd["remaining"] += 1

        pat = pat_map.get(v.patient_id)
        pu = user_map.get(pat.patient_user_id) if (pat and pat.patient_user_id) else None
        nu = user_map.get(v.nurse_id) if v.nurse_id else None
        nprof = nurse_prof_map.get(v.nurse_id) if v.nurse_id else None
        v_staff_type = (getattr(nprof, "staff_type", None) or getattr(v, "staff_type", None) or "nursing") if (nprof or v.nurse_id) else (getattr(v, "staff_type", None) or "nursing")

        cp = plan_map.get(v.plan_id) if v.plan_id else None
        doc_id = (cp.reviewed_by or cp.created_by) if cp else None
        doc_u = user_map.get(doc_id) if doc_id else None
        if doc_id and doc_u:
            doctors_seen[doc_id] = doc_u.full_name

        p_full = pu.full_name if pu else f"Patient #{v.patient_id}"
        patients_seen[v.patient_id] = p_full
        p_parts = [x for x in p_full.split() if x]
        p_short = p_parts[0] if len(p_parts) <= 1 else f"{p_parts[0]} {p_parts[1][0].upper()}."
        n_short = None
        if nu and nu.full_name:
            np = [x for x in nu.full_name.split() if x]
            n_short = np[0] if len(np) <= 1 else f"{np[0]} {np[1][0].upper()}."

        v_city = getattr(v, "service_city", None) or (pat.city if pat else "Mumbai")
        v_area = getattr(v, "service_area", None) or (pat.service_zone if pat else "")
        v_state = getattr(v, "service_state", None) or (getattr(pat, "state", "Maharashtra") if pat else "Maharashtra")

        enriched.append(
            {
                "id": v.id,
                "patient_id": v.patient_id,
                "patient_short_name": p_short,
                "plan_id": v.plan_id,
                "care_case_id": case_by_plan_id[v.plan_id].id if v.plan_id in case_by_plan_id else None,
                "care_case_number": case_by_plan_id[v.plan_id].case_number if v.plan_id in case_by_plan_id else None,
                "visit_number": getattr(v, "visit_number", None),
                "visits_in_plan": getattr(v, "visit_total", None),
                "nurse_id": v.nurse_id,
                "nurse_short_name": n_short,
                "staff_type": v_staff_type,
                "doctor_id": doc_id,
                "doctor_name": doc_u.full_name if doc_u else None,
                "visit_date": vd,
                "visit_time": v.visit_time,
                "service_state": v_state,
                "service_city": v_city,
                "service_area": v_area,
                "display_status": disp_st,
                "raw_status": v.status,
                "patient_accepted": bool(getattr(v, "patient_accepted", False)),
            }
        )

    # Filter by date_str or day_tab first for day_summary & city counts
    def _matches_tab(row: dict) -> bool:
        vd = row["visit_date"]
        if exact_date:
            return vd == exact_date
        if day_tab == "yesterday":
            return vd == yest_s
        if day_tab == "today":
            return vd == today_s
        if day_tab == "tomorrow":
            return vd == tom_s
        if day_tab == "day_after":
            return vd == day_after_s
        if day_tab == "this_week":
            return today_s <= vd <= week_end_s
        if day_tab == "this_month":
            return vd.startswith(month_prefix)
        if day_tab == "later":
            return vd > week_end_s
        if day_tab == "past":
            return vd < today_s
        if day_tab == "completed":
            return row["display_status"] == "Completed"
        if day_tab == "needs_attention":
            return row["display_status"] in ("Needs nurse", "Not completed")
        return True

    tab_rows = [r for r in enriched if _matches_tab(r)]

    state_counts: dict[str, int] = {}
    city_counts: dict[str, int] = {}
    day_summary = {"total": len(tab_rows), "completed": 0, "ongoing": 0, "remaining": 0, "needs_nurse": 0}
    for r in tab_rows:
        state_counts[r["service_state"]] = state_counts.get(r["service_state"], 0) + 1
        city_counts[r["service_city"]] = city_counts.get(r["service_city"], 0) + 1
        ds = r["display_status"]
        if ds == "Completed":
            day_summary["completed"] += 1
        elif ds == "Ongoing":
            day_summary["ongoing"] += 1
        elif ds == "Needs nurse":
            day_summary["needs_nurse"] += 1
        elif ds not in ("Cancelled", "Not completed"):
            day_summary["remaining"] += 1

    # Apply secondary filters
    q_low = q.strip().lower()
    filtered = []
    for r in tab_rows:
        if state != "all" and r["service_state"].lower() != state.lower():
            continue
        if city != "all" and r["service_city"].lower() != city.lower():
            continue
        if area != "all" and r["service_area"].lower() != area.lower():
            continue
        if status_filter != "all":
            sf = status_filter.lower()
            if sf == "problems":
                if r["display_status"] not in ("Needs nurse", "Not completed"):
                    continue
            elif r["display_status"].lower() != sf:
                continue
        if staff_type != "all" and (r.get("staff_type") or "nursing").lower() != staff_type.lower():
            continue
        if nurse_id is not None and r["nurse_id"] != nurse_id:
            continue
        if doctor_id is not None and r.get("doctor_id") != doctor_id:
            continue
        if patient_id is not None and r["patient_id"] != patient_id:
            continue
        if plan_id is not None and r["plan_id"] != plan_id:
            continue
        if q_low and q_low not in r["patient_short_name"].lower() and q_low not in str(r["id"]) and q_low not in (r["nurse_short_name"] or "").lower():
            continue
        filtered.append(r)

    total_filtered = len(filtered)
    offset = (page - 1) * limit
    page_items = filtered[offset : offset + limit]

    coming_days = []
    for i in range(7):
        d = today_d + timedelta(days=i)
        lbl = "Today" if i == 0 else ("Tom." if i == 1 else d.strftime("%a"))
        coming_days.append({"date": d.isoformat(), "label": lbl, "count": coming_days_map.get(d.isoformat(), 0)})

    chart_days = [chart_days_map[(chart_anchor_d + timedelta(days=offset)).isoformat()] for offset in range(-7, 7)]
    upcoming_dates = [
        {"date": dt, "count": cnt}
        for dt, cnt in sorted(upcoming_dates_map.items(), key=lambda x: x[0])[:12]
    ]

    return {
        "timezone": "Asia/Kolkata",
        "today_ist": today_s,
        "tab_counts": tab_counts,
        "day_summary": day_summary,
        "yesterday_summary": yesterday_summary,
        "state_counts": state_counts,
        "city_counts": city_counts,
        "coming_days": coming_days,
        "chart_days": chart_days,
        "upcoming_dates": upcoming_dates,
        "doctors": [{"id": did, "full_name": dname} for did, dname in sorted(doctors_seen.items(), key=lambda x: x[1].lower())],
        "patients": [{"id": pid, "name": pname} for pid, pname in sorted(patients_seen.items(), key=lambda x: x[1].lower())],
        "totals": {
            "today": tab_counts["today"],
            "tomorrow": tab_counts["tomorrow"],
            "later": tab_counts["later"],
            "completed_month": completed_month,
            "not_assigned_all": not_assigned_all,
        },
        "total": total_filtered,
        "page": page,
        "limit": limit,
        "items": page_items,
    }


@app.get("/admin/visits/export-pdf")
def admin_export_visits_pdf(
    day_tab: str = Query("today"),
    date_str: str = Query(""),
    state: str = Query("all"),
    city: str = Query("all"),
    area: str = Query("all"),
    status_filter: str = Query("all"),
    staff_type: str = Query("all"),
    nurse_id: int | None = Query(default=None),
    doctor_id: int | None = Query(default=None),
    patient_id: int | None = Query(default=None),
    plan_id: int | None = Query(default=None),
    q: str = Query(""),
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    """Export filtered visits schedule as a branded VivoQuest PDF report with header & footer."""
    from io import BytesIO
    from xml.sax.saxutils import escape
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    data = admin_discharge_visits_summary(
        day_tab=day_tab,
        date_str=date_str,
        state=state,
        city=city,
        area=area,
        status_filter=status_filter,
        staff_type=staff_type,
        nurse_id=nurse_id,
        doctor_id=doctor_id,
        patient_id=patient_id,
        plan_id=plan_id,
        q=q,
        page=1,
        limit=500,
        _admin=admin,
        db=db,
    )
    items = data.get("items", [])
    ds = data.get("day_summary", {})
    gen_ist = datetime.now(CLINIC_TZ).strftime("%d %b %Y, %I:%M %p IST")

    filter_parts = [
        f"Period: {date_str or day_tab}",
        f"State: {state}",
        f"City: {city}",
        f"Area: {area}",
        f"Role: {staff_type}",
        f"Status: {status_filter}",
    ]
    filter_summary = "  |  ".join(filter_parts)

    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=landscape(A4),
        leftMargin=28,
        rightMargin=28,
        topMargin=58,
        bottomMargin=36,
    )

    styles = getSampleStyleSheet()
    cell_style = ParagraphStyle("vqCell", parent=styles["Normal"], fontSize=8, leading=10, textColor=colors.HexColor("#17143A"))
    hdr_style = ParagraphStyle("vqHdr", parent=styles["Normal"], fontSize=8.5, leading=10, textColor=colors.white, fontName="Helvetica-Bold")
    title_style = ParagraphStyle("vqTitle", parent=styles["Heading2"], fontSize=14, textColor=colors.HexColor("#17143A"), spaceAfter=4)
    sub_style = ParagraphStyle("vqSub", parent=styles["Normal"], fontSize=8.5, textColor=colors.HexColor("#667085"), spaceAfter=10)

    def _draw_hf(canvas, doc_obj):
        canvas.saveState()
        w, h = landscape(A4)
        # Brand header bar
        canvas.setFillColor(colors.HexColor("#4520B8"))
        canvas.rect(0, h - 42, w, 42, fill=1, stroke=0)
        # Logo icon square
        canvas.setFillColor(colors.white)
        canvas.roundRect(28, h - 33, 22, 22, 5, fill=1, stroke=0)
        canvas.setFillColor(colors.HexColor("#4520B8"))
        canvas.setFont("Helvetica-Bold", 11)
        canvas.drawCentredString(39, h - 26, "V")
        # Brand Name + Report Title
        canvas.setFillColor(colors.white)
        canvas.setFont("Helvetica-Bold", 13)
        canvas.drawString(58, h - 26, "VivoQuest")
        canvas.setFont("Helvetica", 9.5)
        canvas.drawString(132, h - 26, "Care, closer to home  ·  Visits Schedule Report")
        canvas.drawRightString(w - 28, h - 26, f"Generated: {gen_ist}")
        # Footer
        canvas.setStrokeColor(colors.HexColor("#E4DFF5"))
        canvas.line(28, 24, w - 28, 24)
        canvas.setFillColor(colors.HexColor("#667085"))
        canvas.setFont("Helvetica", 8)
        canvas.drawString(28, 12, "VivoQuest Clinical Operations · Confidential Visits Report")
        canvas.drawRightString(w - 28, 12, f"Page {doc_obj.page}")
        canvas.restoreState()

    story = [
        Paragraph("Visits &amp; Assignment Report", title_style),
        Paragraph(escape(filter_summary), sub_style),
        Paragraph(
            f"<b>Total:</b> {len(items)}   |   <b>Completed:</b> {sum(1 for x in items if x['display_status'] == 'Completed')}   |   "
            f"<b>Ongoing:</b> {sum(1 for x in items if x['display_status'] == 'Ongoing')}   |   "
            f"<b>Needs Nurse:</b> {sum(1 for x in items if x['display_status'] == 'Needs nurse')}",
            sub_style,
        ),
        Spacer(1, 4),
    ]

    table_data = [[
        Paragraph("Visit #", hdr_style),
        Paragraph("Date &amp; Time", hdr_style),
        Paragraph("Patient", hdr_style),
        Paragraph("Region (State / City / Area)", hdr_style),
        Paragraph("Staff &amp; Role", hdr_style),
        Paragraph("Doctor", hdr_style),
        Paragraph("Status", hdr_style),
    ]]
    for r in items:
        role_lbl = "Non-Nursing" if r.get("staff_type") == "non_nursing" else "Nursing"
        staff_txt = f"{r.get('nurse_short_name') or 'Not assigned'} ({role_lbl})"
        reg_txt = " · ".join(x for x in [r.get("service_state"), r.get("service_city"), r.get("service_area")] if x)
        table_data.append([
            Paragraph(f"#{r['id']}", cell_style),
            Paragraph(escape(f"{r['visit_date']} {r['visit_time']}"), cell_style),
            Paragraph(escape(r.get("patient_short_name") or ""), cell_style),
            Paragraph(escape(reg_txt), cell_style),
            Paragraph(escape(staff_txt), cell_style),
            Paragraph(escape(r.get("doctor_name") or "—"), cell_style),
            Paragraph(escape(r.get("display_status") or ""), cell_style),
        ])
    if len(table_data) == 1:
        table_data.append([Paragraph("No visits match the selected filters.", cell_style), "", "", "", "", "", ""])

    tbl = Table(table_data, colWidths=[48, 105, 110, 175, 130, 105, 110], repeatRows=1)
    tbl.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#4520B8")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAF8FF")]),
        ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#E4DFF5")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.append(tbl)
    doc.build(story, onFirstPage=_draw_hf, onLaterPages=_draw_hf)

    tag = (date_str or day_tab).replace(" ", "_")
    return Response(
        content=buf.getvalue(),
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="vivoquest-visits-{tag}.pdf"'},
    )


@app.post("/admin/visits/send-tomorrow-reminders")
def admin_send_tomorrow_visit_reminders(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    sent = send_next_day_visit_reminders(db)
    return {"ok": True, "reminders_sent": sent}


@app.post("/admin/extra-care-requests/{request_id}/retry-matching")
def admin_retry_matching(
    request_id: int,
    admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    cr = db.query(CareRequest).filter(CareRequest.id == request_id).first()
    if not cr:
        raise HTTPException(status_code=404, detail="Care request not found")
    if cr.status not in ("paid", "unmatched", "matching"):
        raise HTTPException(status_code=400, detail=f"Cannot retry matching from status {cr.status}")
    if cr.status == "unmatched":
        cr.status = "matching"
        db.flush()
    created = broadcast_offers_for_care_request(db, cr, actor_user_id=admin.id)
    return {"ok": True, "status": cr.status, "new_offers": len(created)}


@app.post("/admin/extra-care-requests/run-sweep")
def admin_run_matching_sweep(
    _admin: User = Depends(require_roles("admin")),
    db: Session = Depends(get_db),
):
    return run_extra_care_matching_sweep(db)
