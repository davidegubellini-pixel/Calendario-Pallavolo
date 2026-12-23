"""Manda un'email all'amministratore con la posta già configurata per Bordocampo.
Uso: avvisa.py "oggetto" "testo". Legge /opt/bordocampo/.env, senza mostrarne i valori."""
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from urllib.parse import unquote, urlsplit


def leggi_env(percorso):
    valori = {}
    with open(percorso, encoding="utf-8") as f:
        for riga in f:
            chiave, uguale, valore = riga.strip().partition("=")
            if not uguale or chiave.startswith("#"):
                continue
            valore = valore.strip()
            if len(valore) > 1 and valore[0] == valore[-1] and valore[0] in "\"'":
                valore = valore[1:-1]
            valori[chiave.strip()] = valore
    return valori


def main(oggetto, testo):
    env = leggi_env(os.environ.get("CALENDARIO_ENV", "/opt/bordocampo/.env"))
    server = urlsplit(env.get("EMAIL_SERVER", ""))
    a = [x.strip() for x in env.get("ADMIN_EMAILS", "").split(",") if x.strip()]
    if not server.hostname or not a:
        sys.exit("posta non configurata")
    m = EmailMessage()
    m["Subject"], m["From"], m["To"] = oggetto, env.get("EMAIL_FROM", ""), ", ".join(a)
    m.set_content(testo)
    tls = ssl.create_default_context()
    if server.scheme == "smtps" or server.port == 465:
        s = smtplib.SMTP_SSL(server.hostname, server.port or 465, timeout=20, context=tls)
    else:
        s = smtplib.SMTP(server.hostname, server.port or 587, timeout=20)
        s.starttls(context=tls)
    with s:
        if server.username:
            s.login(unquote(server.username), unquote(server.password or ""))
        s.send_message(m)


if __name__ == "__main__":
    try:
        main(sys.argv[1], sys.argv[2])
    except (OSError, smtplib.SMTPException) as e:
        sys.exit(f"email non inviata: {type(e).__name__}")
