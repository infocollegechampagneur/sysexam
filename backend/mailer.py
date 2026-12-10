import os
import smtplib
import ssl
import logging
from email.message import EmailMessage
from html import escape

log = logging.getLogger("mailer")


def mail_configured() -> bool:
    return bool(os.environ.get("MAIL_FROM")) and bool(smtp_servers())


def site_url() -> str:
    return os.environ["FRONTEND_URL"].split(",")[0].strip().rstrip("/")


def smtp_servers() -> list[dict]:
    out = []
    for prefix, default_port in (("SMTP", "2525"), ("SMTP2", "587")):
        e = {k: os.environ.get(f"{prefix}_{k}", "") for k in ("HOST", "PORT", "USERNAME", "PASSWORD")}
        if not (e["HOST"] and e["USERNAME"] and e["PASSWORD"]):
            continue
        sender = os.environ.get("MAIL_FROM", "") if prefix == "SMTP" else (os.environ.get("SMTP2_FROM") or e["USERNAME"])
        out.append({"name": "principal" if prefix == "SMTP" else "secours", "host": e["HOST"], "port": int(e["PORT"] or default_port), "user": e["USERNAME"], "password": e["PASSWORD"], "sender": sender})
    return out


def _send_via(server: dict, to: str, subject: str, text: str, html: str) -> None:
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"{os.environ.get('MAIL_FROM_NAME', 'MonExamEnLigne')} <{server['sender']}>"
    msg["To"] = to
    msg.set_content(text)
    msg.add_alternative(html, subtype="html")
    with smtplib.SMTP(server["host"], server["port"], timeout=20) as smtp:
        smtp.ehlo()
        smtp.starttls(context=ssl.create_default_context())
        smtp.ehlo()
        smtp.login(server["user"], server["password"])
        smtp.send_message(msg)


def send_mail(to: str, subject: str, text: str, html: str, only: str | None = None) -> str:
    servers = [s for s in smtp_servers() if only in (None, s["name"])]
    if not servers:
        raise RuntimeError("Aucun serveur SMTP configuré")
    last: Exception | None = None
    for s in servers:
        try:
            _send_via(s, to, subject, text, html)
            return s["name"]
        except Exception as e:  # noqa: BLE001
            last = e
            log.error("SMTP %s (%s) échoué : %s", s["name"], s["host"], type(e).__name__)
    raise last  # type: ignore[misc]


def welcome_message(name: str, email: str, password: str, reset: bool = False) -> tuple[str, str, str]:
    url = site_url()
    title = "Votre mot de passe a été réinitialisé" if reset else "Bienvenue sur MonExamEnLigne"
    intro = "Votre administrateur a réinitialisé votre mot de passe." if reset else "Un compte enseignant a été créé pour vous sur MonExamEnLigne, la plateforme d'examens sécurisés de votre école."
    text = (f"Bonjour {name},\n\n{intro}\n\n"
            f"Adresse du site : {url}/connexion\nCourriel : {email}\nMot de passe temporaire : {password}\n\n"
            "À votre première connexion, vous devrez choisir un nouveau mot de passe.\n\n— L'équipe MonExamEnLigne")
    html = f"""<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#0f172a">
<h2 style="color:#1e3a8a">{title}</h2>
<p>Bonjour {escape(name)},</p><p>{intro}</p>
<table style="border-collapse:collapse;margin:16px 0">
<tr><td style="padding:6px 12px;color:#64748b">Site</td><td style="padding:6px 12px"><a href="{escape(url)}/connexion">{escape(url)}/connexion</a></td></tr>
<tr><td style="padding:6px 12px;color:#64748b">Courriel</td><td style="padding:6px 12px">{escape(email)}</td></tr>
<tr><td style="padding:6px 12px;color:#64748b">Mot de passe temporaire</td><td style="padding:6px 12px;font-family:monospace;font-size:16px;font-weight:bold">{escape(password)}</td></tr>
</table>
<p>À votre première connexion, vous devrez choisir un nouveau mot de passe.</p>
<p style="color:#64748b;font-size:12px">— L'équipe MonExamEnLigne</p></div>"""
    return title, text, html


def send_welcome(to: str, name: str, password: str, reset: bool = False) -> bool:
    if not mail_configured():
        return False
    subject, text, html = welcome_message(name, to, password, reset)
    try:
        send_mail(to, subject, text, html)
        return True
    except Exception as e:  # noqa: BLE001
        log.error("Envoi du courriel à %s échoué : %s", to, type(e).__name__)
        return False


def send_ops_alert(subject: str, text: str) -> bool:
    to = os.environ.get("ADMIN_EMAIL", "")
    if not mail_configured() or not to:
        return False
    html = f'<div style="font-family:Arial,sans-serif;max-width:560px;color:#0f172a"><h2 style="color:#be123c;margin:0 0 8px">{escape(subject)}</h2><pre style="white-space:pre-wrap;font-family:inherit">{escape(text)}</pre></div>'
    try:
        send_mail(to, f"[MonExamEnLigne serveur] {subject}", text, html)
        return True
    except Exception as e:  # noqa: BLE001
        log.error("Alerte serveur échouée : %s", type(e).__name__)
        return False


def send_help_alert(to: str, student: str, exam_title: str, reason: str, when: str, alert_key: str = None) -> bool:
    if not mail_configured():
        return False
    tag = f"[MonExam:{alert_key}]" if alert_key else "[MonExam]"
    subject = f"{tag} {student} a besoin d'aide — {exam_title}"
    text = f"L'élève {student} demande de l'aide pendant l'examen « {exam_title} » ({when}).\n" + (f"Motif : {reason}\n" if reason else "") + f"\nSurveillance : {site_url()}/enseignant"
    html = f"""<div style="font-family:Arial,sans-serif;max-width:560px;color:#0f172a">
<h2 style="color:#b45309;margin:0 0 8px">🙋 {escape(student)} a besoin d'aide</h2>
<p style="margin:0 0 12px">Examen : <strong>{escape(exam_title)}</strong> · {escape(when)}</p>
{f'<p style="margin:0 0 12px">Motif : {escape(reason)}</p>' if reason else ''}
<p><a href="{escape(site_url())}/enseignant" style="background:#1e3a8a;color:#fff;padding:8px 14px;border-radius:6px;text-decoration:none">Ouvrir la surveillance</a></p></div>"""
    try:
        send_mail(to, subject, text, html)
        return True
    except Exception as e:  # noqa: BLE001
        log.error("Alerte d'aide à %s échouée : %s", to, type(e).__name__)
        return False
