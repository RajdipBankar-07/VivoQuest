from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    env: str = "development"
    login_rate_limit_attempts: int = 5
    login_rate_limit_window_minutes: int = 15

    database_url: str = "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest"
    jwt_secret: str = "dev-only-jwt-secret-not-for-prod"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60

    care_base_url: str = "http://localhost:9000"
    care_username: str = "vivoquest_admin"
    care_password: str = "TestPassword123!"

    translation_provider: str = "none"
    translation_api_key: str = ""
    translation_api_url: str = ""
    stt_api_key: str = ""
    early_tick_minutes: int = 0
    travel_buffer_minutes: int = 30
    default_visit_duration_minutes: int = 60
    report_edit_window_hours: int = 24
    leave_auto_replace_hours: int = 48
    decline_window_minutes: int = 30
    cover_request_minutes: int = 60
    cover_request_urgent_minutes: int = 10
    cover_urgent_hours: int = 3
    reschedule_max_days: int = 2
    location_retention_hours: int = 24
    arrive_early_minutes: int = 120
    report_overdue_hours: int = 2
    custom_item_review_limit: int = 500
    care_request_reminder_hours: int = 24
    care_request_expire_hours: int = 48
    sms_provider: str = "none"
    sms_api_key: str = ""
    show_fixed_fee_to_patient: bool = False

    payout_encryption_key: str = ""
    id_doc_signing_key: str = ""
    payment_provider: str = "mock"
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    razorpay_webhook_secret: str = ""
    payment_test_mode: bool = True
    payment_expiry_minutes: int = 15
    push_provider: str = "none"  # "expo" or "none"
    expo_access_token: str = ""
    app_download_url: str = "https://vivoquest.com/download"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = "no-reply@vivoquest.com"
    smtp_from_name: str = "VivoQuest Care"
    smtp_use_tls: bool = True
    whatsapp_mode: str = "manual"
    public_web_url: str = "http://localhost:3000"
    cors_origins: str = ""
    care_case_doc_retention_days: int = 365
    service_lead_retention_days: int = 180
    insurance_financial_execution_enabled: bool = False
    insurance_financial_step_up_required: bool = False
    insurance_financial_step_up_ttl_minutes: int = 10
    clamav_enabled: bool = True
    clamav_max_signature_age_days: int = 7
    clamav_host: str = "localhost"
    clamav_port: int = 3310
    clamav_timeout_seconds: float = 15.0
    clamav_max_scan_bytes: int = 10 * 1024 * 1024


settings = Settings()
