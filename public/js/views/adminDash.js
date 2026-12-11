/**
 * Admin Panel: Platform Analytics, Employer Verification, and Reported Job Moderation.
 */

import { api } from "../api.js";
import { escapeHtml, formatRelativeDate, getStatusBadgeClass } from "../utils/formatters.js";

export function renderAdminDashboard(container, state, actions) {
  const tab = state.dashboardTab || "analytics";
  const analytics = state.adminAnalytics || {};

  container.innerHTML = `
    <div class="dash-header">
      <div class="container">
        <div class="dash-header-top">
          <div>
            <h1 class="dash-title">LMT JOBS Admin Console</h1>
            <p class="dash-sub">Trust &amp; Safety Governance · Employer Verification · Platform Analytics</p>
          </div>
          <div style="display:flex;gap:0.5rem;flex-wrap:wrap;">
            <span class="badge badge-warning">${analytics.pending_employers ?? 0} Pending Employers</span>
            <span class="badge badge-danger">${analytics.open_reports ?? 0} Open Reports</span>
          </div>
        </div>

        <div class="dash-tabs" role="tablist">
          <button type="button" class="dash-tab ${tab === "analytics" ? "active" : ""}" data-tab="analytics">Platform Analytics</button>
          <button type="button" class="dash-tab ${tab === "employers" ? "active" : ""}" data-tab="employers">Verify Employers</button>
          <button type="button" class="dash-tab ${tab === "reports" ? "active" : ""}" data-tab="reports">Moderation &amp; Reports</button>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="container" id="admin-tab-content"></div>
    </div>
  `;

  container.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => actions.navigate("admin", btn.dataset.tab));
  });

  const body = container.querySelector("#admin-tab-content");
  if (tab === "employers") {
    renderEmployerVerification(body, state, actions);
  } else if (tab === "reports") {
    renderModeration(body, state, actions);
  } else {
    renderAnalytics(body, analytics);
  }
}

function renderAnalytics(container, a) {
  const categories = a.categories || [];
  const pipeline = a.pipeline || [];
  const maxCat = Math.max(1, ...categories.map((c) => c.count));
  const maxPipe = Math.max(1, ...pipeline.map((p) => p.count));

  container.innerHTML = `
    <div class="stack-list" style="gap:1.5rem;">
      <div class="metrics-grid">
        <div class="metric-card">
          <div class="metric-label">Total Platform Users</div>
          <div class="metric-value">${a.total_users ?? 0}</div>
          <div class="metric-note">${a.seekers ?? 0} Seekers · ${a.employers ?? 0} Employers</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Active Job Postings</div>
          <div class="metric-value">${a.active_jobs ?? 0}</div>
          <div class="metric-note">${a.closed_jobs ?? 0} Closed · ${a.removed_jobs ?? 0} Removed</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Applications Submitted</div>
          <div class="metric-value">${a.total_applications ?? 0}</div>
          <div class="metric-note">Zero placement fees charged</div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Verified Employers</div>
          <div class="metric-value">${a.verified_employers ?? 0}</div>
          <div class="metric-note">${a.pending_employers ?? 0} awaiting approval</div>
        </div>
      </div>

      <div class="form-grid form-grid-2">
        <div class="card card-pad stack-list">
          <h2 style="margin:0;font-size:1.1rem;color:var(--text-heading);">Active Jobs by Category</h2>
          ${
            categories.length === 0
              ? `<p style="color:var(--text-muted);font-size:0.9rem;">No active category data yet.</p>`
              : categories
                  .map(
                    (c) => `
                    <div class="chart-row">
                      <span style="font-weight:600;color:var(--text-heading);">${escapeHtml(c.category)}</span>
                      <div class="chart-track">
                        <div class="chart-fill" style="width:${Math.round((c.count / maxCat) * 100)}%;"></div>
                      </div>
                      <strong style="text-align:right;">${c.count}</strong>
                    </div>
                  `
                  )
                  .join("")
          }
        </div>

        <div class="card card-pad stack-list">
          <h2 style="margin:0;font-size:1.1rem;color:var(--text-heading);">Application Pipeline Distribution</h2>
          ${
            pipeline.length === 0
              ? `<p style="color:var(--text-muted);font-size:0.9rem;">No applications submitted yet.</p>`
              : pipeline
                  .map(
                    (p) => `
                    <div class="chart-row">
                      <span style="font-weight:600;color:var(--text-heading);">${escapeHtml(p.status)}</span>
                      <div class="chart-track">
                        <div class="chart-fill" style="width:${Math.round((p.count / maxPipe) * 100)}%;"></div>
                      </div>
                      <strong style="text-align:right;">${p.count}</strong>
                    </div>
                  `
                  )
                  .join("")
          }
        </div>
      </div>
    </div>
  `;
}

function renderEmployerVerification(container, state, actions) {
  const employers = state.adminEmployers || [];

  container.innerHTML = `
    <div class="stack-list">
      <div class="section-header" style="margin-bottom:0.25rem;">
        <div>
          <h2 class="section-title" style="font-size:1.2rem;">Employer Verification Queue</h2>
          <p class="section-sub">Approve corporate profiles to display the Verified Employer badge across LMT JOBS</p>
        </div>
      </div>

      ${employers
        .map(
          (emp) => `
          <div class="card card-pad stack-list">
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.75rem;">
              <div class="job-card-company-wrap">
                <div class="company-logo" style="background:${escapeHtml(emp.logo_color || "#0B1F3A")};">
                  ${escapeHtml(emp.logo_initials || "CO")}
                </div>
                <div>
                  <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
                    <strong style="font-size:1.05rem;color:var(--text-heading);">${escapeHtml(emp.company_name)}</strong>
                    <span class="badge ${getStatusBadgeClass(emp.verification_status)}">${escapeHtml(emp.verification_status)}</span>
                  </div>
                  <div style="font-size:0.84rem;color:var(--text-secondary);">
                    Recruiter: ${escapeHtml(emp.full_name)} (${escapeHtml(emp.email)}) · ${escapeHtml(emp.industry)} · ${emp.active_jobs} active jobs
                  </div>
                </div>
              </div>
              ${
                emp.website
                  ? `<a href="${escapeHtml(emp.website)}" target="_blank" rel="noopener noreferrer" class="btn btn-ghost btn-sm">Visit Website ↗</a>`
                  : ""
              }
            </div>

            ${emp.bio ? `<p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">${escapeHtml(emp.bio)}</p>` : ""}

            <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;justify-content:space-between;padding-top:0.7rem;border-top:1px solid var(--border-light);">
              <input class="input" style="flex:1;min-width:220px;" data-emp-note="${emp.user_id}" value="${escapeHtml(emp.verification_note || "")}" placeholder="Verification note for company..." />
              <div style="display:flex;gap:0.45rem;">
                <button type="button" class="btn btn-primary btn-sm" data-verify-emp="${emp.user_id}" data-status="verified">
                  Approve &amp; Verify
                </button>
                <button type="button" class="btn btn-danger btn-sm" data-verify-emp="${emp.user_id}" data-status="rejected">
                  Reject
                </button>
              </div>
            </div>
          </div>
        `
        )
        .join("")}
    </div>
  `;

  container.querySelectorAll("[data-verify-emp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const userId = Number(btn.dataset.verifyEmp);
      const status = btn.dataset.status;
      const note = container.querySelector(`[data-emp-note="${userId}"]`).value.trim();
      try {
        await api.verifyEmployer(userId, { verification_status: status, verification_note: note });
        actions.showToast(`Employer marked as ${status}.`);
        await actions.refreshAdminData();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });
}

function renderModeration(container, state, actions) {
  const reports = state.adminReports || [];
  const allJobs = state.adminJobs || [];

  container.innerHTML = `
    <div class="stack-list" style="gap:2rem;">
      <section class="stack-list">
        <div>
          <h2 class="section-title" style="font-size:1.2rem;">Reported Job Postings (${reports.length})</h2>
          <p class="section-sub">Investigate flagged postings and remove violations immediately</p>
        </div>

        ${
          reports.length === 0
            ? `<div class="empty-state"><h3>No job reports</h3><p>All reported postings have been reviewed.</p></div>`
            : reports
                .map(
                  (rep) => `
                  <div class="card card-pad stack-list">
                    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:0.5rem;">
                      <div>
                        <strong style="font-size:1rem;color:var(--text-heading);">${escapeHtml(rep.job_title)}</strong>
                        <span style="font-size:0.85rem;color:var(--text-secondary);"> · ${escapeHtml(rep.company_name)}</span>
                        <div style="font-size:0.82rem;color:var(--danger-text);font-weight:600;margin-top:0.2rem;">
                          Flagged for: ${escapeHtml(rep.reason)}
                        </div>
                        <div style="font-size:0.8rem;color:var(--text-muted);margin-top:0.15rem;">
                          Reported by ${escapeHtml(rep.reporter_name)} · ${escapeHtml(formatRelativeDate(rep.created_at))}
                        </div>
                      </div>
                      <span class="badge ${rep.status === "open" ? "badge-danger" : "badge-neutral"}">
                        Report: ${escapeHtml(rep.status)} (Job: ${escapeHtml(rep.job_status)})
                      </span>
                    </div>

                    ${rep.details ? `<p style="margin:0;font-size:0.88rem;color:var(--text-secondary);">${escapeHtml(rep.details)}</p>` : ""}

                    ${
                      rep.status === "open"
                        ? `
                        <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;padding-top:0.7rem;border-top:1px solid var(--border-light);">
                          <input class="input" style="flex:1;min-width:220px;" data-rep-note="${rep.id}" placeholder="Moderation resolution note..." />
                          <button type="button" class="btn btn-secondary btn-sm" data-resolve-rep="${rep.id}" data-action="dismiss">Dismiss Report</button>
                          <button type="button" class="btn btn-danger btn-sm" data-resolve-rep="${rep.id}" data-action="remove_job">Remove Job Posting</button>
                        </div>
                      `
                        : `<div style="font-size:0.8rem;color:var(--text-muted);">Resolution Note: ${escapeHtml(rep.admin_note || "Resolved")}</div>`
                    }
                  </div>
                `
                )
                .join("")
        }
      </section>

      <section class="stack-list">
        <div>
          <h2 class="section-title" style="font-size:1.2rem;">All Platform Job Postings (${allJobs.length})</h2>
          <p class="section-sub">Feature high-quality openings or remove non-compliant posts</p>
        </div>

        <div class="stack-list">
          ${allJobs
            .map(
              (j) => `
              <div class="card card-pad" style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.85rem;">
                <div>
                  <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;">
                    <strong style="color:var(--text-heading);">${escapeHtml(j.title)}</strong>
                    <span class="badge ${j.status === "active" ? "badge-success" : "badge-danger"}">${escapeHtml(j.status)}</span>
                    ${j.is_featured ? `<span class="badge badge-teal">Featured</span>` : ""}
                  </div>
                  <div style="font-size:0.84rem;color:var(--text-secondary);">
                    ${escapeHtml(j.company_name)} · ${escapeHtml(j.category)} · ${j.applicant_count} applicants
                  </div>
                </div>
                <div style="display:flex;gap:0.45rem;flex-wrap:wrap;">
                  <button type="button" class="btn btn-secondary btn-sm" data-mod-feature="${j.id}" data-featured="${j.is_featured ? "0" : "1"}">
                    ${j.is_featured ? "Unfeature" : "Feature"}
                  </button>
                  <button type="button" class="btn ${j.status === "removed" ? "btn-primary" : "btn-danger"} btn-sm" data-mod-status="${j.id}" data-status="${j.status === "removed" ? "active" : "removed"}">
                    ${j.status === "removed" ? "Restore Job" : "Remove Job"}
                  </button>
                </div>
              </div>
            `
            )
            .join("")}
        </div>
      </section>
    </div>
  `;

  container.querySelectorAll("[data-resolve-rep]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const repId = Number(btn.dataset.resolveRep);
      const action = btn.dataset.action;
      const note = container.querySelector(`[data-rep-note="${repId}"]`)?.value.trim() || "";
      try {
        await api.resolveReport(repId, { action, admin_note: note });
        actions.showToast(action === "remove_job" ? "Job removed and report closed." : "Report dismissed.");
        await actions.refreshAdminData();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });

  container.querySelectorAll("[data-mod-feature]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const jobId = Number(btn.dataset.modFeature);
      const isFeatured = btn.dataset.featured === "1";
      try {
        await api.moderateJob(jobId, { is_featured: isFeatured });
        actions.showToast(isFeatured ? "Job marked as Featured." : "Removed from Featured.");
        await actions.refreshAdminData();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });

  container.querySelectorAll("[data-mod-status]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const jobId = Number(btn.dataset.modStatus);
      const nextStatus = btn.dataset.status;
      try {
        await api.moderateJob(jobId, { status: nextStatus });
        actions.showToast(`Job status updated to ${nextStatus}.`);
        await actions.refreshAdminData();
      } catch (err) {
        actions.showToast(err.message, true);
      }
    });
  });
}
