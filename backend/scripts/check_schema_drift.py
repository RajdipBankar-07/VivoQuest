"""Read-only schema drift checker: compares SQLAlchemy models against any PostgreSQL database."""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy import create_engine, inspect, text
from app.database import Base
import app.models  # noqa: F401  -- register all ORM models


def main() -> int:
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("ERROR: Set DATABASE_URL environment variable before running.")
        return 2

    try:
        engine = create_engine(db_url)
        with engine.connect() as conn:
            conn.execute(text("SET TRANSACTION READ ONLY"))
            insp = inspect(conn)
            db_tables = set(insp.get_table_names())

            missing_tables = []
            missing_cols = []
            missing_indexes = []

            for tname, table in sorted(Base.metadata.tables.items()):
                if tname not in db_tables:
                    missing_tables.append(tname)
                    continue
                real_cols = {c["name"] for c in insp.get_columns(tname)}
                for col in table.columns:
                    if col.name not in real_cols:
                        missing_cols.append((tname, col.name, str(col.type), col.nullable))
                real_idx = {i["name"] for i in insp.get_indexes(tname)}
                for idx in table.indexes:
                    if idx.name and idx.name not in real_idx:
                        missing_indexes.append((tname, idx.name, [c.name for c in idx.columns]))
            conn.rollback()
    except Exception as exc:
        print(f"ERROR: Could not inspect database ({type(exc).__name__}). Check connectivity and permissions.")
        return 1

    print(f"Missing tables ({len(missing_tables)}): {missing_tables}")
    print(f"Missing columns ({len(missing_cols)}): {missing_cols}")
    print(f"Missing indexes ({len(missing_indexes)}): {missing_indexes}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
