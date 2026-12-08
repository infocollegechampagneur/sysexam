# Iter31: supplementary docs read-only vs worked (extra_work persistence for inline document exams)
import json
import os
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL").rstrip("/")
FIX = "/app/tests/fixtures"
ADMIN = {"email": "lynchs2757@gmail.com", "password": "Enseignant2026!"}
STATE = {}


@pytest.fixture(scope="module")
def teacher():
    s = requests.Session()
    r = s.post(f"{BASE_URL}/api/auth/login", json=ADMIN)
    if r.status_code != 200:
        pytest.skip("login failed")
    s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"
    return s


def upload(s, url, path, ctype):
    with open(path, "rb") as f:
        return s.post(url, files={"file": (os.path.basename(path), f, ctype)})


class TestReadOnlyExtras:
    def test_01_create_exam_with_extras(self, teacher):
        r = teacher.post(f"{BASE_URL}/api/exams", json={"title": "TEST_Extras lecture", "exam_type": "document", "doc_answer_mode": "inline", "status": "draft"})
        assert r.status_code in (200, 201), r.text
        exam = r.json()
        STATE["exam_id"] = exam["id"]
        STATE["code"] = exam["code"]
        r = upload(teacher, f"{BASE_URL}/api/exams/{exam['id']}/file", f"{FIX}/examen.pdf", "application/pdf")
        assert r.status_code == 200, r.text
        assert r.json()["kind"] == "pdf"
        r = upload(teacher, f"{BASE_URL}/api/exams/{exam['id']}/files", f"{FIX}/examen.pdf", "application/pdf")
        assert r.status_code == 200, r.text
        STATE["pdf_id"] = r.json()["id"]
        r = upload(teacher, f"{BASE_URL}/api/exams/{exam['id']}/files", f"{FIX}/examen.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["kind"] == "docx" and d["html"]
        STATE["docx_id"] = d["id"]
        STATE["docx_html"] = d["html"]
        teacher.patch(f"{BASE_URL}/api/exams/{exam['id']}/files/{STATE['pdf_id']}", json={"label": "Annexe PDF"})
        teacher.patch(f"{BASE_URL}/api/exams/{exam['id']}/files/{STATE['docx_id']}", json={"label": "Texte Word"})
        full = teacher.get(f"{BASE_URL}/api/exams/{exam['id']}").json()
        full["status"] = "open"
        r = teacher.put(f"{BASE_URL}/api/exams/{exam['id']}", json=full)
        assert r.status_code == 200, r.text
        g = teacher.get(f"{BASE_URL}/api/exams/{exam['id']}").json()
        assert g["status"] == "open" and len(g["extra_files"]) == 2

    def test_02_student_reader_only_pdf_worked(self):
        r = requests.post(f"{BASE_URL}/api/student/join", json={"code": STATE["code"], "student_name": "TEST_Lecteur"})
        assert r.status_code == 200, r.text
        h = {"X-Session-Token": r.json()["token"]}
        info = requests.get(f"{BASE_URL}/api/student/session", headers=h).json()
        assert info
        body = {"answers": {}, "essay_html": "", "annotations": [{"id": "p1", "page": 0, "x": 0.1, "y": 0.1, "text": "Primaire"}],
                "extra_work": {STATE["pdf_id"]: {"annotations": [{"id": "a1", "page": 0, "x": 0.2, "y": 0.2, "text": "Annotation annexe"}]},
                               STATE["docx_id"]: {"html": STATE["docx_html"]}}}
        r = requests.put(f"{BASE_URL}/api/student/answers", json=body, headers=h)
        assert r.status_code == 200, r.text
        r = requests.post(f"{BASE_URL}/api/student/submit", json=body, headers=h)
        assert r.status_code == 200, r.text

    def test_03_student_editor_docx_worked(self):
        r = requests.post(f"{BASE_URL}/api/student/join", json={"code": STATE["code"], "student_name": "TEST_Redacteur"})
        assert r.status_code == 200, r.text
        h = {"X-Session-Token": r.json()["token"]}
        body = {"answers": {}, "essay_html": "", "annotations": [],
                "extra_work": {STATE["docx_id"]: {"html": STATE["docx_html"] + "<p>Texte ajouté par élève XYZ</p>"}}}
        r = requests.post(f"{BASE_URL}/api/student/submit", json=body, headers=h)
        assert r.status_code == 200, r.text

    def test_04_teacher_sees_extra_work_persisted(self, teacher):
        r = teacher.get(f"{BASE_URL}/api/exams/{STATE['exam_id']}/sessions")
        assert r.status_code == 200
        ss = {s["student_name"]: s for s in r.json()}
        lec = ss["TEST_Lecteur"]
        assert lec["status"] == "submitted"
        assert lec["extra_work"][STATE["pdf_id"]]["annotations"][0]["text"] == "Annotation annexe"
        assert lec["extra_work"][STATE["docx_id"]]["html"] == STATE["docx_html"]
        red = ss["TEST_Redacteur"]
        assert "XYZ" in red["extra_work"][STATE["docx_id"]]["html"]
        with open("/tmp/iter31_state.json", "w") as f:
            json.dump(STATE, f)
