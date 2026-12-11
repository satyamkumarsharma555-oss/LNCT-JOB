/**
 * Reusable Job Card renderer for Landing and Smart Job Feed.
 */

import { escapeHtml, formatRelativeDate, formatSalaryLpa } from "../utils/formatters.js";
import { icon } from "../utils/icons.js";

export function renderJobCard(job, user) {
  const isSeeker = user?.role === "job_seeker";
  const isVerified = job.company_verification === "verified";
  const salaryText = formatSalaryLpa(job.salary_min_lpa, job.salary_max_lpa);
  const postedText = formatRelativeDate(job.created_at);
  const skills = Array.isArray(job.skills) ? job.skills.slice(0, 4) : [];

  return `
    <article class="job-card" data-job-id="${job.id}">
      <div class="job-card-head">
        <div class="job-card-company-wrap">
          <div class="company-logo" style="background:${escapeHtml(job.logo_color || "#0B1F3A")};">
            ${escapeHtml(job.logo_initials || "CO")}
          </div>
          <div style="min-width:0;">
            <h3 class="job-card-title" data-action="view-job" data-job-id="${job.id}">
              ${escapeHtml(job.title)}
            </h3>
            <div class="job-card-company">
              <span>${escapeHtml(job.company_name)}</span>
              ${
                isVerified
                  ? `<span class="verified-chip" title="Verified Employer">${icon("shieldCheck")} Verified</span>`
                  : `<span class="badge badge-neutral" style="font-size:0.7rem;padding:0.1rem 0.45rem;">Pending Check</span>`
              }
            </div>
          </div>
        </div>

        <button
          type="button"
          class="icon-btn ${job.is_saved ? "active" : ""}"
          data-action="toggle-save"
          data-job-id="${job.id}"
          aria-label="${job.is_saved ? "Remove saved job" : "Bookmark job"}"
          title="${job.is_saved ? "Saved" : "Save job"}"
        >
          ${job.is_saved ? icon("bookmarkFilled") : icon("bookmark")}
        </button>
      </div>

      <div style="display:flex;flex-wrap:wrap;gap:0.4rem;">
        <span class="badge badge-navy">${escapeHtml(job.employment_type)}</span>
        <span class="badge badge-neutral">${escapeHtml(job.category)}</span>
        ${
          isSeeker && typeof job.skill_match_pct === "number"
            ? `<span class="badge badge-teal">${job.skill_match_pct}% Skill Match</span>`
            : ""
        }
      </div>

      <div class="job-meta-grid">
        <span class="job-meta-item">${icon("mapPin")} ${escapeHtml(job.location)}</span>
        <span class="job-meta-item job-meta-salary">${escapeHtml(salaryText)}</span>
        <span class="job-meta-item">${icon("briefcase")} ${escapeHtml(job.experience_label)}</span>
      </div>

      <div class="job-skills-row">
        ${skills.map((s) => `<span class="skill-chip">${escapeHtml(s)}</span>`).join("")}
        ${job.skills?.length > 4 ? `<span class="skill-chip">+${job.skills.length - 4}</span>` : ""}
      </div>

      <div class="job-card-foot">
        <span class="posted-date">${icon("clock")} Posted ${escapeHtml(postedText)}</span>
        <div style="display:flex;gap:0.45rem;align-items:center;">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-action="view-job"
            data-job-id="${job.id}"
          >
            Details
          </button>
          ${
            job.has_applied
              ? `<span class="badge badge-success">Applied · ${escapeHtml(job.application_status || "Applied")}</span>`
              : `<button
                  type="button"
                  class="btn btn-primary btn-sm"
                  data-action="apply-job"
                  data-job-id="${job.id}"
                >
                  Apply Now
                </button>`
          }
        </div>
      </div>
    </article>
  `;
}

export function bindJobCardEvents(container, actions) {
  container.querySelectorAll('[data-action="view-job"]').forEach((el) => {
    el.addEventListener("click", () => actions.openJobDetail(Number(el.dataset.jobId)));
  });
  container.querySelectorAll('[data-action="apply-job"]').forEach((el) => {
    el.addEventListener("click", () => actions.openJobDetail(Number(el.dataset.jobId), true));
  });
  container.querySelectorAll('[data-action="toggle-save"]').forEach((el) => {
    el.addEventListener("click", () => actions.toggleSaveJob(Number(el.dataset.jobId)));
  });
}
