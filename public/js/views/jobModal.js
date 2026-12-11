/**
 * Job Detail, Application, and Report Job Modal for LMT JOBS.
 */

import { api } from "../api.js";
import {
  escapeHtml,
  formatRelativeDate,
  formatSalaryLpa,
  safeRichHtml,
} from "../utils/formatters.js";
import { icon } from "../utils/icons.js";

export async function renderJobModal(root, modalState, user, actions) {
  const { jobId, focusApply } = modalState;
  root.innerHTML = `
    <div class="modal-backdrop" id="job-modal-backdrop">
      <div class="modal-panel" role="dialog" aria-modal="true">
        <p style="text-align:center;color:var(--text-muted);padding:2rem 0;">Loading job details...</p>
      </div>
    </div>
  `;

  try {
    const { job } = await api.getJob(jobId);
    const isSeeker = user?.role === "job_seeker";
    const isVerified = job.company_verification === "verified";

    const draw = (showReport = false) => {
      root.innerHTML = `
        <div class="modal-backdrop" id="job-modal-backdrop">
          <div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="job-detail-title">
            <div class="modal-header">
              <div class="job-card-company-wrap">
                <div class="company-logo" style="background:${escapeHtml(job.logo_color || "#0B1F3A")};width:54px;height:54px;font-size:1.1rem;">
                  ${escapeHtml(job.logo_initials || "CO")}
                </div>
                <div>
                  <h2 class="modal-title" id="job-detail-title">${escapeHtml(job.title)}</h2>
                  <div class="job-card-company" style="margin-top:0.25rem;">
                    <strong>${escapeHtml(job.company_name)}</strong>
                    ${
                      isVerified
                        ? `<span class="verified-chip">${icon("shieldCheck")} Verified Employer</span>`
                        : `<span class="badge badge-warning">Verification Pending</span>`
                    }
                  </div>
                </div>
              </div>
              <button type="button" class="icon-btn" id="close-job-modal" aria-label="Close job details">
                ${icon("x")}
              </button>
            </div>

            <div style="display:flex;flex-wrap:wrap;gap:0.45rem;margin-bottom:1rem;">
              <span class="badge badge-navy">${escapeHtml(job.employment_type)}</span>
              <span class="badge badge-neutral">${escapeHtml(job.department)}</span>
              <span class="badge badge-neutral">${escapeHtml(job.category)}</span>
              ${
                isSeeker && typeof job.skill_match_pct === "number"
                  ? `<span class="badge badge-teal">${job.skill_match_pct}% Match with Your Profile</span>`
                  : ""
              }
            </div>

            <div class="card card-pad" style="background:var(--bg-page);margin-bottom:1.1rem;">
              <div class="job-meta-grid" style="gap:0.85rem 1.4rem;">
                <span class="job-meta-item">${icon("mapPin")} <strong>${escapeHtml(job.location)}</strong></span>
                <span class="job-meta-item job-meta-salary">${escapeHtml(formatSalaryLpa(job.salary_min_lpa, job.salary_max_lpa))}</span>
                <span class="job-meta-item">${icon("briefcase")} ${escapeHtml(job.experience_label)}</span>
                <span class="job-meta-item">${icon("clock")} Posted ${escapeHtml(formatRelativeDate(job.created_at))}</span>
              </div>
            </div>

            <div style="margin-bottom:1.1rem;">
              <div style="font-size:0.84rem;font-weight:700;color:var(--text-heading);margin-bottom:0.45rem;">Required Skills</div>
              <div class="job-skills-row">
                ${(job.skills || []).map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}
              </div>
            </div>

            <div class="rich-content" style="margin-bottom:1.25rem;">
              ${safeRichHtml(job.description_html)}
            </div>

            ${
              job.company_bio
                ? `
                <div class="card card-pad" style="background:var(--bg-page);margin-bottom:1.25rem;">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.35rem;">
                    <strong style="font-size:0.9rem;color:var(--text-heading);">About ${escapeHtml(job.company_name)}</strong>
                    <span style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(job.company_industry)} · ${escapeHtml(job.company_size)} employees</span>
                  </div>
                  <p style="margin:0;font-size:0.86rem;color:var(--text-secondary);">${escapeHtml(job.company_bio)}</p>
                </div>
              `
                : ""
            }

            <!-- Apply Section -->
            <div style="padding-top:1rem;border-top:1px solid var(--border-light);">
              ${
                job.has_applied
                  ? `
                  <div class="badge badge-success" style="padding:0.6rem 0.9rem;border-radius:var(--radius-sm);">
                    ${icon("checkCircle")} Application Submitted · Current Status: ${escapeHtml(job.application_status)}
                  </div>
                `
                  : !user
                  ? `
                  <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.75rem;">
                    <span style="font-size:0.88rem;color:var(--text-secondary);">Sign in as a Job Seeker to apply directly with zero placement fees.</span>
                    <button type="button" class="btn btn-primary" id="modal-signin-apply">Sign In to Apply</button>
                  </div>
                `
                  : isSeeker
                  ? `
                  <form id="apply-job-form" class="form-grid">
                    <div class="field">
                      <label class="field-label" for="apply-cover-note">Quick Note to Recruiter (optional)</label>
                      <textarea class="textarea" id="apply-cover-note" rows="2" placeholder="Highlight relevant experience, notice period, or portfolio link..."></textarea>
                    </div>
                    <div style="display:flex;flex-wrap:wrap;gap:0.6rem;justify-content:space-between;align-items:center;">
                      <button type="button" class="btn btn-secondary" id="modal-save-btn">
                        ${job.is_saved ? "Saved ✓" : "Save Job"}
                      </button>
                      <button type="submit" class="btn btn-primary" id="modal-submit-apply">
                        Submit Application
                      </button>
                    </div>
                  </form>
                `
                  : `<span style="font-size:0.86rem;color:var(--text-muted);">Signed in as ${escapeHtml(user.role)}. Switch to a Job Seeker account to apply.</span>`
              }
            </div>

            <!-- Report Job -->
            <div style="margin-top:1rem;padding-top:0.85rem;border-top:1px solid var(--border-light);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
              <span style="font-size:0.78rem;color:var(--text-muted);">100% Verified Employers — Zero Placement Fees</span>
              ${
                user
                  ? `<button type="button" class="btn btn-ghost btn-sm" id="toggle-report-btn">${icon("flag")} Report Job</button>`
                  : ""
              }
            </div>

            ${
              showReport
                ? `
                <form id="report-job-form" class="card card-pad" style="margin-top:0.85rem;background:var(--bg-page);">
                  <div class="form-grid">
                    <div class="field">
                      <label class="field-label" for="report-reason">Reason</label>
                      <select class="select" id="report-reason" required>
                        <option value="Fee requested from candidate">Fee requested from candidate</option>
                        <option value="Misleading salary or role details">Misleading salary or role details</option>
                        <option value="Suspicious or spam posting">Suspicious or spam posting</option>
                        <option value="Unverified employer status">Unverified employer status</option>
                      </select>
                    </div>
                    <div class="field">
                      <label class="field-label" for="report-details">Additional details</label>
                      <textarea class="textarea" id="report-details" rows="2" placeholder="Describe what looks wrong..."></textarea>
                    </div>
                    <div style="display:flex;justify-content:flex-end;gap:0.5rem;">
                      <button type="button" class="btn btn-secondary btn-sm" id="cancel-report-btn">Cancel</button>
                      <button type="submit" class="btn btn-danger btn-sm">Submit Report</button>
                    </div>
                  </div>
                </form>
              `
                : ""
            }
          </div>
        </div>
      `;

      root.querySelector("#close-job-modal")?.addEventListener("click", actions.closeModal);
      root.querySelector("#job-modal-backdrop")?.addEventListener("click", (e) => {
        if (e.target.id === "job-modal-backdrop") actions.closeModal();
      });

      root.querySelector("#modal-signin-apply")?.addEventListener("click", () => {
        actions.openAuth("login");
      });

      root.querySelector("#modal-save-btn")?.addEventListener("click", async () => {
        await actions.toggleSaveJob(job.id);
        job.is_saved = !job.is_saved;
        draw(showReport);
      });

      root.querySelector("#apply-job-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = root.querySelector("#modal-submit-apply");
        btn.disabled = true;
        btn.textContent = "Submitting...";
        try {
          const note = root.querySelector("#apply-cover-note")?.value || "";
          await api.applyToJob(job.id, note);
          actions.showToast("Application submitted! Track status in your dashboard.");
          actions.closeModal();
          await actions.refreshCurrentView();
        } catch (err) {
          actions.showToast(err.message, true);
          btn.disabled = false;
          btn.textContent = "Submit Application";
        }
      });

      root.querySelector("#toggle-report-btn")?.addEventListener("click", () => draw(!showReport));
      root.querySelector("#cancel-report-btn")?.addEventListener("click", () => draw(false));
      root.querySelector("#report-job-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await api.reportJob(job.id, {
            reason: root.querySelector("#report-reason").value,
            details: root.querySelector("#report-details").value,
          });
          actions.showToast("Report submitted to LMT Trust & Safety.");
          draw(false);
        } catch (err) {
          actions.showToast(err.message, true);
        }
      });

      if (focusApply && isSeeker && !job.has_applied) {
        root.querySelector("#apply-cover-note")?.focus();
      }
    };

    draw(false);
  } catch (err) {
    actions.showToast(err.message || "Could not load job details.", true);
    actions.closeModal();
  }
}
