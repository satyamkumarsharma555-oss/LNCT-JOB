"""SQLite database schema and connection utilities for LMT JOBS."""

from pathlib import Path
import sqlite3
from typing import Optional

from .config import DEFAULT_DB_PATH


def get_connection(db_path: Optional[Path] = None) -> sqlite3.Connection:
    """Open a SQLite connection with row dict access and foreign key enforcement."""
    target = Path(db_path) if db_path else DEFAULT_DB_PATH
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(target), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('job_seeker', 'employer', 'admin')),
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS seeker_profiles (
    user_id INTEGER PRIMARY KEY,
    headline TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    skills_json TEXT NOT NULL DEFAULT '[]',
    education_json TEXT NOT NULL DEFAULT '[]',
    experience_json TEXT NOT NULL DEFAULT '[]',
    notice_period TEXT NOT NULL DEFAULT '30 Days',
    expected_ctc_lpa REAL NOT NULL DEFAULT 0,
    resume_filename TEXT NOT NULL DEFAULT '',
    resume_stored_name TEXT NOT NULL DEFAULT '',
    resume_mime TEXT NOT NULL DEFAULT '',
    resume_size INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS employer_profiles (
    user_id INTEGER PRIMARY KEY,
    company_name TEXT NOT NULL,
    logo_color TEXT NOT NULL DEFAULT '#0B1F3A',
    logo_initials TEXT NOT NULL DEFAULT 'CO',
    bio TEXT NOT NULL DEFAULT '',
    industry TEXT NOT NULL DEFAULT 'Technology',
    company_size TEXT NOT NULL DEFAULT '51-200',
    website TEXT NOT NULL DEFAULT '',
    headquarters TEXT NOT NULL DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(verification_status IN ('pending', 'verified', 'rejected')),
    verification_note TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employer_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    department TEXT NOT NULL,
    category TEXT NOT NULL,
    employment_type TEXT NOT NULL CHECK(employment_type IN ('Full-time', 'Internship', 'Remote', 'Hybrid')),
    location TEXT NOT NULL,
    is_remote INTEGER NOT NULL DEFAULT 0,
    salary_min_lpa REAL NOT NULL,
    salary_max_lpa REAL NOT NULL,
    experience_min REAL NOT NULL DEFAULT 0,
    experience_max REAL NOT NULL DEFAULT 0,
    experience_label TEXT NOT NULL,
    skills_json TEXT NOT NULL DEFAULT '[]',
    description_html TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'closed', 'removed')),
    is_featured INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (employer_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS saved_jobs (
    seeker_id INTEGER NOT NULL,
    job_id INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (seeker_id, job_id),
    FOREIGN KEY (seeker_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL,
    seeker_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'Applied'
        CHECK(status IN ('Applied', 'Under Review', 'Interview Scheduled', 'Offer', 'Closed')),
    cover_note TEXT NOT NULL DEFAULT '',
    internal_notes TEXT NOT NULL DEFAULT '',
    skill_match_pct INTEGER NOT NULL DEFAULT 0,
    applied_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (job_id, seeker_id),
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (seeker_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS job_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id INTEGER NOT NULL,
    reporter_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'dismissed', 'actioned')),
    admin_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    resolved_at TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON jobs(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_category ON jobs(category);
CREATE INDEX IF NOT EXISTS idx_applications_job ON applications(job_id);
CREATE INDEX IF NOT EXISTS idx_applications_seeker ON applications(seeker_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON job_reports(status);
"""


def init_db(db_path: Optional[Path] = None) -> None:
    """Create all tables and indexes if they do not exist."""
    conn = get_connection(db_path)
    try:
        conn.executescript(SCHEMA_SQL)
        conn.commit()
    finally:
        conn.close()
