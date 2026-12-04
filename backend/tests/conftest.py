import os

# Point tests to vivoquest_test before importing app.database / app.main
_base_db_url = os.environ.get(
    "DATABASE_URL",
    "postgresql+psycopg2://vivoquest:vivoquest_dev@localhost:5434/vivoquest",
)
os.environ["DATABASE_URL"] = _base_db_url.rsplit("/", 1)[0] + "/vivoquest_test"

import pytest
from app.database import Base, engine


@pytest.fixture(scope="session", autouse=True)
def setup_test_database():
    """Create a fresh schema in vivoquest_test for each pytest session."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield
