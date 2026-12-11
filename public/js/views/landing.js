/**
 * Public / Landing Page view for LMT JOBS.
 */

import { escapeHtml } from "../utils/formatters.js";
import { icon } from "../utils/icons.js";
import { bindJobCardEvents, renderJobCard } from "./jobCard.js";

const QUICK_CATEGORIES = [
  "IT & Software",
  "Marketing",
  "Finance",
  "Fresher Jobs",
  "Remote",
];

export function renderLanding(container, state, actions) {
  const { landingFilters, landingJobs, landingLoading, user } = state;
  const hasActiveFilter =
    landingFilters.q ||
    landingFilters.location ||
    landingFilters.remote ||
    landingFilters.category;

  container.innerHTML = `
    <section class="hero">
      <div class="container hero-content">
        <div class="hero-eyebrow">
          ${icon("shieldCheck")}
          <span>Direct Hiring · Verified Companies Only</span>
        </div>

        <h1 class="hero-title">
          Find Verified Roles That Match Your <span>Ambition</span>
        </h1>
        <p class="hero-subtitle">
          Discover vetted full-time, remote, hybrid, and fresher opportunities across India's fastest-growing teams — transparent LPA packages and direct employer tracking.
        </p>

        <form id="hero-search-form" class="dual-search" role="search">
          <div class="search-segment">
            ${icon("search")}
            <input
              type="text"
              id="hero-q"
              name="q"
              value="${escapeHtml(landingFilters.q)}"
              placeholder="Job title, skill, or company (e.g. React, Python, Finance)"
              aria-label="Job Title or Keywords"
            />
          </div>

          <div class="search-segment">
            ${icon("mapPin")}
            <input
              type="text"
              id="hero-location"
              name="location"
              value="${escapeHtml(landingFilters.location)}"
              placeholder="City or state (e.g. Bengaluru, Mumbai)"
              aria-label="Location"
            />
          </div>

          <button
            type="button"
            id="hero-remote-toggle"
            class="remote-toggle ${landingFilters.remote ? "active" : ""}"
            aria-pressed="${landingFilters.remote ? "true" : "false"}"
          >
            <span>${landingFilters.remote ? "✓ Remote Only" : "Remote"}</span>
          </button>

          <button type="submit" class="btn btn-primary btn-lg">
            Search Jobs
          </button>
        </form>

        <div class="quick-tags" aria-label="Quick Filter Categories">
          <span class="quick-tags-label">Popular:</span>
          ${QUICK_CATEGORIES.map(
            (cat) => `
              <button
                type="button"
                class="quick-tag-btn ${landingFilters.category === cat ? "active" : ""}"
                data-category="${escapeHtml(cat)}"
              >
                ${escapeHtml(cat)}
              </button>
            `
          ).join("")}
          ${
            hasActiveFilter
              ? `<button type="button" class="quick-tag-btn" id="clear-landing-filters">Clear Filters ✕</button>`
              : ""
          }
        </div>
      </div>
    </section>

    <div class="container trust-banner-wrap">
      <div class="trust-banner">
        <div class="trust-main">
          <div class="trust-icon">${icon("shieldCheck")}</div>
          <div>
            <p class="trust-title">100% Verified Employers — Zero Placement Fees for Candidates.</p>
            <p class="trust-sub">Every company profile undergoes manual verification by the LMT Trust &amp; Safety team before receiving a Verified badge.</p>
          </div>
        </div>
        <div class="trust-stats">
          <span>✓ Direct ATS Pipeline</span>
          <span>✓ Transparent LPA</span>
          <span>✓ Free Resume Tools</span>
        </div>
      </div>
    </div>

    <section class="section">
      <div class="container">
        <div class="section-header">
          <div>
            <h2 class="section-title">
              ${hasActiveFilter ? "Matching Opportunities" : "Featured Jobs"}
            </h2>
            <p class="section-sub">
              ${
                landingLoading
                  ? "Loading opportunities..."
                  : `${landingJobs.length} verified ${landingJobs.length === 1 ? "opening" : "openings"} available`
              }
            </p>
          </div>
          ${
            !user
              ? `<button type="button" class="btn btn-secondary btn-sm" id="landing-cta-dash">Sign In for Smart Match &amp; Tracker</button>`
              : user.role === "job_seeker"
              ? `<button type="button" class="btn btn-secondary btn-sm" id="landing-go-feed">Open Advanced Filters →</button>`
              : ""
          }
        </div>

        ${
          landingLoading
            ? `<div class="card card-pad" style="text-align:center;color:var(--text-muted);">Searching LMT JOBS listings...</div>`
            : landingJobs.length === 0
            ? `
              <div class="empty-state">
                <h3>No matching jobs found</h3>
                <p>Try clearing a keyword, switching off the remote toggle, or browsing all featured roles.</p>
                <button type="button" class="btn btn-primary btn-sm" id="empty-reset-btn">Show All Featured Jobs</button>
              </div>
            `
            : `
              <div class="jobs-grid" id="landing-jobs-grid">
                ${landingJobs.map((job) => renderJobCard(job, user)).join("")}
              </div>
            `
        }
      </div>
    </section>
  `;

  const form = container.querySelector("#hero-search-form");
  const qInput = container.querySelector("#hero-q");
  const locInput = container.querySelector("#hero-location");

  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    actions.updateLandingFilters({
      q: qInput.value.trim(),
      location: locInput.value.trim(),
    });
  });

  // Fast live filtering as user types (debounced in app.js)
  qInput?.addEventListener("input", () => {
    actions.debouncedLandingSearch({
      q: qInput.value.trim(),
      location: locInput.value.trim(),
    });
  });

  locInput?.addEventListener("input", () => {
    actions.debouncedLandingSearch({
      q: qInput.value.trim(),
      location: locInput.value.trim(),
    });
  });

  container.querySelector("#hero-remote-toggle")?.addEventListener("click", () => {
    actions.updateLandingFilters({ remote: !landingFilters.remote });
  });

  container.querySelectorAll("[data-category]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.category;
      actions.updateLandingFilters({
        category: landingFilters.category === cat ? "" : cat,
      });
    });
  });

  container.querySelector("#clear-landing-filters")?.addEventListener("click", () => {
    actions.resetLandingFilters();
  });

  container.querySelector("#empty-reset-btn")?.addEventListener("click", () => {
    actions.resetLandingFilters();
  });

  container.querySelector("#landing-cta-dash")?.addEventListener("click", () => {
    actions.openAuth("login");
  });

  container.querySelector("#landing-go-feed")?.addEventListener("click", () => {
    actions.navigate("seeker", "feed");
  });

  const grid = container.querySelector("#landing-jobs-grid");
  if (grid) {
    bindJobCardEvents(grid, actions);
  }
}
