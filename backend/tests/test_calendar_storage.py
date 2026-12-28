"""Calendar entries must outlive a restart, or be refused. They must never be accepted and then lost."""

import os

import psycopg
import pytest
from fastapi.testclient import TestClient

import db
import main

ENTRY = {"date": "2026-12-30", "title": "Rent", "category": "rent", "amount": -1200.5, "notes": "Unit 4"}


@pytest.fixture(autouse=True)
def signed_in(monkeypatch):
    for key in ("DATABASE_URL", "CALENDAR_DB_PATH", "FLY_APP_NAME", "DRIFT_HOSTED"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(main.auth, "verify_google_token", lambda token: {"verified": True, "user": {"id": token}})
    db.stop()
    yield
    db.stop()


def visit(who="pat"):
    """A fresh start of the server, as after a restart or a new release."""
    return TestClient(main.app, cookies={"__Host-drift-session": who})


@pytest.mark.parametrize("host", ["FLY_APP_NAME", "DRIFT_HOSTED"])
def test_a_hosted_machine_without_lasting_storage_refuses(monkeypatch, host):
    monkeypatch.setenv(host, "driftai-api")
    with visit() as c:
        for r in (c.get("/api/calendar"), c.post("/api/calendar", json=ENTRY), c.patch("/api/calendar/ev-1", json={"title": "x"}), c.delete("/api/calendar/ev-1")):
            assert r.status_code == 503 and "saving is not available" in r.json()["detail"]
        assert c.get("/health").status_code == 200  # the rest of the server keeps working


def test_a_chosen_path_survives_a_restart(monkeypatch, tmp_path):
    monkeypatch.setenv("FLY_APP_NAME", "driftai-api")
    monkeypatch.setenv("CALENDAR_DB_PATH", str(tmp_path / "volume" / "calendar.db"))
    with visit() as c:
        made = c.post("/api/calendar", json=ENTRY).json()
    with visit() as c:
        assert c.get("/api/calendar").json() == [made]


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="set TEST_DATABASE_URL to an empty database you can throw away")
def test_postgres_survives_a_restart(monkeypatch):
    url = os.environ["TEST_DATABASE_URL"]
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute(open(os.path.join(os.path.dirname(main.__file__), "schema.sql")).read())
        conn.execute("truncate public.calendar_events")
    monkeypatch.setenv("FLY_APP_NAME", "driftai-api")
    monkeypatch.setenv("DATABASE_URL", url)
    with visit() as c:
        made = c.post("/api/calendar", json=ENTRY).json()
        assert c.patch(f"/api/calendar/{made['id']}", json={"title": "Rent, paid"}).status_code == 200
    with visit() as c:
        assert c.get("/api/calendar").json() == [{**made, "title": "Rent, paid"}]
    with visit("sam") as c:
        assert c.get("/api/calendar").json() == [] and c.delete(f"/api/calendar/{made['id']}").status_code == 404
