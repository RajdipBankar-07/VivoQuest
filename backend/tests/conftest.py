import os

# Point tests to vivoquest_test before importing app.database / app.main
_base_db_url = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest",
)
os.environ["DATABASE_URL"] = _base_db_url.rsplit("/", 1)[0] + "/vivoquest_test"

import pytest
from app.database import Base, engine


def assert_test_database_url(db_url: str) -> None:
    """Refuse to run drop_all unless the target database name ends with '_test'."""
    db_name = (db_url or "").split("?")[0].rstrip("/").rsplit("/", 1)[-1]
    if not db_name.endswith("_test"):
        raise RuntimeError(
            f"SAFETY STOP: Refusing to run tests on database '{db_name}'. "
            "Tests may only run against a database whose name ends with '_test'."
        )


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    """Create a fresh schema in vivoquest_test for each pytest session."""
    assert_test_database_url(os.environ.get("DATABASE_URL", ""))
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
