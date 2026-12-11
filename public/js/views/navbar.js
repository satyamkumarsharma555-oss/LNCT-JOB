/**
 * Responsive navigation bar for LMT JOBS.
 */

import { escapeHtml } from "../utils/formatters.js";
import { icon } from "../utils/icons.js";

function getNavItemsForRole(user) {
  if (!user) {
    return [{ view: "landing", label: "Browse Jobs" }];
  }
  if (user.role === "job_seeker") {
    return [
      { view: "landing", label: "Home" },
      { view: "seeker", tab: "feed", label: "Smart Feed" },
      { view: "seeker", tab: "profile", label: "Profile Builder" },
      { view: "seeker", tab: "tracker", label: "Saved & Tracker" },
    ];
  }
  if (user.role === "employer") {
    return [
      { view: "landing", label: "Job Board" },
      { view: "employer", tab: "jobs", label: "Post & Manage Jobs" },
      { view: "employer", tab: "ats", label: "Applicants (ATS)" },
      { view: "employer", tab: "company", label: "Company Profile" },
    ];
  }
  return [
    { view: "landing", label: "Job Board" },
    { view: "admin", tab: "analytics", label: "Analytics" },
    { view: "admin", tab: "employers", label: "Verify Employers" },
    { view: "admin", tab: "reports", label: "Moderation" },
  ];
}

function getRoleLabel(role) {
  if (role === "job_seeker") return "Job Seeker";
  if (role === "employer") return "Employer";
  if (role === "admin") return "Admin";
  return "";
}

export function renderNavbar(container, state, actions) {
  const { user, currentView, dashboardTab, mobileMenuOpen, theme } = state;
  const items = getNavItemsForRole(user);
  const isDark = theme === "dark";
  const themeBtnHtml = `
    <button
      type="button"
      class="theme-toggle-btn"
      id="theme-toggle-btn"
      aria-label="Switch to ${isDark ? "light" : "dark"} mode"
      aria-pressed="${isDark ? "true" : "false"}"
      title="Switch to ${isDark ? "Light" : "Dark"} mode"
    >
      ${isDark ? icon("sun") : icon("moon")}
      <span>${isDark ? "Light" : "Dark"}</span>
    </button>
  `;

  const renderLink = (item) => {
    const isActive =
      currentView === item.view && (!item.tab || item.tab === dashboardTab);
    return `
      <button
        type="button"
        class="nav-link ${isActive ? "active" : ""}"
        data-nav-view="${item.view}"
        ${item.tab ? `data-nav-tab="${item.tab}"` : ""}
      >
        ${escapeHtml(item.label)}
      </button>
    `;
  };

  container.innerHTML = `
    <nav class="navbar" aria-label="Primary Navigation">
      <div class="container navbar-inner">
        <a href="#landing" class="brand-lockup" data-nav-view="landing" aria-label="LMT JOBS Home">
          <span class="brand-badge">LMT</span>
          <span class="brand-text">JOBS</span>
        </a>

        <div class="nav-links-desktop">
          ${items.map(renderLink).join("")}
        </div>

        <div class="nav-actions-desktop">
          ${themeBtnHtml}
          ${
            user
              ? `
              <span class="badge badge-navy">${escapeHtml(getRoleLabel(user.role))}</span>
              <span style="font-size:0.88rem;font-weight:600;color:var(--text-heading);">
                ${escapeHtml(user.full_name)}
              </span>
              <button type="button" class="btn btn-secondary btn-sm" id="nav-logout-btn">Sign Out</button>
            `
              : `
              <button type="button" class="btn btn-ghost btn-sm" id="nav-login-btn">Sign In</button>
              <button type="button" class="btn btn-primary btn-sm" id="nav-register-btn">Get Started</button>
            `
          }
        </div>

        <div class="mobile-menu-btn" style="align-items:center;gap:0.45rem;">
          <button
            type="button"
            class="icon-btn"
            id="mobile-theme-toggle-btn"
            aria-label="Switch to ${isDark ? "light" : "dark"} mode"
            title="Switch to ${isDark ? "Light" : "Dark"} mode"
          >
            ${isDark ? icon("sun") : icon("moon")}
          </button>
          <button
            type="button"
            class="icon-btn"
            id="mobile-menu-toggle"
            aria-label="Toggle navigation menu"
            aria-expanded="${mobileMenuOpen ? "true" : "false"}"
          >
            ${mobileMenuOpen ? icon("x") : icon("menu")}
          </button>
        </div>
      </div>

      ${
        mobileMenuOpen
          ? `
        <div class="mobile-drawer">
          ${items.map(renderLink).join("")}
          <hr style="border:none;border-top:1px solid var(--border-light);margin:0.4rem 0;" />
          ${
            user
              ? `
              <div style="display:flex;align-items:center;justify-content:space-between;padding:0.25rem 0.5rem;">
                <div>
                  <div style="font-weight:700;font-size:0.9rem;">${escapeHtml(user.full_name)}</div>
                  <div style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(getRoleLabel(user.role))}</div>
                </div>
                <button type="button" class="btn btn-secondary btn-sm" id="mobile-logout-btn">Sign Out</button>
              </div>
            `
              : `
              <div style="display:flex;gap:0.5rem;">
                <button type="button" class="btn btn-secondary btn-sm" style="flex:1;" id="mobile-login-btn">Sign In</button>
                <button type="button" class="btn btn-primary btn-sm" style="flex:1;" id="mobile-register-btn">Get Started</button>
              </div>
            `
          }
        </div>
      `
          : ""
      }
    </nav>
  `;

  container.querySelectorAll("[data-nav-view]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.preventDefault();
      actions.navigate(el.dataset.navView, el.dataset.navTab || null);
    });
  });

  container.querySelector("#theme-toggle-btn")?.addEventListener("click", () => {
    actions.toggleTheme();
  });
  container.querySelector("#mobile-theme-toggle-btn")?.addEventListener("click", () => {
    actions.toggleTheme();
  });

  container.querySelector("#mobile-menu-toggle")?.addEventListener("click", () => {
    actions.toggleMobileMenu();
  });

  container.querySelector("#nav-login-btn")?.addEventListener("click", () => actions.openAuth("login"));
  container.querySelector("#mobile-login-btn")?.addEventListener("click", () => actions.openAuth("login"));
  container.querySelector("#nav-register-btn")?.addEventListener("click", () => actions.openAuth("register"));
  container.querySelector("#mobile-register-btn")?.addEventListener("click", () => actions.openAuth("register"));
  container.querySelector("#nav-logout-btn")?.addEventListener("click", () => actions.logout());
  container.querySelector("#mobile-logout-btn")?.addEventListener("click", () => actions.logout());
}
