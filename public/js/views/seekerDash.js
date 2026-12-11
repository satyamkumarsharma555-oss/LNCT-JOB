/**
 * Job Seeker Dashboard: Smart Job Feed, Profile Builder, Saved Jobs & Application Tracker.
 */

import { api } from "../api.js";
import {
  computeProfileCompleteness,
  escapeHtml,
  formatBytes,
  formatRelativeDate,
  formatSalaryLpa,
  getStatusBadgeClass,
} from "../utils/formatters.js";
import { icon } from "../utils/icons.js";
import { validateResumeFile } from "../utils/validators.js";
import { bindJobCardEvents, renderJobCard } from "./jobCard.js";

const NOTICE_PERIODS = ["Immediate", "15 Days", "30 Days", "60 Days", "90 Days"];
const PIPELINE_ORDER = ["Applied", "Under Review", "Interview Scheduled", "Offer"];

export function renderSeekerDashboard(container, state, actions) {
  const tab = state.dashboardTab || "feed";
  const profile = state.seekerProfile || state.user?.profile || {};
  const completeness = computeProfileCompleteness(profile);

  container.innerHTML = `
    <div class="dash-header">
      <div class="container">
        <div class="dash-header-top">
          <div>
            <h1 class="dash-title">Job Seeker Workspace</h1>
            <p class="dash-sub">
              Welcome back, ${escapeHtml(state.user.full_name)} · Profile Completeness:
              <strong style="color:var(--teal-400);">${completeness}%</strong>
            </p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <span class="badge badge-teal">${(state.seekerApplications || []).length} Applications</span>
            <span class="badge badge-navy" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.2);">
              ${(state.seekerSaved || []).length} Saved Jobs
            </span>
          </div>
        </div>

        <div class="dash-tabs" role="tablist">
          <button type="button" class="dash-tab ${tab === "feed" ? "active" : ""}" data-tab="feed">Smart Job Feed</button>
          <button type="button" class="dash-tab ${tab === "profile" ? "active" : ""}" data-tab="profile">Profile Builder</button>
          <button type="button" class="dash-tab ${tab === "tracker" ? "active" : ""}" data-tab="tracker">Saved Jobs &amp; Tracker</button>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="container" id="seeker-tab-content"></div>
    </div>
  `;

  container.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => actions.navigate("seeker", btn.dataset.tab));
  });

  const body = container.querySelector("#seeker-tab-content");
  if (tab === "profile") {
    renderProfileBuilder(body, profile, actions);
  } else if (tab === "tracker") {
    renderSavedAndTracker(body, state, actions);
  } else {
    renderSmartFeed(body, state, actions);
  }
}

function renderSmartFeed(container, state, actions) {
  const f = state.seekerFilters;
  const jobs = state.seekerFeedJobs || [];

  container.innerHTML = `
    <div class="feed-layout">
      <aside class="filter-panel" aria-label="Smart Job Filters">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <strong style="font-size:0.96rem;color:var(--text-heading);">Smart Filters</strong>
          <button type="button" class="btn btn-ghost btn-sm" id="reset-seeker-filters">Reset</button>
        </div>

        <div class="field">
          <label class="field-label" for="sf-q">Keywords / Role</label>
          <input class="input" id="sf-q" value="${escapeHtml(f.q)}" placeholder="React, Python, Analyst..." />
        </div>

        <div class="field">
          <label class="field-label" for="sf-exp">Experience Level</label>
          <select class="select" id="sf-exp">
            <option value="">Any Experience</option>
            <option value="fresher" ${f.exp_level === "fresher" ? "selected" : ""}>Fresher (0–1 yr)</option>
            <option value="junior" ${f.exp_level === "junior" ? "selected" : ""}>Junior (1–3 yrs)</option>
            <option value="mid" ${f.exp_level === "mid" ? "selected" : ""}>Mid-Level (3–6 yrs)</option>
            <option value="senior" ${f.exp_level === "senior" ? "selected" : ""}>Senior (6+ yrs)</option>
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="sf-salary">Minimum Salary (LPA)</label>
          <select class="select" id="sf-salary">
            <option value="">Any Salary</option>
            <option value="3" ${f.salary_min === "3" ? "selected" : ""}>3+ LPA</option>
            <option value="6" ${f.salary_min === "6" ? "selected" : ""}>6+ LPA</option>
            <option value="10" ${f.salary_min === "10" ? "selected" : ""}>10+ LPA</option>
            <option value="15" ${f.salary_min === "15" ? "selected" : ""}>15+ LPA</option>
            <option value="25" ${f.salary_min === "25" ? "selected" : ""}>25+ LPA</option>
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="sf-type">Job Type</label>
          <select class="select" id="sf-type">
            <option value="">All Job Types</option>
            <option value="Full-time" ${f.job_type === "Full-time" ? "selected" : ""}>Full-time</option>
            <option value="Internship" ${f.job_type === "Internship" ? "selected" : ""}>Internship</option>
            <option value="Remote" ${f.job_type === "Remote" ? "selected" : ""}>Remote</option>
            <option value="Hybrid" ${f.job_type === "Hybrid" ? "selected" : ""}>Hybrid</option>
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="sf-date">Date Posted</label>
          <select class="select" id="sf-date">
            <option value="">Anytime</option>
            <option value="24h" ${f.date_posted === "24h" ? "selected" : ""}>Last 24 hours</option>
            <option value="7d" ${f.date_posted === "7d" ? "selected" : ""}>Last 7 days</option>
            <option value="30d" ${f.date_posted === "30d" ? "selected" : ""}>Last 30 days</option>
          </select>
        </div>
      </aside>

      <div>
        <div class="section-header" style="margin-bottom:1rem;">
          <div>
            <h2 class="section-title" style="font-size:1.2rem;">Recommended &amp; Filtered Roles</h2>
            <p class="section-sub">${jobs.length} roles matched · Skill match % calculated from your Profile Builder</p>
          </div>
        </div>

        ${
          jobs.length === 0
            ? `
            <div class="empty-state">
              <h3>No roles match these filters</h3>
              <p>Broaden your salary range, experience level, or job type filter.</p>
              <button type="button" class="btn btn-primary btn-sm" id="empty-sf-reset">Clear Filters</button>
            </div>
          `
            : `
            <div class="jobs-grid" style="grid-template-columns:repeat(auto-fill, minmax(300px, 1fr));" id="seeker-jobs-grid">
              ${jobs.map((j) => renderJobCard(j, state.user)).join("")}
            </div>
          `
        }
      </div>
    </div>
  `;

  const applyFilters = () => {
    actions.updateSeekerFilters({
      q: container.querySelector("#sf-q").value.trim(),
      exp_level: container.querySelector("#sf-exp").value,
      salary_min: container.querySelector("#sf-salary").value,
      job_type: container.querySelector("#sf-type").value,
      date_posted: container.querySelector("#sf-date").value,
    });
  };

  container.querySelector("#sf-q")?.addEventListener("input", () => {
    actions.debouncedSeekerSearch({ q: container.querySelector("#sf-q").value.trim() });
  });
  ["#sf-exp", "#sf-salary", "#sf-type", "#sf-date"].forEach((sel) => {
    container.querySelector(sel)?.addEventListener("change", applyFilters);
  });
  container.querySelector("#reset-seeker-filters")?.addEventListener("click", actions.resetSeekerFilters);
  container.querySelector("#empty-sf-reset")?.addEventListener("click", actions.resetSeekerFilters);

  const grid = container.querySelector("#seeker-jobs-grid");
  if (grid) bindJobCardEvents(grid, actions);
}

function renderProfileBuilder(container, initialProfile, actions) {
  let skills = [...(initialProfile.skills || [])];
  let education = (initialProfile.education || []).map((e) => ({ ...e }));
  let experience = (initialProfile.experience || []).map((e) => ({ ...e }));
  let formValues = {
    full_name: initialProfile.full_name || "",
    headline: initialProfile.headline || "",
    phone: initialProfile.phone || "",
    location: initialProfile.location || "",
    notice_period: initialProfile.notice_period || "30 Days",
    expected_ctc_lpa: initialProfile.expected_ctc_lpa ?? 0,
  };

  const draw = (errors = {}) => {
    const completeness = computeProfileCompleteness({
      ...initialProfile,
      ...formValues,
      skills,
      education,
      experience,
    });

    container.innerHTML = `
      <div class="stack-list">
        <!-- Completeness & Resume Upload Card -->
        <div class="card card-pad">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:1rem;margin-bottom:0.8rem;">
            <div>
              <h2 style="margin:0;font-size:1.15rem;color:var(--text-heading);">Resume &amp; Profile Strength</h2>
              <p style="margin:0.2rem 0 0;font-size:0.86rem;color:var(--text-muted);">
                Upload a PDF or DOCX resume (max 5 MB) so verified employers can review and download it directly.
              </p>
            </div>
            <span class="badge badge-teal">${completeness}% Complete</span>
          </div>

          <div class="chart-track" style="height:10px;margin-bottom:1.1rem;">
            <div class="chart-fill" style="width:${completeness}%;"></div>
          </div>

          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:1rem;padding:0.9rem;border-radius:var(--radius-sm);background:var(--bg-page);border:1px dashed var(--border-strong);">
            <div>
              ${
                initialProfile.has_resume
                  ? `
                  <div style="font-weight:700;font-size:0.92rem;color:var(--text-heading);">
                    ${escapeHtml(initialProfile.resume_filename)}
                  </div>
                  <div style="font-size:0.78rem;color:var(--text-muted);">
                    Uploaded · ${formatBytes(initialProfile.resume_size)} ·
                    <a href="/api/seeker/resume/download" style="color:var(--teal-accent-text);font-weight:600;text-decoration:underline;">
                      Download Current Resume
                    </a>
                  </div>
                `
                  : `<div style="font-size:0.9rem;color:var(--text-secondary);font-weight:600;">No resume uploaded yet (.pdf or .docx)</div>`
              }
            </div>

            <div style="display:flex;align-items:center;gap:0.5rem;">
              <input type="file" id="resume-file-input" accept=".pdf,.docx" class="sr-only" />
              <label for="resume-file-input" class="btn btn-primary btn-sm" style="cursor:pointer;">
                ${icon("upload")} ${initialProfile.has_resume ? "Replace Resume" : "Upload PDF / DOCX"}
              </label>
            </div>
          </div>
        </div>

        <!-- Profile Details Form -->
        <form id="seeker-profile-form" class="card card-pad stack-list" novalidate>
          <h2 style="margin:0;font-size:1.15rem;color:var(--text-heading);">Candidate Details &amp; Preferences</h2>

          <div class="form-grid form-grid-2">
            <div class="field">
              <label class="field-label" for="sp-name">Full Name <span class="req">*</span></label>
              <input class="input ${errors.full_name ? "has-error" : ""}" id="sp-name" value="${escapeHtml(formValues.full_name)}" required />
              ${errors.full_name ? `<span class="field-error">${escapeHtml(errors.full_name)}</span>` : ""}
            </div>
            <div class="field">
              <label class="field-label" for="sp-headline">Professional Headline</label>
              <input class="input" id="sp-headline" value="${escapeHtml(formValues.headline)}" placeholder="e.g. Senior React & Python Engineer" />
            </div>
            <div class="field">
              <label class="field-label" for="sp-location">Current Location</label>
              <input class="input" id="sp-location" value="${escapeHtml(formValues.location)}" placeholder="e.g. Bengaluru, Karnataka" />
            </div>
            <div class="field">
              <label class="field-label" for="sp-phone">Phone Number</label>
              <input class="input" id="sp-phone" value="${escapeHtml(formValues.phone)}" placeholder="+91 98XXXXXXXX" />
            </div>
            <div class="field">
              <label class="field-label" for="sp-notice">Notice Period</label>
              <select class="select" id="sp-notice">
                ${NOTICE_PERIODS.map(
                  (np) => `<option value="${np}" ${formValues.notice_period === np ? "selected" : ""}>${np}</option>`
                ).join("")}
              </select>
            </div>
            <div class="field">
              <label class="field-label" for="sp-ctc">Expected CTC (LPA)</label>
              <input class="input ${errors.expected_ctc_lpa ? "has-error" : ""}" type="number" step="0.5" min="0" max="500" id="sp-ctc" value="${escapeHtml(formValues.expected_ctc_lpa)}" />
              ${errors.expected_ctc_lpa ? `<span class="field-error">${escapeHtml(errors.expected_ctc_lpa)}</span>` : ""}
            </div>
          </div>

          <!-- Skills Tags -->
          <div class="field">
            <label class="field-label">Skills Tags</label>
            <div class="tag-editor">
              <div class="tag-list">
                ${
                  skills.length
                    ? skills
                        .map(
                          (s, idx) => `
                          <span class="tag-pill">
                            ${escapeHtml(s)}
                            <button type="button" data-rm-skill="${idx}" aria-label="Remove ${escapeHtml(s)}">×</button>
                          </span>
                        `
                        )
                        .join("")
                    : `<span class="field-hint">Add your core technical or domain skills below.</span>`
                }
              </div>
              <div class="tag-input-row">
                <input class="input" id="sp-skill-input" placeholder="Type a skill (e.g. TypeScript, SQL) and click Add" />
                <button type="button" class="btn btn-secondary btn-sm" id="sp-add-skill">Add</button>
              </div>
            </div>
          </div>

          <!-- Education -->
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.55rem;">
              <strong style="font-size:0.95rem;color:var(--text-heading);">Education</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="add-edu-btn">+ Add Education</button>
            </div>
            ${errors.education ? `<div class="field-error" style="margin-bottom:0.5rem;">${escapeHtml(errors.education)}</div>` : ""}
            <div class="stack-list">
              ${education
                .map(
                  (ed, idx) => `
                  <div class="card card-pad" style="background:var(--bg-page);display:grid;grid-template-columns:1fr;gap:0.65rem;">
                    <div class="form-grid form-grid-2">
                      <input class="input" data-edu-field="degree" data-idx="${idx}" value="${escapeHtml(ed.degree || "")}" placeholder="Degree (e.g. B.Tech CSE)" />
                      <input class="input" data-edu-field="institution" data-idx="${idx}" value="${escapeHtml(ed.institution || "")}" placeholder="Institution / University" />
                    </div>
                    <div style="display:flex;justify-content:space-between;gap:0.65rem;align-items:center;">
                      <input class="input" style="max-width:160px;" data-edu-field="year" data-idx="${idx}" value="${escapeHtml(ed.year || "")}" placeholder="Year (e.g. 2024)" />
                      <button type="button" class="btn btn-danger btn-sm" data-rm-edu="${idx}">Remove</button>
                    </div>
                  </div>
                `
                )
                .join("")}
            </div>
          </div>

          <!-- Work Experience -->
          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.55rem;">
              <strong style="font-size:0.95rem;color:var(--text-heading);">Work Experience</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="add-exp-btn">+ Add Experience</button>
            </div>
            ${errors.experience ? `<div class="field-error" style="margin-bottom:0.5rem;">${escapeHtml(errors.experience)}</div>` : ""}
            <div class="stack-list">
              ${experience
                .map(
                  (ex, idx) => `
                  <div class="card card-pad" style="background:var(--bg-page);display:grid;gap:0.65rem;">
                    <div class="form-grid form-grid-2">
                      <input class="input" data-exp-field="title" data-idx="${idx}" value="${escapeHtml(ex.title || "")}" placeholder="Role / Job Title" />
                      <input class="input" data-exp-field="company" data-idx="${idx}" value="${escapeHtml(ex.company || "")}" placeholder="Company Name" />
                    </div>
                    <input class="input" data-exp-field="duration" data-idx="${idx}" value="${escapeHtml(ex.duration || "")}" placeholder="Duration (e.g. 2023 – Present)" />
                    <textarea class="textarea" rows="2" data-exp-field="summary" data-idx="${idx}" placeholder="Key achievements & responsibilities...">${escapeHtml(ex.summary || "")}</textarea>
                    <div style="display:flex;justify-content:flex-end;">
                      <button type="button" class="btn btn-danger btn-sm" data-rm-exp="${idx}">Remove</button>
                    </div>
                  </div>
                `
                )
                .join("")}
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;">
            <button type="submit" class="btn btn-primary btn-lg" id="save-seeker-profile-btn">Save Profile</button>
          </div>
        </form>
      </div>
    `;

    const syncInputs = () => {
      formValues = {
        full_name: container.querySelector("#sp-name").value.trim(),
        headline: container.querySelector("#sp-headline").value.trim(),
        phone: container.querySelector("#sp-phone").value.trim(),
        location: container.querySelector("#sp-location").value.trim(),
        notice_period: container.querySelector("#sp-notice").value,
        expected_ctc_lpa: container.querySelector("#sp-ctc").value,
      };
      container.querySelectorAll("[data-edu-field]").forEach((el) => {
        education[Number(el.dataset.idx)][el.dataset.eduField] = el.value;
      });
      container.querySelectorAll("[data-exp-field]").forEach((el) => {
        experience[Number(el.dataset.idx)][el.dataset.expField] = el.value;
      });
    };

    container.querySelector("#resume-file-input")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const errMsg = validateResumeFile(file);
      if (errMsg) {
        actions.showToast(errMsg, true);
        return;
      }
      try {
        const res = await api.uploadResume(file);
        Object.assign(initialProfile, res.profile);
        actions.onSeekerProfileUpdated(res.profile);
        actions.showToast("Resume uploaded successfully.");
        draw();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });

    const addSkill = () => {
      syncInputs();
      const input = container.querySelector("#sp-skill-input");
      const val = input.value.trim();
      if (!val) return;
      if (!skills.some((s) => s.toLowerCase() === val.toLowerCase())) {
        skills.push(val);
      }
      draw();
    };
    container.querySelector("#sp-add-skill")?.addEventListener("click", addSkill);
    container.querySelector("#sp-skill-input")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addSkill();
      }
    });

    container.querySelectorAll("[data-rm-skill]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncInputs();
        skills.splice(Number(btn.dataset.rmSkill), 1);
        draw();
      });
    });

    container.querySelector("#add-edu-btn")?.addEventListener("click", () => {
      syncInputs();
      education.push({ degree: "", institution: "", year: "" });
      draw();
    });
    container.querySelectorAll("[data-rm-edu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncInputs();
        education.splice(Number(btn.dataset.rmEdu), 1);
        draw();
      });
    });

    container.querySelector("#add-exp-btn")?.addEventListener("click", () => {
      syncInputs();
      experience.push({ title: "", company: "", duration: "", summary: "" });
      draw();
    });
    container.querySelectorAll("[data-rm-exp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncInputs();
        experience.splice(Number(btn.dataset.rmExp), 1);
        draw();
      });
    });

    container.querySelector("#seeker-profile-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncInputs();
      const saveBtn = container.querySelector("#save-seeker-profile-btn");
      saveBtn.disabled = true;
      saveBtn.textContent = "Saving...";
      try {
        const res = await api.updateSeekerProfile({
          ...formValues,
          expected_ctc_lpa: Number(formValues.expected_ctc_lpa || 0),
          skills,
          education,
          experience,
        });
        Object.assign(initialProfile, res.profile);
        actions.onSeekerProfileUpdated(res.profile);
        actions.showToast("Profile saved.");
        draw();
      } catch (err) {
        actions.showToast(err.message, true);
        draw(err.fieldErrors || {});
      }
    });
  };

  draw();
}

function renderSavedAndTracker(container, state, actions) {
  const saved = state.seekerSaved || [];
  const apps = state.seekerApplications || [];

  const renderPipeline = (status) => {
    if (status === "Closed") {
      return `
        <div class="pipeline-steps">
          <span class="pipeline-step done">Applied</span>
          <span class="pipeline-step closed">Closed</span>
        </div>
      `;
    }
    const activeIdx = PIPELINE_ORDER.indexOf(status);
    return `
      <div class="pipeline-steps">
        ${PIPELINE_ORDER.map((step, idx) => {
          const cls = idx < activeIdx ? "done" : idx === activeIdx ? "current" : "";
          return `<span class="pipeline-step ${cls}">${idx < activeIdx ? "✓ " : ""}${escapeHtml(step)}</span>`;
        }).join("")}
      </div>
    `;
  };

  container.innerHTML = `
    <div class="stack-list" style="gap:2rem;">
      <!-- Application Tracker -->
      <section>
        <div class="section-header" style="margin-bottom:0.9rem;">
          <div>
            <h2 class="section-title" style="font-size:1.25rem;">Application Tracker</h2>
            <p class="section-sub">Track every role from Applied → Under Review → Interview Scheduled → Offer / Closed</p>
          </div>
        </div>

        ${
          apps.length === 0
            ? `
            <div class="empty-state">
              <h3>No applications submitted yet</h3>
              <p>Explore the Smart Job Feed and apply directly with zero placement fees.</p>
              <button type="button" class="btn btn-primary btn-sm" id="tracker-go-feed">Browse Smart Feed</button>
            </div>
          `
            : `
            <div class="stack-list">
              ${apps
                .map(
                  (app) => `
                  <div class="card card-pad">
                    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.75rem;">
                      <div class="job-card-company-wrap">
                        <div class="company-logo" style="background:${escapeHtml(app.logo_color || "#0B1F3A")};">
                          ${escapeHtml(app.logo_initials || "CO")}
                        </div>
                        <div>
                          <h3 style="margin:0;font-size:1.02rem;color:var(--text-heading);cursor:pointer;" data-open-job="${app.job_id}">
                            ${escapeHtml(app.job_title)}
                          </h3>
                          <div style="font-size:0.86rem;color:var(--text-secondary);margin-top:0.15rem;">
                            ${escapeHtml(app.company_name)} · ${escapeHtml(app.job_location)} ·
                            <strong>${escapeHtml(formatSalaryLpa(app.salary_min_lpa, app.salary_max_lpa))}</strong>
                          </div>
                        </div>
                      </div>
                      <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                        <span class="badge badge-teal">${app.skill_match_pct}% Match</span>
                        <span class="badge ${getStatusBadgeClass(app.status)}">${escapeHtml(app.status)}</span>
                      </div>
                    </div>

                    ${renderPipeline(app.status)}

                    <div style="margin-top:0.75rem;font-size:0.78rem;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.5rem;">
                      <span>Applied ${escapeHtml(formatRelativeDate(app.applied_at))}</span>
                      <span>Last updated ${escapeHtml(formatRelativeDate(app.updated_at))}</span>
                    </div>
                  </div>
                `
                )
                .join("")}
            </div>
          `
        }
      </section>

      <!-- Saved Jobs -->
      <section>
        <div class="section-header" style="margin-bottom:0.9rem;">
          <div>
            <h2 class="section-title" style="font-size:1.25rem;">Saved Jobs (${saved.length})</h2>
            <p class="section-sub">Bookmarked opportunities ready for quick apply</p>
          </div>
        </div>

        ${
          saved.length === 0
            ? `
            <div class="empty-state">
              <h3>No saved jobs yet</h3>
              <p>Click the bookmark icon on any job card to save it here for later.</p>
            </div>
          `
            : `
            <div class="jobs-grid" id="saved-jobs-grid">
              ${saved.map((job) => renderJobCard(job, state.user)).join("")}
            </div>
          `
        }
      </section>
    </div>
  `;

  container.querySelector("#tracker-go-feed")?.addEventListener("click", () => {
    actions.navigate("seeker", "feed");
  });
  container.querySelectorAll("[data-open-job]").forEach((el) => {
    el.addEventListener("click", () => actions.openJobDetail(Number(el.dataset.openJob)));
  });
  const savedGrid = container.querySelector("#saved-jobs-grid");
  if (savedGrid) bindJobCardEvents(savedGrid, actions);
}
