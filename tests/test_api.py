"""End-to-end API, RBAC, validation, and file upload tests for LMT JOBS."""

import http.client
import json
from pathlib import Path
import tempfile
import threading
import unittest
import uuid

from backend.server import AppContext, create_server


class LMTJobsApiTests(unittest.TestCase):
    """Test suite verifying public search, RBAC, seeker, employer ATS, and admin flows."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.tmp_dir = tempfile.TemporaryDirectory()
        base = Path(cls.tmp_dir.name)
        cls.ctx = AppContext(
            db_path=base / "test_lmt.db",
            uploads_dir=base / "uploads",
            secret_key="test-secret-key-lmt-jobs",
        )
        cls.server = create_server(host="127.0.0.1", port=0, ctx=cls.ctx, seed=True)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.tmp_dir.cleanup()

    def _request(
        self,
        method: str,
        path: str,
        body: dict | bytes | None = None,
        token: str | None = None,
        headers: dict | None = None,
    ) -> tuple[int, dict | bytes, http.client.HTTPResponse]:
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        req_headers = dict(headers or {})
        if token:
            req_headers["Authorization"] = f"Bearer {token}"

        payload: bytes | None = None
        if isinstance(body, dict):
            payload = json.dumps(body).encode("utf-8")
            req_headers.setdefault("Content-Type", "application/json")
        elif isinstance(body, (bytes, bytearray)):
            payload = bytes(body)

        conn.request(method, path, body=payload, headers=req_headers)
        resp = conn.getresponse()
        raw = resp.read()
        ctype = resp.getheader("Content-Type", "")
        conn.close()
        if "application/json" in ctype:
            return resp.status, json.loads(raw.decode("utf-8")), resp
        return resp.status, raw, resp

    def _login(self, email: str, password: str) -> str:
        status, data, _ = self._request("POST", "/api/auth/login", {"email": email, "password": password})
        self.assertEqual(status, 200, f"Login failed for {email}: {data}")
        return data["token"]

    def test_01_public_jobs_and_filters(self) -> None:
        status, data, _ = self._request("GET", "/api/jobs?featured=1")
        self.assertEqual(status, 200)
        self.assertGreaterEqual(data["total"], 4)

        status, remote_data, _ = self._request("GET", "/api/jobs?remote=1")
        self.assertEqual(status, 200)
        self.assertTrue(all(j["is_remote"] or j["employment_type"] == "Remote" for j in remote_data["jobs"]))

        status, fresher_data, _ = self._request("GET", "/api/jobs?category=Fresher%20Jobs")
        self.assertEqual(status, 200)
        self.assertTrue(all(j["category"] == "Fresher Jobs" for j in fresher_data["jobs"]))

    def test_02_registration_validation_and_rbac(self) -> None:
        # Invalid email & short password rejected
        status, err, _ = self._request(
            "POST",
            "/api/auth/register",
            {"full_name": "A", "email": "bad-email", "password": "123", "role": "admin"},
        )
        self.assertEqual(status, 400)
        self.assertIn("field_errors", err)

        # Register a new Job Seeker
        email = f"seeker_{uuid.uuid4().hex[:6]}@example.com"
        status, reg, _ = self._request(
            "POST",
            "/api/auth/register",
            {"full_name": "Diya Menon", "email": email, "password": "Password@123", "role": "job_seeker"},
        )
        self.assertEqual(status, 201)
        seeker_token = reg["token"]

        # Seeker cannot access Employer or Admin endpoints
        status, _, _ = self._request("POST", "/api/employer/jobs", {}, token=seeker_token)
        self.assertEqual(status, 403)
        status, _, _ = self._request("GET", "/api/admin/analytics", token=seeker_token)
        self.assertEqual(status, 403)

        # Unauthenticated protected endpoint returns 401
        status, _, _ = self._request("GET", "/api/seeker/profile")
        self.assertEqual(status, 401)

    def test_03_seeker_profile_resume_upload_save_and_apply(self) -> None:
        seeker_token = self._login("aarav.sharma@example.com", "Seeker@123")

        # Update profile
        status, prof_res, _ = self._request(
            "PUT",
            "/api/seeker/profile",
            {
                "full_name": "Aarav Sharma",
                "headline": "Lead Full-Stack Engineer",
                "phone": "+91 98201 44510",
                "location": "Bengaluru",
                "skills": ["React", "TypeScript", "Python", "AWS", "PostgreSQL"],
                "education": [{"degree": "B.Tech CS", "institution": "NIT Surathkal", "year": "2023"}],
                "experience": [{"title": "SDE-2", "company": "StackBridge", "duration": "3 yrs", "summary": "API scale"}],
                "notice_period": "15 Days",
                "expected_ctc_lpa": 22.0,
            },
            token=seeker_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(prof_res["profile"]["expected_ctc_lpa"], 22.0)

        # Reject invalid resume extension/bytes
        boundary = "----LMTTestBoundary123"
        bad_body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="resume"; filename="malware.exe"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n"
            "MZbadcontent\r\n"
            f"--{boundary}--\r\n"
        ).encode("utf-8")
        status, _, _ = self._request(
            "POST",
            "/api/seeker/resume",
            body=bad_body,
            token=seeker_token,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        self.assertEqual(status, 400)

        # Accept valid DOCX signature (PK\x03\x04)
        docx_bytes = b"PK\x03\x04dummy-docx-content-for-lmt-jobs"
        good_body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="resume"; filename="Aarav_Updated.docx"\r\n'
            "Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n"
        ).encode("utf-8") + docx_bytes + f"\r\n--{boundary}--\r\n".encode("utf-8")
        status, up_res, _ = self._request(
            "POST",
            "/api/seeker/resume",
            body=good_body,
            token=seeker_token,
            headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
        )
        self.assertEqual(status, 200)
        self.assertEqual(up_res["profile"]["resume_filename"], "Aarav_Updated.docx")

        # Save and apply to a job Aarav hasn't applied to yet
        _, jobs_res, _ = self._request("GET", "/api/jobs", token=seeker_token)
        unapplied = next(j for j in jobs_res["jobs"] if not j["has_applied"])

        status, save_res, _ = self._request("POST", f"/api/seeker/saved/{unapplied['id']}", {}, token=seeker_token)
        self.assertEqual(status, 200)
        self.assertTrue(save_res["saved"])

        status, apply_res, _ = self._request(
            "POST",
            f"/api/jobs/{unapplied['id']}/apply",
            {"cover_note": "Strong alignment with role skills."},
            token=seeker_token,
        )
        self.assertEqual(status, 201)
        self.assertEqual(apply_res["application"]["status"], "Applied")

    def test_04_employer_post_job_sanitization_and_ats(self) -> None:
        emp_token = self._login("hr@nexacloud.in", "Employer@123")

        # Post job with XSS attempt in description_html
        status, job_res, _ = self._request(
            "POST",
            "/api/employer/jobs",
            {
                "title": "Staff Site Reliability Engineer",
                "department": "Infrastructure",
                "category": "IT & Software",
                "employment_type": "Remote",
                "location": "Remote (India)",
                "salary_min_lpa": 24,
                "salary_max_lpa": 34,
                "experience_min": 5,
                "experience_max": 9,
                "skills": ["Kubernetes", "Docker", "AWS", "Terraform"],
                "description_html": "<p>Build resilient multi-region clusters.</p><script>alert(1)</script><ul><li>99.99% uptime</li></ul>",
            },
            token=emp_token,
        )
        self.assertEqual(status, 201)
        self.assertNotIn("<script>", job_res["job"]["description_html"])
        self.assertIn("<ul><li>99.99% uptime</li></ul>", job_res["job"]["description_html"])

        # ATS applicants list & status/notes update + resume download
        status, apps_res, _ = self._request("GET", "/api/employer/applicants", token=emp_token)
        self.assertEqual(status, 200)
        self.assertGreaterEqual(len(apps_res["applicants"]), 1)
        app_id = apps_res["applicants"][0]["id"]

        status, upd_res, _ = self._request(
            "PATCH",
            f"/api/employer/applications/{app_id}",
            {"status": "Interview Scheduled", "internal_notes": "Panel confirmed for Tuesday."},
            token=emp_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(upd_res["application"]["status"], "Interview Scheduled")

        status, resume_bytes, _ = self._request(
            "GET", f"/api/employer/applications/{app_id}/resume", token=emp_token
        )
        self.assertEqual(status, 200)
        self.assertGreater(len(resume_bytes), 10)

        # Another employer cannot access NexaCloud's applicant
        other_emp = self._login("talent@finpulse.in", "Employer@123")
        status, _, _ = self._request(
            "PATCH",
            f"/api/employer/applications/{app_id}",
            {"status": "Closed"},
            token=other_emp,
        )
        self.assertEqual(status, 404)

    def test_05_admin_analytics_verification_and_moderation(self) -> None:
        admin_token = self._login("admin@lmtjobs.com", "Admin@123")

        status, analytics_res, _ = self._request("GET", "/api/admin/analytics", token=admin_token)
        self.assertEqual(status, 200)
        self.assertGreater(analytics_res["analytics"]["total_users"], 0)
        self.assertGreater(analytics_res["analytics"]["active_jobs"], 0)

        # Verify OrbitLabs pending employer
        status, emp_list, _ = self._request("GET", "/api/admin/employers", token=admin_token)
        self.assertEqual(status, 200)
        pending_emp = next(e for e in emp_list["employers"] if e["company_name"] == "OrbitLabs AI")

        status, ver_res, _ = self._request(
            "PATCH",
            f"/api/admin/employers/{pending_emp['user_id']}/verify",
            {"verification_status": "verified", "verification_note": "Documents verified."},
            token=admin_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(ver_res["verification_status"], "verified")

        # Moderate open job report
        status, rep_list, _ = self._request("GET", "/api/admin/reports", token=admin_token)
        self.assertEqual(status, 200)
        open_rep = next(r for r in rep_list["reports"] if r["status"] == "open")

        status, resolve_res, _ = self._request(
            "PATCH",
            f"/api/admin/reports/{open_rep['id']}",
            {"action": "dismiss", "admin_note": "Employer now verified."},
            token=admin_token,
        )
        self.assertEqual(status, 200)
        self.assertEqual(resolve_res["status"], "dismissed")

    def test_06_static_assets_and_path_traversal_guard(self) -> None:
        status, html_bytes, resp = self._request("GET", "/")
        self.assertEqual(status, 200)
        self.assertIn(b"LMT JOBS", html_bytes)
        self.assertIn("text/html", resp.getheader("Content-Type", ""))

        status, js_bytes, resp = self._request("GET", "/js/app.js")
        self.assertEqual(status, 200)
        self.assertIn(b"fetchLandingJobs", js_bytes)
        self.assertIn("javascript", resp.getheader("Content-Type", ""))

        status, _, _ = self._request("GET", "/../../backend/config.py")
        self.assertIn(status, (403, 404))


if __name__ == "__main__":
    unittest.main()
