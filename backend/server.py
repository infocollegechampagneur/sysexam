from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import re
import io
import uuid
import secrets
import random
import string
import asyncio
import logging
import time
import shutil
import hashlib
import subprocess
import tempfile
import pymupdf
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
from typing import List, Optional, Dict, Any

import unicodedata
import csv
import httpx
import mammoth
from fastapi import FastAPI, APIRouter, HTTPException, Request, Response, Depends, UploadFile, File, Header
from starlette.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo.errors import DuplicateKeyError
from pydantic import BaseModel, Field, field_validator

from auth import (hash_password, verify_password, create_access_token, create_refresh_token,
                  decode_token, set_auth_cookies, extract_token)
from mailer import send_welcome, mail_configured, send_help_alert, send_mail, smtp_servers
from bson import ObjectId
from motor.motor_asyncio import AsyncIOMotorGridFSBucket
from seed import sample_exams

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger(__name__)

client = AsyncIOMotorClient(os.environ["MONGO_URL"])
db = client[os.environ["DB_NAME"]]
files_bucket = AsyncIOMotorGridFSBucket(db, bucket_name="exam_files")


async def read_file(file_doc: dict) -> bytes:
    try:
        stream = await files_bucket.open_download_stream(ObjectId(file_doc["gridfs_id"]))
        return await stream.read()
    except Exception:
        raise HTTPException(status_code=404, detail="Fichier introuvable")


async def drop_file(file_doc: Optional[dict]):
    if file_doc and file_doc.get("gridfs_id"):
        try:
            await files_bucket.delete(ObjectId(file_doc["gridfs_id"]))
        except Exception:
            pass

app = FastAPI()


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    logger.exception("Erreur non gérée sur %s", request.url.path)
    return JSONResponse(status_code=500, content={"detail": f"Erreur serveur : {type(exc).__name__}: {exc}"[:300]})
api = APIRouter(prefix="/api")

TOOLS = ["usito", "wordreference", "antidote", "wordq", "lexibar"]
COUNTED_EVENTS = {"tab_hidden", "window_blur", "fullscreen_exit", "paste_attempt", "copy_attempt", "cut_attempt", "shortcut", "devtools", "print_attempt", "forbidden_app", "exit_attempt"}


def text_similarity(pasted: str, before: str) -> int:
    norm = lambda s: re.findall(r"[\w'’-]+", s.lower())
    a, b = norm(pasted), norm(before)
    if not a or not b:
        return 0
    sb = set(b)
    return round(100 * sum(1 for w in a if w in sb) / len(a))


def new_exit_code():
    return "".join(random.choices(string.digits, k=6))


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def new_alert_key():
    return "".join(secrets.choice("ABCDEFGHJKLMNPQRSTUVWXYZ23456789") for _ in range(8))



def new_code():
    return "".join(random.choices(string.ascii_uppercase.replace("O", "").replace("I", "") + "23456789", k=6))


# ---------- Models ----------
class LoginIn(BaseModel):
    email: str
    password: str


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)


class UserCreateIn(BaseModel):
    email: str
    name: str = Field(min_length=1, max_length=120)
    password: str = Field(min_length=8)
    role: str = "teacher"


class UserUpdateIn(BaseModel):
    name: str | None = None
    role: str | None = None
    active: bool | None = None


class ResetPasswordIn(BaseModel):
    password: str = Field(min_length=8)


class ImportUsersIn(BaseModel):
    text: str = Field(min_length=1, max_length=20000)
    role: str = "teacher"


def gen_password() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(12))


class Question(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    type: str  # mcq | short | long
    text: str
    options: List[str] = []
    correct: List[int] = []
    expected: str = ""
    hint: str = ""
    points: float = 1


class ExamSettings(BaseModel):
    allowed_tools: List[str] = ["antidote", "wordq", "lexibar"]
    max_violations: int = 3
    lock_on_max: bool = True
    require_fullscreen: bool = True
    block_clipboard: bool = True
    browser_spellcheck: bool = False
    spell_language: str = "fr-CA"
    require_desktop: bool = False
    exit_code: str = ""
    partial_credit: bool = False
    shuffle_options: bool = False
    help_button: bool = True
    clipboard_internal: bool = True
    pdf_read_aloud: bool = True
    auto_submit_minutes: int = 20


class ExamIn(BaseModel):
    title: str
    subject: str = ""
    instructions: str = ""
    exam_type: str = "form"  # form | redaction | document
    duration_minutes: int = 0
    questions: List[Question] = []
    writing_prompt: str = ""
    settings: ExamSettings = ExamSettings()
    status: str = "draft"  # draft | open | closed
    class_id: Optional[str] = None
    doc_answer_mode: str = "separate"  # separate | inline
    help_recipients: List[str] = []
    teams_webhook: Optional[str] = None
    relay_email: Optional[str] = None
    managers: List[str] = []
    group_exam: bool = False

    @field_validator("relay_email")
    @classmethod
    def _check_relay(cls, v):
        v = (v or "").strip().lower()
        if v and ("@" not in v or " " in v):
            raise ValueError("Adresse courriel relais invalide")
        return v or None

    @field_validator("teams_webhook")
    @classmethod
    def _check_webhook(cls, v):
        v = (v or "").strip()
        if v and not (v.startswith("https://") and len(v) > 30):
            raise ValueError("Le lien Teams doit commencer par https://")
        return v or None
    windows: List[Dict[str, str]] = []
    attendance_roster: List[str] = []
    attendance_class_id: Optional[str] = None
    attendance_class_ids: List[str] = []
    attendance_exempt: List[str] = []


class RosterStudent(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    student_number: str = ""
    extra_time_percent: float = 0


class ClassIn(BaseModel):
    name: str
    students: List[RosterStudent] = []


class ExtraTimeIn(BaseModel):
    extra_minutes: float = 0


class ExtraMsgIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


class JoinIn(BaseModel):
    code: str
    student_name: str
    student_number: str = ""
    teacher_name: str = ""
    client: str = "web"


class AnswersIn(BaseModel):
    answers: Dict[str, Any] = {}
    essay_html: str = ""
    annotations: List[Dict[str, Any]] = []
    extra_work: Dict[str, Dict[str, Any]] = {}


class EventIn(BaseModel):
    type: str
    detail: str = ""
    seconds: float = 0
    text: str = ""
    before: str = ""


class UnlockIn(BaseModel):
    mode: str = "reset"  # reset | grant
    extra: int = Field(default=1, ge=1, le=20)
    message: str = Field(default="", max_length=500)


class GradeIn(BaseModel):
    score: Optional[float] = None
    max_score: Optional[float] = None
    comment: str = ""
    per_question: Dict[str, Dict[str, Any]] = {}


# ---------- Helpers ----------
async def current_teacher(request: Request) -> dict:
    token = extract_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="Non authentifié")
    payload = decode_token(token, "access")
    user = await db.users.find_one({"id": payload["sub"]}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Utilisateur introuvable")
    if user.get("active") is False:
        raise HTTPException(status_code=403, detail="Ce compte a été désactivé")
    if user.get("role") == "secretary" and not (request.url.path.startswith("/api/secretariat") or request.url.path.startswith("/api/auth/")):
        raise HTTPException(status_code=403, detail="Compte Secrétariat : accès limité aux rapports de présence")
    user["teams_configured"] = bool(user.pop("teams_webhook", None))
    user["teams_email"] = user.get("teams_email") or ""
    user["notify_email"] = bool(user.get("notify_email"))
    user["alert_sound"] = "custom" if user.pop("alert_sound_id", None) else "default"
    return user


async def current_admin(user: dict = Depends(current_teacher)) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Réservé aux administrateurs")
    return user


def public_user(u: dict) -> dict:
    out = {k: u.get(k) for k in ("id", "email", "name", "role", "active", "must_change_password", "created_at", "last_login_at")}
    out.update({"teams_configured": bool(u.get("teams_webhook")), "teams_email": u.get("teams_email") or "", "notify_email": bool(u.get("notify_email")), "alert_sound": "custom" if u.get("alert_sound_id") else "default"})
    return out


GROUP_LABEL = "Examen décembre / juin"


async def exam_group() -> dict:
    g = await db.app_settings.find_one({"key": "exam_group"}, {"_id": 0}) or {}
    return {"members": g.get("members") or [], "active": bool(g.get("active")), "label": GROUP_LABEL}


def group_applies(exam: dict, group: dict) -> bool:
    return bool(group["members"]) and (group["active"] or bool(exam.get("group_exam")))


async def exam_access(user: dict) -> dict:
    ors = [{"teacher_id": user["id"]}, {"managers": user["id"]}]
    g = await exam_group()
    if user["id"] in g["members"]:
        if g["active"]:
            return {}
        ors.append({"group_exam": True})
    return {"$or": ors}


async def own_exam(exam_id: str, user: dict) -> dict:
    exam = await db.exams.find_one({"id": exam_id, **(await exam_access(user))}, {"_id": 0})
    if not exam:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    return exam


LOCAL_TZ = ZoneInfo(os.environ.get("APP_TIMEZONE", "America/Toronto"))


async def current_secretary(user: dict = Depends(current_teacher)) -> dict:
    if user.get("role") not in ("secretary", "admin"):
        raise HTTPException(status_code=403, detail="Réservé au secrétariat")
    return user


PERIODS = {"AM": "9 h à midi", "PM": "13 h à 16 h"}


def exam_dates(exam: dict) -> List[str]:
    out = []
    for w in exam.get("windows") or []:
        try:
            d = datetime.fromisoformat(str(w.get("start", "")).replace("Z", "+00:00")).astimezone(LOCAL_TZ).date().isoformat()
        except ValueError:
            continue
        if d not in out:
            out.append(d)
    return sorted(out)


def period_of(iso: str) -> str:
    try:
        h = datetime.fromisoformat(str(iso).replace("Z", "+00:00")).astimezone(LOCAL_TZ).hour
    except ValueError:
        return "AM"
    return "PM" if h >= 12 else "AM"


def norm_name(n: str) -> str:
    return " ".join(unicodedata.normalize("NFKD", n or "").encode("ascii", "ignore").decode().lower().split())


def attendance_class_ids(exam: dict) -> List[str]:
    ids = list(exam.get("attendance_class_ids") or [])
    if not ids and exam.get("attendance_class_id"):
        ids = [exam["attendance_class_id"]]
    if not ids and exam.get("class_id"):
        ids = [exam["class_id"]]
    return ids


async def roster_of(exam: dict) -> List[Dict[str, str]]:
    rows: List[Dict[str, str]] = []
    ids = attendance_class_ids(exam)
    if ids:
        classes = {c["id"]: c async for c in db.classes.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "name": 1, "students": 1})}
        for cid in ids:
            c = classes.get(cid)
            if c:
                rows += [{"name": st.get("name", "").strip(), "group": c.get("name", "")} for st in c.get("students") or [] if st.get("name")]
    if not rows:
        rows = [{"name": n.strip(), "group": ""} for n in (exam.get("attendance_roster") or []) if n and n.strip()]
    seen, out = set(), []
    for r in rows:
        if norm_name(r["name"]) not in seen:
            seen.add(norm_name(r["name"])); out.append(r)
    return out


class AttendanceIn(BaseModel):
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    period: str = Field(pattern=r"^(AM|PM)$")
    marks: Dict[str, Optional[str]] = {}


@api.get("/exams/{exam_id}/attendance")
async def get_attendance(exam_id: str, date: Optional[str] = None, period: Optional[str] = None, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    dates = exam_dates(exam)
    date = date or (dates[0] if dates else datetime.now(LOCAL_TZ).date().isoformat())
    if period not in PERIODS:
        starts = [w.get("start", "") for w in exam.get("windows") or [] if datetime.fromisoformat(str(w.get("start", "")).replace("Z", "+00:00")).astimezone(LOCAL_TZ).date().isoformat() == date] if dates else []
        period = period_of(starts[0]) if starts else "AM"
    roster = await roster_of(exam)
    marks = {r["name"]: r["status"] async for r in db.attendance.find({"exam_id": exam_id, "date": date, "period": period}, {"_id": 0})}
    seen = set()
    async for sess in db.sessions.find({"exam_id": exam_id}, {"_id": 0, "student_name": 1, "started_at": 1}):
        st = str(sess.get("started_at") or "")
        try:
            local = datetime.fromisoformat(st.replace("Z", "+00:00")).astimezone(LOCAL_TZ)
        except ValueError:
            continue
        if local.date().isoformat() == date and ("PM" if local.hour >= 12 else "AM") == period:
            seen.add(norm_name(sess.get("student_name", "")))
    exempt = {norm_name(n) for n in exam.get("attendance_exempt") or []}
    rows = [{"name": r["name"], "group": r["group"], "status": marks.get(r["name"]), "connected": norm_name(r["name"]) in seen, "exempt": norm_name(r["name"]) in exempt} for r in roster]
    return {"date": date, "period": period, "dates": dates, "periods": PERIODS, "rows": rows, "roster_size": len(roster), "from_class": bool(attendance_class_ids(exam)), "groups": len({r["group"] for r in roster if r["group"]})}


@api.put("/exams/{exam_id}/attendance")
async def put_attendance(exam_id: str, body: AttendanceIn, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    now = now_iso()
    n_set = 0
    for name, status in body.marks.items():
        name = name.strip()
        if not name:
            continue
        if status in ("present", "absent", "exempt"):
            await db.attendance.update_one({"exam_id": exam_id, "date": body.date, "period": body.period, "name": name},
                                           {"$set": {"status": status, "marked_by": user["id"], "marked_by_name": user.get("name", ""), "marked_at": now, "exam_title": exam.get("title", ""), "teacher_id": exam.get("teacher_id")},
                                            "$setOnInsert": {"id": str(uuid.uuid4())}}, upsert=True)
            n_set += 1
        else:
            await db.attendance.delete_one({"exam_id": exam_id, "date": body.date, "period": body.period, "name": name})
    return {"ok": True, "saved": n_set}


@api.get("/secretariat/attendance")
async def secretariat_attendance(date: Optional[str] = None, period: str = "all", status: str = "all", teacher_id: Optional[str] = None, exam_id: Optional[str] = None, _: dict = Depends(current_secretary)):
    q: Dict[str, Any] = {}
    if date:
        q["date"] = date
    if period in PERIODS:
        q["period"] = period
    if status in ("present", "absent", "exempt"):
        q["status"] = status
    if teacher_id:
        q["teacher_id"] = teacher_id
    if exam_id:
        q["exam_id"] = exam_id
    rows = await db.attendance.find(q, {"_id": 0}).sort([("date", -1), ("period", 1), ("exam_title", 1), ("name", 1)]).to_list(5000)
    teachers = {u["id"]: u.get("name", "") for u in await db.users.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
    for r in rows:
        r["teacher_name"] = teachers.get(r.get("teacher_id"), "")
    dates = sorted({r["date"] async for r in db.attendance.aggregate([{"$group": {"_id": "$date"}}, {"$project": {"date": "$_id", "_id": 0}}])}, reverse=True)
    # Examens planifiés (plages) à cette date dont les présences ne sont pas encore saisies
    pending = []
    scheduled = []
    if date:
        async for ex in db.exams.find({"windows.0": {"$exists": True}}, {"_id": 0, "id": 1, "title": 1, "teacher_id": 1, "managers": 1, "windows": 1}):
            for w in ex.get("windows") or []:
                try:
                    local = datetime.fromisoformat(str(w.get("start", "")).replace("Z", "+00:00")).astimezone(LOCAL_TZ)
                except ValueError:
                    continue
                if local.date().isoformat() != date:
                    continue
                per = "PM" if local.hour >= 12 else "AM"
                if period in PERIODS and per != period:
                    continue
                if teacher_id and ex.get("teacher_id") != teacher_id:
                    continue
                if exam_id and ex["id"] != exam_id:
                    continue
                item = {"exam_id": ex["id"], "exam_title": ex.get("title", ""), "teacher_id": ex.get("teacher_id"), "teacher_name": teachers.get(ex.get("teacher_id"), ""), "date": date, "period": per, "start": w.get("start")}
                scheduled.append(item)
                if not await db.attendance.find_one({"exam_id": ex["id"], "date": date, "period": per}, {"_id": 1}):
                    pending.append(item)
    # Listes pour les filtres (enseignants / examens ayant des présences ou une plage à la date filtrée)
    t_ids = {r.get("teacher_id") for r in rows} | {sc["teacher_id"] for sc in scheduled}
    teacher_opts = sorted([{"id": t, "name": teachers.get(t, "")} for t in t_ids if t], key=lambda x: x["name"].lower())
    ex_seen = {}
    for r in rows:
        ex_seen.setdefault(r["exam_id"], r.get("exam_title", ""))
    for sc in scheduled:
        ex_seen.setdefault(sc["exam_id"], sc["exam_title"])
    exam_opts = sorted([{"id": k, "title": v} for k, v in ex_seen.items()], key=lambda x: x["title"].lower())
    return {"rows": rows, "dates": dates, "periods": PERIODS, "count": len(rows), "present": sum(1 for r in rows if r["status"] == "present"), "absent": sum(1 for r in rows if r["status"] == "absent"), "exempt": sum(1 for r in rows if r["status"] == "exempt"),
            "pending": pending, "teachers": teacher_opts, "exams": exam_opts}


class RemindIn(BaseModel):
    exam_id: str
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    period: str = Field(pattern=r"^(AM|PM)$")
    message: str = Field(default="", max_length=1000)


@api.post("/secretariat/remind")
async def secretariat_remind(body: RemindIn, user: dict = Depends(current_secretary)):
    exam = await db.exams.find_one({"id": body.exam_id}, {"_id": 0, "id": 1, "title": 1, "teacher_id": 1, "managers": 1})
    if not exam:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    ids = [exam.get("teacher_id"), *(exam.get("managers") or [])]
    people = await db.users.find({"id": {"$in": [i for i in ids if i]}, "active": {"$ne": False}}, {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(50)
    if not people:
        raise HTTPException(status_code=400, detail="Aucun destinataire pour cet examen")
    when = datetime.fromisoformat(f"{body.date}T12:00:00").strftime("%d/%m/%Y")
    subject = f"[MonExam] Présences à enregistrer — {exam.get('title', '')} ({when} {body.period})"
    link = f"{os.environ['FRONTEND_URL'].split(',')[0].strip().rstrip('/')}/enseignant/examens/{exam['id']}/resultats"
    note = body.message.strip()
    text = (f"Bonjour,\n\nLe secrétariat ({user.get('name', '')}) vous rappelle que les présences/absences de l'examen « {exam.get('title', '')} » "
            f"du {when} ({body.period} — {PERIODS[body.period]}) ne sont pas encore enregistrées.\n\n"
            + (f"Message : {note}\n\n" if note else "")
            + f"Pour les saisir : {link} → onglet « Présences ».\n\n— MonExamEnLigne")
    html = text.replace("\n", "<br>").replace(link, f'<a href="{link}">{link}</a>')
    sent, failed = [], []
    for p in people:
        try:
            await asyncio.to_thread(send_mail, p["email"], subject, text, html)
            sent.append(p["name"])
        except Exception as e:  # noqa: BLE001
            logger.warning("rappel présences → %s : %s", p["email"], e)
            failed.append(p["name"])
    await db.attendance_reminders.insert_one({"id": str(uuid.uuid4()), "exam_id": exam["id"], "date": body.date, "period": body.period, "by": user["id"], "by_name": user.get("name", ""), "to": [p["email"] for p in people], "message": note, "at": now_iso(), "sent": sent, "failed": failed})
    if not sent:
        raise HTTPException(status_code=502, detail="Le courriel n'a pas pu être envoyé (serveur SMTP). Réessayez plus tard.")
    return {"ok": True, "sent": sent, "failed": failed}


def parse_iso(s: str) -> Optional[datetime]:
    try:
        d = datetime.fromisoformat(s.replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=LOCAL_TZ)
    except (ValueError, AttributeError):
        return None


def window_state(exam: dict) -> dict:
    wins = [(parse_iso(w.get("start", "")), parse_iso(w.get("end", ""))) for w in (exam.get("windows") or [])]
    wins = [(a, b) for a, b in wins if a and b and b > a]
    if not wins:
        return {"open": True, "next_start": None}
    now = datetime.now(timezone.utc)
    if any(a <= now <= b for a, b in wins):
        return {"open": True, "next_start": None}
    future = sorted(a for a, _ in wins if a > now)
    return {"open": False, "next_start": future[0].isoformat() if future else None}


async def auto_schedule() -> None:
    """Brouillon avec plage horaire → ouvert au début de la plage ; ouvert automatiquement → fermé après la plage quand plus personne ne compose."""
    now = datetime.now(timezone.utc)
    cursor = db.exams.find({"windows.0": {"$exists": True}, "$or": [{"status": "draft"}, {"status": "open", "auto_opened": True}]}, {"_id": 0, "id": 1, "status": 1, "windows": 1})
    async for e in cursor:
        wins = [(parse_iso(w.get("start", "")), parse_iso(w.get("end", ""))) for w in e["windows"]]
        wins = [(a, b) for a, b in wins if a and b and b > a]
        if not wins:
            continue
        in_window = any(a <= now <= b for a, b in wins)
        if e["status"] == "draft" and in_window:
            await db.exams.update_one({"id": e["id"], "status": "draft"}, {"$set": {"status": "open", "auto_opened": True, "auto_opened_at": now_iso()}})
            logger.info("Examen %s ouvert automatiquement (plage horaire)", e["id"])
        elif e["status"] == "open" and not in_window and all(b < now for _, b in wins):
            since = (now - timedelta(minutes=10)).isoformat()
            if await db.sessions.count_documents({"exam_id": e["id"], "status": "in_progress", "last_seen": {"$gte": since}}) == 0:
                await db.exams.update_one({"id": e["id"], "status": "open"}, {"$set": {"status": "closed", "auto_closed_at": now_iso()}, "$unset": {"auto_opened": ""}})
                logger.info("Examen %s fermé automatiquement (fin de plage, plus personne)", e["id"])


async def scheduler_loop() -> None:
    while True:
        try:
            await auto_schedule()
        except Exception as exc:  # noqa: BLE001
            logger.warning("auto_schedule: %s", exc)
        try:
            await auto_submit_idle()
        except Exception as exc:  # noqa: BLE001
            logger.warning("auto_submit_idle: %s", exc)
        await asyncio.sleep(60)


def fmt_local(iso: str) -> str:
    d = datetime.fromisoformat(iso).astimezone(LOCAL_TZ)
    months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
    return f"{d.day} {months[d.month - 1]} {d.year} à {d.hour} h {d.minute:02d}" if d.minute else f"{d.day} {months[d.month - 1]} {d.year} à {d.hour} h"


BANK_KEYS = ("type", "text", "options", "correct", "expected", "hint", "points")


async def send_teams(url: str, title: str, facts: list) -> tuple:
    card = {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "contentUrl": None, "content": {
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard", "version": "1.2",
        "body": [{"type": "TextBlock", "text": title, "weight": "Bolder", "size": "Medium", "wrap": True},
                 {"type": "FactSet", "facts": [{"title": t, "value": v} for t, v in facts]}]}}]}
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.post(url, json=card)
        if r.status_code >= 300:
            hint = {401: " — Teams refuse l'accès : dans Flux de travail → Modifier → bloc « Lors de la réception d'une requête… » → « Qui peut déclencher le flux ? » doit être « Tout le monde », puis Enregistrer et recopier le lien", 404: " (lien périmé ou flux supprimé)", 400: " (contenu refusé)", 403: " (flux désactivé ou accès interdit)"}.get(r.status_code, "")
            detail = (r.text or "")[:160].replace("\n", " ")
            return False, f"HTTP {r.status_code}{hint}{f' · {detail}' if detail else ''}"
        return True, ""
    except httpx.HTTPError as e:
        logging.warning("Teams webhook failed: %s", type(e).__name__)
        return False, type(e).__name__


async def help_recipient_ids(exam: dict) -> list:
    defaults = await db.app_settings.find_one({"key": "default_help_recipients"}, {"_id": 0}) or {}
    g = await exam_group()
    ids = [exam["teacher_id"], *(exam.get("managers") or []), *(exam.get("help_recipients") or []), *(defaults.get("value") or []), *(g["members"] if group_applies(exam, g) else [])]
    return list(dict.fromkeys(ids))


async def notify_help_teams(req: dict, exam: dict):
    users = await db.users.find({"id": {"$in": req["recipients"]}}, {"_id": 0, "teams_webhook": 1, "teams_email": 1, "email": 1, "id": 1, "notify_email": 1}).to_list(100)
    when = datetime.now(LOCAL_TZ).strftime("%H:%M")
    facts = [("Élève", req["student_name"]), ("Examen", exam.get("title") or ""), ("Heure", when)]
    if req.get("reason"):
        facts.append(("Motif", req["reason"]))
    hooks = [u for u in users if u.get("teams_webhook")]
    results = await asyncio.gather(*[send_teams(u["teams_webhook"], f"🙋 {req['student_name']} a besoin d'aide", facts) for u in hooks])
    sent = [u["id"] for u, (ok, _) in zip(hooks, results) if ok]
    if exam.get("teams_webhook"):
        ok, _ = await send_teams(exam["teams_webhook"], f"🙋 {req['student_name']} a besoin d'aide", facts)
        if ok:
            sent.append("exam")
    addresses = {u["teams_email"] for u in users if u.get("teams_email")} | {u["email"] for u in users if u.get("notify_email")}
    mailed = await asyncio.gather(*[asyncio.to_thread(send_help_alert, a, req["student_name"], exam.get("title") or "", req.get("reason") or "", when) for a in addresses])
    emails_sent = [a for a, ok in zip(addresses, mailed) if ok]
    if exam.get("relay_email"):
        if await asyncio.to_thread(send_help_alert, exam["relay_email"], req["student_name"], exam.get("title") or "", req.get("reason") or "", when, exam.get("alert_key")):
            emails_sent.append(f"relais:{exam['relay_email']}")
    await db.help_requests.update_one({"id": req["id"]}, {"$set": {"teams_sent": sent, "emails_sent": emails_sent}})


def bank_question(q: dict) -> dict:
    return {k: q.get(k, [] if k in ("options", "correct") else "" if k != "points" else 1) for k in BANK_KEYS}


async def sync_bank(teacher_id: str, exam: dict):
    ts = now_iso()
    for q in exam.get("questions") or []:
        if not (q.get("text") or "").strip():
            continue
        await db.question_bank.update_one(
            {"teacher_id": teacher_id, "question_id": q["id"]},
            {"$set": {"question": bank_question(q), "subject": exam.get("subject") or "", "exam_title": exam.get("title") or "", "exam_id": exam["id"], "updated_at": ts},
             "$setOnInsert": {"id": str(uuid.uuid4()), "teacher_id": teacher_id, "question_id": q["id"], "source": "auto", "hidden": False, "created_at": ts}},
            upsert=True)


def auto_score(q: dict, v, partial: bool):
    correct = q.get("correct") or []
    if q.get("type") != "mcq" or not correct:
        return None
    good = {q["options"][k] for k in correct if k < len(q.get("options") or [])}
    given = set(v) if isinstance(v, list) else set() if v in (None, "") else {v}
    pts = float(q.get("points") or 0)
    if given == good:
        return pts
    if partial and len(correct) > 1:
        return round(max(0.0, (len(given & good) - len(given - good)) / len(good)) * pts, 2)
    return 0.0


LT_URL = os.environ.get("LANGUAGETOOL_URL", "").rstrip("/")
LT_LANGS = {"fr-CA", "fr", "en-CA", "en-US", "en-GB", "auto"}


class SpellIn(BaseModel):
    text: str
    language: str = "fr-CA"


@api.get("/spell/status")
async def spell_status():
    return {"enabled": bool(LT_URL)}


@api.post("/spell/check")
async def spell_check(body: SpellIn, request: Request, x_session_token: str = Header(None)):
    if not LT_URL:
        raise HTTPException(status_code=503, detail="Correcteur non configuré")
    if x_session_token:
        if not await db.sessions.find_one({"token": x_session_token}, {"_id": 1}):
            raise HTTPException(status_code=401, detail="Session élève invalide")
    elif not extract_token(request):
        raise HTTPException(status_code=401, detail="Non autorisé")
    text = body.text[:20000]
    lang = body.language if body.language in LT_LANGS else "fr-CA"
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            r = await client.post(f"{LT_URL}/v2/check", data={"text": text, "language": lang, "motherTongue": "fr"})
            r.raise_for_status()
            data = r.json()
    except httpx.HTTPError as e:
        logger.warning(f"LanguageTool indisponible: {e}")
        raise HTTPException(status_code=502, detail="Correcteur indisponible")
    out = []
    for m in data.get("matches", []):
        rule = m.get("rule", {})
        out.append({
            "offset": m["offset"], "length": m["length"],
            "message": m.get("shortMessage") or m.get("message", ""),
            "detail": m.get("message", ""),
            "kind": "spelling" if rule.get("issueType") == "misspelling" or rule.get("category", {}).get("id") == "TYPOS" else "grammar",
            "replacements": [x["value"] for x in m.get("replacements", [])[:6]],
        })
    return {"matches": out, "language": data.get("language", {}).get("code", lang)}


async def current_session(x_session_token: str = Header(None)) -> dict:
    if not x_session_token:
        raise HTTPException(status_code=401, detail="Session élève manquante")
    s = await db.sessions.find_one({"token": x_session_token}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=401, detail="Session élève invalide")
    return s


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    return " ".join("".join(c for c in s if unicodedata.category(c) != "Mn").lower().split())


def match_roster(students: list, name: str, number: str):
    n, num = norm(name), number.strip().lower()
    for st in students:
        snum = (st.get("student_number") or "").strip().lower()
        if snum and num and snum == num:
            return st
        if norm(st["name"]) == n and (not snum or snum == num):
            return st
    return None


def public_exam(exam: dict) -> dict:
    keys = ["id", "title", "subject", "instructions", "exam_type", "duration_minutes", "questions", "writing_prompt", "settings", "status", "doc_answer_mode"]
    out = {k: exam.get(k) for k in keys}
    out["questions"] = [{**{k: v for k, v in q.items() if k not in ("correct", "expected")}, "multi": len(q.get("correct") or []) > 1} for q in (exam.get("questions") or [])]
    out["settings"] = {k: v for k, v in (exam.get("settings") or {}).items() if k != "exit_code"}
    f = exam.get("file")
    out["file"] = {"filename": f["filename"], "content_type": f["content_type"], "kind": f["kind"], "html": f.get("html"), "label": f.get("label") or ""} if f else None
    out["extra_files"] = [{"id": x["id"], "filename": x["filename"], "content_type": x["content_type"], "kind": x["kind"], "html": x.get("html"), "label": x.get("label") or ""} for x in (exam.get("extra_files") or [])]
    return out


def public_session(s: dict) -> dict:
    return {k: v for k, v in s.items() if k not in ("token",)}


def exam_for_session(exam: dict, s: dict) -> dict:
    out = public_exam(exam)
    if (exam.get("settings") or {}).get("shuffle_options"):
        for q in out["questions"]:
            if q.get("type") == "mcq":
                opts = list(q.get("options") or [])
                random.Random(f"{s['id']}:{q['id']}").shuffle(opts)
                q["options"] = opts
    extra = [t for t in (s.get("tools_override") or []) if t not in (out["settings"].get("allowed_tools") or [])]
    if extra:
        out["settings"] = {**out["settings"], "allowed_tools": [*(out["settings"].get("allowed_tools") or []), *extra]}
    return out


def deadline_of(session: dict, exam: dict):
    return None  # temps toujours illimité


def pause_since(session: dict, exam: dict):
    ts = session.get("paused_at") or exam.get("paused_at")
    return datetime.fromisoformat(ts) if ts else None


def pause_info(session: dict, exam: dict) -> dict:
    since = pause_since(session, exam)
    return {"paused": bool(since) and session.get("status") == "in_progress", "pause_message": (session.get("pause_message") if session.get("paused_at") else exam.get("pause_message")) or ""}


async def resume_sessions(query: dict, exam_pause_at: str | None, detail: str):
    now = datetime.now(timezone.utc)
    count = 0
    async for s in db.sessions.find({**query, "status": "in_progress"}, {"_id": 0, "id": 1, "paused_at": 1, "paused_seconds": 1}):
        since = s.get("paused_at") or exam_pause_at
        if not since:
            continue
        secs = (now - datetime.fromisoformat(since)).total_seconds()
        ev = {"type": "resumed", "detail": f"{detail} ({round(secs / 60)} min ajoutées au chronomètre)", "at": now_iso(), "counted": False}
        await db.sessions.update_one({"id": s["id"]}, {"$set": {"paused_at": None, "pause_message": ""}, "$inc": {"paused_seconds": secs}, "$push": {"events": ev}})
        count += 1
    return count


# ---------- Auth ----------
@api.post("/auth/login")
async def login(body: LoginIn, request: Request, response: Response):
    email = body.email.strip().lower()
    ident = f"{request.client.host if request.client else 'x'}:{email}"
    att = await db.login_attempts.find_one({"identifier": ident})
    if att and att.get("count", 0) >= 5 and att.get("locked_until") and datetime.fromisoformat(att["locked_until"]) > datetime.now(timezone.utc):
        raise HTTPException(status_code=429, detail="Trop de tentatives. Réessayez dans 15 minutes.")
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        count = (att.get("count", 0) if att else 0) + 1
        upd = {"count": count}
        if count >= 5:
            upd["locked_until"] = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat()
        await db.login_attempts.update_one({"identifier": ident}, {"$set": upd}, upsert=True)
        raise HTTPException(status_code=401, detail="Courriel ou mot de passe invalide")
    if user.get("active") is False:
        raise HTTPException(status_code=403, detail="Ce compte a été désactivé. Contactez l'administrateur.")
    await db.login_attempts.delete_many({"identifier": ident})
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": now_iso()}})
    await db.login_log.insert_one({"user_id": user["id"], "email": email, "at": now_iso(), "ip": request.client.host if request.client else "", "ua": (request.headers.get("user-agent") or "")[:160]})
    set_auth_cookies(response, create_access_token(user["id"], email), create_refresh_token(user["id"]))
    return {**public_user(user), "access_token": create_access_token(user["id"], email)}


@api.post("/auth/change-password")
async def change_password(body: ChangePasswordIn, user: dict = Depends(current_teacher)):
    full = await db.users.find_one({"id": user["id"]})
    if not verify_password(body.current_password, full["password_hash"]):
        raise HTTPException(status_code=400, detail="Mot de passe actuel incorrect")
    if body.current_password == body.new_password:
        raise HTTPException(status_code=400, detail="Le nouveau mot de passe doit être différent")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(body.new_password), "must_change_password": False}})
    return {**user, "must_change_password": False}


# ---------- Admin : gestion des comptes ----------
@api.get("/admin/users")
async def admin_list_users(_: dict = Depends(current_admin)):
    users = await db.users.find({}, {"_id": 0, "password_hash": 0}).sort("created_at", 1).to_list(1000)
    return [public_user(u) for u in users]


@api.post("/admin/users", status_code=201)
async def admin_create_user(body: UserCreateIn, _: dict = Depends(current_admin)):
    email = body.email.strip().lower()
    if "@" not in email:
        raise HTTPException(status_code=400, detail="Courriel invalide")
    if body.role not in ("teacher", "admin", "secretary"):
        raise HTTPException(status_code=400, detail="Rôle invalide")
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Ce courriel est déjà utilisé")
    user = {"id": str(uuid.uuid4()), "email": email, "name": body.name.strip(), "role": body.role, "active": True,
            "must_change_password": True, "password_hash": hash_password(body.password), "created_at": now_iso()}
    await db.users.insert_one(user)
    sent = await asyncio.to_thread(send_welcome, email, user["name"], body.password)
    return {**public_user(user), "email_sent": sent}


@api.post("/admin/users/import")
async def admin_import_users(body: ImportUsersIn, _: dict = Depends(current_admin)):
    if body.role not in ("teacher", "admin", "secretary"):
        raise HTTPException(status_code=400, detail="Rôle invalide")
    created, errors = [], []
    for raw in body.text.splitlines():
        line = raw.strip()
        if not line:
            continue
        parts = [p.strip() for p in re.split(r"[;,\t]", line) if p.strip()]
        email = next((p.lower() for p in parts if "@" in p), None)
        name = " ".join(p for p in parts if "@" not in p).strip()
        if not email or "." not in email.split("@")[-1]:
            errors.append({"line": raw, "reason": "Courriel manquant ou invalide"})
            continue
        if not name:
            name = email.split("@")[0].replace(".", " ").title()
        if await db.users.find_one({"email": email}):
            errors.append({"line": raw, "reason": "Courriel déjà utilisé"})
            continue
        pwd = gen_password()
        user = {"id": str(uuid.uuid4()), "email": email, "name": name, "role": body.role, "active": True,
                "must_change_password": True, "password_hash": hash_password(pwd), "created_at": now_iso()}
        await db.users.insert_one(user)
        sent = await asyncio.to_thread(send_welcome, email, name, pwd)
        created.append({"id": user["id"], "name": name, "email": email, "password": pwd, "email_sent": sent})
    return {"created": created, "errors": errors, "mail_configured": mail_configured()}


@api.get("/admin/mail-status")
async def admin_mail_status(_: dict = Depends(current_admin)):
    servers = [{"name": s["name"], "host": s["host"], "port": s["port"], "sender": s["sender"]} for s in smtp_servers()]
    return {"configured": mail_configured(), "sender": os.environ.get("MAIL_FROM", ""), "servers": servers}


class MailTestIn(BaseModel):
    server: Optional[str] = None


@api.post("/admin/mail-test")
async def admin_mail_test(body: MailTestIn, user: dict = Depends(current_admin)):
    to = user["email"]
    when = datetime.now(LOCAL_TZ).strftime("%Y-%m-%d %H:%M")
    text = f"Test d'envoi MonExamEnLigne ({when}). Si vous lisez ceci, le serveur SMTP fonctionne."
    try:
        used = await asyncio.to_thread(send_mail, to, "[MonExamEnLigne] Test du serveur de courriel", text, f"<p>{text}</p>", body.server)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(400, f"Envoi échoué ({type(e).__name__}) : {str(e)[:200]}")
    return {"ok": True, "to": to, "server": used}


STARTED_AT = now_iso()


async def exam_activity() -> dict:
    since = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    rows = await db.sessions.find({"status": "in_progress", "last_seen": {"$gte": since}}, {"_id": 0, "exam_id": 1}).to_list(5000)
    counts: Dict[str, int] = {}
    for r in rows:
        counts[r["exam_id"]] = counts.get(r["exam_id"], 0) + 1
    exams = []
    if counts:
        docs = await db.exams.find({"id": {"$in": list(counts)}}, {"_id": 0, "id": 1, "title": 1, "teacher_id": 1, "code": 1}).to_list(500)
        teachers = {u["id"]: u.get("name") or u.get("email") for u in await db.users.find({"id": {"$in": [d["teacher_id"] for d in docs]}}, {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(500)}
        exams = sorted([{"id": d["id"], "title": d["title"], "code": d["code"], "teacher": teachers.get(d["teacher_id"], "?"), "students": counts[d["id"]]} for d in docs], key=lambda e: -e["students"])
        pend = await db.sessions.find({"exam_id": {"$in": list(counts)}, "status": {"$in": ["in_progress", "locked"]}}, {"_id": 0, "id": 1, "exam_id": 1, "student_name": 1, "student_number": 1, "status": 1, "last_seen": 1, "started_at": 1}).to_list(5000)
        for e in exams:
            rows_e = [r for r in pend if r["exam_id"] == e["id"]]
            e["pending"] = sorted([{"id": r["id"], "name": r.get("student_name", ""), "number": r.get("student_number", ""), "status": r["status"], "last_seen": r.get("last_seen") or r.get("started_at"), "active": (r.get("last_seen") or "") >= since} for r in rows_e], key=lambda x: (not x["active"], x["name"].lower()))
            e["pending_total"] = len(rows_e)
    open_total = await db.sessions.count_documents({"status": "in_progress"})
    return {"active_students": sum(counts.values()), "exams": exams, "window_min": 10, "in_progress_total": open_total}


@api.get("/admin/live")
async def admin_live(_: dict = Depends(current_admin)):
    return await exam_activity()


@api.get("/admin/health")
async def admin_health(_: dict = Depends(current_admin)):
    t0 = time.perf_counter()
    try:
        await db.command("ping")
        db_ok, db_ms = True, round((time.perf_counter() - t0) * 1000)
    except Exception:
        db_ok, db_ms = False, None
    counts = {c: await db[c].estimated_document_count() for c in ("users", "exams", "sessions", "classes")} if db_ok else {}
    du = shutil.disk_usage("/")
    api_domain = os.environ.get("API_DOMAIN", "")
    tunnel = {"domain": api_domain, "ok": None, "ms": None}
    if api_domain:
        try:
            t1 = time.perf_counter()
            async with httpx.AsyncClient(timeout=8) as client:
                r = await client.get(f"https://{api_domain}/api/")
            tunnel.update(ok=r.status_code == 200, ms=round((time.perf_counter() - t1) * 1000))
        except Exception:
            tunnel["ok"] = False
    backups = sorted(Path("/sauvegardes").glob("monexam_*.gz"), key=lambda p: p.stat().st_mtime) if Path("/sauvegardes").is_dir() else []
    last = backups[-1] if backups else None
    return {
        "time": now_iso(), "started_at": STARTED_AT, "version": os.environ.get("GIT_SHA", "dev"), "workers": os.environ.get("WEB_CONCURRENCY", "1"),
        "activity": await exam_activity(),
        "db": {"ok": db_ok, "ms": db_ms, "name": os.environ.get("DB_NAME", ""), "atlas": "mongodb+srv" in os.environ.get("MONGO_URL", ""), "counts": counts},
        "disk": {"total_gb": round(du.total / 1e9, 1), "free_gb": round(du.free / 1e9, 1), "used_pct": round(du.used / du.total * 100)},
        "tunnel": tunnel, "mail": mail_configured(),
        "backup": {"last_at": datetime.fromtimestamp(last.stat().st_mtime, tz=timezone.utc).isoformat() if last else None, "size_mb": round(last.stat().st_size / 1e6, 2) if last else None, "count": len(backups)},
    }


@api.get("/admin/activity")
async def admin_activity(_: dict = Depends(current_admin)):
    users = await db.users.find({}, {"_id": 0, "password_hash": 0}).sort("name", 1).to_list(1000)
    exams = await db.exams.find({}, {"_id": 0, "id": 1, "teacher_id": 1, "title": 1, "subject": 1, "status": 1, "exam_type": 1, "created_at": 1}).to_list(5000)
    counts = {}
    async for row in db.sessions.aggregate([{"$group": {"_id": "$exam_id", "n": {"$sum": 1}, "submitted": {"$sum": {"$cond": [{"$eq": ["$status", "submitted"]}, 1, 0]}}}}]):
        counts[row["_id"]] = {"sessions": row["n"], "submitted": row["submitted"]}
    logins = {}
    async for l in db.login_log.find({}, {"_id": 0}).sort("at", -1).limit(5000):
        logins.setdefault(l["user_id"], []).append({"at": l["at"], "ip": l.get("ip", "")})
    out = []
    for u in users:
        ex = sorted([{**e, **counts.get(e["id"], {"sessions": 0, "submitted": 0})} for e in exams if e["teacher_id"] == u["id"]], key=lambda e: e["created_at"], reverse=True)
        lg = logins.get(u["id"], [])
        out.append({**public_user(u), "exams": ex, "logins": lg[:20], "login_count": len(lg)})
    return out


@api.delete("/admin/users/{user_id}")
async def admin_delete_user(user_id: str, transfer: bool = False, admin: dict = Depends(current_admin)):
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Compte introuvable")
    if user_id == admin["id"]:
        raise HTTPException(status_code=400, detail="Vous ne pouvez pas supprimer votre propre compte")
    owned = await db.exams.count_documents({"teacher_id": user_id})
    if owned and not transfer:
        raise HTTPException(status_code=409, detail=f"Ce compte possède encore {owned} examen(s). Transférez-les-vous ou supprimez-les d'abord.")
    if owned:
        await db.exams.update_many({"teacher_id": user_id}, {"$set": {"teacher_id": admin["id"]}, "$addToSet": {"managers": user_id}})
        await db.exams.update_many({"teacher_id": admin["id"]}, {"$pull": {"managers": user_id}})
    await db.exams.update_many({}, {"$pull": {"managers": user_id, "help_recipients": user_id}})
    await db.app_settings.update_one({"key": "exam_group"}, {"$pull": {"members": user_id}})
    await db.app_settings.update_one({"key": "default_help_recipients"}, {"$pull": {"value": user_id}})
    await db.users.delete_one({"id": user_id})
    logger.info("compte supprimé par %s : %s <%s> (%d examen(s) transféré(s))", admin.get("email"), target.get("name", ""), target.get("email", ""), owned)
    return {"ok": True, "transferred": owned}


@api.put("/admin/users/{user_id}")
async def admin_update_user(user_id: str, body: UserUpdateIn, admin: dict = Depends(current_admin)):
    target = await db.users.find_one({"id": user_id})
    if not target:
        raise HTTPException(status_code=404, detail="Compte introuvable")
    upd = {}
    if body.name is not None:
        upd["name"] = body.name.strip()
    if body.role is not None:
        if body.role not in ("teacher", "admin", "secretary"):
            raise HTTPException(status_code=400, detail="Rôle invalide")
        if user_id == admin["id"] and body.role != "admin":
            raise HTTPException(status_code=400, detail="Vous ne pouvez pas retirer votre propre rôle d'administrateur")
        upd["role"] = body.role
    if body.active is not None:
        if user_id == admin["id"] and not body.active:
            raise HTTPException(status_code=400, detail="Vous ne pouvez pas désactiver votre propre compte")
        upd["active"] = body.active
    if upd:
        await db.users.update_one({"id": user_id}, {"$set": upd})
    return public_user({**target, **upd})


@api.post("/admin/users/{user_id}/reset-password")
async def admin_reset_password(user_id: str, body: ResetPasswordIn, _: dict = Depends(current_admin)):
    target = await db.users.find_one({"id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Compte introuvable")
    await db.users.update_one({"id": user_id}, {"$set": {"password_hash": hash_password(body.password), "must_change_password": True}})
    sent = await asyncio.to_thread(send_welcome, target["email"], target["name"], body.password, True)
    return {"ok": True, "email_sent": sent}


@api.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie("access_token", path="/", secure=True, samesite="none")
    response.delete_cookie("refresh_token", path="/", secure=True, samesite="none")
    return {"ok": True}


@api.get("/auth/me")
async def me(user: dict = Depends(current_teacher)):
    return user


class ProfileIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    teams_webhook: Optional[str] = None
    teams_email: Optional[str] = None
    notify_email: Optional[bool] = None


@api.put("/auth/me")
async def update_me(body: ProfileIn, user: dict = Depends(current_teacher)):
    upd = {"name": body.name.strip()}
    if body.teams_webhook is not None:
        url = body.teams_webhook.strip()
        if url and not (url.startswith("https://") and len(url) > 30):
            raise HTTPException(status_code=400, detail="L'URL du webhook Teams doit commencer par https://")
        upd["teams_webhook"] = url
    if body.teams_email is not None:
        em = body.teams_email.strip().lower()
        if em and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", em):
            raise HTTPException(status_code=400, detail="Adresse courriel du canal Teams invalide")
        upd["teams_email"] = em
    if body.notify_email is not None:
        upd["notify_email"] = body.notify_email
    await db.users.update_one({"id": user["id"]}, {"$set": upd})
    fresh = await db.users.find_one({"id": user["id"]}, {"_id": 0, "teams_webhook": 1, "teams_email": 1, "notify_email": 1})
    return {**user, "name": upd["name"], "teams_configured": bool(fresh.get("teams_webhook")), "teams_email": fresh.get("teams_email") or "", "notify_email": bool(fresh.get("notify_email"))}


@api.post("/auth/me/teams-test")
async def teams_test(user: dict = Depends(current_teacher)):
    u = await db.users.find_one({"id": user["id"]}, {"_id": 0, "teams_webhook": 1, "teams_email": 1, "email": 1, "notify_email": 1})
    when = datetime.now(LOCAL_TZ).strftime("%H:%M")
    done = []
    if u.get("teams_webhook"):
        ok, err = await send_teams(u["teams_webhook"], "Test MonExamEnLigne", [("Destinataire", user["name"]), ("Message", "Si vous voyez cette carte, les alertes d'aide fonctionneront.")])
        if not ok:
            raise HTTPException(status_code=400, detail=f"Teams a refusé le message : {err}")
        done.append("webhook")
    targets = [a for a in (u.get("teams_email"), u["email"] if u.get("notify_email") else None) if a]
    if targets and not mail_configured():
        raise HTTPException(status_code=503, detail="L'envoi de courriels n'est pas configuré sur le serveur (SMTP)")
    for a in targets:
        if not await asyncio.to_thread(send_help_alert, a, "Élève test", "Test MonExamEnLigne", "Ceci est un test : les alertes d'aide fonctionnent.", when):
            raise HTTPException(status_code=400, detail=f"Échec de l'envoi du courriel à {a}")
        done.append(a)
    if not done:
        raise HTTPException(status_code=400, detail="Aucun moyen de notification configuré (courriel du canal Teams, courriel personnel ou webhook)")
    return {"ok": True, "sent": done}


@api.post("/exams/{exam_id}/teams-test")
async def exam_teams_test(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await db.exams.find_one({"id": exam_id, **(await exam_access(user))}, {"_id": 0, "teams_webhook": 1, "title": 1})
    if not exam:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    if not exam.get("teams_webhook"):
        raise HTTPException(status_code=400, detail="Aucun lien Teams enregistré pour cet examen (enregistrez l'examen d'abord)")
    ok, err = await send_teams(exam["teams_webhook"], "Test MonExamEnLigne", [("Examen", exam.get("title") or ""), ("Message", "Si vous voyez cette carte, les demandes d'aide de cet examen arriveront ici.")])
    if not ok:
        raise HTTPException(status_code=400, detail=f"Teams a refusé le message : {err}")
    return {"ok": True}


@api.get("/teachers")
async def list_teachers(user: dict = Depends(current_teacher)):
    users = await db.users.find({"active": {"$ne": False}, "role": {"$ne": "secretary"}}, {"_id": 0, "id": 1, "name": 1, "email": 1, "role": 1, "teams_webhook": 1}).sort("name", 1).to_list(1000)
    return [{"id": u["id"], "name": u["name"], "email": u["email"], "role": u["role"], "teams_configured": bool(u.get("teams_webhook"))} for u in users]


# ---------- Demandes d'aide ----------
class RecipientsIn(BaseModel):
    recipients: List[str] = []


@api.get("/help-requests")
async def list_help_requests(status: str = "open", exam_id: str = "", user: dict = Depends(current_teacher)):
    flt: dict = {}
    if status:
        flt["status"] = status
    if exam_id:
        flt["exam_id"] = exam_id
    if user.get("role") != "admin":
        flt["recipients"] = user["id"]
    return await db.help_requests.find(flt, {"_id": 0}).sort("created_at", -1).to_list(200)


@api.put("/help-requests/{req_id}/handle")
async def handle_help_request(req_id: str, user: dict = Depends(current_teacher)):
    req = await db.help_requests.find_one({"id": req_id}, {"_id": 0})
    if not req or (user.get("role") != "admin" and user["id"] not in req["recipients"]):
        raise HTTPException(status_code=404, detail="Demande introuvable")
    ts = now_iso()
    await db.help_requests.update_one({"id": req_id}, {"$set": {"status": "handled", "handled_by": user["name"], "handled_at": ts}})
    await db.sessions.update_one({"id": req["session_id"]}, {"$push": {"events": {"type": "help_handled", "detail": f"Prise en charge par {user['name']}", "at": ts, "counted": False}}})
    return {**req, "status": "handled", "handled_by": user["name"], "handled_at": ts}


@api.get("/admin/help-settings")
async def admin_help_settings(_: dict = Depends(current_admin)):
    doc = await db.app_settings.find_one({"key": "default_help_recipients"}, {"_id": 0}) or {}
    exams = await db.exams.find({}, {"_id": 0, "id": 1, "title": 1, "code": 1, "status": 1, "teacher_id": 1, "help_recipients": 1}).sort("created_at", -1).to_list(500)
    names = {u["id"]: u["name"] for u in await db.users.find({}, {"_id": 0, "id": 1, "name": 1}).to_list(1000)}
    for e in exams:
        e["teacher_name"] = names.get(e["teacher_id"], "?")
        e["help_recipients"] = e.get("help_recipients") or []
    return {"default_recipients": doc.get("value") or [], "exams": exams}


@api.put("/admin/help-settings/default")
async def admin_set_default_recipients(body: RecipientsIn, _: dict = Depends(current_admin)):
    await db.app_settings.update_one({"key": "default_help_recipients"}, {"$set": {"value": body.recipients, "updated_at": now_iso()}}, upsert=True)
    return {"default_recipients": body.recipients}


class ExamGroupIn(BaseModel):
    members: List[str] = []
    active: bool = False


@api.get("/exam-group")
async def get_exam_group(_: dict = Depends(current_teacher)):
    g = await exam_group()
    names = {u["id"]: u["name"] for u in await db.users.find({"id": {"$in": g["members"]}}, {"_id": 0, "id": 1, "name": 1}).to_list(100)} if g["members"] else {}
    return {**g, "member_names": [names.get(m, "?") for m in g["members"]]}


@api.put("/admin/exam-group")
async def admin_set_exam_group(body: ExamGroupIn, _: dict = Depends(current_admin)):
    await db.app_settings.update_one({"key": "exam_group"}, {"$set": {"members": body.members, "active": body.active, "updated_at": now_iso()}}, upsert=True)
    return await exam_group()


@api.put("/admin/exams/{exam_id}/help-recipients")
async def admin_set_exam_recipients(exam_id: str, body: RecipientsIn, _: dict = Depends(current_admin)):
    r = await db.exams.update_one({"id": exam_id}, {"$set": {"help_recipients": body.recipients}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    return {"help_recipients": body.recipients}


# ---------- Sonnerie d'alerte ----------
SOUND_TYPES = {"audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/ogg": "ogg"}


async def store_sound(file: UploadFile) -> dict:
    ctype = (file.content_type or "").split(";")[0].lower()
    ext = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ctype not in SOUND_TYPES and ext not in ("mp3", "wav", "ogg"):
        raise HTTPException(status_code=400, detail="Format accepté : MP3, WAV ou OGG")
    data = await file.read()
    if len(data) > 2 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Fichier trop volumineux (max 2 Mo)")
    if not data:
        raise HTTPException(status_code=400, detail="Fichier vide")
    ctype = ctype if ctype in SOUND_TYPES else {"mp3": "audio/mpeg", "wav": "audio/wav", "ogg": "audio/ogg"}[ext]
    fid = await files_bucket.upload_from_stream(file.filename or f"sonnerie.{ext}", data, metadata={"contentType": ctype, "kind": "alert_sound"})
    return {"gridfs_id": str(fid), "content_type": ctype, "name": file.filename or "", "size": len(data)}


async def sound_response(file_doc: Optional[dict]):
    if not file_doc:
        return Response(status_code=204)
    data = await read_file(file_doc)
    return Response(content=data, media_type=file_doc["content_type"], headers={"Cache-Control": "private, max-age=60"})


@api.get("/alert-sound")
async def get_alert_sound(user: dict = Depends(current_teacher)):
    u = await db.users.find_one({"id": user["id"]}, {"_id": 0, "alert_sound_id": 1})
    if u.get("alert_sound_id"):
        return await sound_response(u["alert_sound_id"])
    doc = await db.app_settings.find_one({"key": "default_alert_sound"}, {"_id": 0})
    return await sound_response((doc or {}).get("value"))


@api.post("/auth/me/alert-sound")
async def upload_my_sound(file: UploadFile = File(...), user: dict = Depends(current_teacher)):
    u = await db.users.find_one({"id": user["id"]}, {"_id": 0, "alert_sound_id": 1})
    await drop_file(u.get("alert_sound_id"))
    doc = await store_sound(file)
    await db.users.update_one({"id": user["id"]}, {"$set": {"alert_sound_id": doc}})
    return {"alert_sound": "custom", "name": doc["name"]}


@api.delete("/auth/me/alert-sound")
async def delete_my_sound(user: dict = Depends(current_teacher)):
    u = await db.users.find_one({"id": user["id"]}, {"_id": 0, "alert_sound_id": 1})
    await drop_file(u.get("alert_sound_id"))
    await db.users.update_one({"id": user["id"]}, {"$unset": {"alert_sound_id": ""}})
    return {"alert_sound": "default"}


@api.get("/admin/alert-sound")
async def admin_get_default_sound(_: dict = Depends(current_admin)):
    doc = await db.app_settings.find_one({"key": "default_alert_sound"}, {"_id": 0})
    return {"configured": bool((doc or {}).get("value")), "name": ((doc or {}).get("value") or {}).get("name", "")}


@api.post("/admin/alert-sound")
async def admin_upload_default_sound(file: UploadFile = File(...), _: dict = Depends(current_admin)):
    doc = await db.app_settings.find_one({"key": "default_alert_sound"}, {"_id": 0})
    await drop_file((doc or {}).get("value"))
    new = await store_sound(file)
    await db.app_settings.update_one({"key": "default_alert_sound"}, {"$set": {"value": new, "updated_at": now_iso()}}, upsert=True)
    return {"configured": True, "name": new["name"]}


@api.delete("/admin/alert-sound")
async def admin_delete_default_sound(_: dict = Depends(current_admin)):
    doc = await db.app_settings.find_one({"key": "default_alert_sound"}, {"_id": 0})
    await drop_file((doc or {}).get("value"))
    await db.app_settings.delete_one({"key": "default_alert_sound"})
    return {"configured": False, "name": ""}


# ---------- Chemins des logiciels d'aide (app Windows) ----------
class ToolPathsIn(BaseModel):
    paths: Dict[str, List[str]] = {}


@api.get("/tool-paths")
async def get_tool_paths():
    doc = await db.app_settings.find_one({"key": "tool_paths"}, {"_id": 0})
    return (doc or {}).get("value") or {}


@api.put("/admin/tool-paths")
async def set_tool_paths(body: ToolPathsIn, _: dict = Depends(current_admin)):
    clean = {k: [p.strip() for p in v if p.strip()] for k, v in body.paths.items() if k in ("wordq", "lexibar", "antidote")}
    await db.app_settings.update_one({"key": "tool_paths"}, {"$set": {"value": clean, "updated_at": now_iso()}}, upsert=True)
    return clean


@api.post("/auth/refresh")
async def refresh(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=401, detail="Non authentifié")
    payload = decode_token(token, "refresh")
    user = await db.users.find_one({"id": payload["sub"]})
    if not user:
        raise HTTPException(status_code=401, detail="Utilisateur introuvable")
    set_auth_cookies(response, create_access_token(user["id"], user["email"]), token)
    return {"ok": True}


# ---------- Teacher: exams ----------
@api.get("/exams")
async def list_exams(all: bool = False, user: dict = Depends(current_teacher)):
    await auto_schedule()
    access = await exam_access(user)
    show_all = bool(all) and user.get("role") == "admin"
    exams = await db.exams.find({} if show_all else access, {"_id": 0}).sort("created_at", -1).to_list(500)
    mine = {e["id"] for e in await db.exams.find(access, {"_id": 0, "id": 1}).to_list(500)} if show_all else None
    owner_ids = {e["teacher_id"] for e in exams if e["teacher_id"] != user["id"]}
    names = {u["id"]: u["name"] for u in await db.users.find({"id": {"$in": list(owner_ids)}}, {"_id": 0, "id": 1, "name": 1}).to_list(500)} if owner_ids else {}
    since_live = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    for e in exams:
        e["session_count"] = await db.sessions.count_documents({"exam_id": e["id"]})
        e["active_count"] = await db.sessions.count_documents({"exam_id": e["id"], "status": "in_progress", "last_seen": {"$gte": since_live}}) if e.get("status") == "open" else 0
        e["flagged_count"] = await db.sessions.count_documents({"exam_id": e["id"], "violations": {"$gt": 0}})
        e["locked_count"] = await db.sessions.count_documents({"exam_id": e["id"], "status": "locked"})
        e["is_manager"] = e["teacher_id"] != user["id"]
        e["owner_name"] = names.get(e["teacher_id"], "") if e["is_manager"] else ""
        e["admin_only"] = mine is not None and e["id"] not in mine
        e["window"] = window_state(e)
    return exams


@api.post("/exams")
async def create_exam(body: ExamIn, user: dict = Depends(current_teacher)):
    code = new_code()
    while await db.exams.find_one({"code": code}):
        code = new_code()
    data = body.model_dump()
    data["settings"]["exit_code"] = data["settings"].get("exit_code") or new_exit_code()
    exam = {**data, "id": str(uuid.uuid4()), "teacher_id": user["id"], "code": code, "file": None, "created_at": now_iso(), "alert_key": new_alert_key()}
    await db.exams.insert_one(exam)
    exam.pop("_id", None)
    await sync_bank(user["id"], exam)
    return exam


@api.get("/exams/{exam_id}")
async def get_exam(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    if not exam.get("alert_key"):
        exam["alert_key"] = new_alert_key()
        await db.exams.update_one({"id": exam_id}, {"$set": {"alert_key": exam["alert_key"]}})
    return exam


@api.post("/exams/{exam_id}/relay-test")
async def exam_relay_test(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await db.exams.find_one({"id": exam_id, **(await exam_access(user))}, {"_id": 0, "relay_email": 1, "alert_key": 1, "title": 1})
    if not exam:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    if not exam.get("relay_email"):
        raise HTTPException(status_code=400, detail="Aucun courriel relais enregistré pour cet examen (enregistrez l'examen d'abord)")
    if not mail_configured():
        raise HTTPException(status_code=400, detail="Le courriel n'est pas configuré sur le serveur")
    when = datetime.now(LOCAL_TZ).strftime("%H:%M")
    ok = await asyncio.to_thread(send_help_alert, exam["relay_email"], "Élève test", exam.get("title") or "", "Ceci est un test : le relais Teams de cet examen fonctionne.", when, exam.get("alert_key"))
    if not ok:
        raise HTTPException(status_code=400, detail=f"Échec de l'envoi du courriel à {exam['relay_email']}")
    return {"ok": True, "subject_tag": f"[MonExam:{exam.get('alert_key')}]"}


class DuplicateIn(BaseModel):
    title: Optional[str] = None
    groups: List[str] = []


async def clone_exam(src: dict, user: dict, title: str) -> dict:
    code = new_code()
    while await db.exams.find_one({"code": code}):
        code = new_code()
    exam = {k: v for k, v in src.items() if k not in ("id", "code", "teacher_id", "created_at", "paused_at", "pause_message", "file", "extra_files", "managers")}
    exam.update({"id": str(uuid.uuid4()), "code": code, "teacher_id": user["id"], "title": title, "status": "draft", "alert_key": new_alert_key(), "relay_email": None,
                 "windows": [], "file": None, "extra_files": [], "managers": [m for m in (src.get("managers") or []) + [src["teacher_id"]] if m != user["id"]], "created_at": now_iso()})
    exam["settings"] = {**(src.get("settings") or {}), "exit_code": new_exit_code()}
    async def clone(f):
        data = await read_file(f)
        fid = await files_bucket.upload_from_stream(f["filename"], data, metadata={"contentType": f["content_type"], "exam_id": exam["id"]})
        return {**f, "id": str(uuid.uuid4()), "gridfs_id": str(fid), "uploaded_at": now_iso()}
    if src.get("file"):
        exam["file"] = await clone(src["file"])
    exam["extra_files"] = [await clone(x) for x in src.get("extra_files") or []]
    await db.exams.insert_one(exam)
    exam.pop("_id", None)
    return exam


@api.post("/exams/{exam_id}/duplicate", status_code=201)
async def duplicate_exam(exam_id: str, body: Optional[DuplicateIn] = None, user: dict = Depends(current_teacher)):
    src = await own_exam(exam_id, user)
    groups = [g.strip() for g in (body.groups if body else []) if g and g.strip()]
    if groups:
        base = (body.title.strip() if body and body.title and body.title.strip() else src["title"])
        exams = [await clone_exam(src, user, f"{base} — {g}") for g in groups]
        return {"created": len(exams), "exams": [{"id": e["id"], "title": e["title"], "code": e["code"]} for e in exams]}
    title = body.title.strip() if body and body.title and body.title.strip() else f"{src['title']} (copie)"
    return await clone_exam(src, user, title)


@api.put("/exams/{exam_id}")
async def update_exam(exam_id: str, body: ExamIn, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    data = body.model_dump()
    data["settings"]["exit_code"] = data["settings"].get("exit_code") or new_exit_code()
    await db.exams.update_one({"id": exam_id}, {"$set": data})
    exam = await own_exam(exam_id, user)
    await sync_bank(user["id"], exam)
    return exam


@api.delete("/exams/{exam_id}")
async def delete_exam(exam_id: str, user: dict = Depends(current_teacher)):
    is_admin = user.get("role") == "admin"
    exam = await db.exams.find_one({"id": exam_id}, {"_id": 0}) if is_admin else await own_exam(exam_id, user)
    if not exam:
        raise HTTPException(status_code=404, detail="Examen introuvable")
    if exam["teacher_id"] != user["id"] and not is_admin:
        raise HTTPException(status_code=403, detail="Seul le propriétaire de l'examen (ou un administrateur) peut le supprimer")
    await drop_file(exam.get("file"))
    for x in exam.get("extra_files") or []:
        await drop_file(x)
    await db.exams.delete_one({"id": exam_id})
    await db.sessions.delete_many({"exam_id": exam_id})
    await db.help_requests.delete_many({"exam_id": exam_id})
    return {"ok": True}


@api.delete("/exams/{exam_id}/sessions")
async def clear_exam_sessions(exam_id: str, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    r = await db.sessions.delete_many({"exam_id": exam_id})
    await db.help_requests.delete_many({"exam_id": exam_id})
    await db.exams.update_one({"id": exam_id}, {"$unset": {"paused_at": "", "pause_message": ""}})
    return {"deleted": r.deleted_count}


@api.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0, "exam_id": 1})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    await db.sessions.delete_one({"id": session_id})
    await db.help_requests.delete_many({"session_id": session_id})
    return {"ok": True}


MAX_EXAM_FILES = 5


async def build_file_doc(exam_id: str, file: UploadFile) -> tuple:
    name = file.filename or "document"
    ext = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if ext not in ("pdf", "docx"):
        raise HTTPException(status_code=400, detail="Formats acceptés : PDF ou Word (.docx)")
    data = await file.read()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Fichier trop volumineux (max 20 Mo)")
    ctype = "application/pdf" if ext == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    fid = await files_bucket.upload_from_stream(name, data, metadata={"contentType": ctype, "exam_id": exam_id})
    html = None
    if ext == "docx":
        html = (await asyncio.to_thread(mammoth.convert_to_html, io.BytesIO(data))).value
    file_doc = {"id": str(uuid.uuid4()), "gridfs_id": str(fid), "filename": name, "content_type": ctype,
                "kind": ext, "size": len(data), "html": html, "uploaded_at": now_iso()}
    if ext == "pdf":
        has_text = await asyncio.to_thread(pdf_has_text, data)
        file_doc["ocr"] = "none" if has_text else ("pending" if shutil.which("ocrmypdf") else "unavailable")
    return file_doc, data


@api.post("/exams/{exam_id}/file")
async def upload_exam_file(exam_id: str, file: UploadFile = File(...), user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    file_doc, data = await build_file_doc(exam_id, file)
    await drop_file(exam.get("file"))
    await db.exams.update_one({"id": exam_id}, {"$set": {"file": file_doc}})
    if file_doc.get("ocr") == "pending":
        asyncio.create_task(ocr_exam_file(exam_id, file_doc["id"], data, file_doc["filename"]))
    return file_doc


@api.post("/exams/{exam_id}/files")
async def upload_extra_file(exam_id: str, file: UploadFile = File(...), user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    if not exam.get("file"):
        raise HTTPException(status_code=400, detail="Téléversez d'abord le document principal")
    extras = exam.get("extra_files") or []
    if len(extras) + 1 >= MAX_EXAM_FILES:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_EXAM_FILES} documents par examen")
    file_doc, data = await build_file_doc(exam_id, file)
    await db.exams.update_one({"id": exam_id}, {"$push": {"extra_files": file_doc}})
    if file_doc.get("ocr") == "pending":
        asyncio.create_task(ocr_exam_file(exam_id, file_doc["id"], data, file_doc["filename"], extra=True))
    return file_doc


class FileLabelIn(BaseModel):
    label: str = ""


@api.patch("/exams/{exam_id}/files/{file_id}")
async def rename_exam_file(exam_id: str, file_id: str, body: FileLabelIn, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    label = body.label.strip()[:40]
    if file_id == "primary":
        if not exam.get("file"):
            raise HTTPException(status_code=404, detail="Aucun document principal")
        await db.exams.update_one({"id": exam_id}, {"$set": {"file.label": label}})
    else:
        if not any(f["id"] == file_id for f in exam.get("extra_files") or []):
            raise HTTPException(status_code=404, detail="Document introuvable")
        await db.exams.update_one({"id": exam_id, "extra_files.id": file_id}, {"$set": {"extra_files.$.label": label}})
    return {"ok": True, "label": label}


@api.delete("/exams/{exam_id}/files/{file_id}")
async def remove_extra_file(exam_id: str, file_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    target = next((f for f in exam.get("extra_files") or [] if f["id"] == file_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Document introuvable")
    await drop_file(target)
    await db.exams.update_one({"id": exam_id}, {"$pull": {"extra_files": {"id": file_id}}})
    return {"ok": True}


@api.get("/exams/{exam_id}/files/{file_id}")
async def teacher_download_extra(exam_id: str, file_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    target = next((f for f in exam.get("extra_files") or [] if f["id"] == file_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Document introuvable")
    return Response(content=await read_file(target), media_type=target["content_type"])


def pdf_has_text(data: bytes) -> bool:
    try:
        with pymupdf.open(stream=data, filetype="pdf") as doc:
            return sum(len(p.get_text("text").strip()) for p in doc) > 40
    except Exception:
        return True


def run_ocr(data: bytes) -> bytes:
    with tempfile.TemporaryDirectory() as td:
        src, dst = Path(td) / "in.pdf", Path(td) / "out.pdf"
        src.write_bytes(data)
        subprocess.run(["ocrmypdf", "--skip-text", "--language", "fra+eng", "--optimize", "0", "--output-type", "pdf", "--jobs", "2", str(src), str(dst)],
                       check=True, capture_output=True, timeout=600)
        return dst.read_bytes()


async def ocr_exam_file(exam_id: str, file_id: str, data: bytes, name: str, extra: bool = False):
    where = {"id": exam_id, "extra_files.id": file_id} if extra else {"id": exam_id, "file.id": file_id}
    prefix = "extra_files.$" if extra else "file"
    try:
        out = await asyncio.to_thread(run_ocr, data)
        exam = await db.exams.find_one(where, {"_id": 0, "file": 1, "extra_files": 1})
        if not exam:
            return
        current = next((f for f in exam.get("extra_files") or [] if f["id"] == file_id), None) if extra else exam.get("file")
        if not current:
            return
        fid = await files_bucket.upload_from_stream(name, out, metadata={"contentType": "application/pdf", "exam_id": exam_id, "ocr": True})
        old_gid = current["gridfs_id"]
        await db.exams.update_one(where, {"$set": {f"{prefix}.gridfs_id": str(fid), f"{prefix}.size": len(out), f"{prefix}.ocr": "done", f"{prefix}.ocr_at": now_iso()}})
        try:
            await files_bucket.delete(ObjectId(old_gid))
        except Exception:
            pass
        logger.info("OCR terminé pour l'examen %s (%s)", exam_id, name)
    except Exception as e:
        logger.error("OCR échoué pour %s : %s", exam_id, type(e).__name__)
        await db.exams.update_one(where, {"$set": {f"{prefix}.ocr": "failed"}})


@api.post("/exams/{exam_id}/file/ocr")
async def retry_ocr(exam_id: str, user: dict = Depends(current_teacher), file_id: Optional[str] = None):
    exam = await own_exam(exam_id, user)
    extra = bool(file_id)
    f = next((x for x in exam.get("extra_files") or [] if x["id"] == file_id), None) if extra else exam.get("file")
    if not f or f.get("kind") != "pdf":
        raise HTTPException(status_code=400, detail="Aucun PDF à traiter")
    if not shutil.which("ocrmypdf"):
        raise HTTPException(status_code=503, detail="La reconnaissance de texte n'est pas installée sur ce serveur")
    data = await read_file(f)
    if extra:
        await db.exams.update_one({"id": exam_id, "extra_files.id": file_id}, {"$set": {"extra_files.$.ocr": "pending"}})
    else:
        await db.exams.update_one({"id": exam_id}, {"$set": {"file.ocr": "pending"}})
    asyncio.create_task(ocr_exam_file(exam_id, f["id"], data, f["filename"], extra=extra))
    return {"ok": True}


@api.delete("/exams/{exam_id}/file")
async def remove_exam_file(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    await drop_file(exam.get("file"))
    await db.exams.update_one({"id": exam_id}, {"$set": {"file": None}})
    return {"ok": True}


@api.get("/exams/{exam_id}/file")
async def teacher_download_file(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    if not exam.get("file"):
        raise HTTPException(status_code=404, detail="Aucun fichier")
    return Response(content=await read_file(exam["file"]), media_type=exam["file"]["content_type"])


@api.get("/exams/{exam_id}/sessions")
async def exam_sessions(exam_id: str, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    sessions = await db.sessions.find({"exam_id": exam_id}, {"_id": 0, "token": 0}).sort("started_at", 1).to_list(1000)
    return sessions


@api.get("/exams/{exam_id}/stats")
async def exam_stats(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    partial = bool((exam.get("settings") or {}).get("partial_credit"))
    sessions = await db.sessions.find({"exam_id": exam_id, "status": {"$in": ["submitted", "locked", "in_progress"]}}, {"_id": 0, "answers": 1, "grade": 1, "status": 1}).to_list(1000)
    out = []
    for q in exam.get("questions") or []:
        pts = float(q.get("points") or 0)
        answered = 0
        ratios = []
        dist = {o: 0 for o in (q.get("options") or [])} if q.get("type") == "mcq" else None
        for s in sessions:
            v = (s.get("answers") or {}).get(q["id"])
            empty = v in (None, "", "<p></p>") or (isinstance(v, list) and not v)
            if not empty:
                answered += 1
            if dist is not None and not empty:
                for o in (v if isinstance(v, list) else [v]):
                    if o in dist:
                        dist[o] += 1
            a = auto_score(q, v, partial)
            if a is None:
                g = ((s.get("grade") or {}).get("per_question") or {}).get(q["id"], {}).get("points")
                if g is not None and pts > 0:
                    ratios.append(min(1.0, max(0.0, float(g) / pts)))
            elif not empty or s.get("status") == "submitted":
                ratios.append(a / pts if pts > 0 else 0.0)
        out.append({"id": q["id"], "type": q["type"], "text": q["text"], "points": pts, "answered": answered, "total": len(sessions),
                    "graded": len(ratios), "success_rate": round(sum(ratios) / len(ratios) * 100) if ratios else None,
                    "full_marks": sum(1 for r in ratios if r >= 0.999), "distribution": dist,
                    "correct": [q["options"][k] for k in (q.get("correct") or []) if k < len(q.get("options") or [])]})
    return {"total": len(sessions), "submitted": sum(1 for s in sessions if s["status"] == "submitted"), "questions": out}


class BankIn(BaseModel):
    question: Question
    subject: str = ""


@api.get("/bank")
async def list_bank(q: str = "", type: str = "", subject: str = "", user: dict = Depends(current_teacher)):
    flt: dict = {"teacher_id": user["id"], "hidden": {"$ne": True}}
    if type:
        flt["question.type"] = type
    if subject:
        flt["subject"] = {"$regex": re.escape(subject), "$options": "i"}
    if q:
        flt["question.text"] = {"$regex": re.escape(q), "$options": "i"}
    items = await db.question_bank.find(flt, {"_id": 0}).sort("updated_at", -1).to_list(500)
    subjects = sorted({i["subject"] for i in await db.question_bank.find({"teacher_id": user["id"], "hidden": {"$ne": True}}, {"_id": 0, "subject": 1}).to_list(2000) if i.get("subject")})
    return {"items": items, "subjects": subjects}


@api.post("/bank")
async def add_bank(body: BankIn, user: dict = Depends(current_teacher)):
    if not body.question.text.strip():
        raise HTTPException(status_code=400, detail="L'énoncé est vide")
    ts = now_iso()
    qd = body.question.model_dump()
    existing = await db.question_bank.find_one({"teacher_id": user["id"], "question_id": qd["id"]}, {"_id": 0})
    if existing:
        await db.question_bank.update_one({"id": existing["id"]}, {"$set": {"question": bank_question(qd), "source": "manual", "hidden": False, "subject": body.subject or existing.get("subject", ""), "updated_at": ts}})
        return {**existing, "source": "manual", "hidden": False}
    item = {"id": str(uuid.uuid4()), "teacher_id": user["id"], "question_id": qd["id"], "question": bank_question(qd), "subject": body.subject, "exam_title": "", "exam_id": None, "source": "manual", "hidden": False, "created_at": ts, "updated_at": ts}
    await db.question_bank.insert_one(item)
    item.pop("_id", None)
    return item


@api.delete("/bank/{item_id}")
async def delete_bank(item_id: str, user: dict = Depends(current_teacher)):
    r = await db.question_bank.update_one({"id": item_id, "teacher_id": user["id"]}, {"$set": {"hidden": True}})
    if not r.matched_count:
        raise HTTPException(status_code=404, detail="Question introuvable")
    return {"ok": True}


@api.put("/sessions/{session_id}/grade")
async def grade_session(session_id: str, body: GradeIn, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    grade = {**body.model_dump(), "graded_at": now_iso()}
    await db.sessions.update_one({"id": session_id}, {"$set": {"grade": grade}})
    return grade


@api.post("/sessions/{session_id}/unlock")
async def unlock_session(session_id: str, body: UnlockIn = UnlockIn(), user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    exam = await own_exam(s["exam_id"], user)
    ts = now_iso()
    if body.mode == "grant":
        allowance = max(0, s["violations"] - exam["settings"].get("max_violations", 3)) + body.extra
        upd = {"status": "in_progress", "allowance": allowance, "locked_by": None}
        detail = f"Débloqué par l'enseignant : {body.extra} signalement(s) de plus accordé(s) (compteur conservé à {s['violations']})"
    else:
        upd = {"status": "in_progress", "violations": 0, "allowance": 0, "locked_by": None}
        detail = "Débloqué par l'enseignant : compteur remis à zéro"
    msg = body.message.strip()
    if msg:
        upd["teacher_message"] = {"text": msg, "at": ts, "read": False}
        detail += f" · Message : « {msg} »"
    ev = {"type": "unlocked", "detail": detail, "at": ts, "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": upd, "$push": {"events": ev}})
    return {"ok": True}


class LockIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@api.post("/sessions/{session_id}/lock")
async def lock_session(session_id: str, body: LockIn = LockIn(), user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    if s["status"] != "in_progress":
        raise HTTPException(status_code=400, detail="Seul un examen en cours peut être bloqué")
    ts = now_iso()
    detail = "Examen bloqué par l'enseignant" + (f" : « {body.reason.strip()} »" if body.reason.strip() else "")
    await db.sessions.update_one({"id": session_id}, {"$set": {"status": "locked", "locked_at": ts, "locked_by": "teacher", "lock_reason": body.reason.strip()},
                                                      "$push": {"events": {"type": "locked", "detail": detail, "at": ts, "counted": False}}})
    return {"ok": True}


@api.post("/sessions/{session_id}/reopen")
async def reopen_session(session_id: str, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    if s["status"] != "submitted":
        raise HTTPException(status_code=400, detail="Seule une copie remise peut être rouverte")
    ev = {"type": "reopened", "detail": "Copie rouverte par l'enseignant : l'élève peut se reconnecter", "at": now_iso(), "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"status": "in_progress", "submitted_at": None}, "$push": {"events": ev}})
    return {"ok": True}


@api.post("/sessions/{session_id}/submit")
async def submit_session_by_teacher(session_id: str, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    if user.get("role") != "admin":
        await own_exam(s["exam_id"], user)
    if s["status"] not in ("in_progress", "locked"):
        raise HTTPException(status_code=400, detail="Cette copie est déjà remise")
    ts = now_iso()
    ev = {"type": "submitted", "detail": f"Copie remise par l'enseignant ({user.get('name', '')}) avec les dernières réponses enregistrées", "at": ts, "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"status": "submitted", "submitted_at": ts, "receipt": uuid.uuid4().hex[:8].upper(), "submitted_by_teacher": user["id"]}, "$push": {"events": ev}})
    return {"ok": True}


class BulkReopenIn(BaseModel):
    session_ids: List[str] = []


@api.post("/exams/{exam_id}/sessions/reopen")
async def reopen_sessions_bulk(exam_id: str, body: BulkReopenIn, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    q = {"exam_id": exam_id, "status": "submitted"}
    if body.session_ids:
        q["id"] = {"$in": body.session_ids}
    ev = {"type": "reopened", "detail": "Copie rouverte par l'enseignant : l'élève peut se reconnecter", "at": now_iso(), "counted": False}
    r = await db.sessions.update_many(q, {"$set": {"status": "in_progress", "submitted_at": None}, "$push": {"events": ev}})
    return {"ok": True, "reopened": r.modified_count}


class BroadcastIn(BaseModel):
    text: str = Field(min_length=1, max_length=500)


@api.post("/exams/{exam_id}/broadcast")
async def broadcast(exam_id: str, body: BroadcastIn, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    text, ts = body.text.strip(), now_iso()
    ev = {"type": "teacher_message", "detail": f"Message à toute la classe : « {text} »", "at": ts, "counted": False}
    r = await db.sessions.update_many({"exam_id": exam_id, "status": {"$in": ["in_progress", "locked"]}},
                                      {"$set": {"teacher_message": {"text": text, "at": ts, "read": False}}, "$push": {"events": ev}})
    return {"sent": r.modified_count}


@api.post("/exams/{exam_id}/lock-all")
async def lock_all(exam_id: str, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    ts = now_iso()
    ev = {"type": "locked", "detail": "Examen bloqué par l'enseignant (toute la classe)", "at": ts, "counted": False}
    r = await db.sessions.update_many({"exam_id": exam_id, "status": "in_progress"},
                                      {"$set": {"status": "locked", "locked_at": ts, "locked_by": "teacher", "lock_reason": ""}, "$push": {"events": ev}})
    return {"count": r.modified_count}


class PauseIn(BaseModel):
    message: str = Field(default="", max_length=300)
    exam_ids: list[str] | None = None


async def pause_exam(exam: dict, message: str) -> int:
    if exam.get("paused_at"):
        return 0
    ts = now_iso()
    await db.exams.update_one({"id": exam["id"]}, {"$set": {"paused_at": ts, "pause_message": message}})
    ev = {"type": "paused", "detail": f"Examen mis en pause par l'enseignant{(' : ' + message) if message else ''}", "at": ts, "counted": False}
    r = await db.sessions.update_many({"exam_id": exam["id"], "status": "in_progress"}, {"$push": {"events": ev}})
    return r.modified_count


async def resume_exam(exam: dict) -> int:
    if not exam.get("paused_at"):
        return 0
    count = await resume_sessions({"exam_id": exam["id"]}, exam["paused_at"], "Reprise de l'examen")
    await db.exams.update_one({"id": exam["id"]}, {"$set": {"paused_at": None, "pause_message": ""}})
    return count


@api.post("/exams/{exam_id}/pause")
async def exam_pause(exam_id: str, body: PauseIn, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    return {"count": await pause_exam(exam, body.message.strip())}


@api.post("/exams/{exam_id}/resume")
async def exam_resume(exam_id: str, user: dict = Depends(current_teacher)):
    exam = await own_exam(exam_id, user)
    return {"count": await resume_exam(exam)}


@api.post("/exams/pause-many")
async def exams_pause_many(body: PauseIn, user: dict = Depends(current_teacher)):
    q = {**(await exam_access(user)), "status": "open"}
    if body.exam_ids:
        q["id"] = {"$in": body.exam_ids}
    total, exams = 0, 0
    async for exam in db.exams.find(q, {"_id": 0}):
        total += await pause_exam(exam, body.message.strip())
        exams += 1
    return {"exams": exams, "count": total}


@api.post("/exams/resume-many")
async def exams_resume_many(body: PauseIn, user: dict = Depends(current_teacher)):
    q = {**(await exam_access(user)), "paused_at": {"$ne": None}}
    if body.exam_ids:
        q["id"] = {"$in": body.exam_ids}
    total, exams = 0, 0
    async for exam in db.exams.find(q, {"_id": 0}):
        total += await resume_exam(exam)
        exams += 1
    return {"exams": exams, "count": total}


@api.post("/sessions/{session_id}/pause")
async def session_pause(session_id: str, body: PauseIn, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    if s["status"] != "in_progress":
        raise HTTPException(status_code=400, detail="Seule une copie en cours peut être mise en pause")
    if s.get("paused_at"):
        return {"ok": True}
    ts = now_iso()
    ev = {"type": "paused", "detail": f"Copie mise en pause par l'enseignant{(' : ' + body.message.strip()) if body.message.strip() else ''}", "at": ts, "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"paused_at": ts, "pause_message": body.message.strip()}, "$push": {"events": ev}})
    return {"ok": True}


@api.post("/sessions/{session_id}/resume")
async def session_resume(session_id: str, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    count = await resume_sessions({"id": session_id}, None, "Reprise de la copie")
    return {"ok": True, "count": count}


@api.post("/exams/{exam_id}/unlock-all")
async def unlock_all(exam_id: str, user: dict = Depends(current_teacher)):
    await own_exam(exam_id, user)
    ev = {"type": "unlocked", "detail": "Débloqué par l'enseignant (toute la classe) : compteur remis à zéro", "at": now_iso(), "counted": False}
    r = await db.sessions.update_many({"exam_id": exam_id, "status": "locked"},
                                      {"$set": {"status": "in_progress", "violations": 0, "allowance": 0, "locked_by": None}, "$push": {"events": ev}})
    return {"count": r.modified_count}


@api.post("/sessions/{session_id}/message")
async def send_session_message(session_id: str, body: ExtraMsgIn, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Le message est vide")
    ts = now_iso()
    ev = {"type": "teacher_message", "detail": f"Avertissement envoyé : « {text} »", "at": ts, "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"teacher_message": {"text": text, "at": ts, "read": False}}, "$push": {"events": ev}})
    return {"ok": True}


@api.put("/sessions/{session_id}/extra-time")
async def session_extra_time(session_id: str, body: ExtraTimeIn, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    ev = {"type": "extra_time", "detail": f"Temps supplémentaire accordé : {body.extra_minutes:g} min", "at": now_iso(), "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"extra_minutes": body.extra_minutes}, "$push": {"events": ev}})
    return {"ok": True}


class SessionToolsIn(BaseModel):
    tools: list[str] = Field(default_factory=list)


@api.put("/sessions/{session_id}/tools")
async def session_tools(session_id: str, body: SessionToolsIn, user: dict = Depends(current_teacher)):
    s = await db.sessions.find_one({"id": session_id}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Copie introuvable")
    await own_exam(s["exam_id"], user)
    tools = [t for t in body.tools if t in TOOLS]
    ev = {"type": "tools_changed", "detail": f"Outils permis pour cet élève : {', '.join(tools) if tools else 'aucun ajout'}", "at": now_iso(), "counted": False}
    await db.sessions.update_one({"id": session_id}, {"$set": {"tools_override": tools}, "$push": {"events": ev}})
    return {"ok": True, "tools_override": tools}


# ---------- Teacher: classes ----------
def class_owner(user: dict, teacher_id: Optional[str]) -> str:
    if teacher_id and teacher_id != user["id"]:
        if user.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Réservé aux administrateurs")
        return teacher_id
    return user["id"]


@api.get("/classes")
async def list_classes(teacher_id: Optional[str] = None, user: dict = Depends(current_teacher)):
    return await db.classes.find({"teacher_id": class_owner(user, teacher_id)}, {"_id": 0}).sort("created_at", -1).to_list(500)


@api.post("/classes")
async def create_class(body: ClassIn, teacher_id: Optional[str] = None, user: dict = Depends(current_teacher)):
    owner = class_owner(user, teacher_id)
    cls = {**body.model_dump(), "id": str(uuid.uuid4()), "teacher_id": owner, "created_at": now_iso()}
    if owner != user["id"]:
        cls["created_by_admin"] = user.get("name", "")
    await db.classes.insert_one(cls)
    cls.pop("_id", None)
    return cls


async def own_class(class_id: str, user: dict) -> dict:
    q = {"id": class_id} if user.get("role") == "admin" else {"id": class_id, "teacher_id": user["id"]}
    cls = await db.classes.find_one(q, {"_id": 0})
    if not cls:
        raise HTTPException(status_code=404, detail="Classe introuvable")
    return cls


@api.get("/classes/{class_id}")
async def get_class(class_id: str, user: dict = Depends(current_teacher)):
    return await own_class(class_id, user)


@api.put("/classes/{class_id}")
async def update_class(class_id: str, body: ClassIn, user: dict = Depends(current_teacher)):
    await own_class(class_id, user)
    await db.classes.update_one({"id": class_id}, {"$set": body.model_dump()})
    return await own_class(class_id, user)


@api.delete("/classes/{class_id}")
async def delete_class(class_id: str, user: dict = Depends(current_teacher)):
    await own_class(class_id, user)
    await db.classes.delete_one({"id": class_id})
    await db.exams.update_many({"class_id": class_id}, {"$set": {"class_id": None}})
    await db.exams.update_many({"attendance_class_ids": class_id}, {"$pull": {"attendance_class_ids": class_id}})
    return {"ok": True}


IMPORT_HEADERS = ["Courriel enseignant", "Classe", "Élève", "Matricule"]


@api.get("/admin/classes/template")
async def classes_template(_: dict = Depends(current_admin)):
    import openpyxl
    from openpyxl.styles import Font, PatternFill
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Listes de classe"
    ws.append(IMPORT_HEADERS)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF"); c.fill = PatternFill("solid", fgColor="1E3A8A")
    ws.append(["prenom.nom@champagneur.qc.ca", "Groupe 101", "Tremblay, Léa", "1234567"])
    ws.append(["prenom.nom@champagneur.qc.ca", "Groupe 101", "Gagnon, Noah", "1234568"])
    ws.append(["autre.prof@champagneur.qc.ca", "Groupe 202", "Roy, Zoé", ""])
    for col, w in zip("ABCD", (34, 18, 30, 14)):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    notes = wb.create_sheet("Instructions")
    for line in ["Une ligne par élève.", "Courriel enseignant : l'adresse de connexion de l'enseignant·e (la classe est créée dans son compte).",
                 "Classe : nom de la liste (ex. Groupe 101). Si une liste du même nom existe déjà chez cet·te enseignant·e, ses élèves sont remplacés.",
                 "Élève : nom complet. Matricule : facultatif.", "Supprimez les lignes d'exemple avant d'importer. Format .xlsx ou .csv (séparateur ; ou ,)."]:
        notes.append([line])
    notes.column_dimensions["A"].width = 110
    buf = io.BytesIO(); wb.save(buf); buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers={"Content-Disposition": 'attachment; filename="gabarit-listes-de-classe.xlsx"'})


def _import_rows(data: bytes, filename: str) -> List[List[str]]:
    name = (filename or "").lower()
    if name.endswith(".xlsx") or name.endswith(".xlsm"):
        import openpyxl
        wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.worksheets[0]
        return [["" if v is None else str(v).strip() for v in row] for row in ws.iter_rows(values_only=True)]
    text = data.decode("utf-8-sig", errors="replace")
    if not text.strip():
        return []
    dialect = csv.Sniffer().sniff(text[:2000], delimiters=";,\t") if len(text) > 10 else csv.excel
    return [[c.strip() for c in row] for row in csv.reader(io.StringIO(text), dialect)]


@api.post("/admin/classes/import")
async def import_classes(file: UploadFile = File(...), user: dict = Depends(current_admin)):
    data = await file.read()
    try:
        rows = _import_rows(data, file.filename or "")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Fichier illisible : {e}")
    rows = [r for r in rows if any(c for c in r)]
    if not rows:
        raise HTTPException(status_code=400, detail="Le fichier est vide")
    head = [norm_name(c) for c in rows[0]]
    if head and ("courriel" in head[0] or "enseignant" in head[0]):
        rows = rows[1:]
    teachers = {u["email"].lower(): u for u in await db.users.find({"role": {"$in": ["teacher", "admin"]}}, {"_id": 0, "id": 1, "email": 1, "name": 1}).to_list(2000)}
    groups: Dict[tuple, List[dict]] = {}
    errors: List[str] = []
    for i, r in enumerate(rows, start=2):
        r = (r + ["", "", "", ""])[:4]
        email, cname, student, number = r[0].lower(), r[1], r[2], r[3]
        if not email or not cname or not student:
            errors.append(f"ligne {i} : courriel, classe ou élève manquant"); continue
        if email.startswith("prenom.nom@") or email.startswith("autre.prof@"):
            continue
        t = teachers.get(email)
        if not t:
            errors.append(f"ligne {i} : aucun compte pour {email}"); continue
        groups.setdefault((t["id"], cname), []).append({"id": str(uuid.uuid4()), "name": student, "student_number": number, "extra_time_percent": 0})
    created = updated = 0
    summary = []
    for (tid, cname), students in groups.items():
        seen, uniq = set(), []
        for st in students:
            if norm_name(st["name"]) not in seen:
                seen.add(norm_name(st["name"])); uniq.append(st)
        existing = await db.classes.find_one({"teacher_id": tid, "name": cname}, {"_id": 0, "id": 1})
        if existing:
            await db.classes.update_one({"id": existing["id"]}, {"$set": {"students": uniq, "imported_at": now_iso(), "created_by_admin": user.get("name", "")}}); updated += 1
        else:
            await db.classes.insert_one({"id": str(uuid.uuid4()), "teacher_id": tid, "name": cname, "students": uniq, "created_at": now_iso(), "imported_at": now_iso(), "created_by_admin": user.get("name", "")}); created += 1
        tname = next((t["name"] for t in teachers.values() if t["id"] == tid), "")
        summary.append({"teacher": tname, "class": cname, "students": len(uniq), "action": "mise à jour" if existing else "créée"})
    return {"created": created, "updated": updated, "students": sum(x["students"] for x in summary), "errors": errors[:50], "classes": summary}


# ---------- Student ----------
@api.post("/student/join")
async def student_join(body: JoinIn):
    code = body.code.strip().upper()
    name = body.student_name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Le nom est obligatoire")
    exam = await db.exams.find_one({"code": code}, {"_id": 0})
    if not exam:
        raise HTTPException(status_code=404, detail="Code d'examen invalide")
    if exam["status"] != "open":
        raise HTTPException(status_code=403, detail="Cet examen n'est pas ouvert actuellement")
    client_kind = "desktop" if body.client == "desktop" else "web"
    if exam["settings"].get("require_desktop") and client_kind != "desktop":
        raise HTTPException(status_code=403, detail="Cet examen doit être fait dans l'application MonExamEnLigne pour Windows.")
    ws = window_state(exam)
    if not ws["open"]:
        resumable = await db.sessions.find_one({"exam_id": exam["id"], "student_name_lc": name.lower(), "student_number": body.student_number.strip(), "status": {"$in": ["in_progress", "locked"]}}, {"_id": 0, "id": 1})
        if not resumable:
            raise HTTPException(status_code=403, detail="Cet examen n'est pas disponible maintenant." + (f" Prochaine ouverture : {fmt_local(ws['next_start'])}." if ws["next_start"] else " Aucune autre plage horaire n'est prévue."))
    extra_pct = 0
    number = body.student_number.strip()
    teacher_name = body.teacher_name.strip()[:120]
    if exam.get("class_id"):
        teacher = await db.users.find_one({"id": exam["teacher_id"]}, {"_id": 0, "name": 1})
        teacher_name = (teacher or {}).get("name", teacher_name)
        cls = await db.classes.find_one({"id": exam["class_id"]}, {"_id": 0})
        entry = match_roster(cls["students"], name, number) if cls else None
        if not entry:
            raise HTTPException(status_code=403, detail="Vous n'êtes pas inscrit·e sur la liste de cette classe. Vérifiez votre nom et votre matricule.")
        name, number, extra_pct = entry["name"], entry.get("student_number") or number, entry.get("extra_time_percent") or 0
    existing = await db.sessions.find_one({"exam_id": exam["id"], "student_name_lc": name.lower(), "student_number": number}, {"_id": 0})
    if existing:
        if existing["status"] == "submitted":
            raise HTTPException(status_code=403, detail="Vous avez déjà remis cet examen")
        ev = {"type": "rejoined", "detail": "Reconnexion à l'examen", "at": now_iso(), "counted": False}
        await db.sessions.update_one({"id": existing["id"]}, {"$push": {"events": ev}})
        return {"token": existing["token"]}
    s = {"id": str(uuid.uuid4()), "token": uuid.uuid4().hex + uuid.uuid4().hex, "exam_id": exam["id"],
         "student_name": name, "student_name_lc": name.lower(), "student_number": number,
         "extra_time_percent": extra_pct, "extra_minutes": 0, "annotations": [], "extra_work": {}, "teacher_name": teacher_name, "client": client_kind,
         "status": "in_progress", "answers": {}, "essay_html": "", "started_at": now_iso(), "submitted_at": None,
         "last_saved_at": None, "violations": 0,
         "events": [{"type": "joined", "detail": "Début de l'examen", "at": now_iso(), "counted": False}], "grade": None}
    await db.sessions.insert_one(s)
    return {"token": s["token"]}


@api.get("/student/exam-info/{code}")
async def student_exam_info(code: str):
    exam = await db.exams.find_one({"code": code.strip().upper(), "status": "open"}, {"_id": 0, "class_id": 1, "teacher_id": 1})
    if not exam or not exam.get("class_id"):
        return {"roster": False, "teacher_name": None}
    teacher = await db.users.find_one({"id": exam["teacher_id"]}, {"_id": 0, "name": 1})
    return {"roster": True, "teacher_name": (teacher or {}).get("name")}


@api.get("/student/session")
async def student_session(s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    if s.get("status") == "in_progress":
        await db.sessions.update_one({"id": s["id"]}, {"$set": {"last_seen": now_iso()}})
    dl = deadline_of(s, exam)
    help_req = await db.help_requests.find_one({"session_id": s["id"], "status": "open"}, {"_id": 0, "id": 1, "created_at": 1})
    return {"session": public_session(s), "exam": exam_for_session(exam, s), "deadline": dl.isoformat() if dl else None,
            "server_now": now_iso(), "help_pending": help_req, **pause_info(s, exam)}


class HelpIn(BaseModel):
    reason: str = Field(default="", max_length=300)


@api.post("/student/help", status_code=201)
async def student_help(body: HelpIn, s: dict = Depends(current_session)):
    if s["status"] not in ("in_progress", "locked"):
        raise HTTPException(status_code=403, detail="La copie est remise")
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    if (exam.get("settings") or {}).get("help_button") is False:
        raise HTTPException(status_code=403, detail="Le bouton d'aide est désactivé pour cet examen")
    if await db.help_requests.find_one({"session_id": s["id"], "status": "open"}):
        raise HTTPException(status_code=409, detail="Votre demande d'aide est déjà envoyée. Votre enseignant·e arrive.")
    ts = now_iso()
    req = {"id": str(uuid.uuid4()), "exam_id": exam["id"], "exam_title": exam.get("title") or "", "session_id": s["id"], "student_name": s["student_name"],
           "reason": body.reason.strip(), "status": "open", "recipients": await help_recipient_ids(exam), "created_at": ts, "teams_sent": []}
    await db.help_requests.insert_one(req)
    req.pop("_id", None)
    await db.sessions.update_one({"id": s["id"]}, {"$push": {"events": {"type": "help_request", "detail": req["reason"] or "Demande d'aide", "at": ts, "counted": False}}})
    asyncio.create_task(notify_help_teams(req, exam))
    return req


@api.delete("/student/help")
async def student_cancel_help(s: dict = Depends(current_session)):
    await db.help_requests.update_many({"session_id": s["id"], "status": "open"}, {"$set": {"status": "cancelled", "handled_at": now_iso()}})
    return {"ok": True}


class DeviceIn(BaseModel):
    hostname: str = ""
    user: str = ""
    app_version: str = ""
    os: str = ""
    tools: Dict[str, Any] = {}
    forbidden_closed: List[str] = []
    forbidden_remaining: List[str] = []


@api.post("/student/device")
async def student_device(body: DeviceIn, s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0, "title": 1, "teacher_id": 1, "settings": 1})
    ts = now_iso()
    allowed = [t for t in (exam.get("settings") or {}).get("allowed_tools", []) if t in ("wordq", "lexibar", "antidote")]
    tools = {k: {"installed": bool((v or {}).get("installed")), "path": ((v or {}).get("path") or "")[:300]} for k, v in body.tools.items() if k in ("wordq", "lexibar", "antidote")}
    missing = [t for t in allowed if t in tools and not tools[t]["installed"]]
    device = {"hostname": body.hostname[:120], "user": body.user[:120], "app_version": body.app_version[:40], "os": body.os[:80], "tools": tools,
              "allowed_tools": allowed, "missing_tools": missing, "forbidden_closed": body.forbidden_closed[:30], "forbidden_remaining": body.forbidden_remaining[:30], "checked_at": ts}
    detail = f"Poste {device['hostname'] or '?'} · v{device['app_version'] or '?'} · " + (", ".join(f"{k}: {'OK' if v['installed'] else 'absent'}" for k, v in tools.items()) or "aucun logiciel vérifié")
    await db.sessions.update_one({"id": s["id"]}, {"$set": {"device": device}, "$push": {"events": {"type": "device_check", "at": ts, "counted": False, "detail": detail[:300]}}})
    await db.devices.update_one({"hostname": device["hostname"] or f"session:{s['id']}"},
                                {"$set": {**device, "session_id": s["id"], "student_name": s["student_name"], "exam_id": s["exam_id"], "exam_title": exam.get("title") or "", "teacher_id": exam["teacher_id"]}, "$inc": {"checks": 1}}, upsert=True)
    return {"ok": True, "missing_tools": missing}


@api.get("/admin/devices")
async def admin_devices(_: dict = Depends(current_admin)):
    return await db.devices.find({}, {"_id": 0}).sort("checked_at", -1).to_list(2000)


# ---- Distribution de l'application Windows (téléversée par l'admin, installée par la tâche planifiée des postes) ----
UPLOAD_DIR = Path(os.environ.get("UPLOAD_TMP_DIR", "/tmp/monexam_uploads"))
VERSION_RE = re.compile(r"(\d+\.\d+\.\d+)")


def version_key(v: str):
    return tuple(int(x) for x in VERSION_RE.search(v or "0.0.0").group(1).split("."))


async def desktop_release_doc() -> Optional[dict]:
    return await db.settings.find_one({"key": "desktop_release"}, {"_id": 0})


@api.post("/admin/desktop/upload/{upload_id}/chunk")
async def desktop_upload_chunk(upload_id: str, index: int, request: Request, _: dict = Depends(current_admin)):
    if not re.fullmatch(r"[a-f0-9-]{8,40}", upload_id) or index < 0 or index > 5000:
        raise HTTPException(status_code=400, detail="Téléversement invalide")
    d = UPLOAD_DIR / upload_id
    d.mkdir(parents=True, exist_ok=True)
    data = await request.body()
    if len(data) > 6 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Morceau trop gros")
    (d / f"{index:05d}").write_bytes(data)
    return {"ok": True, "index": index}


class DesktopFinish(BaseModel):
    filename: str
    version: str
    total_chunks: int
    notes: str = ""


@api.post("/admin/desktop/upload/{upload_id}/finish")
async def desktop_upload_finish(upload_id: str, body: DesktopFinish, user: dict = Depends(current_admin)):
    d = UPLOAD_DIR / upload_id
    parts = sorted(d.glob("*")) if d.is_dir() else []
    if len(parts) != body.total_chunks or not parts:
        raise HTTPException(status_code=400, detail=f"Morceaux manquants ({len(parts)}/{body.total_chunks}) : recommencez le téléversement")
    ext = body.filename.rsplit(".", 1)[-1].lower()
    if ext not in ("msi", "exe"):
        raise HTTPException(status_code=400, detail="Fichier .msi ou .exe attendu")
    if not VERSION_RE.fullmatch(body.version.strip()):
        raise HTTPException(status_code=400, detail="Version attendue au format 1.2.10")
    h = hashlib.sha256()
    size = 0
    stream = files_bucket.open_upload_stream(body.filename, metadata={"contentType": "application/octet-stream", "kind": "desktop_release", "version": body.version.strip()})
    for p in parts:
        chunk = p.read_bytes()
        h.update(chunk)
        size += len(chunk)
        await stream.write(chunk)
    await stream.close()
    shutil.rmtree(d, ignore_errors=True)
    old = await desktop_release_doc()
    doc = {"key": "desktop_release", "version": body.version.strip(), "filename": body.filename, "size": size, "sha256": h.hexdigest(), "kind": ext,
           "gridfs_id": str(stream._id), "notes": body.notes.strip(), "uploaded_at": now_iso(), "uploaded_by": user["email"]}
    await db.settings.replace_one({"key": "desktop_release"}, doc, upsert=True)
    if old and old.get("gridfs_id"):
        try:
            await files_bucket.delete(ObjectId(old["gridfs_id"]))
        except Exception:
            pass
    logger.info("Application Windows %s publiée par %s", doc["version"], user["email"])
    return doc


@api.delete("/admin/desktop/release")
async def desktop_release_delete(user: dict = Depends(current_admin)):
    old = await desktop_release_doc()
    if old:
        await db.settings.delete_one({"key": "desktop_release"})
        try:
            await files_bucket.delete(ObjectId(old["gridfs_id"]))
        except Exception:
            pass
        logger.info("Application Windows %s retirée par %s", old["version"], user["email"])
    return {"ok": True}


@api.get("/admin/desktop/release")
async def desktop_release_admin(_: dict = Depends(current_admin)):
    rel = await desktop_release_doc()
    devices = await db.devices.find({}, {"_id": 0, "hostname": 1, "app_version": 1}).to_list(2000)
    outdated = [d["hostname"] for d in devices if rel and version_key(d.get("app_version")) < version_key(rel["version"])] if rel else []
    return {"release": rel, "devices": len(devices), "outdated": outdated}


@api.get("/desktop/latest")
async def desktop_latest():
    rel = await desktop_release_doc()
    if not rel:
        raise HTTPException(status_code=404, detail="Aucune version publiée")
    return {k: rel[k] for k in ("version", "filename", "size", "sha256", "kind", "uploaded_at", "notes")} | {"url": "/api/desktop/download"}


@api.get("/desktop/download")
async def desktop_download():
    rel = await desktop_release_doc()
    if not rel:
        raise HTTPException(status_code=404, detail="Aucune version publiée")
    gs = await files_bucket.open_download_stream(ObjectId(rel["gridfs_id"]))

    async def gen():
        while True:
            chunk = await gs.readchunk()
            if not chunk:
                break
            yield chunk
    headers = {"Content-Disposition": f'attachment; filename="{rel["filename"]}"', "Content-Length": str(rel["size"]), "X-App-Version": rel["version"]}
    return StreamingResponse(gen(), media_type="application/octet-stream", headers=headers)


@api.put("/student/answers")
async def student_save(body: AnswersIn, s: dict = Depends(current_session)):
    if s["status"] != "in_progress":
        raise HTTPException(status_code=403, detail="La copie n'est plus modifiable")
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    dl = deadline_of(s, exam)
    if dl and datetime.now(timezone.utc) > dl + timedelta(seconds=60):
        raise HTTPException(status_code=403, detail="Le temps est écoulé")
    ts = now_iso()
    await db.sessions.update_one({"id": s["id"]}, {"$set": {"answers": body.answers, "essay_html": body.essay_html, "annotations": body.annotations, "extra_work": body.extra_work, "last_saved_at": ts}})
    return {"last_saved_at": ts, "deadline": dl.isoformat() if dl else None}


@api.post("/student/event")
async def student_event(body: EventIn, s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    desktop_ok = any(t in exam["settings"].get("allowed_tools", []) for t in ("antidote", "wordq", "lexibar"))
    counted = (body.type in COUNTED_EVENTS or (body.type == "external_focus" and not desktop_ok)) and s["status"] == "in_progress"
    ev = {"type": body.type, "detail": body.detail[:300], "at": now_iso(), "counted": counted}
    if body.seconds > 0:
        ev["seconds"] = round(body.seconds, 1)
    if body.text:
        ev["text"] = body.text[:3000]
        words = len(body.text.split())
        ev["words"] = words
        ev["similarity"] = text_similarity(body.text, body.before)
        ev["before_words"] = len(body.before.split())
        ev["suspect"] = words >= 40
    upd = {"$push": {"events": ev}}
    violations = s["violations"] + (1 if counted else 0)
    status = s["status"]
    limit = exam["settings"].get("max_violations", 3) + (s.get("allowance") or 0)
    if counted:
        upd["$inc"] = {"violations": 1}
        st = exam["settings"]
        if st.get("lock_on_max") and violations >= limit:
            status = "locked"
            upd["$set"] = {"status": "locked", "locked_at": now_iso(), "locked_by": "auto"}
            upd["$push"] = {"events": {"$each": [ev, {"type": "locked", "detail": f"Examen bloqué après {violations} signalement(s)", "at": now_iso(), "counted": False}]}}
    await db.sessions.update_one({"id": s["id"]}, upd)
    return {"violations": violations, "status": status, "counted": counted, "limit": limit}


@api.post("/student/message-read")
async def student_message_read(s: dict = Depends(current_session)):
    if s.get("teacher_message"):
        ev = {"type": "message_read", "detail": "L'élève a lu le message de l'enseignant", "at": now_iso(), "counted": False}
        await db.sessions.update_one({"id": s["id"]}, {"$set": {"teacher_message.read": True}, "$push": {"events": ev}})
    return {"ok": True}


class ExitIn(BaseModel):
    code: str


@api.post("/student/emergency-exit")
async def student_emergency_exit(body: ExitIn, s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0, "settings": 1})
    ok = bool(exam["settings"].get("exit_code")) and body.code.strip() == exam["settings"]["exit_code"]
    ev = {"type": "emergency_exit" if ok else "emergency_exit_failed",
          "detail": "Sortie d'urgence du mode kiosque avec le code enseignant" if ok else "Code de sortie d'urgence incorrect",
          "at": now_iso(), "counted": False}
    await db.sessions.update_one({"id": s["id"]}, {"$push": {"events": ev}})
    if not ok:
        raise HTTPException(status_code=403, detail="Code incorrect")
    return {"ok": True}


@api.post("/student/submit")
async def student_submit(body: AnswersIn, s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    if s["status"] == "submitted":
        return {"ok": True, **submit_receipt(s, exam)}
    ts = now_iso()
    ev = {"type": "submitted", "detail": "Copie remise", "at": ts, "counted": False}
    upd = {"status": "submitted", "submitted_at": ts, "receipt": uuid.uuid4().hex[:8].upper()}
    if s["status"] == "in_progress":
        upd.update({"answers": body.answers, "essay_html": body.essay_html, "annotations": body.annotations, "extra_work": body.extra_work, "last_saved_at": ts})
    await db.sessions.update_one({"id": s["id"]}, {"$set": upd, "$push": {"events": ev}})
    return {"ok": True, **submit_receipt({**s, **upd}, exam)}


AUTO_REASONS = {"session-end": "fermeture de session Windows / arrêt de l'ordinateur", "shutdown": "arrêt de l'ordinateur", "before-quit": "fermeture de l'application", "pagehide": "fermeture de la fenêtre d'examen", "idle": "aucune activité"}


async def auto_submit_session(s: dict, reason: str, detail_extra: str = "") -> dict:
    if s.get("status") == "submitted":
        return s
    ts = now_iso()
    label = AUTO_REASONS.get(reason, reason or "automatique")
    ev = {"type": "submitted", "detail": f"Remise automatique : {label}{detail_extra}. Réponses = dernière sauvegarde automatique.", "at": ts, "counted": False}
    upd = {"status": "submitted", "submitted_at": ts, "receipt": uuid.uuid4().hex[:8].upper(), "auto_submitted": reason}
    await db.sessions.update_one({"id": s["id"], "status": {"$ne": "submitted"}}, {"$set": upd, "$push": {"events": ev}})
    logger.info("remise automatique (%s) session %s", reason, s["id"])
    return {**s, **upd}


@api.post("/student/submit-auto")
async def student_submit_auto(reason: str = "pagehide", s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    s2 = await auto_submit_session(s, reason)
    return {"ok": True, **submit_receipt(s2, exam)}


async def auto_submit_idle() -> None:
    now = datetime.now(timezone.utc)
    async for exam in db.exams.find({"status": "open"}, {"_id": 0, "id": 1, "settings": 1}):
        minutes = int((exam.get("settings") or {}).get("auto_submit_minutes") or 0)
        if minutes <= 0:
            continue
        limit = (now - timedelta(minutes=minutes)).isoformat()
        async for s in db.sessions.find({"exam_id": exam["id"], "status": {"$in": ["in_progress", "locked"]}, "last_seen": {"$exists": True, "$lt": limit}}, {"_id": 0}):
            await auto_submit_session(s, "idle", f" depuis {minutes} min (ordinateur fermé ou déconnecté ?)")


def submit_receipt(s: dict, exam: dict) -> dict:
    answers = s.get("answers") or {}
    questions = exam.get("questions") or []
    answered = sum(1 for q in questions if str(answers.get(q["id"], "") or "").strip() not in ("", "<p></p>", "[]"))
    words = len(re.sub(r"<[^>]+>", " ", s.get("essay_html") or "").split())
    return {"receipt": s.get("receipt") or "", "submitted_at": s.get("submitted_at"), "answered": answered, "questions": len(questions),
            "essay_words": words, "annotations": len(s.get("annotations") or []), "student_name": s.get("student_name"), "exam_title": exam.get("title")}


@api.get("/student/file")
async def student_file(s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0})
    if not exam.get("file"):
        raise HTTPException(status_code=404, detail="Aucun fichier")
    return Response(content=await read_file(exam["file"]), media_type=exam["file"]["content_type"])


@api.get("/student/files/{file_id}")
async def student_extra_file(file_id: str, s: dict = Depends(current_session)):
    exam = await db.exams.find_one({"id": s["exam_id"]}, {"_id": 0, "extra_files": 1})
    target = next((f for f in (exam or {}).get("extra_files") or [] if f["id"] == file_id), None)
    if not target:
        raise HTTPException(status_code=404, detail="Document introuvable")
    return Response(content=await read_file(target), media_type=target["content_type"])


@api.get("/")
async def root():
    return {"message": "MonExamEnLigne API"}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.environ["FRONTEND_URL"].split(",") if o.strip()] + ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    asyncio.create_task(scheduler_loop())
    await db.users.create_index("email", unique=True)
    await db.login_attempts.create_index("identifier")
    await db.exams.create_index("code", unique=True)
    await db.sessions.create_index("token", unique=True)
    email = os.environ["ADMIN_EMAIL"].lower()
    pwd = os.environ["ADMIN_PASSWORD"]
    admin = await db.users.find_one({"email": email})
    if not admin:
        admin = {"id": str(uuid.uuid4()), "email": email, "name": "Administrateur·trice", "role": "admin", "active": True,
                 "password_hash": hash_password(pwd), "created_at": now_iso()}
        try:
            await db.users.insert_one(admin)
        except DuplicateKeyError:
            admin = await db.users.find_one({"email": email})
    else:
        upd = {"role": "admin", "active": True}
        if not verify_password(pwd, admin["password_hash"]):
            upd["password_hash"] = hash_password(pwd)
        await db.users.update_one({"email": email}, {"$set": upd})
    if await db.exams.count_documents({"teacher_id": admin["id"]}) == 0:
        for ex in sample_exams():
            ex["settings"]["exit_code"] = new_exit_code()
            try:
                await db.exams.insert_one({**ex, "id": str(uuid.uuid4()), "teacher_id": admin["id"], "file": None, "created_at": now_iso()})
            except DuplicateKeyError:
                pass
    async for e in db.exams.find({"$or": [{"settings.exit_code": {"$exists": False}}, {"settings.exit_code": ""}]}, {"id": 1}):
        await db.exams.update_one({"id": e["id"]}, {"$set": {"settings.exit_code": new_exit_code()}})


@app.on_event("shutdown")
async def shutdown():
    client.close()
