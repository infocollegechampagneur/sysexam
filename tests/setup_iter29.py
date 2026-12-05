import os, sys, json, io, requests
BASE = "https://exam-guard-37.preview.emergentagent.com/api"
s = requests.Session()
r = s.post(f"{BASE}/auth/login", json={"email": "lynchs2757@gmail.com", "password": "Enseignant2026!"})
r.raise_for_status()
s.headers["Authorization"] = f"Bearer {r.json()['access_token']}"

def mkpdf(text):
    import fitz
    d = fitz.open(); p = d.new_page(); p.insert_text((72, 72), text); b = d.tobytes(); d.close(); return b

if sys.argv[1] == "list":
    for e in s.get(f"{BASE}/exams").json():
        print(e.get("id"), e.get("code"), e.get("exam_type"), e.get("status"), e.get("title"), e.get("settings", {}).get("allowed_tools"))
elif sys.argv[1] == "setup":
    out = {}
    # doc exam
    e = s.post(f"{BASE}/exams", json={"title": "TEST_Aperçu test", "exam_type": "document", "doc_answer_mode": "inline", "status": "open", "writing_prompt": "Consigne aperçu"}).json()
    out["doc_id"] = e["id"]
    print(s.post(f"{BASE}/exams/{e['id']}/file", files={"file": ("doc1.pdf", mkpdf("Document UN"), "application/pdf")}).status_code)
    print(s.post(f"{BASE}/exams/{e['id']}/files", files={"file": ("doc2.pdf", mkpdf("Document DEUX"), "application/pdf")}).status_code)
    # redaction exam with 4 copies
    e2 = s.post(f"{BASE}/exams", json={"title": "TEST_Export PDF", "exam_type": "redaction", "status": "open", "writing_prompt": "Rédigez"}).json()
    out["red_id"] = e2["id"]; out["red_code"] = e2["code"]
    words = " ".join(["Lorem ipsum dolor sit amet consectetur adipiscing elit sed do"] * 30)
    names = ["TEST_Alice Martin", "TEST_Bruno Leclerc", "TEST_Chloe Dubois", "TEST_David Roy"]
    for n in names:
        j = requests.post(f"{BASE}/student/join", json={"code": e2["code"], "student_name": n})
        if j.status_code != 200: print("join", j.status_code, j.text); continue
        h = {"X-Session-Token": j.json()["token"]}
        body = {"answers": {}, "essay_html": f"<p><b>{n}</b> {words}</p><p>{words}</p><p>{words}</p>"}
        print(n, requests.put(f"{BASE}/student/answers", headers=h, json=body).status_code,
              requests.post(f"{BASE}/student/submit", headers=h, json=body).status_code)
    out["names"] = names
    json.dump(out, open("/tmp/iter29.json", "w")); print(out)
elif sys.argv[1] == "cleanup":
    out = json.load(open("/tmp/iter29.json"))
    for k in ("doc_id", "red_id"):
        print(k, s.delete(f"{BASE}/exams/{out[k]}").status_code)
