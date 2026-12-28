
import asyncio
import io
import json
import time
import os
import re
import secrets
import sqlite3
from contextlib import closing
from pathlib import Path

import requests
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, send_from_directory, session
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.security import check_password_hash, generate_password_hash


# =====================================
# 1. LOAD ENVIRONMENT VARIABLES
# =====================================

HERE = Path(__file__).resolve().parent

ENV_FILE = HERE / ".env"

load_dotenv(ENV_FILE, override=True)

print("===================================")
print("Nova AI Backend")
print("ENV FILE:", ENV_FILE)
print("ENV EXISTS:", ENV_FILE.exists())
print("GROQ KEY:", bool(os.getenv("GROQ_API_KEY")))
print("CLOUDFLARE ACCOUNT:", bool(os.getenv("CLOUDFLARE_ACCOUNT_ID")))
print("CLOUDFLARE TOKEN:", bool(os.getenv("CLOUDFLARE_API_TOKEN")))
print("===================================")


# =====================================
# 2. FLASK CONFIGURATION
# =====================================

app = Flask(__name__)

app.config["MAX_CONTENT_LENGTH"] = 30 * 1024 * 1024

app.config.update(
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax"
)


# =====================================
# 3. DATABASE CONFIGURATION
# =====================================

DATA = Path(os.getenv("DATA_DIR") or HERE)

DATA.mkdir(parents=True, exist_ok=True)

DB = DATA / "users.db"

SECRET_FILE = DATA / ".secret_key"

if not os.getenv("SECRET_KEY") and not SECRET_FILE.exists():
    SECRET_FILE.write_text(secrets.token_hex(32))

app.secret_key = os.getenv("SECRET_KEY") or SECRET_FILE.read_text()

if os.getenv("HOSTED") == "1":
    app.config["SESSION_COOKIE_SECURE"] = True
    app.config["SESSION_COOKIE_SAMESITE"] = "None"
    app.wsgi_app = ProxyFix(app.wsgi_app)


def query(sql, args=()):
    with closing(sqlite3.connect(DB)) as con, con:
        return con.execute(sql, args).fetchone()


query(
    "CREATE TABLE IF NOT EXISTS users "
    "(username TEXT PRIMARY KEY, password TEXT NOT NULL)"
)

query(
    "CREATE TABLE IF NOT EXISTS chats "
    "(username TEXT PRIMARY KEY, data TEXT NOT NULL)"
)

query(
    "CREATE TABLE IF NOT EXISTS usage "
    "(username TEXT, day TEXT, kind TEXT, count INTEGER, "
    "PRIMARY KEY (username, day, kind))"
)

query(
    "CREATE TABLE IF NOT EXISTS memories "
    "(username TEXT PRIMARY KEY, content TEXT NOT NULL DEFAULT '')"
)


@app.before_request
def handle_cors_preflight():
    # Browser preflight requests must not be blocked by login or rate limits.
    if request.method == "OPTIONS":
        return "", 204


@app.after_request
def add_cors_headers(response):
    allowed_origin = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
    request_origin = request.headers.get("Origin", "").strip().rstrip("/")

    # Allow only the exact deployed frontend origin, with session cookies.
    if allowed_origin and request_origin == allowed_origin:
        response.headers["Access-Control-Allow-Origin"] = request_origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type, Accept"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, OPTIONS"
        response.headers["Vary"] = "Origin"

    return response


# =====================================
# 4. RATE LIMITS
# =====================================

LIMITS = {
    "/api/login": (10, 300),
    "/api/register": (50, 3600),
    "/api/chat": (20, 60),
    "/api/image": (10, 3600),
    "/api/extract": (20, 60),
    "/api/tts": (30, 60)
}

hits = {}


@app.before_request
def limit():
    rule = LIMITS.get(request.path)

    if not rule:
        return

    remote_ip = request.remote_addr or "unknown"

    # Track login attempts by IP + username to reduce shared-Wi-Fi lockouts.
    if request.path == "/api/login":
        data = request.get_json(silent=True) or {}
        username = str(data.get("username", "")).strip().lower()[:30]
        identity = f"{remote_ip}:{username or 'unknown-user'}"
    elif request.path == "/api/register":
        identity = remote_ip
    else:
        identity = session.get("user") or remote_ip

    key = (request.path, identity)
    now = time.time()

    recent = [
        t for t in hits.get(key, [])
        if now - t < rule[1]
    ]

    if len(recent) >= rule[0]:
        return jsonify(
            error="Too many requests. Please wait and try again.",
            code="too_many"
        ), 429

    hits[key] = recent + [now]


# =====================================
# 5. AUTHENTICATION
# =====================================

def credentials():
    data = request.get_json(silent=True) or {}

    return (
        str(data.get("username", "")).strip().lower(),
        str(data.get("password", ""))
    )


@app.post("/api/register")
def register():

    username, password = credentials()

    if not re.fullmatch(r"[a-z0-9_]{3,30}", username):
        return jsonify(
            error="Username: 3-30 letters, numbers or _."
        ), 400

    if len(password) < 8:
        return jsonify(
            error="Password needs at least 8 characters."
        ), 400

    try:
        query(
            "INSERT INTO users VALUES (?, ?)",
            (username, generate_password_hash(password))
        )

    except sqlite3.IntegrityError:
        return jsonify(
            error="This username is already taken."
        ), 409

    session["user"] = username

    return jsonify(username=username)


@app.post("/api/login")
def login():

    username, password = credentials()

    row = query(
        "SELECT password FROM users WHERE username = ?",
        (username,)
    )

    if not row or not check_password_hash(row[0], password):
        return jsonify(
            error="Wrong username or password."
        ), 401

    session["user"] = username

    return jsonify(username=username)


@app.post("/api/logout")
def logout():

    session.clear()

    return jsonify(ok=True)


@app.get("/api/me")
def me():

    return jsonify(username=session["user"])


# =====================================
# 6. LOGIN PROTECTION
# =====================================

@app.before_request
def require_login():

    public = (
        "/api/register",
        "/api/login",
        "/api/logout"
    )

    if (
        request.path.startswith("/api/")
        and request.path not in public
        and "user" not in session
    ):
        return jsonify(
            error="Please log in again (reload the page).",
            code="login_required"
        ), 401


# =====================================
# 7. DAILY USAGE LIMIT
# =====================================

DAILY = {
    "chat": 100,
    "image": 10,
    "extract": 20
}


def used(kind):

    row = query(
        "SELECT count FROM usage "
        "WHERE username=? AND day=date('now') AND kind=?",
        (session["user"], kind)
    )

    return row[0] if row else 0


@app.before_request
def daily_limit():

    kind = request.path.removeprefix("/api/")

    if kind not in DAILY:
        return

    if used(kind) >= DAILY[kind]:
        return jsonify(
            error="You reached today's limit. Try again tomorrow.",
            code="daily_quota_exhausted"
        ), 429

    query(
        "INSERT INTO usage VALUES (?, date('now'), ?, 1) "
        "ON CONFLICT DO UPDATE SET count = count + 1",
        (session["user"], kind)
    )


@app.get("/api/usage")
def usage():

    return jsonify({
        k: [used(k), limit]
        for k, limit in DAILY.items()
    })


# =====================================
# 8. CHAT HISTORY
# =====================================

@app.route("/api/chats", methods=["GET", "PUT"])
def chats():

    if request.method == "PUT":

        data = request.get_json(silent=True)

        if not isinstance(data, list):
            return jsonify(error="Bad data."), 400

        query(
            "INSERT OR REPLACE INTO chats VALUES (?, ?)",
            (session["user"], json.dumps(data))
        )

        return jsonify(ok=True)

    row = query(
        "SELECT data FROM chats WHERE username = ?",
        (session["user"],)
    )

    return jsonify(
        chats=json.loads(row[0]) if row else None
    )


# =====================================
# 9. PERSONAL MEMORY + MODEL LIST
# =====================================

@app.route("/api/memory", methods=["GET", "PUT"])
def memory():
    if request.method == "GET":
        row = query("SELECT content FROM memories WHERE username=?", (session["user"],))
        return jsonify(memory=row[0] if row else "")

    data = request.get_json(silent=True) or {}
    content = str(data.get("memory", "")).strip()[:4000]
    query(
        "INSERT INTO memories(username, content) VALUES (?, ?) "
        "ON CONFLICT(username) DO UPDATE SET content=excluded.content",
        (session["user"], content)
    )
    return jsonify(ok=True, memory=content)


@app.get("/api/models")
def models():
    key = os.getenv("GROQ_API_KEY")
    current = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
    configured = [x.strip() for x in os.getenv("GROQ_MODELS", "").split(",") if x.strip()]
    if configured:
        choices = configured
    elif key:
        try:
            r = requests.get(
                "https://api.groq.com/openai/v1/models",
                headers={"Authorization": f"Bearer {key}"}, timeout=12
            )
            r.raise_for_status()
            ids = [m.get("id", "") for m in r.json().get("data", [])]
            # Present common text/chat families, while keeping the configured model selectable.
            choices = [m for m in ids if any(tag in m.lower() for tag in ("llama", "gpt-oss", "qwen", "kimi"))]
        except requests.RequestException:
            choices = []
    else:
        choices = []
    if current not in choices:
        choices.insert(0, current)
    return jsonify(models=list(dict.fromkeys(choices)), current=current)


# =====================================
# 10. AI CHAT CONFIGURATION
# =====================================

SYSTEM = (
    "You are Nova AI, a helpful assistant. "
    "Reply in the language of the user's latest message "
    "(English or Khmer). Use Markdown, and put code "
    "in fenced blocks with the language name."
)

GROQ_CHAT_URL = (
    "https://api.groq.com/openai/v1/chat/completions"
)

DIST = HERE.parent / "frontend" / "dist"


@app.get("/")
@app.get("/<path:path>")
def website(path="index.html"):

    if DIST.exists():
        return send_from_directory(DIST, path)

    return jsonify(
        status="ok",
        service="Nova AI backend"
    )


# =====================================
# 10. AI CHAT
# =====================================

@app.post("/api/chat")
def chat():

    key = os.getenv("GROQ_API_KEY")

    if not key:
        return jsonify(
            error="Add GROQ_API_KEY to backend/.env.",
            code="missing_api_key"
        ), 500

    data = request.get_json(silent=True) or {}

    raw_messages = data.get("messages", [])

    if not isinstance(raw_messages, list) or not raw_messages:
        return jsonify(error="Please type a message."), 400

    recent = [
        m for m in raw_messages[-20:]
        if isinstance(m, dict)
    ]

    last_image = next(
        (
            m for m in reversed(recent)
            if m.get("role") == "user"
            and str(m.get("image", "")).startswith("data:image/")
        ),
        None
    )

    last_file = next(
        (
            m for m in reversed(recent)
            if m.get("role") == "user"
            and isinstance(m.get("file"), dict)
        ),
        None
    )

    system_text = SYSTEM
    memory_row = query("SELECT content FROM memories WHERE username=?", (session["user"],))
    saved_memory = memory_row[0] if memory_row else ""
    if saved_memory:
        system_text += "\n\nUser-approved memory (use only when relevant):\n" + saved_memory[:4000]

    if data.get("study_mode"):
        system_text += (
            "\n\nStudy Mode is ON. Teach step by step in simple language, "
            "use a short example, then finish with 3 practice questions. "
            "Do not reveal quiz answers until the learner tries."
        )

    messages = [
        {"role": "system", "content": system_text}
    ]

    for message in recent:

        content = message.get("content")
        role = message.get("role")

        if not isinstance(content, str) or not content.strip():
            continue

        if role not in ("user", "assistant"):
            continue

        content = content.strip()

        if message is last_file:
            doc = message["file"]

            content += (
                f"\n\nAttached file {doc.get('name')}:\n"
                f"{str(doc.get('text', ''))[:12000]}"
            )

        if message is last_image:
            content = [
                {"type": "text", "text": content},
                {
                    "type": "image_url",
                    "image_url": {"url": message["image"]}
                }
            ]

        messages.append({
            "role": role,
            "content": content
        })

    if not any(m["role"] == "user" for m in messages):
        return jsonify(error="Please type a message."), 400

    question = next(
        (
            m for m in reversed(recent)
            if m.get("role") == "user"
        ),
        {}
    )

    if question.get("code"):
        messages[0]["content"] += (
            " You are now a code assistant: give complete "
            "runnable code, explain it step by step for a student, "
            "and point out bugs."
        )

    if last_image:
        model = os.getenv("GROQ_VISION_MODEL", "qwen/qwen3.8-27b")
    else:
        model = str(data.get("model") or os.getenv("GROQ_MODEL", "openai/gpt-oss-120b"))

    # Optional web research. Search snippets are passed as clearly-labelled context.
    if data.get("web_search") and not last_image:
        try:
            from ddgs import DDGS
            search_query = next((m.get("content", "") for m in reversed(recent) if m.get("role") == "user"), "")
            results = DDGS().text(search_query[:400], max_results=5)
            snippets = []
            for item in results or []:
                title = item.get("title", "")
                body = item.get("body", "")
                href = item.get("href", "")
                if title or body:
                    snippets.append(f"- {title}: {body} ({href})")
            if snippets:
                messages[0]["content"] += (
                    "\n\nWeb search results (use as source material; cite URLs in your answer):\n"
                    + "\n".join(snippets)
                )
            else:
                messages[0]["content"] += "\n\nWeb search was requested but returned no results. Be transparent about this."
        except Exception:
            app.logger.exception("Web search failed")
            messages[0]["content"] += "\n\nWeb search was requested but unavailable. Do not pretend you searched the web."

    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json"
    }

    payload = {
        "model": model,
        "messages": messages,
        "stream": True
    }

    try:

        response = requests.post(
            GROQ_CHAT_URL,
            headers=headers,
            json=payload,
            timeout=60,
            stream=True
        )

        if response.status_code == 401:
            return jsonify(
                error="Groq API Key មិនត្រឹមត្រូវទេ។",
                code="invalid_api_key"
            ), 401

        if response.status_code == 429:
            return jsonify(
                error="Groq Rate Limit reached. Please try again later.",
                code="rate_limited"
            ), 429

        if response.status_code == 404:
            return jsonify(
                error="Groq model not found. Check GROQ_MODEL.",
                code="model_not_found"
            ), 502

        if not response.ok:
            app.logger.error(
                "Groq API error %s: %s",
                response.status_code,
                response.text
            )

            return jsonify(
                error="Groq API error. Check Flask terminal.",
                code="groq_api_error"
            ), 502

        def stream():

            for line in response.iter_lines():

                if not line.startswith(b"data: "):
                    continue

                if line == b"data: [DONE]":
                    return

                choices = json.loads(
                    line[6:]
                ).get("choices") or [{}]

                yield (
                    (choices[0].get("delta") or {}).get("content")
                    or ""
                )

        return Response(
            stream(),
            mimetype="text/plain",
            headers={"X-Accel-Buffering": "no"}
        )

    except requests.Timeout:

        return jsonify(
            error="AI ចំណាយពេលយូរពេក។ សូមសាកល្បងម្ដងទៀត។"
        ), 504

    except requests.RequestException:

        app.logger.exception("Groq network error")

        return jsonify(
            error="មិនអាចភ្ជាប់ទៅ Groq API បានទេ។"
        ), 502

    except ValueError:

        app.logger.exception("Invalid Groq response")

        return jsonify(
            error="Invalid AI response."
        ), 502


# =====================================
# 11. FILE UPLOAD
# =====================================

@app.post("/api/extract")
def extract():

    upload = request.files.get("file")

    if not upload:
        return jsonify(error="No file."), 400

    name = upload.filename or "file"

    raw = upload.read()

    try:

        if name.lower().endswith(".pdf"):

            from pypdf import PdfReader

            text = "\n".join(
                p.extract_text() or ""
                for p in PdfReader(io.BytesIO(raw)).pages
            )

        elif name.lower().endswith(".docx"):

            from docx import Document

            text = "\n".join(
                p.text
                for p in Document(io.BytesIO(raw)).paragraphs
            )

        else:

            text = raw.decode("utf-8-sig")

    except Exception:

        app.logger.exception("Could not read file")

        return jsonify(
            error="Cannot read file. Use PDF, DOCX or text."
        ), 400

    if not text.strip():
        return jsonify(error="No text found in file."), 400

    return jsonify(
        name=name,
        text=text[:12000],
        truncated=len(text) > 12000
    )


# =====================================
# 12. CLOUDFLARE IMAGE GENERATION
# =====================================

@app.post("/api/image")
def image():

    account = os.getenv("CLOUDFLARE_ACCOUNT_ID")
    token = os.getenv("CLOUDFLARE_API_TOKEN")

    if not account or not token:

        return jsonify(
            error=(
                "Add CLOUDFLARE_ACCOUNT_ID and "
                "CLOUDFLARE_API_TOKEN to backend/.env."
            )
        ), 500

    prompt = str(
        (request.get_json(silent=True) or {}).get("prompt", "")
    ).strip()[:2000]

    if not prompt:
        return jsonify(error="Describe the picture first."), 400

    try:

        # Translate Khmer prompt into English
        if re.search("[\u1780-\u17ff]", prompt):

            groq_key = os.getenv("GROQ_API_KEY")

            if not groq_key:
                return jsonify(
                    error="GROQ_API_KEY is required for Khmer prompts."
                ), 500

            r = requests.post(
                GROQ_CHAT_URL,
                timeout=30,
                headers={
                    "Authorization": f"Bearer {groq_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": os.getenv(
                        "GROQ_MODEL",
                        "openai/gpt-oss-120b"
                    ),
                    "messages": [{
                        "role": "user",
                        "content": (
                            "Translate to English. "
                            "Reply with translation only: " + prompt
                        )
                    }]
                }
            )

            r.raise_for_status()

            prompt = r.json()["choices"][0]["message"]["content"]

        # Cloudflare Workers AI FLUX
        url = (
            "https://api.cloudflare.com/client/v4/accounts/"
            f"{account}/ai/run/@cf/black-forest-labs/flux-1-schnell"
        )

        r = requests.post(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json"
            },
            json={"prompt": prompt},
            timeout=90
        )

        if not r.ok:
            app.logger.error(
                "Cloudflare error %s: %s",
                r.status_code,
                r.text
            )

        r.raise_for_status()

        result = r.json()

        return jsonify(
            image="data:image/jpeg;base64," + result["result"]["image"]
        )

    except requests.RequestException:

        app.logger.exception("Cloudflare image generation failed")

        return jsonify(
            error=(
                "Cloudflare image generation failed. "
                "Check API token, Account ID and Flask terminal."
            )
        ), 502

    except (KeyError, ValueError):

        app.logger.exception("Invalid Cloudflare response")

        return jsonify(
            error="Invalid Cloudflare image response."
        ), 502


# =====================================
# 13. VOICE / TEXT TO SPEECH
# =====================================

@app.post("/api/tts")
def tts():

    text = (
        (request.get_json(silent=True) or {}).get("text") or ""
    ).strip()

    if not text:
        return jsonify(error="No text."), 400

    text = re.sub(r"```.*?```", " ", text, flags=re.S)

    text = re.sub(r"[*#`|>]+", "", text).strip() or "Code"

    is_khmer = any(
        "\u1780" <= ch <= "\u17ff"
        for ch in text
    )

    voice = (
        "km-KH-SreymomNeural"
        if is_khmer
        else "en-US-AriaNeural"
    )

    try:
        import edge_tts
    except ImportError:
        return jsonify(error="Install Edge TTS first: pip install edge-tts."), 500

    async def synth():

        audio = bytearray()

        async for chunk in edge_tts.Communicate(
            text[:3000],
            voice
        ).stream():

            if chunk["type"] == "audio":
                audio.extend(chunk["data"])

        return bytes(audio)

    try:

        audio = asyncio.run(synth())

    except Exception:

        app.logger.exception("TTS error")

        return jsonify(
            error="Text-to-speech failed."
        ), 502

    if not audio:
        return jsonify(
            error="Text-to-speech returned no audio."
        ), 502

    return Response(
        audio,
        mimetype="audio/mpeg"
    )


# =====================================
# 14. RUN SERVER
# =====================================

if __name__ == "__main__":

    print("Starting Nova AI Backend...")

    app.run(
        host="127.0.0.1",
        port=5001,
        debug=os.getenv("FLASK_DEBUG") == "1"
    )
