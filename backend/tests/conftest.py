import os

# Point tests to vivoquest_test before importing app.database / app.main
_base_db_url = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest",
)
os.environ["DATABASE_URL"] = _base_db_url.rsplit("/", 1)[0] + "/vivoquest_test"
os.environ["PAYMENT_PROVIDER"] = "mock"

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
    if os.environ.get("VIVOQUEST_TEST_11PM") == "1":
        from datetime import datetime, timezone
        from unittest.mock import patch

        fixed_11pm_ist = datetime(2026, 12, 26, 17, 30, 0, tzinfo=timezone.utc)
        with patch("app.main.datetime") as mock_dt:
            mock_dt.now.return_value = fixed_11pm_ist
            mock_dt.side_effect = lambda *a, **kw: datetime(*a, **kw)
            mock_dt.strptime = datetime.strptime
            mock_dt.fromisoformat = datetime.fromisoformat
            yield
    else:
        yield
