import pytest

from tests.conftest import assert_test_database_url


def test_assert_test_database_url_blocks_non_test_databases():
    with pytest.raises(RuntimeError, match="ends with '_test'"):
        assert_test_database_url("postgresql+psycopg2://vivoquest:pw@localhost:5432/vivoquest")

    with pytest.raises(RuntimeError, match="ends with '_test'"):
        assert_test_database_url("postgresql+psycopg2://vivoquest:pw@localhost:5432/vivoquest_prod")

    # Should not raise for *_test
    assert_test_database_url("postgresql+psycopg2://vivoquest:pw@localhost:5432/vivoquest_test")
