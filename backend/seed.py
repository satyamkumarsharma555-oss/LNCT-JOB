"""Sample seed data and valid sample PDF resume generator for LMT JOBS."""

from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
from typing import Optional

from .config import UPLOADS_DIR
from .db import get_connection
from .security import hash_password
from .validators import compute_skill_match


def _iso_days_ago(days: int, hours: int = 0) -> str:
    dt = datetime.now(timezone.utc) - timedelta(days=days, hours=hours)
    return dt.replace(microsecond=0).isoformat()


def _build_minimal_pdf(name: str, headline: str, skills: list[str], email: str) -> bytes:
    """Create a small, valid single-page PDF document for seeded candidate resumes."""
    safe_lines = [
        "LMT JOBS - VERIFIED CANDIDATE RESUME",
        f"Candidate: {name}",
        f"Email: {email}",
        f"Headline: {headline}",
        f"Skills: {', '.join(skills)}",
        "Declaration: Generated sample resume for LMT JOBS portal demonstration.",
    ]
    text_ops = ["BT", "/F1 12 Tf", "50 750 Td", "18 TL"]
    for idx, line in enumerate(safe_lines):
        escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if idx == 0:
            text_ops.append(f"({escaped}) Tj")
        else:
            text_ops.append(f"T* ({escaped}) Tj")
    text_ops.append("ET")
    stream_bytes = "\n".join(text_ops).encode("latin-1", errors="replace")

    objects = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
        + stream_bytes
        + b"\nendstream\nendobj\n",
        b"5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)

    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    pdf.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    pdf.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(pdf)


def seed_database(db_path: Optional[Path] = None, uploads_dir: Optional[Path] = None) -> None:
    """Populate initial demo users, companies, jobs, applications, and reports if empty."""
    conn = get_connection(db_path)
    target_uploads = Path(uploads_dir) if uploads_dir else UPLOADS_DIR
    target_uploads.mkdir(parents=True, exist_ok=True)

    try:
        existing_count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if existing_count > 0:
            return

        now = _iso_days_ago(0)

        # 1. Admin Account
        cur = conn.execute(
            "INSERT INTO users (email, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)",
            ("admin@lmtjobs.com", hash_password("Admin@123"), "LMT Trust & Safety Admin", "admin", _iso_days_ago(30)),
        )
        admin_id = cur.lastrowid

        # 2. Employers
        employers_data = [
            {
                "email": "hr@nexacloud.in",
                "full_name": "Kavita Deshmukh",
                "company_name": "NexaCloud Systems",
                "logo_color": "#0F3D6E",
                "logo_initials": "NC",
                "bio": "NexaCloud Systems builds distributed cloud observability and Kubernetes automation tools for enterprise engineering teams across India and APAC.",
                "industry": "Cloud & SaaS",
                "company_size": "201-500",
                "website": "https://nexacloud.example.com",
                "headquarters": "Bengaluru, Karnataka",
                "verification_status": "verified",
                "verification_note": "GSTIN and corporate domain verified by LMT Trust Team.",
            },
            {
                "email": "talent@finpulse.in",
                "full_name": "Siddharth Malhotra",
                "company_name": "FinPulse Capital",
                "logo_color": "#0D9488",
                "logo_initials": "FP",
                "bio": "FinPulse Capital is a SEBI-compliant wealth-tech platform helping modern professionals manage treasury, equity analytics, and automated compliance.",
                "industry": "FinTech & Banking",
                "company_size": "51-200",
                "website": "https://finpulse.example.com",
                "headquarters": "Mumbai, Maharashtra",
                "verification_status": "verified",
                "verification_note": "Corporate incorporation verified.",
            },
            {
                "email": "people@vervebrand.co",
                "full_name": "Ananya Iyer",
                "company_name": "VerveBrand Studio",
                "logo_color": "#1E3A8A",
                "logo_initials": "VB",
                "bio": "VerveBrand Studio partners with high-growth D2C and B2B brands on performance marketing, product storytelling, and conversion optimization.",
                "industry": "Digital Marketing & Media",
                "company_size": "11-50",
                "website": "https://vervebrand.example.com",
                "headquarters": "Gurugram, Haryana",
                "verification_status": "verified",
                "verification_note": "Verified employer badge active.",
            },
            {
                "email": "founder@orbitlabs.io",
                "full_name": "Vikramaditya Rao",
                "company_name": "OrbitLabs AI",
                "logo_color": "#0B1F3A",
                "logo_initials": "OL",
                "bio": "OrbitLabs AI develops multilingual voice and document intelligence APIs tailored for Indian logistics and healthcare providers.",
                "industry": "Artificial Intelligence",
                "company_size": "11-50",
                "website": "https://orbitlabs.example.com",
                "headquarters": "Hyderabad, Telangana",
                "verification_status": "pending",
                "verification_note": "Awaiting admin review of incorporation documents.",
            },
        ]

        employer_ids: list[int] = []
        for idx, emp in enumerate(employers_data):
            u_cur = conn.execute(
                "INSERT INTO users (email, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (emp["email"], hash_password("Employer@123"), emp["full_name"], "employer", _iso_days_ago(25 - idx * 3)),
            )
            emp_id = u_cur.lastrowid
            employer_ids.append(emp_id)
            conn.execute(
                """
                INSERT INTO employer_profiles (
                    user_id, company_name, logo_color, logo_initials, bio, industry,
                    company_size, website, headquarters, verification_status, verification_note, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    emp_id,
                    emp["company_name"],
                    emp["logo_color"],
                    emp["logo_initials"],
                    emp["bio"],
                    emp["industry"],
                    emp["company_size"],
                    emp["website"],
                    emp["headquarters"],
                    emp["verification_status"],
                    emp["verification_note"],
                    now,
                ),
            )

        # 3. Job Seekers + Seeded PDF Resumes
        seekers_data = [
            {
                "email": "aarav.sharma@example.com",
                "full_name": "Aarav Sharma",
                "headline": "Full-Stack Software Engineer | React, TypeScript & Python",
                "phone": "+91 98201 44510",
                "location": "Bengaluru, Karnataka",
                "skills": ["React", "TypeScript", "Node.js", "Python", "PostgreSQL", "Docker", "AWS"],
                "education": [
                    {"degree": "B.Tech in Computer Science", "institution": "NIT Surathkal", "year": "2023"}
                ],
                "experience": [
                    {
                        "title": "Software Engineer",
                        "company": "StackBridge Tech",
                        "duration": "2023 – Present (3 yrs)",
                        "summary": "Built customer-facing analytics dashboards and reduced API p95 latency by 38%.",
                    }
                ],
                "notice_period": "30 Days",
                "expected_ctc_lpa": 18.0,
                "resume_filename": "Aarav_Sharma_Resume.pdf",
                "resume_stored_name": "seed_aarav_sharma.pdf",
            },
            {
                "email": "priya.nair@example.com",
                "full_name": "Priya Nair",
                "headline": "Performance Marketing & Growth Specialist",
                "phone": "+91 98450 77219",
                "location": "Gurugram, Haryana",
                "skills": ["SEO", "Google Ads", "Meta Ads", "Google Analytics", "HubSpot", "Content Strategy"],
                "education": [
                    {"degree": "MBA in Marketing", "institution": "Symbiosis Pune", "year": "2022"}
                ],
                "experience": [
                    {
                        "title": "Senior Growth Associate",
                        "company": "CartPulse Commerce",
                        "duration": "2022 – Present (4 yrs)",
                        "summary": "Scaled paid acquisition channels at 3.4x ROAS with ₹1.2 Cr quarterly budget.",
                    }
                ],
                "notice_period": "15 Days",
                "expected_ctc_lpa": 14.5,
                "resume_filename": "Priya_Nair_Marketing_CV.pdf",
                "resume_stored_name": "seed_priya_nair.pdf",
            },
            {
                "email": "rohan.verma@example.com",
                "full_name": "Rohan Verma",
                "headline": "CS Graduate | Backend & Data Enthusiast",
                "phone": "+91 99104 33182",
                "location": "Pune, Maharashtra",
                "skills": ["Python", "SQL", "React", "Git", "REST APIs", "Tailwind CSS"],
                "education": [
                    {"degree": "B.E. in Information Technology", "institution": "COEP Pune", "year": "2026"}
                ],
                "experience": [
                    {
                        "title": "Software Engineering Intern",
                        "company": "CloudMint Labs",
                        "duration": "Jan 2026 – Jun 2026",
                        "summary": "Automated ETL validation scripts in Python and built internal admin views.",
                    }
                ],
                "notice_period": "Immediate",
                "expected_ctc_lpa": 7.5,
                "resume_filename": "Rohan_Verma_Fresher_CV.pdf",
                "resume_stored_name": "seed_rohan_verma.pdf",
            },
        ]

        seeker_ids: list[int] = []
        for idx, sk in enumerate(seekers_data):
            u_cur = conn.execute(
                "INSERT INTO users (email, password_hash, full_name, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (sk["email"], hash_password("Seeker@123"), sk["full_name"], "job_seeker", _iso_days_ago(20 - idx * 2)),
            )
            sk_id = u_cur.lastrowid
            seeker_ids.append(sk_id)

            pdf_bytes = _build_minimal_pdf(sk["full_name"], sk["headline"], sk["skills"], sk["email"])
            (target_uploads / sk["resume_stored_name"]).write_bytes(pdf_bytes)

            conn.execute(
                """
                INSERT INTO seeker_profiles (
                    user_id, headline, phone, location, skills_json, education_json,
                    experience_json, notice_period, expected_ctc_lpa,
                    resume_filename, resume_stored_name, resume_mime, resume_size, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    sk_id,
                    sk["headline"],
                    sk["phone"],
                    sk["location"],
                    json.dumps(sk["skills"]),
                    json.dumps(sk["education"]),
                    json.dumps(sk["experience"]),
                    sk["notice_period"],
                    sk["expected_ctc_lpa"],
                    sk["resume_filename"],
                    sk["resume_stored_name"],
                    "application/pdf",
                    len(pdf_bytes),
                    now,
                ),
            )

        # 4. Jobs
        jobs_data = [
            {
                "employer_id": employer_ids[0],  # NexaCloud
                "title": "Senior Full-Stack Engineer (React & Python)",
                "department": "Platform Engineering",
                "category": "IT & Software",
                "employment_type": "Hybrid",
                "location": "Bengaluru, Karnataka",
                "is_remote": 0,
                "salary_min_lpa": 18.0,
                "salary_max_lpa": 28.0,
                "experience_min": 3.0,
                "experience_max": 6.0,
                "experience_label": "3–6 yrs",
                "skills": ["React", "TypeScript", "Python", "PostgreSQL", "Docker", "AWS"],
                "description_html": (
                    "<h3>About the Role</h3>"
                    "<p>Lead core product modules on NexaCloud's telemetry console used by 400+ engineering teams.</p>"
                    "<h3>What You Will Do</h3>"
                    "<ul><li>Design resilient REST APIs and high-throughput dashboards in <strong>React &amp; TypeScript</strong>.</li>"
                    "<li>Collaborate with SRE and Product teams to ship zero-downtime releases.</li>"
                    "<li>Mentor junior engineers through code reviews and architecture RFCs.</li></ul>"
                    "<h3>Perks &amp; Culture</h3>"
                    "<p>Flexible hybrid schedule, annual learning budget, and comprehensive family health cover.</p>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(0, 4),
            },
            {
                "employer_id": employer_ids[1],  # FinPulse
                "title": "Financial Analyst – Treasury & Risk",
                "department": "Corporate Finance",
                "category": "Finance",
                "employment_type": "Full-time",
                "location": "Mumbai, Maharashtra",
                "is_remote": 0,
                "salary_min_lpa": 10.0,
                "salary_max_lpa": 15.5,
                "experience_min": 2.0,
                "experience_max": 4.0,
                "experience_label": "2–4 yrs",
                "skills": ["Financial Modeling", "SQL", "Excel", "Valuation", "Risk Analysis"],
                "description_html": (
                    "<h3>Role Overview</h3>"
                    "<p>Drive liquidity forecasting, portfolio risk modeling, and regulatory reporting at FinPulse Capital.</p>"
                    "<h3>Key Responsibilities</h3>"
                    "<ul><li>Build automated cash-flow and stress-test models using Excel and SQL.</li>"
                    "<li>Prepare monthly board decks and variance analyses for leadership.</li></ul>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(1),
            },
            {
                "employer_id": employer_ids[2],  # VerveBrand
                "title": "Performance Marketing Manager",
                "department": "Growth & Acquisition",
                "category": "Marketing",
                "employment_type": "Remote",
                "location": "Remote (India)",
                "is_remote": 1,
                "salary_min_lpa": 11.0,
                "salary_max_lpa": 17.0,
                "experience_min": 3.0,
                "experience_max": 5.0,
                "experience_label": "3–5 yrs",
                "skills": ["Google Ads", "Meta Ads", "SEO", "Google Analytics", "HubSpot"],
                "description_html": (
                    "<h3>Role Summary</h3>"
                    "<p>Own full-funnel paid growth campaigns for high-velocity SaaS and consumer brands.</p>"
                    "<ul><li>Optimize CAC/LTV across search, social, and programmatic channels.</li>"
                    "<li>Run weekly A/B landing page experiments with our design pod.</li></ul>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(2),
            },
            {
                "employer_id": employer_ids[0],  # NexaCloud
                "title": "Graduate Software Engineer (Fresher)",
                "department": "Core Engineering",
                "category": "Fresher Jobs",
                "employment_type": "Full-time",
                "location": "Bengaluru, Karnataka",
                "is_remote": 0,
                "salary_min_lpa": 6.5,
                "salary_max_lpa": 9.0,
                "experience_min": 0.0,
                "experience_max": 1.0,
                "experience_label": "Fresher (0–1 yr)",
                "skills": ["Python", "React", "SQL", "Git", "REST APIs"],
                "description_html": (
                    "<h3>Kickstart Your Engineering Career</h3>"
                    "<p>Join our 12-week structured mentorship bootcamp and rotate across frontend and backend squads.</p>"
                    "<ul><li>Strong fundamentals in data structures, Python or JavaScript, and relational databases.</li>"
                    "<li>Zero bond, zero placement fee — direct company onboarding.</li></ul>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(3),
            },
            {
                "employer_id": employer_ids[1],  # FinPulse
                "title": "Backend Engineer (Python / FinTech APIs)",
                "department": "Payments Infrastructure",
                "category": "IT & Software",
                "employment_type": "Remote",
                "location": "Remote (India)",
                "is_remote": 1,
                "salary_min_lpa": 15.0,
                "salary_max_lpa": 24.0,
                "experience_min": 2.0,
                "experience_max": 5.0,
                "experience_label": "2–5 yrs",
                "skills": ["Python", "PostgreSQL", "Docker", "REST APIs", "Redis", "AWS"],
                "description_html": (
                    "<h3>Build High-Integrity Financial APIs</h3>"
                    "<p>Architect idempotent ledger services and real-time UPI reconciliation pipelines.</p>"
                    "<ul><li>Write clean, thoroughly tested Python microservices with strict audit logging.</li></ul>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(4),
            },
            {
                "employer_id": employer_ids[2],  # VerveBrand
                "title": "Digital Marketing & Content Intern",
                "department": "Brand & Content",
                "category": "Fresher Jobs",
                "employment_type": "Internship",
                "location": "Gurugram, Haryana",
                "is_remote": 0,
                "salary_min_lpa": 3.0,
                "salary_max_lpa": 4.2,
                "experience_min": 0.0,
                "experience_max": 1.0,
                "experience_label": "Fresher (0–1 yr)",
                "skills": ["SEO", "Content Strategy", "Google Analytics", "Copywriting"],
                "description_html": (
                    "<h3>6-Month Paid Internship (PPO Available)</h3>"
                    "<p>Learn SEO audits, campaign analytics, and B2B storytelling alongside senior strategists.</p>"
                ),
                "is_featured": 0,
                "created_at": _iso_days_ago(6),
            },
            {
                "employer_id": employer_ids[0],  # NexaCloud
                "title": "Product Designer (Design Systems)",
                "department": "Product Design",
                "category": "Design",
                "employment_type": "Remote",
                "location": "Remote (India)",
                "is_remote": 1,
                "salary_min_lpa": 14.0,
                "salary_max_lpa": 21.0,
                "experience_min": 3.0,
                "experience_max": 6.0,
                "experience_label": "3–6 yrs",
                "skills": ["Figma", "Design Systems", "UX Research", "Prototyping", "Accessibility"],
                "description_html": (
                    "<h3>Shape Developer Workflows</h3>"
                    "<p>Own NexaCloud's multi-product component library and accessibility standards.</p>"
                ),
                "is_featured": 1,
                "created_at": _iso_days_ago(8),
            },
            {
                "employer_id": employer_ids[3],  # OrbitLabs AI (pending verification)
                "title": "Applied ML Engineer (NLP)",
                "department": "AI Research",
                "category": "IT & Software",
                "employment_type": "Hybrid",
                "location": "Hyderabad, Telangana",
                "is_remote": 0,
                "salary_min_lpa": 16.0,
                "salary_max_lpa": 26.0,
                "experience_min": 2.0,
                "experience_max": 5.0,
                "experience_label": "2–5 yrs",
                "skills": ["Python", "PyTorch", "NLP", "FastAPI", "Docker"],
                "description_html": (
                    "<h3>Multilingual Document Intelligence</h3>"
                    "<p>Fine-tune and deploy low-latency OCR and extraction pipelines for enterprise logistics.</p>"
                ),
                "is_featured": 0,
                "created_at": _iso_days_ago(10),
            },
        ]

        job_ids: list[int] = []
        for job in jobs_data:
            j_cur = conn.execute(
                """
                INSERT INTO jobs (
                    employer_id, title, department, category, employment_type, location, is_remote,
                    salary_min_lpa, salary_max_lpa, experience_min, experience_max, experience_label,
                    skills_json, description_html, status, is_featured, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
                """,
                (
                    job["employer_id"],
                    job["title"],
                    job["department"],
                    job["category"],
                    job["employment_type"],
                    job["location"],
                    job["is_remote"],
                    job["salary_min_lpa"],
                    job["salary_max_lpa"],
                    job["experience_min"],
                    job["experience_max"],
                    job["experience_label"],
                    json.dumps(job["skills"]),
                    job["description_html"],
                    job["is_featured"],
                    job["created_at"],
                ),
            )
            job_ids.append(j_cur.lastrowid)

        # 5. Saved Jobs
        conn.execute(
            "INSERT INTO saved_jobs (seeker_id, job_id, created_at) VALUES (?, ?, ?)",
            (seeker_ids[0], job_ids[4], _iso_days_ago(1)),
        )
        conn.execute(
            "INSERT INTO saved_jobs (seeker_id, job_id, created_at) VALUES (?, ?, ?)",
            (seeker_ids[0], job_ids[6], _iso_days_ago(0)),
        )

        # 6. Applications
        apps = [
            (
                job_ids[0],
                seeker_ids[0],
                "Interview Scheduled",
                "Excited to bring 3 years of React/TypeScript and Python performance engineering experience.",
                "Strong React + Python match. Technical round scheduled for Friday 3 PM.",
                _iso_days_ago(2),
            ),
            (
                job_ids[4],
                seeker_ids[0],
                "Under Review",
                "Interested in FinPulse's backend ledger architecture.",
                "Good Python/AWS overlap; reviewing system design portfolio.",
                _iso_days_ago(1),
            ),
            (
                job_ids[2],
                seeker_ids[1],
                "Offer",
                "Managed ₹1.2 Cr quarterly paid acquisition budgets at 3.4x ROAS.",
                "Top candidate — verbal offer extended at 16 LPA.",
                _iso_days_ago(3),
            ),
            (
                job_ids[3],
                seeker_ids[2],
                "Applied",
                "Final-year IT graduate with internship experience in Python and React.",
                "",
                _iso_days_ago(0, 6),
            ),
            (
                job_ids[0],
                seeker_ids[2],
                "Applied",
                "Eager to learn from the Platform Engineering team.",
                "",
                _iso_days_ago(1),
            ),
        ]
        for j_id, s_id, status, cover_note, internal_notes, applied_at in apps:
            match_pct = compute_skill_match(
                next(s["skills"] for s, sid in zip(seekers_data, seeker_ids) if sid == s_id),
                next(j["skills"] for j, jid in zip(jobs_data, job_ids) if jid == j_id),
            )
            conn.execute(
                """
                INSERT INTO applications (
                    job_id, seeker_id, status, cover_note, internal_notes,
                    skill_match_pct, applied_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (j_id, s_id, status, cover_note, internal_notes, match_pct, applied_at, applied_at),
            )

        # 7. Sample Job Report for Admin Moderation
        conn.execute(
            """
            INSERT INTO job_reports (job_id, reporter_id, reason, details, status, created_at)
            VALUES (?, ?, ?, ?, 'open', ?)
            """,
            (
                job_ids[7],
                seeker_ids[0],
                "Unverified employer status",
                "Company verification badge is still pending; please confirm incorporation details.",
                _iso_days_ago(1),
            ),
        )

        conn.commit()
    finally:
        conn.close()
