"""Server-side input validation and skill-matching helpers for LMT JOBS."""

import re
from typing import Any
from urllib.parse import urlparse

from .config import (
    ALLOWED_RESUME_EXTENSIONS,
    APPLICATION_STATUSES,
    COMPANY_SIZES,
    EMPLOYMENT_TYPES,
    JOB_CATEGORIES,
    MAX_RESUME_BYTES,
    NOTICE_PERIODS,
    ROLES,
)
from .security import sanitize_html, strip_html_tags

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$")


class ValidationError(Exception):
    """Raised when request payload fails domain validation."""

    def __init__(self, message: str, field_errors: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.field_errors = field_errors or {}


def compute_skill_match(seeker_skills: list[str], job_skills: list[str]) -> int:
    """Compute integer percentage (0-100) of required job skills covered by seeker skills."""
    if not job_skills:
        return 100
    seeker_norm = {s.strip().lower() for s in seeker_skills if str(s).strip()}
    job_norm = [s.strip().lower() for s in job_skills if str(s).strip()]
    if not job_norm:
        return 100
    matched = sum(1 for skill in job_norm if skill in seeker_norm)
    return round((matched / len(job_norm)) * 100)


def _clean_string(val: Any, max_len: int = 500) -> str:
    return str(val or "").strip()[:max_len]


def _clean_skills_list(raw: Any, max_items: int = 25) -> list[str]:
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    cleaned: list[str] = []
    for item in raw:
        tag = _clean_string(item, 40)
        key = tag.lower()
        if tag and key not in seen:
            seen.add(key)
            cleaned.append(tag)
        if len(cleaned) >= max_items:
            break
    return cleaned


def validate_registration(data: dict) -> dict:
    """Validate sign-up request payload (admin registration is disallowed publicly)."""
    errors: dict[str, str] = {}
    full_name = _clean_string(data.get("full_name"), 100)
    email = _clean_string(data.get("email"), 150).lower()
    password = str(data.get("password") or "")
    role = _clean_string(data.get("role"), 30)
    company_name = _clean_string(data.get("company_name"), 120)

    if len(full_name) < 2:
        errors["full_name"] = "Full name must be at least 2 characters."
    if not EMAIL_REGEX.match(email):
        errors["email"] = "Enter a valid email address."
    if len(password) < 8:
        errors["password"] = "Password must be at least 8 characters."
    if role not in ("job_seeker", "employer"):
        errors["role"] = "Role must be either Job Seeker or Employer."
    if role == "employer" and len(company_name) < 2:
        errors["company_name"] = "Company name is required for employer accounts."

    if errors:
        raise ValidationError("Please fix the highlighted fields.", errors)

    return {
        "full_name": full_name,
        "email": email,
        "password": password,
        "role": role,
        "company_name": company_name,
    }


def validate_login(data: dict) -> dict:
    """Validate login credentials format."""
    errors: dict[str, str] = {}
    email = _clean_string(data.get("email"), 150).lower()
    password = str(data.get("password") or "")
    if not EMAIL_REGEX.match(email):
        errors["email"] = "Enter a valid email address."
    if not password:
        errors["password"] = "Password is required."
    if errors:
        raise ValidationError("Invalid login input.", errors)
    return {"email": email, "password": password}


def validate_seeker_profile(data: dict) -> dict:
    """Validate job seeker profile fields including skills, education, and experience."""
    errors: dict[str, str] = {}
    full_name = _clean_string(data.get("full_name"), 100)
    headline = _clean_string(data.get("headline"), 140)
    phone = _clean_string(data.get("phone"), 25)
    location = _clean_string(data.get("location"), 100)
    notice_period = _clean_string(data.get("notice_period"), 30) or "30 Days"
    skills = _clean_skills_list(data.get("skills", []), max_items=30)

    if full_name and len(full_name) < 2:
        errors["full_name"] = "Full name must be at least 2 characters."
    if notice_period not in NOTICE_PERIODS:
        errors["notice_period"] = "Choose a valid notice period."

    try:
        expected_ctc = float(data.get("expected_ctc_lpa", 0) or 0)
    except (ValueError, TypeError):
        expected_ctc = -1.0
    if expected_ctc < 0 or expected_ctc > 500:
        errors["expected_ctc_lpa"] = "Expected CTC must be between 0 and 500 LPA."

    raw_edu = data.get("education", [])
    education: list[dict] = []
    if isinstance(raw_edu, list):
        for entry in raw_edu[:10]:
            if not isinstance(entry, dict):
                continue
            degree = _clean_string(entry.get("degree"), 120)
            institution = _clean_string(entry.get("institution"), 150)
            year = _clean_string(entry.get("year"), 20)
            if degree or institution:
                if not degree or not institution:
                    errors["education"] = "Each education entry needs both degree and institution."
                    break
                education.append({"degree": degree, "institution": institution, "year": year})

    raw_exp = data.get("experience", [])
    experience: list[dict] = []
    if isinstance(raw_exp, list):
        for entry in raw_exp[:15]:
            if not isinstance(entry, dict):
                continue
            title = _clean_string(entry.get("title"), 120)
            company = _clean_string(entry.get("company"), 120)
            duration = _clean_string(entry.get("duration"), 60)
            summary = _clean_string(entry.get("summary"), 500)
            if title or company:
                if not title or not company:
                    errors["experience"] = "Each work experience entry needs both role and company."
                    break
                experience.append(
                    {
                        "title": title,
                        "company": company,
                        "duration": duration,
                        "summary": summary,
                    }
                )

    if errors:
        raise ValidationError("Please review your profile details.", errors)

    return {
        "full_name": full_name,
        "headline": headline,
        "phone": phone,
        "location": location,
        "skills": skills,
        "education": education,
        "experience": experience,
        "notice_period": notice_period,
        "expected_ctc_lpa": round(expected_ctc, 2),
    }


def validate_resume_upload(filename: str, content: bytes) -> tuple[str, str]:
    """Validate uploaded PDF or DOCX resume file extension, size, and magic header."""
    if not filename:
        raise ValidationError("Please select a resume file to upload.", {"resume": "File is required."})
    lower = filename.lower()
    ext = ""
    for candidate in ALLOWED_RESUME_EXTENSIONS:
        if lower.endswith(candidate):
            ext = candidate
            break
    if not ext:
        raise ValidationError(
            "Only PDF (.pdf) or Word (.docx) resumes are supported.",
            {"resume": "Invalid file type. Upload a .pdf or .docx file."},
        )
    if not content:
        raise ValidationError("Uploaded resume file is empty.", {"resume": "File cannot be empty."})
    if len(content) > MAX_RESUME_BYTES:
        raise ValidationError(
            "Resume exceeds the 5 MB limit.",
            {"resume": "Maximum file size is 5 MB."},
        )

    if ext == ".pdf":
        if not content.startswith(b"%PDF"):
            raise ValidationError(
                "Invalid PDF file signature.",
                {"resume": "File does not appear to be a valid PDF document."},
            )
        return ext, "application/pdf"

    # .docx files are ZIP containers starting with PK\x03\x04
    if not content.startswith(b"PK\x03\x04"):
        raise ValidationError(
            "Invalid DOCX file signature.",
            {"resume": "File does not appear to be a valid DOCX document."},
        )
    return ext, "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def validate_employer_profile(data: dict) -> dict:
    """Validate company profile setup fields."""
    errors: dict[str, str] = {}
    company_name = _clean_string(data.get("company_name"), 120)
    bio = _clean_string(data.get("bio"), 1200)
    industry = _clean_string(data.get("industry"), 80)
    company_size = _clean_string(data.get("company_size"), 20)
    website = _clean_string(data.get("website"), 200)
    headquarters = _clean_string(data.get("headquarters"), 120)

    if len(company_name) < 2:
        errors["company_name"] = "Company name must be at least 2 characters."
    if len(bio) < 20:
        errors["bio"] = "Company bio should be at least 20 characters."
    if len(industry) < 2:
        errors["industry"] = "Industry is required."
    if company_size not in COMPANY_SIZES:
        errors["company_size"] = "Select a valid company size."
    if website:
        parsed = urlparse(website)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            errors["website"] = "Website must be a valid URL starting with http:// or https://."

    if errors:
        raise ValidationError("Please fix your company profile details.", errors)

    words = [w for w in re.split(r"\s+", company_name) if w]
    initials = "".join(w[0].upper() for w in words[:2]) if words else "CO"

    return {
        "company_name": company_name,
        "logo_initials": initials[:2],
        "bio": bio,
        "industry": industry,
        "company_size": company_size,
        "website": website,
        "headquarters": headquarters,
    }


def validate_job_payload(data: dict) -> dict:
    """Validate job posting creation/update fields."""
    errors: dict[str, str] = {}
    title = _clean_string(data.get("title"), 120)
    department = _clean_string(data.get("department"), 80)
    category = _clean_string(data.get("category"), 50)
    employment_type = _clean_string(data.get("employment_type"), 30)
    location = _clean_string(data.get("location"), 120)
    is_remote = bool(data.get("is_remote")) or employment_type == "Remote"
    skills = _clean_skills_list(data.get("skills", []), max_items=15)
    raw_description = str(data.get("description_html") or "")
    sanitized_html = sanitize_html(raw_description)
    plain_desc = strip_html_tags(sanitized_html)

    if len(title) < 3:
        errors["title"] = "Role title must be at least 3 characters."
    if len(department) < 2:
        errors["department"] = "Department is required."
    if category not in JOB_CATEGORIES:
        errors["category"] = "Select a valid job category."
    if employment_type not in EMPLOYMENT_TYPES:
        errors["employment_type"] = "Select a valid employment type."
    if len(location) < 2:
        errors["location"] = "Location is required."
    if len(skills) < 1:
        errors["skills"] = "Add at least 1 required skill."
    if len(plain_desc) < 30:
        errors["description_html"] = "Job description must be at least 30 characters."

    try:
        salary_min = float(data.get("salary_min_lpa"))
        salary_max = float(data.get("salary_max_lpa"))
    except (ValueError, TypeError):
        salary_min, salary_max = -1.0, -1.0

    if salary_min <= 0 or salary_max <= 0:
        errors["salary_min_lpa"] = "Salary range in LPA must be greater than 0."
    elif salary_min > salary_max:
        errors["salary_max_lpa"] = "Max salary must be greater than or equal to Min salary."
    elif salary_max > 500:
        errors["salary_max_lpa"] = "Salary cannot exceed 500 LPA."

    try:
        exp_min = float(data.get("experience_min", 0) or 0)
        exp_max = float(data.get("experience_max", exp_min) or exp_min)
    except (ValueError, TypeError):
        exp_min, exp_max = -1.0, -1.0

    if exp_min < 0 or exp_max < exp_min or exp_max > 40:
        errors["experience_min"] = "Provide a valid experience range (0–40 years)."

    exp_label = _clean_string(data.get("experience_label"), 40)
    if not exp_label:
        if exp_min == 0 and exp_max <= 1:
            exp_label = "Fresher (0–1 yr)"
        elif exp_min == exp_max:
            exp_label = f"{int(exp_min) if exp_min.is_integer() else exp_min} yrs"
        else:
            mn = int(exp_min) if exp_min.is_integer() else exp_min
            mx = int(exp_max) if exp_max.is_integer() else exp_max
            exp_label = f"{mn}–{mx} yrs"

    if errors:
        raise ValidationError("Please check all required job fields.", errors)

    return {
        "title": title,
        "department": department,
        "category": category,
        "employment_type": employment_type,
        "location": location,
        "is_remote": 1 if is_remote else 0,
        "salary_min_lpa": round(salary_min, 2),
        "salary_max_lpa": round(salary_max, 2),
        "experience_min": round(exp_min, 1),
        "experience_max": round(exp_max, 1),
        "experience_label": exp_label,
        "skills": skills,
        "description_html": sanitized_html,
    }


def validate_application_status(status: str) -> str:
    """Validate ATS pipeline status transition."""
    cleaned = _clean_string(status, 40)
    if cleaned not in APPLICATION_STATUSES:
        raise ValidationError(
            f"Status must be one of: {', '.join(APPLICATION_STATUSES)}.",
            {"status": "Invalid application status."},
        )
    return cleaned


def validate_report_payload(data: dict) -> dict:
    """Validate job report submission."""
    reason = _clean_string(data.get("reason"), 100)
    details = _clean_string(data.get("details"), 500)
    if len(reason) < 3:
        raise ValidationError("Please select or enter a reason for reporting.", {"reason": "Reason is required."})
    return {"reason": reason, "details": details}
