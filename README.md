# LMT JOBS

A complete, responsive, full-stack job portal web application featuring Role-Based Access Control (Job Seeker, Employer, Admin), real SQLite persistence, PDF/DOCX resume upload & download, ATS applicant management, and admin moderation.

## Design & Architecture

- **Palette**: Deep Navy (`#0B1F3A`), Crisp White (`#FFFFFF`), Vibrant Teal (`#0D9488` / `#14B8A6`)
- **Backend**: Modular Python HTTP server (`ThreadingHTTPServer`), SQLite (`data/lmt_jobs.db`), PBKDF2-HMAC-SHA256 password hashing, HMAC-signed HTTP-only session cookies, and HTML rich-text sanitization.
- **Frontend**: Mobile-first responsive ES-module SPA (`public/index.html`, `public/css/`, `public/js/`).

## Quick Start

```powershell
python run.py
```

Then open: `http://127.0.0.1:8080`

*(If `python` resolves to a shim on Windows, use your direct Python executable, e.g. `"C:\Users\Satyam kumar\AppData\Local\Python\pythoncore-3.15-64\python.exe" run.py`.)*

## Demo Credentials (Pre-seeded)

| Role | Email | Password |
| :--- | :--- | :--- |
| **Job Seeker** | `aarav.sharma@example.com` | `Seeker@123` |
| **Job Seeker (Fresher)** | `rohan.verma@example.com` | `Seeker@123` |
| **Verified Employer (NexaCloud)** | `hr@nexacloud.in` | `Employer@123` |
| **Pending Employer (OrbitLabs)** | `founder@orbitlabs.io` | `Employer@123` |
| **Admin** | `admin@lmtjobs.com` | `Admin@123` |

## Running Automated Tests

```powershell
python -m unittest discover -s tests -v
```
