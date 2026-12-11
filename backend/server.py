"""Modular HTTP server and REST API for LMT JOBS."""

from datetime import datetime, timedelta, timezone
from email.parser import BytesParser
from email.policy import default as email_default_policy
from http import cookies
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import mimetypes
from pathlib import Path
import re
import sqlite3
from typing import Any, Callable, Optional
from urllib.parse import parse_qs, urlparse
import uuid

from .config import (
    DEFAULT_DB_PATH,
    HOST,
    MAX_RESUME_BYTES,
    PORT,
    PUBLIC_DIR,
    SESSION_COOKIE_NAME,
    TOKEN_TTL_SECONDS,
    UPLOADS_DIR,
    get_secret_key,
)
from .db import get_connection, init_db
from .security import (
    create_session_token,
    hash_password,
    verify_password,
    verify_session_token,
)
from .seed import seed_database
from .validators import (
    ValidationError,
    compute_skill_match,
    validate_application_status,
    validate_employer_profile,
    validate_job_payload,
    validate_login,
    validate_registration,
    validate_report_payload,
    validate_resume_upload,
    validate_seeker_profile,
)

# Register reliable MIME types for ES modules on Windows
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _json_loads(raw: str, fallback: Any) -> Any:
    try:
        return json.loads(raw)
    except Exception:
        return fallback


class AppContext:
    """Shared runtime paths and secret configuration for server instances."""

    def __init__(
        self,
        db_path: Optional[Path] = None,
        uploads_dir: Optional[Path] = None,
        public_dir: Optional[Path] = None,
        secret_key: Optional[str] = None,
    ) -> None:
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.uploads_dir = Path(uploads_dir) if uploads_dir else UPLOADS_DIR
        self.public_dir = Path(public_dir) if public_dir else PUBLIC_DIR
        self.secret_key = secret_key or get_secret_key()

    def connect(self) -> sqlite3.Connection:
        return get_connection(self.db_path)


def _format_job_row(row: sqlite3.Row, seeker_skills: Optional[list[str]] = None) -> dict:
    skills = _json_loads(row["skills_json"], [])
    keys = row.keys()
    job = {
        "id": row["id"],
        "employer_id": row["employer_id"],
        "title": row["title"],
        "department": row["department"],
        "category": row["category"],
        "employment_type": row["employment_type"],
        "location": row["location"],
        "is_remote": bool(row["is_remote"]),
        "salary_min_lpa": row["salary_min_lpa"],
        "salary_max_lpa": row["salary_max_lpa"],
        "experience_min": row["experience_min"],
        "experience_max": row["experience_max"],
        "experience_label": row["experience_label"],
        "skills": skills,
        "description_html": row["description_html"],
        "status": row["status"],
        "is_featured": bool(row["is_featured"]),
        "created_at": row["created_at"],
        "company_name": row["company_name"],
        "logo_color": row["logo_color"],
        "logo_initials": row["logo_initials"],
        "company_bio": row["company_bio"] if "company_bio" in keys else "",
        "company_industry": row["company_industry"] if "company_industry" in keys else "",
        "company_size": row["company_size"] if "company_size" in keys else "",
        "company_website": row["company_website"] if "company_website" in keys else "",
        "company_verification": row["verification_status"],
        "applicant_count": row["applicant_count"] if "applicant_count" in keys else 0,
    }
    if seeker_skills is not None:
        job["skill_match_pct"] = compute_skill_match(seeker_skills, skills)
    if "is_saved" in keys:
        job["is_saved"] = bool(row["is_saved"])
    if "application_status" in keys and row["application_status"]:
        job["has_applied"] = True
        job["application_status"] = row["application_status"]
    else:
        job["has_applied"] = False
        job["application_status"] = None
    return job


class LMTRequestHandler(BaseHTTPRequestHandler):
    """HTTP request handler for LMT JOBS API and static frontend assets."""

    app_ctx: AppContext  # Injected by handler factory

    def log_message(self, fmt: str, *args: Any) -> None:
        # Suppress noisy default stderr logs during tests unless needed
        pass

    def _send_json(
        self,
        status: int,
        payload: dict | list,
        extra_headers: Optional[list[tuple[str, str]]] = None,
    ) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for header_name, header_val in extra_headers:
                self.send_header(header_name, header_val)
        self.end_headers()
        self.wfile.write(body)

    def _send_error(
        self,
        status: int,
        message: str,
        field_errors: Optional[dict[str, str]] = None,
    ) -> None:
        payload: dict[str, Any] = {"error": message}
        if field_errors:
            payload["field_errors"] = field_errors
        self._send_json(status, payload)

    def _read_body_bytes(self, max_bytes: int = MAX_RESUME_BYTES + 1024 * 64) -> bytes:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0:
            return b""
        if length > max_bytes:
            raise ValidationError("Request payload is too large.")
        return self.rfile.read(length)

    def _read_json_body(self) -> dict:
        raw = self._read_body_bytes(max_bytes=1024 * 1024)
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            raise ValidationError("Invalid JSON request body.") from exc
        if not isinstance(parsed, dict):
            raise ValidationError("JSON payload must be an object.")
        return parsed

    def _extract_token(self) -> Optional[str]:
        auth_header = self.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            return auth_header[7:].strip()
        cookie_header = self.headers.get("Cookie", "")
        if cookie_header:
            jar = cookies.SimpleCookie()
            try:
                jar.load(cookie_header)
                if SESSION_COOKIE_NAME in jar:
                    return jar[SESSION_COOKIE_NAME].value
            except Exception:
                return None
        return None

    def _get_current_user(self, conn: sqlite3.Connection) -> Optional[dict]:
        token = self._extract_token()
        if not token:
            return None
        payload = verify_session_token(token, self.app_ctx.secret_key)
        if not payload:
            return None
        row = conn.execute(
            "SELECT id, email, full_name, role, created_at FROM users WHERE id = ?",
            (payload["uid"],),
        ).fetchone()
        if not row:
            return None
        return dict(row)

    def _require_auth(
        self,
        conn: sqlite3.Connection,
        allowed_roles: Optional[tuple[str, ...]] = None,
    ) -> Optional[dict]:
        user = self._get_current_user(conn)
        if not user:
            self._send_error(401, "Authentication required. Please sign in.")
            return None
        if allowed_roles and user["role"] not in allowed_roles:
            self._send_error(403, "You do not have permission to perform this action.")
            return None
        return user

    def _session_cookie_header(self, token: str, clear: bool = False) -> tuple[str, str]:
        if clear:
            return (
                "Set-Cookie",
                f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
            )
        return (
            "Set-Cookie",
            f"{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={TOKEN_TTL_SECONDS}",
        )

    def _parse_multipart_resume(self) -> tuple[str, bytes]:
        content_type = self.headers.get("Content-Type", "")
        if "multipart/form-data" not in content_type.lower():
            raise ValidationError("Expected multipart/form-data upload.")
        raw_body = self._read_body_bytes(max_bytes=MAX_RESUME_BYTES + 256 * 1024)
        header_bytes = f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("utf-8")
        msg = BytesParser(policy=email_default_policy).parsebytes(header_bytes + raw_body)
        if not msg.is_multipart():
            raise ValidationError("Invalid multipart upload payload.")
        for part in msg.iter_parts():
            disp = part.get("Content-Disposition", "")
            if 'name="resume"' in disp or part.get_filename():
                filename = part.get_filename() or ""
                content = part.get_payload(decode=True) or b""
                return Path(filename).name, content
        raise ValidationError("No resume file found in upload.", {"resume": "Select a PDF or DOCX file."})

    def _serve_file_download(self, file_path: Path, download_name: str, mime_type: str) -> None:
        if not file_path.exists() or not file_path.is_file():
            self._send_error(404, "Resume file not found on server.")
            return
        data = file_path.read_bytes()
        safe_name = re.sub(r'[^A-Za-z0-9._\- ]', "_", download_name) or "resume.pdf"
        self.send_response(200)
        self.send_header("Content-Type", mime_type or "application/octet-stream")
        self.send_header("Content-Disposition", f'attachment; filename="{safe_name}"')
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _serve_static(self, url_path: str) -> None:
        rel_path = url_path.lstrip("/")
        if not rel_path:
            rel_path = "index.html"
        public_root = self.app_ctx.public_dir.resolve()
        candidate = (public_root / rel_path).resolve()

        # Prevent path traversal outside public directory
        if public_root not in candidate.parents and candidate != public_root:
            self._send_error(403, "Access denied.")
            return

        if not candidate.exists() or candidate.is_dir():
            # SPA route fallback for paths without static file extension
            if "." not in Path(rel_path).name:
                candidate = public_root / "index.html"
            else:
                self._send_error(404, "Resource not found.")
                return

        mime, _ = mimetypes.guess_type(str(candidate))
        content = candidate.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)

    # ------------------------------------------------------------------
    # HTTP Method Dispatchers
    # ------------------------------------------------------------------
    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        query = parse_qs(parsed.query)
        if not path.startswith("/api/"):
            self._serve_static(path)
            return

        conn = self.app_ctx.connect()
        try:
            self._dispatch_get(path, query, conn)
        except ValidationError as exc:
            self._send_error(400, exc.message, exc.field_errors)
        except Exception as exc:
            self._send_error(500, f"Internal server error: {exc}")
        finally:
            conn.close()

    def do_POST(self) -> None:
        self._handle_mutation("POST")

    def do_PUT(self) -> None:
        self._handle_mutation("PUT")

    def do_PATCH(self) -> None:
        self._handle_mutation("PATCH")

    def do_DELETE(self) -> None:
        self._handle_mutation("DELETE")

    def _handle_mutation(self, method: str) -> None:
        parsed = urlparse(self.path)
        path = parsed.path
        if not path.startswith("/api/"):
            self._send_error(404, "Endpoint not found.")
            return
        conn = self.app_ctx.connect()
        try:
            self._dispatch_mutation(method, path, conn)
        except ValidationError as exc:
            self._send_error(400, exc.message, exc.field_errors)
        except sqlite3.IntegrityError:
            self._send_error(409, "A record with this value already exists.")
        except Exception as exc:
            self._send_error(500, f"Internal server error: {exc}")
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # GET Routes
    # ------------------------------------------------------------------
    def _dispatch_get(self, path: str, query: dict, conn: sqlite3.Connection) -> None:
        if path == "/api/health":
            self._send_json(200, {"status": "ok", "service": "LMT JOBS"})
            return

        if path == "/api/auth/me":
            user = self._get_current_user(conn)
            if not user:
                self._send_json(200, {"user": None})
                return
            self._send_json(200, {"user": self._hydrate_user(conn, user)})
            return

        if path == "/api/jobs":
            self._get_jobs(query, conn)
            return

        m = re.fullmatch(r"/api/jobs/(\d+)", path)
        if m:
            self._get_job_detail(int(m.group(1)), conn)
            return

        if path == "/api/seeker/profile":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._send_json(200, {"profile": self._get_seeker_profile(conn, user["id"])})
            return

        if path == "/api/seeker/resume/download":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                row = conn.execute(
                    "SELECT resume_filename, resume_stored_name, resume_mime FROM seeker_profiles WHERE user_id = ?",
                    (user["id"],),
                ).fetchone()
                if not row or not row["resume_stored_name"]:
                    self._send_error(404, "No resume uploaded yet.")
                    return
                self._serve_file_download(
                    self.app_ctx.uploads_dir / row["resume_stored_name"],
                    row["resume_filename"],
                    row["resume_mime"],
                )
            return

        if path == "/api/seeker/saved":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._get_seeker_saved_jobs(user["id"], conn)
            return

        if path == "/api/seeker/applications":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._get_seeker_applications(user["id"], conn)
            return

        if path == "/api/employer/profile":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._send_json(200, {"profile": self._get_employer_profile(conn, user["id"])})
            return

        if path == "/api/employer/jobs":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._get_employer_jobs(user["id"], conn)
            return

        if path == "/api/employer/applicants":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._get_employer_applicants(user["id"], query, conn)
            return

        m = re.fullmatch(r"/api/employer/applications/(\d+)/resume", path)
        if m:
            user = self._require_auth(conn, ("employer",))
            if user:
                self._download_applicant_resume(user["id"], int(m.group(1)), conn)
            return

        if path == "/api/admin/analytics":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._get_admin_analytics(conn)
            return

        if path == "/api/admin/employers":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._get_admin_employers(conn)
            return

        if path == "/api/admin/reports":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._get_admin_reports(conn)
            return

        if path == "/api/admin/jobs":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._get_admin_jobs(conn)
            return

        self._send_error(404, "Endpoint not found.")

    # ------------------------------------------------------------------
    # Mutation Routes
    # ------------------------------------------------------------------
    def _dispatch_mutation(self, method: str, path: str, conn: sqlite3.Connection) -> None:
        if method == "POST" and path == "/api/auth/register":
            self._register(conn)
            return

        if method == "POST" and path == "/api/auth/login":
            self._login(conn)
            return

        if method == "POST" and path == "/api/auth/logout":
            self._send_json(200, {"message": "Signed out."}, [self._session_cookie_header("", clear=True)])
            return

        if method == "PUT" and path == "/api/seeker/profile":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._update_seeker_profile(user["id"], conn)
            return

        if method == "POST" and path == "/api/seeker/resume":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._upload_seeker_resume(user["id"], conn)
            return

        m = re.fullmatch(r"/api/seeker/saved/(\d+)", path)
        if m and method in ("POST", "DELETE"):
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._toggle_saved_job(user["id"], int(m.group(1)), method == "DELETE", conn)
            return

        m = re.fullmatch(r"/api/jobs/(\d+)/apply", path)
        if m and method == "POST":
            user = self._require_auth(conn, ("job_seeker",))
            if user:
                self._apply_to_job(user["id"], int(m.group(1)), conn)
            return

        m = re.fullmatch(r"/api/jobs/(\d+)/report", path)
        if m and method == "POST":
            user = self._require_auth(conn)
            if user:
                self._report_job(user["id"], int(m.group(1)), conn)
            return

        if method == "PUT" and path == "/api/employer/profile":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._update_employer_profile(user["id"], conn)
            return

        if method == "POST" and path == "/api/employer/jobs":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._create_employer_job(user["id"], conn)
            return

        m = re.fullmatch(r"/api/employer/jobs/(\d+)", path)
        if m and method == "PUT":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._update_employer_job(user["id"], int(m.group(1)), conn)
            return

        m = re.fullmatch(r"/api/employer/applications/(\d+)", path)
        if m and method == "PATCH":
            user = self._require_auth(conn, ("employer",))
            if user:
                self._update_application_ats(user["id"], int(m.group(1)), conn)
            return

        m = re.fullmatch(r"/api/admin/employers/(\d+)/verify", path)
        if m and method == "PATCH":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._admin_verify_employer(int(m.group(1)), conn)
            return

        m = re.fullmatch(r"/api/admin/reports/(\d+)", path)
        if m and method == "PATCH":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._admin_resolve_report(int(m.group(1)), conn)
            return

        m = re.fullmatch(r"/api/admin/jobs/(\d+)", path)
        if m and method == "PATCH":
            user = self._require_auth(conn, ("admin",))
            if user:
                self._admin_moderate_job(int(m.group(1)), conn)
            return

        self._send_error(404, "Endpoint not found.")

    # ------------------------------------------------------------------
    # Handlers Implementation
    # ------------------------------------------------------------------
    def _hydrate_user(self, conn: sqlite3.Connection, user: dict) -> dict:
        hydrated = dict(user)
        if user["role"] == "job_seeker":
            hydrated["profile"] = self._get_seeker_profile(conn, user["id"])
        elif user["role"] == "employer":
            hydrated["profile"] = self._get_employer_profile(conn, user["id"])
        return hydrated

    def _register(self, conn: sqlite3.Connection) -> None:
        data = validate_registration(self._read_json_body())
        existing = conn.execute("SELECT id FROM users WHERE email = ?", (data["email"],)).fetchone()
        if existing:
            self._send_error(409, "An account with this email already exists.", {"email": "Email already registered."})
            return

        now = _now_iso()
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)",
            (data["email"], hash_password(data["password"]), data["full_name"], data["role"], now),
        )
        user_id = cur.lastrowid

        if data["role"] == "job_seeker":
            conn.execute(
                "INSERT INTO seeker_profiles (user_id, updated_at) VALUES (?, ?)",
                (user_id, now),
            )
        else:
            words = [w for w in re.split(r"\s+", data["company_name"]) if w]
            initials = "".join(w[0].upper() for w in words[:2]) or "CO"
            conn.execute(
                """
                INSERT INTO employer_profiles (
                    user_id, company_name, logo_initials, verification_status, updated_at
                ) VALUES (?, ?, ?, 'pending', ?)
                """,
                (user_id, data["company_name"], initials[:2], now),
            )

        conn.commit()
        user_row = conn.execute(
            "SELECT id, email, full_name, role, created_at FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        token = create_session_token(user_id, data["role"], self.app_ctx.secret_key)
        self._send_json(
            201,
            {"user": self._hydrate_user(conn, dict(user_row)), "token": token},
            [self._session_cookie_header(token)],
        )

    def _login(self, conn: sqlite3.Connection) -> None:
        data = validate_login(self._read_json_body())
        row = conn.execute(
            "SELECT id, email, password_hash, full_name, role, created_at FROM users WHERE email = ?",
            (data["email"],),
        ).fetchone()
        if not row or not verify_password(data["password"], row["password_hash"]):
            self._send_error(401, "Invalid email or password.")
            return

        user = {
            "id": row["id"],
            "email": row["email"],
            "full_name": row["full_name"],
            "role": row["role"],
            "created_at": row["created_at"],
        }
        token = create_session_token(row["id"], row["role"], self.app_ctx.secret_key)
        self._send_json(
            200,
            {"user": self._hydrate_user(conn, user), "token": token},
            [self._session_cookie_header(token)],
        )

    def _get_seeker_profile(self, conn: sqlite3.Connection, user_id: int) -> dict:
        row = conn.execute(
            """
            SELECT u.full_name, u.email, sp.*
            FROM users u
            JOIN seeker_profiles sp ON sp.user_id = u.id
            WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()
        if not row:
            return {}
        return {
            "user_id": row["user_id"],
            "full_name": row["full_name"],
            "email": row["email"],
            "headline": row["headline"],
            "phone": row["phone"],
            "location": row["location"],
            "skills": _json_loads(row["skills_json"], []),
            "education": _json_loads(row["education_json"], []),
            "experience": _json_loads(row["experience_json"], []),
            "notice_period": row["notice_period"],
            "expected_ctc_lpa": row["expected_ctc_lpa"],
            "resume_filename": row["resume_filename"],
            "resume_size": row["resume_size"],
            "has_resume": bool(row["resume_stored_name"]),
            "updated_at": row["updated_at"],
        }

    def _update_seeker_profile(self, user_id: int, conn: sqlite3.Connection) -> None:
        payload = validate_seeker_profile(self._read_json_body())
        now = _now_iso()
        if payload["full_name"]:
            conn.execute("UPDATE users SET full_name = ? WHERE id = ?", (payload["full_name"], user_id))
        conn.execute(
            """
            UPDATE seeker_profiles
            SET headline = ?, phone = ?, location = ?, skills_json = ?,
                education_json = ?, experience_json = ?, notice_period = ?,
                expected_ctc_lpa = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (
                payload["headline"],
                payload["phone"],
                payload["location"],
                json.dumps(payload["skills"]),
                json.dumps(payload["education"]),
                json.dumps(payload["experience"]),
                payload["notice_period"],
                payload["expected_ctc_lpa"],
                now,
                user_id,
            ),
        )
        conn.commit()
        self._send_json(200, {"profile": self._get_seeker_profile(conn, user_id)})

    def _upload_seeker_resume(self, user_id: int, conn: sqlite3.Connection) -> None:
        filename, content = self._parse_multipart_resume()
        ext, mime = validate_resume_upload(filename, content)

        self.app_ctx.uploads_dir.mkdir(parents=True, exist_ok=True)
        existing = conn.execute(
            "SELECT resume_stored_name FROM seeker_profiles WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        if existing and existing["resume_stored_name"]:
            old_file = self.app_ctx.uploads_dir / existing["resume_stored_name"]
            if old_file.exists():
                old_file.unlink()

        stored_name = f"seeker_{user_id}_{uuid.uuid4().hex[:12]}{ext}"
        (self.app_ctx.uploads_dir / stored_name).write_bytes(content)

        now = _now_iso()
        conn.execute(
            """
            UPDATE seeker_profiles
            SET resume_filename = ?, resume_stored_name = ?, resume_mime = ?,
                resume_size = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (filename, stored_name, mime, len(content), now, user_id),
        )
        conn.commit()
        self._send_json(200, {"profile": self._get_seeker_profile(conn, user_id)})

    def _get_jobs(self, query: dict, conn: sqlite3.Connection) -> None:
        user = self._get_current_user(conn)
        seeker_skills: Optional[list[str]] = None
        seeker_id = user["id"] if user and user["role"] == "job_seeker" else None
        if seeker_id:
            sp = conn.execute("SELECT skills_json FROM seeker_profiles WHERE user_id = ?", (seeker_id,)).fetchone()
            seeker_skills = _json_loads(sp["skills_json"], []) if sp else []

        where_clauses = ["j.status = 'active'"]
        params: list[Any] = []

        q = (query.get("q", [""])[0] or "").strip().lower()
        if q:
            like_q = f"%{q}%"
            where_clauses.append(
                "(LOWER(j.title) LIKE ? OR LOWER(ep.company_name) LIKE ? OR LOWER(j.skills_json) LIKE ? OR LOWER(j.department) LIKE ?)"
            )
            params.extend([like_q, like_q, like_q, like_q])

        location = (query.get("location", [""])[0] or "").strip().lower()
        if location:
            where_clauses.append("LOWER(j.location) LIKE ?")
            params.append(f"%{location}%")

        remote_param = (query.get("remote", [""])[0] or "").strip().lower()
        if remote_param in ("1", "true", "yes"):
            where_clauses.append("(j.is_remote = 1 OR j.employment_type = 'Remote')")

        category = (query.get("category", [""])[0] or "").strip()
        if category:
            if category == "Remote":
                where_clauses.append("(j.is_remote = 1 OR j.employment_type = 'Remote')")
            else:
                where_clauses.append("j.category = ?")
                params.append(category)

        job_type = (query.get("job_type", [""])[0] or "").strip()
        if job_type:
            if job_type == "Remote":
                where_clauses.append("(j.is_remote = 1 OR j.employment_type = 'Remote')")
            else:
                where_clauses.append("j.employment_type = ?")
                params.append(job_type)

        exp_level = (query.get("exp_level", [""])[0] or "").strip().lower()
        if exp_level == "fresher":
            where_clauses.append("j.experience_min <= 1")
        elif exp_level == "junior":
            where_clauses.append("j.experience_max >= 1 AND j.experience_min <= 3")
        elif exp_level == "mid":
            where_clauses.append("j.experience_max >= 3 AND j.experience_min <= 6")
        elif exp_level == "senior":
            where_clauses.append("j.experience_max >= 6")

        salary_min = (query.get("salary_min", [""])[0] or "").strip()
        if salary_min:
            try:
                min_val = float(salary_min)
                where_clauses.append("j.salary_max_lpa >= ?")
                params.append(min_val)
            except ValueError:
                pass

        date_posted = (query.get("date_posted", [""])[0] or "").strip().lower()
        if date_posted in ("24h", "7d", "30d"):
            days = {"24h": 1, "7d": 7, "30d": 30}[date_posted]
            cutoff = (datetime.now(timezone.utc) - timedelta(days=days)).replace(microsecond=0).isoformat()
            where_clauses.append("j.created_at >= ?")
            params.append(cutoff)

        featured = (query.get("featured", [""])[0] or "").strip().lower()
        if featured in ("1", "true"):
            where_clauses.append("j.is_featured = 1")

        seeker_select = (
            ", EXISTS(SELECT 1 FROM saved_jobs sj WHERE sj.job_id = j.id AND sj.seeker_id = ?) AS is_saved"
            ", (SELECT a.status FROM applications a WHERE a.job_id = j.id AND a.seeker_id = ?) AS application_status"
            if seeker_id
            else ", 0 AS is_saved, NULL AS application_status"
        )
        select_params = [seeker_id, seeker_id] if seeker_id else []

        sql = f"""
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials,
                   ep.verification_status, ep.bio AS company_bio, ep.industry AS company_industry,
                   ep.company_size AS company_size, ep.website AS company_website,
                   (SELECT COUNT(*) FROM applications a2 WHERE a2.job_id = j.id) AS applicant_count
                   {seeker_select}
            FROM jobs j
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE {' AND '.join(where_clauses)}
            ORDER BY j.is_featured DESC, j.created_at DESC
        """
        rows = conn.execute(sql, select_params + params).fetchall()
        jobs = [_format_job_row(row, seeker_skills) for row in rows]
        self._send_json(200, {"jobs": jobs, "total": len(jobs)})

    def _get_job_detail(self, job_id: int, conn: sqlite3.Connection) -> None:
        user = self._get_current_user(conn)
        seeker_skills: Optional[list[str]] = None
        seeker_id = user["id"] if user and user["role"] == "job_seeker" else None
        if seeker_id:
            sp = conn.execute("SELECT skills_json FROM seeker_profiles WHERE user_id = ?", (seeker_id,)).fetchone()
            seeker_skills = _json_loads(sp["skills_json"], []) if sp else []

        seeker_select = (
            ", EXISTS(SELECT 1 FROM saved_jobs sj WHERE sj.job_id = j.id AND sj.seeker_id = ?) AS is_saved"
            ", (SELECT a.status FROM applications a WHERE a.job_id = j.id AND a.seeker_id = ?) AS application_status"
            if seeker_id
            else ", 0 AS is_saved, NULL AS application_status"
        )
        params = [seeker_id, seeker_id, job_id] if seeker_id else [job_id]
        row = conn.execute(
            f"""
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials,
                   ep.verification_status, ep.bio AS company_bio, ep.industry AS company_industry,
                   ep.company_size AS company_size, ep.website AS company_website,
                   (SELECT COUNT(*) FROM applications a2 WHERE a2.job_id = j.id) AS applicant_count
                   {seeker_select}
            FROM jobs j
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE j.id = ?
            """,
            params,
        ).fetchone()
        if not row or (row["status"] == "removed" and (not user or user["role"] != "admin")):
            self._send_error(404, "Job posting not found.")
            return
        self._send_json(200, {"job": _format_job_row(row, seeker_skills)})

    def _toggle_saved_job(
        self, seeker_id: int, job_id: int, force_delete: bool, conn: sqlite3.Connection
    ) -> None:
        job = conn.execute("SELECT id FROM jobs WHERE id = ? AND status = 'active'", (job_id,)).fetchone()
        if not job:
            self._send_error(404, "Job not found.")
            return
        exists = conn.execute(
            "SELECT 1 FROM saved_jobs WHERE seeker_id = ? AND job_id = ?",
            (seeker_id, job_id),
        ).fetchone()
        if exists or force_delete:
            conn.execute("DELETE FROM saved_jobs WHERE seeker_id = ? AND job_id = ?", (seeker_id, job_id))
            saved = False
        else:
            conn.execute(
                "INSERT INTO saved_jobs (seeker_id, job_id, created_at) VALUES (?, ?, ?)",
                (seeker_id, job_id, _now_iso()),
            )
            saved = True
        conn.commit()
        self._send_json(200, {"saved": saved, "job_id": job_id})

    def _get_seeker_saved_jobs(self, seeker_id: int, conn: sqlite3.Connection) -> None:
        sp = conn.execute("SELECT skills_json FROM seeker_profiles WHERE user_id = ?", (seeker_id,)).fetchone()
        seeker_skills = _json_loads(sp["skills_json"], []) if sp else []
        rows = conn.execute(
            """
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials,
                   ep.verification_status, ep.bio AS company_bio, ep.industry AS company_industry,
                   ep.company_size AS company_size, ep.website AS company_website,
                   1 AS is_saved,
                   (SELECT a.status FROM applications a WHERE a.job_id = j.id AND a.seeker_id = ?) AS application_status
            FROM saved_jobs sj
            JOIN jobs j ON j.id = sj.job_id
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE sj.seeker_id = ? AND j.status != 'removed'
            ORDER BY sj.created_at DESC
            """,
            (seeker_id, seeker_id),
        ).fetchall()
        self._send_json(200, {"jobs": [_format_job_row(r, seeker_skills) for r in rows]})

    def _apply_to_job(self, seeker_id: int, job_id: int, conn: sqlite3.Connection) -> None:
        job = conn.execute(
            "SELECT id, skills_json, status FROM jobs WHERE id = ?",
            (job_id,),
        ).fetchone()
        if not job or job["status"] != "active":
            self._send_error(404, "This job posting is no longer accepting applications.")
            return

        already = conn.execute(
            "SELECT id FROM applications WHERE job_id = ? AND seeker_id = ?",
            (job_id, seeker_id),
        ).fetchone()
        if already:
            self._send_error(409, "You have already applied to this role.")
            return

        data = self._read_json_body()
        cover_note = str(data.get("cover_note") or "").strip()[:1000]
        sp = conn.execute("SELECT skills_json FROM seeker_profiles WHERE user_id = ?", (seeker_id,)).fetchone()
        seeker_skills = _json_loads(sp["skills_json"], []) if sp else []
        job_skills = _json_loads(job["skills_json"], [])
        match_pct = compute_skill_match(seeker_skills, job_skills)

        now = _now_iso()
        cur = conn.execute(
            """
            INSERT INTO applications (
                job_id, seeker_id, status, cover_note, skill_match_pct, applied_at, updated_at
            ) VALUES (?, ?, 'Applied', ?, ?, ?, ?)
            """,
            (job_id, seeker_id, cover_note, match_pct, now, now),
        )
        conn.commit()
        self._send_json(
            201,
            {
                "application": {
                    "id": cur.lastrowid,
                    "job_id": job_id,
                    "status": "Applied",
                    "skill_match_pct": match_pct,
                    "applied_at": now,
                }
            },
        )

    def _get_seeker_applications(self, seeker_id: int, conn: sqlite3.Connection) -> None:
        rows = conn.execute(
            """
            SELECT a.*, j.title AS job_title, j.location AS job_location,
                   j.employment_type, j.salary_min_lpa, j.salary_max_lpa, j.experience_label,
                   ep.company_name, ep.logo_color, ep.logo_initials, ep.verification_status
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE a.seeker_id = ?
            ORDER BY a.updated_at DESC
            """,
            (seeker_id,),
        ).fetchall()
        apps = [
            {
                "id": r["id"],
                "job_id": r["job_id"],
                "job_title": r["job_title"],
                "job_location": r["job_location"],
                "employment_type": r["employment_type"],
                "salary_min_lpa": r["salary_min_lpa"],
                "salary_max_lpa": r["salary_max_lpa"],
                "experience_label": r["experience_label"],
                "company_name": r["company_name"],
                "logo_color": r["logo_color"],
                "logo_initials": r["logo_initials"],
                "company_verification": r["verification_status"],
                "status": r["status"],
                "cover_note": r["cover_note"],
                "skill_match_pct": r["skill_match_pct"],
                "applied_at": r["applied_at"],
                "updated_at": r["updated_at"],
            }
            for r in rows
        ]
        self._send_json(200, {"applications": apps})

    def _report_job(self, user_id: int, job_id: int, conn: sqlite3.Connection) -> None:
        job = conn.execute("SELECT id FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if not job:
            self._send_error(404, "Job not found.")
            return
        payload = validate_report_payload(self._read_json_body())
        now = _now_iso()
        cur = conn.execute(
            """
            INSERT INTO job_reports (job_id, reporter_id, reason, details, status, created_at)
            VALUES (?, ?, ?, ?, 'open', ?)
            """,
            (job_id, user_id, payload["reason"], payload["details"], now),
        )
        conn.commit()
        self._send_json(201, {"report_id": cur.lastrowid, "message": "Report submitted to LMT Trust & Safety."})

    # ------------------------------------------------------------------
    # Employer Endpoints
    # ------------------------------------------------------------------
    def _get_employer_profile(self, conn: sqlite3.Connection, user_id: int) -> dict:
        row = conn.execute(
            """
            SELECT u.full_name, u.email, ep.*
            FROM users u
            JOIN employer_profiles ep ON ep.user_id = u.id
            WHERE u.id = ?
            """,
            (user_id,),
        ).fetchone()
        return dict(row) if row else {}

    def _update_employer_profile(self, user_id: int, conn: sqlite3.Connection) -> None:
        payload = validate_employer_profile(self._read_json_body())
        now = _now_iso()
        conn.execute(
            """
            UPDATE employer_profiles
            SET company_name = ?, logo_initials = ?, bio = ?, industry = ?,
                company_size = ?, website = ?, headquarters = ?, updated_at = ?
            WHERE user_id = ?
            """,
            (
                payload["company_name"],
                payload["logo_initials"],
                payload["bio"],
                payload["industry"],
                payload["company_size"],
                payload["website"],
                payload["headquarters"],
                now,
                user_id,
            ),
        )
        conn.commit()
        self._send_json(200, {"profile": self._get_employer_profile(conn, user_id)})

    def _get_employer_jobs(self, employer_id: int, conn: sqlite3.Connection) -> None:
        rows = conn.execute(
            """
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials,
                   ep.verification_status,
                   (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicant_count
            FROM jobs j
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE j.employer_id = ? AND j.status != 'removed'
            ORDER BY j.created_at DESC
            """,
            (employer_id,),
        ).fetchall()
        self._send_json(200, {"jobs": [_format_job_row(r) for r in rows]})

    def _create_employer_job(self, employer_id: int, conn: sqlite3.Connection) -> None:
        payload = validate_job_payload(self._read_json_body())
        now = _now_iso()
        cur = conn.execute(
            """
            INSERT INTO jobs (
                employer_id, title, department, category, employment_type, location, is_remote,
                salary_min_lpa, salary_max_lpa, experience_min, experience_max, experience_label,
                skills_json, description_html, status, is_featured, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 0, ?)
            """,
            (
                employer_id,
                payload["title"],
                payload["department"],
                payload["category"],
                payload["employment_type"],
                payload["location"],
                payload["is_remote"],
                payload["salary_min_lpa"],
                payload["salary_max_lpa"],
                payload["experience_min"],
                payload["experience_max"],
                payload["experience_label"],
                json.dumps(payload["skills"]),
                payload["description_html"],
                now,
            ),
        )
        conn.commit()
        job_row = conn.execute(
            """
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials, ep.verification_status,
                   0 AS applicant_count
            FROM jobs j
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            WHERE j.id = ?
            """,
            (cur.lastrowid,),
        ).fetchone()
        self._send_json(201, {"job": _format_job_row(job_row)})

    def _update_employer_job(self, employer_id: int, job_id: int, conn: sqlite3.Connection) -> None:
        existing = conn.execute("SELECT * FROM jobs WHERE id = ? AND employer_id = ?", (job_id, employer_id)).fetchone()
        if not existing:
            self._send_error(404, "Job posting not found for your company.")
            return
        body = self._read_json_body()
        if set(body.keys()) <= {"status"} and body.get("status") in ("active", "closed"):
            conn.execute("UPDATE jobs SET status = ? WHERE id = ?", (body["status"], job_id))
            conn.commit()
            self._send_json(200, {"id": job_id, "status": body["status"]})
            return

        payload = validate_job_payload(body)
        new_status = body.get("status", existing["status"])
        if new_status not in ("active", "closed"):
            new_status = existing["status"]
        conn.execute(
            """
            UPDATE jobs
            SET title = ?, department = ?, category = ?, employment_type = ?, location = ?,
                is_remote = ?, salary_min_lpa = ?, salary_max_lpa = ?, experience_min = ?,
                experience_max = ?, experience_label = ?, skills_json = ?, description_html = ?, status = ?
            WHERE id = ? AND employer_id = ?
            """,
            (
                payload["title"],
                payload["department"],
                payload["category"],
                payload["employment_type"],
                payload["location"],
                payload["is_remote"],
                payload["salary_min_lpa"],
                payload["salary_max_lpa"],
                payload["experience_min"],
                payload["experience_max"],
                payload["experience_label"],
                json.dumps(payload["skills"]),
                payload["description_html"],
                new_status,
                job_id,
                employer_id,
            ),
        )
        conn.commit()
        self._send_json(200, {"message": "Job updated.", "id": job_id})

    def _get_employer_applicants(self, employer_id: int, query: dict, conn: sqlite3.Connection) -> None:
        where = ["j.employer_id = ?"]
        params: list[Any] = [employer_id]

        job_id = (query.get("job_id", [""])[0] or "").strip()
        if job_id:
            try:
                where.append("j.id = ?")
                params.append(int(job_id))
            except ValueError:
                pass

        status = (query.get("status", [""])[0] or "").strip()
        if status:
            where.append("a.status = ?")
            params.append(status)

        min_match = (query.get("min_match", [""])[0] or "").strip()
        if min_match:
            try:
                where.append("a.skill_match_pct >= ?")
                params.append(int(min_match))
            except ValueError:
                pass

        skill_q = (query.get("skill", [""])[0] or "").strip().lower()
        if skill_q:
            where.append("LOWER(sp.skills_json) LIKE ?")
            params.append(f"%{skill_q}%")

        rows = conn.execute(
            f"""
            SELECT a.*, j.title AS job_title, j.skills_json AS job_skills_json,
                   u.full_name AS candidate_name, u.email AS candidate_email,
                   sp.headline, sp.location AS candidate_location, sp.skills_json,
                   sp.notice_period, sp.expected_ctc_lpa, sp.resume_filename,
                   sp.resume_stored_name, sp.experience_json, sp.education_json
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            JOIN users u ON u.id = a.seeker_id
            JOIN seeker_profiles sp ON sp.user_id = u.id
            WHERE {' AND '.join(where)}
            ORDER BY a.skill_match_pct DESC, a.applied_at DESC
            """,
            params,
        ).fetchall()

        applicants = []
        for r in rows:
            candidate_skills = _json_loads(r["skills_json"], [])
            job_skills = _json_loads(r["job_skills_json"], [])
            live_match = compute_skill_match(candidate_skills, job_skills)
            applicants.append(
                {
                    "id": r["id"],
                    "job_id": r["job_id"],
                    "job_title": r["job_title"],
                    "job_skills": job_skills,
                    "seeker_id": r["seeker_id"],
                    "candidate_name": r["candidate_name"],
                    "candidate_email": r["candidate_email"],
                    "headline": r["headline"],
                    "candidate_location": r["candidate_location"],
                    "skills": candidate_skills,
                    "education": _json_loads(r["education_json"], []),
                    "experience": _json_loads(r["experience_json"], []),
                    "notice_period": r["notice_period"],
                    "expected_ctc_lpa": r["expected_ctc_lpa"],
                    "has_resume": bool(r["resume_stored_name"]),
                    "resume_filename": r["resume_filename"],
                    "status": r["status"],
                    "cover_note": r["cover_note"],
                    "internal_notes": r["internal_notes"],
                    "skill_match_pct": live_match,
                    "applied_at": r["applied_at"],
                    "updated_at": r["updated_at"],
                }
            )
        self._send_json(200, {"applicants": applicants})

    def _update_application_ats(self, employer_id: int, app_id: int, conn: sqlite3.Connection) -> None:
        row = conn.execute(
            """
            SELECT a.id, a.status, a.internal_notes
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            WHERE a.id = ? AND j.employer_id = ?
            """,
            (app_id, employer_id),
        ).fetchone()
        if not row:
            self._send_error(404, "Applicant record not found for your company.")
            return

        body = self._read_json_body()
        new_status = row["status"]
        if "status" in body:
            new_status = validate_application_status(body["status"])
        new_notes = row["internal_notes"]
        if "internal_notes" in body:
            new_notes = str(body.get("internal_notes") or "").strip()[:2000]

        now = _now_iso()
        conn.execute(
            "UPDATE applications SET status = ?, internal_notes = ?, updated_at = ? WHERE id = ?",
            (new_status, new_notes, now, app_id),
        )
        conn.commit()
        self._send_json(
            200,
            {"application": {"id": app_id, "status": new_status, "internal_notes": new_notes, "updated_at": now}},
        )

    def _download_applicant_resume(self, employer_id: int, app_id: int, conn: sqlite3.Connection) -> None:
        row = conn.execute(
            """
            SELECT sp.resume_filename, sp.resume_stored_name, sp.resume_mime
            FROM applications a
            JOIN jobs j ON j.id = a.job_id
            JOIN seeker_profiles sp ON sp.user_id = a.seeker_id
            WHERE a.id = ? AND j.employer_id = ?
            """,
            (app_id, employer_id),
        ).fetchone()
        if not row:
            self._send_error(404, "Applicant not found for your company.")
            return
        if not row["resume_stored_name"]:
            self._send_error(404, "This candidate has not uploaded a resume.")
            return
        self._serve_file_download(
            self.app_ctx.uploads_dir / row["resume_stored_name"],
            row["resume_filename"],
            row["resume_mime"],
        )

    # ------------------------------------------------------------------
    # Admin Endpoints
    # ------------------------------------------------------------------
    def _get_admin_analytics(self, conn: sqlite3.Connection) -> None:
        role_counts = {
            r["role"]: r["cnt"]
            for r in conn.execute("SELECT role, COUNT(*) AS cnt FROM users GROUP BY role").fetchall()
        }
        job_counts = {
            r["status"]: r["cnt"]
            for r in conn.execute("SELECT status, COUNT(*) AS cnt FROM jobs GROUP BY status").fetchall()
        }
        employer_counts = {
            r["verification_status"]: r["cnt"]
            for r in conn.execute(
                "SELECT verification_status, COUNT(*) AS cnt FROM employer_profiles GROUP BY verification_status"
            ).fetchall()
        }
        total_apps = conn.execute("SELECT COUNT(*) FROM applications").fetchone()[0]
        open_reports = conn.execute("SELECT COUNT(*) FROM job_reports WHERE status = 'open'").fetchone()[0]
        categories = [
            {"category": r["category"], "count": r["cnt"]}
            for r in conn.execute(
                "SELECT category, COUNT(*) AS cnt FROM jobs WHERE status = 'active' GROUP BY category ORDER BY cnt DESC"
            ).fetchall()
        ]
        pipeline = [
            {"status": r["status"], "count": r["cnt"]}
            for r in conn.execute(
                "SELECT status, COUNT(*) AS cnt FROM applications GROUP BY status"
            ).fetchall()
        ]
        self._send_json(
            200,
            {
                "analytics": {
                    "total_users": sum(role_counts.values()),
                    "seekers": role_counts.get("job_seeker", 0),
                    "employers": role_counts.get("employer", 0),
                    "admins": role_counts.get("admin", 0),
                    "active_jobs": job_counts.get("active", 0),
                    "closed_jobs": job_counts.get("closed", 0),
                    "removed_jobs": job_counts.get("removed", 0),
                    "total_applications": total_apps,
                    "verified_employers": employer_counts.get("verified", 0),
                    "pending_employers": employer_counts.get("pending", 0),
                    "rejected_employers": employer_counts.get("rejected", 0),
                    "open_reports": open_reports,
                    "categories": categories,
                    "pipeline": pipeline,
                }
            },
        )

    def _get_admin_employers(self, conn: sqlite3.Connection) -> None:
        rows = conn.execute(
            """
            SELECT ep.*, u.email, u.full_name, u.created_at,
                   (SELECT COUNT(*) FROM jobs j WHERE j.employer_id = ep.user_id AND j.status = 'active') AS active_jobs
            FROM employer_profiles ep
            JOIN users u ON u.id = ep.user_id
            ORDER BY CASE ep.verification_status WHEN 'pending' THEN 0 WHEN 'verified' THEN 1 ELSE 2 END, u.created_at DESC
            """
        ).fetchall()
        self._send_json(200, {"employers": [dict(r) for r in rows]})

    def _admin_verify_employer(self, employer_user_id: int, conn: sqlite3.Connection) -> None:
        row = conn.execute("SELECT user_id FROM employer_profiles WHERE user_id = ?", (employer_user_id,)).fetchone()
        if not row:
            self._send_error(404, "Employer profile not found.")
            return
        body = self._read_json_body()
        status = str(body.get("verification_status") or "").strip()
        if status not in ("verified", "rejected", "pending"):
            raise ValidationError("Verification status must be verified, rejected, or pending.")
        note = str(body.get("verification_note") or "").strip()[:400]
        conn.execute(
            "UPDATE employer_profiles SET verification_status = ?, verification_note = ?, updated_at = ? WHERE user_id = ?",
            (status, note, _now_iso(), employer_user_id),
        )
        conn.commit()
        self._send_json(200, {"user_id": employer_user_id, "verification_status": status, "verification_note": note})

    def _get_admin_reports(self, conn: sqlite3.Connection) -> None:
        rows = conn.execute(
            """
            SELECT r.*, j.title AS job_title, j.status AS job_status,
                   ep.company_name, ep.verification_status,
                   u.full_name AS reporter_name, u.email AS reporter_email
            FROM job_reports r
            JOIN jobs j ON j.id = r.job_id
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            JOIN users u ON u.id = r.reporter_id
            ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.created_at DESC
            """
        ).fetchall()
        self._send_json(200, {"reports": [dict(r) for r in rows]})

    def _admin_resolve_report(self, report_id: int, conn: sqlite3.Connection) -> None:
        report = conn.execute("SELECT * FROM job_reports WHERE id = ?", (report_id,)).fetchone()
        if not report:
            self._send_error(404, "Report not found.")
            return
        body = self._read_json_body()
        action = str(body.get("action") or "").strip()
        if action not in ("dismiss", "remove_job"):
            raise ValidationError("Action must be 'dismiss' or 'remove_job'.")
        note = str(body.get("admin_note") or "").strip()[:400]
        now = _now_iso()
        new_report_status = "dismissed" if action == "dismiss" else "actioned"
        conn.execute(
            "UPDATE job_reports SET status = ?, admin_note = ?, resolved_at = ? WHERE id = ?",
            (new_report_status, note, now, report_id),
        )
        if action == "remove_job":
            conn.execute("UPDATE jobs SET status = 'removed' WHERE id = ?", (report["job_id"],))
        conn.commit()
        self._send_json(200, {"report_id": report_id, "status": new_report_status})

    def _get_admin_jobs(self, conn: sqlite3.Connection) -> None:
        rows = conn.execute(
            """
            SELECT j.*, ep.company_name, ep.logo_color, ep.logo_initials, ep.verification_status,
                   (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applicant_count
            FROM jobs j
            JOIN employer_profiles ep ON ep.user_id = j.employer_id
            ORDER BY j.created_at DESC
            """
        ).fetchall()
        self._send_json(200, {"jobs": [_format_job_row(r) for r in rows]})

    def _admin_moderate_job(self, job_id: int, conn: sqlite3.Connection) -> None:
        existing = conn.execute("SELECT id, status, is_featured FROM jobs WHERE id = ?", (job_id,)).fetchone()
        if not existing:
            self._send_error(404, "Job not found.")
            return
        body = self._read_json_body()
        new_status = body.get("status", existing["status"])
        if new_status not in ("active", "closed", "removed"):
            raise ValidationError("Invalid job status.")
        new_featured = int(bool(body["is_featured"])) if "is_featured" in body else existing["is_featured"]
        conn.execute(
            "UPDATE jobs SET status = ?, is_featured = ? WHERE id = ?",
            (new_status, new_featured, job_id),
        )
        conn.commit()
        self._send_json(200, {"id": job_id, "status": new_status, "is_featured": bool(new_featured)})


def create_server(
    host: str = HOST,
    port: int = PORT,
    ctx: Optional[AppContext] = None,
    seed: bool = True,
) -> ThreadingHTTPServer:
    """Initialize DB, optionally seed sample data, and return configured HTTP server."""
    context = ctx or AppContext()
    init_db(context.db_path)
    if seed:
        seed_database(context.db_path, context.uploads_dir)

    class BoundHandler(LMTRequestHandler):
        app_ctx = context

    return ThreadingHTTPServer((host, port), BoundHandler)


def main() -> None:
    """Run the LMT JOBS server."""
    server = create_server()
    host, port = server.server_address
    print(f"LMT JOBS server running at http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down LMT JOBS server...")
        server.server_close()


if __name__ == "__main__":
    main()
