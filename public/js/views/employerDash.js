/**
 * Employer / Recruiter Dashboard: Company Profile, Post a Job (Rich-Text), and Applicant Management (ATS).
 */

import { api } from "../api.js";
import {
  escapeHtml,
  formatRelativeDate,
  formatSalaryLpa,
  getStatusBadgeClass,
  safeRichHtml,
} from "../utils/formatters.js";
import { icon } from "../utils/icons.js";
import { validateCompanyForm, validateJobForm } from "../utils/validators.js";

const JOB_CATEGORIES = ["IT & Software", "Marketing", "Finance", "Fresher Jobs", "Design", "Operations"];
const EMPLOYMENT_TYPES = ["Full-time", "Internship", "Remote", "Hybrid"];
const COMPANY_SIZES = ["1-10", "11-50", "51-200", "201-500", "500+"];
const APP_STATUSES = ["Applied", "Under Review", "Interview Scheduled", "Offer", "Closed"];

export function renderEmployerDashboard(container, state, actions) {
  const tab = state.dashboardTab || "jobs";
  const profile = state.employerProfile || state.user?.profile || {};
  const verStatus = profile.verification_status || "pending";

  container.innerHTML = `
    <div class="dash-header">
      <div class="container">
        <div class="dash-header-top">
          <div>
            <h1 class="dash-title">${escapeHtml(profile.company_name || "Employer Workspace")}</h1>
            <p class="dash-sub">
              Recruiter: ${escapeHtml(state.user.full_name)} ·
              ${
                verStatus === "verified"
                  ? `<span style="color:var(--teal-400);font-weight:700;">✓ Verified Employer</span>`
                  : verStatus === "rejected"
                  ? `<span style="color:#fca5a5;font-weight:700;">Verification Rejected</span>`
                  : `<span style="color:#fde68a;font-weight:700;">Pending Admin Verification</span>`
              }
            </p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <span class="badge badge-teal">${(state.employerJobs || []).length} Posted Jobs</span>
            <span class="badge badge-navy" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.2);">
              ${(state.employerApplicants || []).length} Applicants
            </span>
          </div>
        </div>

        <div class="dash-tabs" role="tablist">
          <button type="button" class="dash-tab ${tab === "jobs" ? "active" : ""}" data-tab="jobs">Post &amp; Manage Jobs</button>
          <button type="button" class="dash-tab ${tab === "ats" ? "active" : ""}" data-tab="ats">Applicant Management (ATS)</button>
          <button type="button" class="dash-tab ${tab === "company" ? "active" : ""}" data-tab="company">Company Profile</button>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="container" id="employer-tab-content"></div>
    </div>
  `;

  container.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => actions.navigate("employer", btn.dataset.tab));
  });

  const body = container.querySelector("#employer-tab-content");
  if (tab === "ats") {
    renderEmployerAts(body, state, actions);
  } else if (tab === "company") {
    renderCompanyProfile(body, profile, actions);
  } else {
    renderEmployerJobsAndForm(body, state, actions);
  }
}

function renderEmployerJobsAndForm(container, state, actions) {
  const jobs = state.employerJobs || [];
  let skills = ["Python", "React"];
  let editingJobId = null;

  const emptyForm = {
    title: "",
    department: "",
    category: "IT & Software",
    employment_type: "Full-time",
    location: "",
    salary_min_lpa: "",
    salary_max_lpa: "",
    experience_min: "0",
    experience_max: "3",
    description_html: "<p>Describe role responsibilities, team culture, and growth opportunities...</p>",
  };
  let formState = { ...emptyForm };

  const draw = (errors = {}) => {
    container.innerHTML = `
      <div class="stack-list" style="gap:1.75rem;">
        <form id="post-job-form" class="card card-pad stack-list" novalidate>
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;">
            <div>
              <h2 style="margin:0;font-size:1.2rem;color:var(--text-heading);">
                ${editingJobId ? "Edit Job Posting" : "Post a New Job"}
              </h2>
              <p style="margin:0.2rem 0 0;font-size:0.85rem;color:var(--text-muted);">
                Structured role metadata with LPA compensation and rich-text description.
              </p>
            </div>
            ${
              editingJobId
                ? `<button type="button" class="btn btn-secondary btn-sm" id="cancel-edit-job">Cancel Edit</button>`
                : ""
            }
          </div>

          <div class="form-grid form-grid-2">
            <div class="field">
              <label class="field-label" for="job-title">Role Title <span class="req">*</span></label>
              <input class="input ${errors.title ? "has-error" : ""}" id="job-title" value="${escapeHtml(formState.title)}" placeholder="e.g. Full-Stack Engineer" required />
              ${errors.title ? `<span class="field-error">${escapeHtml(errors.title)}</span>` : ""}
            </div>

            <div class="field">
              <label class="field-label" for="job-dept">Department <span class="req">*</span></label>
              <input class="input ${errors.department ? "has-error" : ""}" id="job-dept" value="${escapeHtml(formState.department)}" placeholder="e.g. Platform Engineering" required />
              ${errors.department ? `<span class="field-error">${escapeHtml(errors.department)}</span>` : ""}
            </div>

            <div class="field">
              <label class="field-label" for="job-category">Category <span class="req">*</span></label>
              <select class="select" id="job-category">
                ${JOB_CATEGORIES.map(
                  (c) => `<option value="${c}" ${formState.category === c ? "selected" : ""}>${c}</option>`
                ).join("")}
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="job-type">Employment Type <span class="req">*</span></label>
              <select class="select" id="job-type">
                ${EMPLOYMENT_TYPES.map(
                  (t) => `<option value="${t}" ${formState.employment_type === t ? "selected" : ""}>${t}</option>`
                ).join("")}
              </select>
            </div>

            <div class="field">
              <label class="field-label" for="job-location">Location <span class="req">*</span></label>
              <input class="input ${errors.location ? "has-error" : ""}" id="job-location" value="${escapeHtml(formState.location)}" placeholder="e.g. Bengaluru, Karnataka or Remote (India)" required />
              ${errors.location ? `<span class="field-error">${escapeHtml(errors.location)}</span>` : ""}
            </div>

            <div class="form-grid form-grid-2">
              <div class="field">
                <label class="field-label" for="job-sal-min">Min Salary (LPA) <span class="req">*</span></label>
                <input class="input ${errors.salary_min_lpa ? "has-error" : ""}" type="number" step="0.5" min="0.5" id="job-sal-min" value="${escapeHtml(formState.salary_min_lpa)}" placeholder="10" required />
                ${errors.salary_min_lpa ? `<span class="field-error">${escapeHtml(errors.salary_min_lpa)}</span>` : ""}
              </div>
              <div class="field">
                <label class="field-label" for="job-sal-max">Max Salary (LPA) <span class="req">*</span></label>
                <input class="input ${errors.salary_max_lpa ? "has-error" : ""}" type="number" step="0.5" min="0.5" id="job-sal-max" value="${escapeHtml(formState.salary_max_lpa)}" placeholder="16" required />
                ${errors.salary_max_lpa ? `<span class="field-error">${escapeHtml(errors.salary_max_lpa)}</span>` : ""}
              </div>
            </div>

            <div class="form-grid form-grid-2">
              <div class="field">
                <label class="field-label" for="job-exp-min">Min Experience (yrs)</label>
                <input class="input ${errors.experience_min ? "has-error" : ""}" type="number" step="0.5" min="0" max="40" id="job-exp-min" value="${escapeHtml(formState.experience_min)}" />
                ${errors.experience_min ? `<span class="field-error">${escapeHtml(errors.experience_min)}</span>` : ""}
              </div>
              <div class="field">
                <label class="field-label" for="job-exp-max">Max Experience (yrs)</label>
                <input class="input" type="number" step="0.5" min="0" max="40" id="job-exp-max" value="${escapeHtml(formState.experience_max)}" />
              </div>
            </div>
          </div>

          <!-- Required Skills -->
          <div class="field">
            <label class="field-label">Required Skills <span class="req">*</span></label>
            <div class="tag-editor">
              <div class="tag-list">
                ${skills
                  .map(
                    (s, idx) => `
                    <span class="tag-pill">
                      ${escapeHtml(s)}
                      <button type="button" data-rm-job-skill="${idx}">×</button>
                    </span>
                  `
                  )
                  .join("")}
              </div>
              <div class="tag-input-row">
                <input class="input" id="job-skill-input" placeholder="Add required skill (e.g. Docker, SQL)..." />
                <button type="button" class="btn btn-secondary btn-sm" id="add-job-skill">Add</button>
              </div>
            </div>
            ${errors.skills ? `<span class="field-error">${escapeHtml(errors.skills)}</span>` : ""}
          </div>

          <!-- Rich-Text Job Description -->
          <div class="field">
            <label class="field-label">Rich-Text Job Description <span class="req">*</span></label>
            <div class="rte-wrap">
              <div class="rte-toolbar" role="toolbar" aria-label="Text formatting">
                <button type="button" class="rte-btn" data-cmd="bold"><strong>B</strong></button>
                <button type="button" class="rte-btn" data-cmd="italic"><em>I</em></button>
                <button type="button" class="rte-btn" data-cmd="underline"><u>U</u></button>
                <button type="button" class="rte-btn" data-cmd="formatBlock" data-val="h3">Heading</button>
                <button type="button" class="rte-btn" data-cmd="insertUnorderedList">• Bullet List</button>
                <button type="button" class="rte-btn" data-cmd="insertOrderedList">1. Numbered</button>
              </div>
              <div
                id="job-rte-editor"
                class="rte-editor"
                contenteditable="true"
                data-placeholder="Write a clear job description..."
              >${safeRichHtml(formState.description_html)}</div>
            </div>
            ${errors.description_html ? `<span class="field-error">${escapeHtml(errors.description_html)}</span>` : ""}
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-lg" id="submit-job-btn">
              ${editingJobId ? "Update Job Posting" : "Publish Job Posting"}
            </button>
          </div>
        </form>

        <!-- Posted Jobs List -->
        <section>
          <h2 class="section-title" style="font-size:1.25rem;margin-bottom:0.85rem;">
            Your Company Postings (${jobs.length})
          </h2>
          ${
            jobs.length === 0
              ? `<div class="empty-state"><h3>No jobs posted yet</h3><p>Use the form above to publish your first opening.</p></div>`
              : `
              <div class="stack-list">
                ${jobs
                  .map(
                    (j) => `
                    <div class="card card-pad" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:1rem;">
                      <div>
                        <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                          <strong style="font-size:1.02rem;color:var(--text-heading);">${escapeHtml(j.title)}</strong>
                          <span class="badge ${j.status === "active" ? "badge-success" : "badge-neutral"}">${escapeHtml(j.status)}</span>
                        </div>
                        <div style="font-size:0.85rem;color:var(--text-secondary);margin-top:0.2rem;">
                          ${escapeHtml(j.department)} · ${escapeHtml(j.employment_type)} · ${escapeHtml(j.location)} ·
                          <strong>${escapeHtml(formatSalaryLpa(j.salary_min_lpa, j.salary_max_lpa))}</strong>
                        </div>
                        <div style="font-size:0.78rem;color:var(--text-muted);margin-top:0.2rem;">
                          Posted ${escapeHtml(formatRelativeDate(j.created_at))} · <strong>${j.applicant_count}</strong> applicants
                        </div>
                      </div>

                      <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                        <button type="button" class="btn btn-secondary btn-sm" data-view-ats="${j.id}">View Applicants (${j.applicant_count})</button>
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-job="${j.id}">Edit</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-toggle-job="${j.id}" data-status="${j.status}">
                          ${j.status === "active" ? "Close Role" : "Reopen Role"}
                        </button>
                      </div>
                    </div>
                  `
                  )
                  .join("")}
              </div>
            `
          }
        </section>
      </div>
    `;

    const captureForm = () => {
      formState = {
        title: container.querySelector("#job-title").value,
        department: container.querySelector("#job-dept").value,
        category: container.querySelector("#job-category").value,
        employment_type: container.querySelector("#job-type").value,
        location: container.querySelector("#job-location").value,
        salary_min_lpa: container.querySelector("#job-sal-min").value,
        salary_max_lpa: container.querySelector("#job-sal-max").value,
        experience_min: container.querySelector("#job-exp-min").value,
        experience_max: container.querySelector("#job-exp-max").value,
        description_html: container.querySelector("#job-rte-editor").innerHTML,
      };
    };

    container.querySelectorAll(".rte-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const editor = container.querySelector("#job-rte-editor");
        editor.focus();
        document.execCommand(btn.dataset.cmd, false, btn.dataset.val || null);
      });
    });

    const addSkill = () => {
      captureForm();
      const input = container.querySelector("#job-skill-input");
      const val = input.value.trim();
      if (val && !skills.some((s) => s.toLowerCase() === val.toLowerCase())) {
        skills.push(val);
      }
      draw();
    };
    container.querySelector("#add-job-skill")?.addEventListener("click", addSkill);
    container.querySelector("#job-skill-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addSkill();
      }
    });
    container.querySelectorAll("[data-rm-job-skill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        captureForm();
        skills.splice(Number(btn.dataset.rmJobSkill), 1);
        draw();
      });
    });

    container.querySelector("#cancel-edit-job")?.addEventListener("click", () => {
      editingJobId = null;
      formState = { ...emptyForm };
      skills = ["Python", "React"];
      draw();
    });

    container.querySelector("#post-job-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      captureForm();
      const payload = {
        ...formState,
        skills,
        salary_min_lpa: Number(formState.salary_min_lpa),
        salary_max_lpa: Number(formState.salary_max_lpa),
        experience_min: Number(formState.experience_min || 0),
        experience_max: Number(formState.experience_max || 0),
      };
      const clientErrs = validateJobForm(payload);
      if (Object.keys(clientErrs).length > 0) {
        draw(clientErrs);
        return;
      }

      const btn = container.querySelector("#submit-job-btn");
      btn.disabled = true;
      btn.textContent = editingJobId ? "Updating..." : "Publishing...";
      try {
        if (editingJobId) {
          await api.updateJob(editingJobId, payload);
          actions.showToast("Job posting updated.");
          editingJobId = null;
        } else {
          await api.createJob(payload);
          actions.showToast("Job published live on LMT JOBS!");
        }
        formState = { ...emptyForm };
        await actions.refreshEmployerData();
      } catch (err) {
        actions.showToast(err.message, true);
        draw(err.fieldErrors || {});
      }
    });

    container.querySelectorAll("[data-edit-job]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const job = jobs.find((x) => x.id === Number(btn.dataset.editJob));
        if (!job) return;
        editingJobId = job.id;
        formState = {
          title: job.title,
          department: job.department,
          category: job.category,
          employment_type: job.employment_type,
          location: job.location,
          salary_min_lpa: String(job.salary_min_lpa),
          salary_max_lpa: String(job.salary_max_lpa),
          experience_min: String(job.experience_min),
          experience_max: String(job.experience_max),
          description_html: job.description_html,
        };
        skills = [...(job.skills || [])];
        draw();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    });

    container.querySelectorAll("[data-toggle-job]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = Number(btn.dataset.toggleJob);
        const nextStatus = btn.dataset.status === "active" ? "closed" : "active";
        try {
          await api.updateJob(id, { status: nextStatus });
          actions.showToast(`Job marked as ${nextStatus}.`);
          await actions.refreshEmployerData();
        } catch (err) {
          actions.showToast(err.message, true);
        }
      });
    });

    container.querySelectorAll("[data-view-ats]").forEach((btn) => {
      btn.addEventListener("click", () => {
        actions.updateEmployerAtsFilters({ job_id: btn.dataset.viewAts });
        actions.navigate("employer", "ats");
      });
    });
  };

  draw();
}

function renderEmployerAts(container, state, actions) {
  const jobs = state.employerJobs || [];
  const applicants = state.employerApplicants || [];
  const f = state.employerAtsFilters;

  container.innerHTML = `
    <div class="stack-list">
      <div class="card card-pad">
        <div class="form-grid form-grid-2" style="grid-template-columns:repeat(auto-fit, minmax(180px, 1fr));">
          <div class="field">
            <label class="field-label" for="ats-job">Filter by Job</label>
            <select class="select" id="ats-job">
              <option value="">All Job Postings</option>
              ${jobs
                .map(
                  (j) =>
                    `<option value="${j.id}" ${String(f.job_id) === String(j.id) ? "selected" : ""}>${escapeHtml(j.title)}</option>`
                )
                .join("")}
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="ats-match">Min Skill Match</label>
            <select class="select" id="ats-match">
              <option value="">Any Match %</option>
              <option value="50" ${f.min_match === "50" ? "selected" : ""}>50%+ Match</option>
              <option value="75" ${f.min_match === "75" ? "selected" : ""}>75%+ Match</option>
              <option value="90" ${f.min_match === "90" ? "selected" : ""}>90%+ Match</option>
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="ats-status">Pipeline Stage</label>
            <select class="select" id="ats-status">
              <option value="">All Stages</option>
              ${APP_STATUSES.map(
                (st) => `<option value="${st}" ${f.status === st ? "selected" : ""}>${st}</option>`
              ).join("")}
            </select>
          </div>

          <div class="field">
            <label class="field-label" for="ats-skill">Skill Keyword</label>
            <input class="input" id="ats-skill" value="${escapeHtml(f.skill)}" placeholder="e.g. React, SQL" />
          </div>
        </div>
      </div>

      ${
        applicants.length === 0
          ? `<div class="empty-state"><h3>No applicants match these filters</h3><p>Adjust your skill match or job selection above.</p></div>`
          : `
          <div class="stack-list">
            ${applicants
              .map(
                (app) => `
                <article class="card card-pad stack-list" data-app-id="${app.id}">
                  <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.75rem;">
                    <div>
                      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                        <strong style="font-size:1.05rem;color:var(--text-heading);">${escapeHtml(app.candidate_name)}</strong>
                        <span class="badge badge-teal">${app.skill_match_pct}% Skill Match</span>
                        <span class="badge ${getStatusBadgeClass(app.status)}">${escapeHtml(app.status)}</span>
                      </div>
                      <div style="font-size:0.86rem;color:var(--text-secondary);margin-top:0.2rem;">
                        Applied for <strong>${escapeHtml(app.job_title)}</strong> · ${escapeHtml(app.headline || "Candidate")}
                      </div>
                      <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.2rem;">
                        ${escapeHtml(app.candidate_email)} · ${escapeHtml(app.candidate_location || "India")} ·
                        Notice: <strong>${escapeHtml(app.notice_period)}</strong> ·
                        Expected CTC: <strong>${escapeHtml(app.expected_ctc_lpa)} LPA</strong>
                      </div>
                    </div>

                    <div style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
                      ${
                        app.has_resume
                          ? `<a class="btn btn-secondary btn-sm" href="/api/employer/applications/${app.id}/resume" download>
                              ${icon("download")} Resume (${escapeHtml(app.resume_filename || "PDF")})
                            </a>`
                          : `<span class="badge badge-neutral">No Resume Uploaded</span>`
                      }
                    </div>
                  </div>

                  <div class="job-skills-row">
                    ${(app.skills || []).map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}
                  </div>

                  ${
                    app.cover_note
                      ? `<div style="background:var(--bg-page);padding:0.65rem 0.85rem;border-radius:var(--radius-sm);font-size:0.86rem;color:var(--text-secondary);">
                          <strong>Candidate Note:</strong> ${escapeHtml(app.cover_note)}
                        </div>`
                      : ""
                  }

                  <div class="form-grid form-grid-2" style="padding-top:0.75rem;border-top:1px solid var(--border-light);align-items:end;">
                    <div class="field">
                      <label class="field-label">Update Application Status</label>
                      <select class="select" data-ats-status="${app.id}">
                        ${APP_STATUSES.map(
                          (st) => `<option value="${st}" ${app.status === st ? "selected" : ""}>${st}</option>`
                        ).join("")}
                      </select>
                    </div>

                    <div class="field">
                      <label class="field-label">Internal Recruiter Notes</label>
                      <div style="display:flex;gap:0.45rem;">
                        <input class="input" data-ats-note="${app.id}" value="${escapeHtml(app.internal_notes || "")}" placeholder="Interview feedback, salary alignment..." />
                        <button type="button" class="btn btn-navy btn-sm" data-save-note="${app.id}">Save</button>
                      </div>
                    </div>
                  </div>
                </article>
              `
              )
              .join("")}
          </div>
        `
      }
    </div>
  `;

  const applyAtsFilters = () => {
    actions.updateEmployerAtsFilters({
      job_id: container.querySelector("#ats-job").value,
      min_match: container.querySelector("#ats-match").value,
      status: container.querySelector("#ats-status").value,
      skill: container.querySelector("#ats-skill").value.trim(),
    });
  };
  ["#ats-job", "#ats-match", "#ats-status"].forEach((sel) => {
    container.querySelector(sel)?.addEventListener("change", applyAtsFilters);
  });
  container.querySelector("#ats-skill")?.addEventListener("input", () => {
    actions.debouncedEmployerAtsSearch({ skill: container.querySelector("#ats-skill").value.trim() });
  });

  container.querySelectorAll("[data-ats-status]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const appId = Number(sel.dataset.atsStatus);
      try {
        await api.updateApplicationAts(appId, { status: sel.value });
        actions.showToast(`Applicant moved to ${sel.value}.`);
        await actions.refreshEmployerData();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });

  container.querySelectorAll("[data-save-note]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const appId = Number(btn.dataset.saveNote);
      const input = container.querySelector(`[data-ats-note="${appId}"]`);
      try {
        await api.updateApplicationAts(appId, { internal_notes: input.value });
        actions.showToast("Internal recruiter note saved.");
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });
}

function renderCompanyProfile(container, initialProfile, actions) {
  const verStatus = initialProfile.verification_status || "pending";
  let form = {
    company_name: initialProfile.company_name || "",
    industry: initialProfile.industry || "",
    company_size: initialProfile.company_size || "51-200",
    website: initialProfile.website || "",
    headquarters: initialProfile.headquarters || "",
    bio: initialProfile.bio || "",
  };

  const draw = (errors = {}) => {
    container.innerHTML = `
      <div class="stack-list">
        <div class="card card-pad" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:1rem;">
          <div class="job-card-company-wrap">
            <div class="company-logo" style="background:${escapeHtml(initialProfile.logo_color || "#0B1F3A")};width:54px;height:54px;">
              ${escapeHtml(initialProfile.logo_initials || "CO")}
            </div>
            <div>
              <h2 style="margin:0;font-size:1.15rem;color:var(--text-heading);">Verification Badge Status</h2>
              <p style="margin:0.2rem 0 0;font-size:0.86rem;color:var(--text-muted);">
                ${escapeHtml(initialProfile.verification_note || "Verification badge is reviewed by LMT Trust & Safety Admins.")}
              </p>
            </div>
          </div>
          <span class="badge ${getStatusBadgeClass(verStatus)}" style="font-size:0.85rem;padding:0.4rem 0.9rem;">
            ${verStatus === "verified" ? "✓ Verified Employer" : verStatus === "rejected" ? "Rejected" : "Pending Verification"}
          </span>
        </div>

        <form id="company-profile-form" class="card card-pad stack-list" novalidate>
          <h2 style="margin:0;font-size:1.15rem;color:var(--text-heading);">Company Profile Setup</h2>

          <div class="form-grid form-grid-2">
            <div class="field">
              <label class="field-label" for="cp-name">Company Name <span class="req">*</span></label>
              <input class="input ${errors.company_name ? "has-error" : ""}" id="cp-name" value="${escapeHtml(form.company_name)}" required />
              ${errors.company_name ? `<span class="field-error">${escapeHtml(errors.company_name)}</span>` : ""}
            </div>
            <div class="field">
              <label class="field-label" for="cp-industry">Industry <span class="req">*</span></label>
              <input class="input ${errors.industry ? "has-error" : ""}" id="cp-industry" value="${escapeHtml(form.industry)}" placeholder="e.g. Cloud & SaaS, FinTech" required />
              ${errors.industry ? `<span class="field-error">${escapeHtml(errors.industry)}</span>` : ""}
            </div>
            <div class="field">
              <label class="field-label" for="cp-size">Company Size</label>
              <select class="select" id="cp-size">
                ${COMPANY_SIZES.map(
                  (sz) => `<option value="${sz}" ${form.company_size === sz ? "selected" : ""}>${sz} employees</option>`
                ).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label" for="cp-website">Website URL</label>
              <input class="input ${errors.website ? "has-error" : ""}" id="cp-website" value="${escapeHtml(form.website)}" placeholder="https://yourcompany.com" />
              ${errors.website ? `<span class="field-error">${escapeHtml(errors.website)}</span>` : ""}
            </div>
            <div class="field">
              <label class="field-label" for="cp-hq">Headquarters</label>
              <input class="input" id="cp-hq" value="${escapeHtml(form.headquarters)}" placeholder="e.g. Bengaluru, India" />
            </div>
          </div>

          <div class="field">
            <label class="field-label" for="cp-bio">Company Bio <span class="req">*</span></label>
            <textarea class="textarea ${errors.bio ? "has-error" : ""}" id="cp-bio" rows="4" placeholder="Tell candidates about your mission, products, and engineering/team culture...">${escapeHtml(form.bio)}</textarea>
            ${errors.bio ? `<span class="field-error">${escapeHtml(errors.bio)}</span>` : ""}
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-lg" id="save-company-btn">Save Company Profile</button>
          </div>
        </form>
      </div>
    `;

    container.querySelector("#company-profile-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      form = {
        company_name: container.querySelector("#cp-name").value.trim(),
        industry: container.querySelector("#cp-industry").value.trim(),
        company_size: container.querySelector("#cp-size").value,
        website: container.querySelector("#cp-website").value.trim(),
        headquarters: container.querySelector("#cp-hq").value.trim(),
        bio: container.querySelector("#cp-bio").value.trim(),
      };
      const errs = validateCompanyForm(form);
      if (Object.keys(errs).length > 0) {
        draw(errs);
        return;
      }
      const btn = container.querySelector("#save-company-btn");
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const res = await api.updateEmployerProfile(form);
        actions.onEmployerProfileUpdated(res.profile);
        actions.showToast("Company profile updated.");
      } catch (err) {
        actions.showToast(err.message, true);
        draw(err.fieldErrors || {});
      }
    });
  };

  draw();
}
