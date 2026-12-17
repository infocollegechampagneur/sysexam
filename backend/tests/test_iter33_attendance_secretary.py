# Attendance (présences) + Secrétariat role regression tests
import os
import re
import pytest
import requests

BASE_URL = (os.environ.get("REACT_APP_BACKEND_URL") or re.search(r"REACT_APP_BACKEND_URL=(.*)", open("/app/frontend/.env").read()).group(1).strip()).rstrip("/")
ADMIN = {"email": "lynchs2757@gmail.com", "password": "Enseignant2026!"}
SEC = {"email": "test_secretariat@example.com", "password": "Secret12345!"}


def login(creds):
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json=creds)
    if r.status_code != 200:
        pytest.skip(f"login failed {creds['email']}: {r.status_code}")
    return s


@pytest.fixture(scope="module")
def admin():
    return login(ADMIN)


@pytest.fixture(scope="module")
def sec():
    return login(SEC)


@pytest.fixture(scope="module")
def exam(admin):
    r = admin.post(f"{BASE_URL}/api/exams", json={"title": "TEST_att_pytest", "subject": "x", "instructions": "", "exam_type": "form", "duration_minutes": 0, "questions": [], "settings": {},
                                               "windows": [{"start": "2026-12-21T13:30:00-05:00", "end": "2026-12-21T15:30:00-05:00"}], "attendance_roster": ["TEST A", "TEST B", " ", "test a"]})
    assert r.status_code in (200, 201), r.text
    ex = r.json()
    yield ex
    admin.delete(f"{BASE_URL}/api/exams/{ex['id']}")


class TestAttendance:
    def test_default_date_period_and_roster_dedup(self, admin, exam):
        a = admin.get(f"{BASE_URL}/api/exams/{exam['id']}/attendance").json()
        assert a["date"] == "2026-12-21" and a["period"] == "PM"
        assert a["dates"] == ["2026-12-21"]
        assert [r["name"] for r in a["rows"]] == ["TEST A", "TEST B"]

    def test_put_and_persist(self, admin, exam):
        r = admin.put(f"{BASE_URL}/api/exams/{exam['id']}/attendance", json={"date": "2026-12-21", "period": "PM", "marks": {"TEST A": "present", "TEST B": "absent"}})
        assert r.status_code == 200 and r.json()["saved"] == 2
        a = admin.get(f"{BASE_URL}/api/exams/{exam['id']}/attendance", params={"date": "2026-12-21", "period": "PM"}).json()
        assert {x["name"]: x["status"] for x in a["rows"]} == {"TEST A": "present", "TEST B": "absent"}

    def test_invalid_period_rejected(self, admin, exam):
        r = admin.put(f"{BASE_URL}/api/exams/{exam['id']}/attendance", json={"date": "2026-12-21", "period": "XX", "marks": {}})
        assert r.status_code == 422

    def test_secretary_report_filters(self, sec, exam):
        r = sec.get(f"{BASE_URL}/api/secretariat/attendance", params={"date": "2026-12-21", "period": "PM", "status": "absent"})
        assert r.status_code == 200
        names = [x["name"] for x in r.json()["rows"] if x["exam_id"] == exam["id"]]
        assert names == ["TEST B"]

    def test_secretary_blocked_from_teacher_api(self, sec, exam):
        assert sec.get(f"{BASE_URL}/api/exams").status_code == 403
        assert sec.get(f"{BASE_URL}/api/exams/{exam['id']}/attendance").status_code == 403
        assert sec.get(f"{BASE_URL}/api/auth/me").json()["role"] == "secretary"

    def test_clear_mark(self, admin, exam):
        admin.put(f"{BASE_URL}/api/exams/{exam['id']}/attendance", json={"date": "2026-12-21", "period": "PM", "marks": {"TEST A": None, "TEST B": None}})
        a = admin.get(f"{BASE_URL}/api/exams/{exam['id']}/attendance", params={"date": "2026-12-21", "period": "PM"}).json()
        assert all(x["status"] is None for x in a["rows"])
