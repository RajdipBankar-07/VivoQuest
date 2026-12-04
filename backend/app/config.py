from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest"
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60

    care_base_url: str = "http://localhost:9000"
    care_username: str = "vivoquest_admin"
    care_password: str = "TestPassword123!"


settings = Settings()
