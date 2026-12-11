"""Configuration constants and path definitions for LMT JOBS."""

from pathlib import Path
import os
import secrets

BASE_DIR = Path(__file__).resolve().parent.parent
PUBLIC_DIR = BASE_DIR / "public"
DATA_DIR = BASE_DIR / "data"
UPLOADS_DIR = BASE_DIR / "uploads" / "resumes"
DEFAULT_DB_PATH = DATA_DIR / "lmt_jobs.db"
SECRET_FILE = DATA_DIR / ".secret_key"

HOST = os.environ.get("LMT_HOST", "127.0.0.1")
PORT = int(os.environ.get("LMT_PORT", "8080"))

ALLOWED_RESUME_EXTENSIONS = {".pdf", ".docx"}
MAX_RESUME_BYTES = 5 * 1024 * 1024  # 5 MB

ROLES = ("job_seeker", "employer", "admin")

EMPLOYMENT_TYPES = ("Full-time", "Internship", "Remote", "Hybrid")

JOB_CATEGORIES = (
    "IT & Software",
    "Marketing",
    "Finance",
    "Fresher Jobs",
    "Design",
    "Operations",
)

APPLICATION_STATUSES = (
    "Applied",
    "Under Review",
    "Interview Scheduled",
    "Offer",
    "Closed",
)

NOTICE_PERIODS = (
    "Immediate",
    "15 Days",
    "30 Days",
    "60 Days",
    "90 Days",
)

COMPANY_SIZES = (
    "1-10",
    "11-50",
    "51-200",
    "201-500",
    "500+",
)

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7  # 7 days
SESSION_COOKIE_NAME = "lmt_session"


def get_secret_key() -> str:
    """Load or generate a persistent HMAC signing secret."""
    env_key = os.environ.get("LMT_SECRET_KEY")
    if env_key:
        return env_key
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    if SECRET_FILE.exists():
        return SECRET_FILE.read_text(encoding="utf-8").strip()
    key = secrets.token_hex(32)
    SECRET_FILE.write_text(key, encoding="utf-8")
    return key
