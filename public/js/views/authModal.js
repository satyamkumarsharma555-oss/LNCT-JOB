/**
 * Authentication Modal (Login, Register with RBAC role choice, and 1-Click Demo Login).
 */

import { api } from "../api.js";
import { escapeHtml } from "../utils/formatters.js";
import { icon } from "../utils/icons.js";
import { validateEmail } from "../utils/validators.js";

const DEMO_ACCOUNTS = [
  { label: "Job Seeker (Aarav)", email: "aarav.sharma@example.com", pass: "Seeker@123", badge: "Job Seeker" },
  { label: "Verified Employer (NexaCloud)", email: "hr@nexacloud.in", pass: "Employer@123", badge: "Employer" },
  { label: "Pending Employer (OrbitLabs)", email: "founder@orbitlabs.io", pass: "Employer@123", badge: "Pending" },
  { label: "Platform Admin", email: "admin@lmtjobs.com", pass: "Admin@123", badge: "Admin" },
];

export function renderAuthModal(root, modalState, actions) {
  const mode = modalState.mode || "login";
  let selectedRole = modalState.role || "job_seeker";

  const draw = (errors = {}, serverError = "", values = {}) => {
    root.innerHTML = `
      <div class="modal-backdrop" id="auth-backdrop">
        <div class="modal-panel modal-sm" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
          <div class="modal-header">
            <div>
              <h2 class="modal-title" id="auth-modal-title">
                ${mode === "login" ? "Sign in to LMT JOBS" : "Create your LMT JOBS account"}
              </h2>
              <p style="margin:0.2rem 0 0;font-size:0.84rem;color:var(--text-muted);">
                ${
                  mode === "login"
                    ? "Access your Job Seeker, Employer, or Admin dashboard."
                    : "Zero placement fees for candidates. Direct employer hiring."
                }
              </p>
            </div>
            <button type="button" class="icon-btn" id="close-auth-modal" aria-label="Close modal">
              ${icon("x")}
            </button>
          </div>

          <div style="display:flex;gap:0.5rem;margin-bottom:1rem;">
            <button type="button" class="btn btn-sm ${mode === "login" ? "btn-navy" : "btn-secondary"}" style="flex:1;" id="switch-to-login">
              Sign In
            </button>
            <button type="button" class="btn btn-sm ${mode === "register" ? "btn-navy" : "btn-secondary"}" style="flex:1;" id="switch-to-register">
              Create Account
            </button>
          </div>

          ${
            serverError
              ? `<div class="badge badge-danger" style="width:100%;padding:0.6rem 0.8rem;border-radius:var(--radius-sm);margin-bottom:0.85rem;">${escapeHtml(serverError)}</div>`
              : ""
          }

          <form id="auth-form" class="form-grid" novalidate>
            ${
              mode === "register"
                ? `
                <div class="field">
                  <label class="field-label">I am joining as <span class="req">*</span></label>
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.5rem;">
                    <button type="button" class="btn btn-sm ${selectedRole === "job_seeker" ? "btn-primary" : "btn-secondary"}" data-pick-role="job_seeker">
                      Job Seeker
                    </button>
                    <button type="button" class="btn btn-sm ${selectedRole === "employer" ? "btn-primary" : "btn-secondary"}" data-pick-role="employer">
                      Employer
                    </button>
                  </div>
                </div>

                <div class="field">
                  <label class="field-label" for="auth-name">Full Name <span class="req">*</span></label>
                  <input class="input ${errors.full_name ? "has-error" : ""}" id="auth-name" name="full_name" value="${escapeHtml(values.full_name || "")}" placeholder="e.g. Meera Krishnan" required />
                  ${errors.full_name ? `<span class="field-error">${escapeHtml(errors.full_name)}</span>` : ""}
                </div>

                ${
                  selectedRole === "employer"
                    ? `
                    <div class="field">
                      <label class="field-label" for="auth-company">Company Name <span class="req">*</span></label>
                      <input class="input ${errors.company_name ? "has-error" : ""}" id="auth-company" name="company_name" value="${escapeHtml(values.company_name || "")}" placeholder="e.g. Zenith Tech Pvt Ltd" required />
                      ${errors.company_name ? `<span class="field-error">${escapeHtml(errors.company_name)}</span>` : ""}
                    </div>
                  `
                    : ""
                }
              `
                : ""
            }

            <div class="field">
              <label class="field-label" for="auth-email">Email Address <span class="req">*</span></label>
              <input class="input ${errors.email ? "has-error" : ""}" type="email" id="auth-email" name="email" value="${escapeHtml(values.email || "")}" placeholder="you@example.com" required />
              ${errors.email ? `<span class="field-error">${escapeHtml(errors.email)}</span>` : ""}
            </div>

            <div class="field">
              <label class="field-label" for="auth-password">Password <span class="req">*</span></label>
              <input class="input ${errors.password ? "has-error" : ""}" type="password" id="auth-password" name="password" placeholder="${mode === "register" ? "Minimum 8 characters" : "Enter your password"}" required />
              ${errors.password ? `<span class="field-error">${escapeHtml(errors.password)}</span>` : ""}
            </div>

            <button type="submit" class="btn btn-primary btn-lg" id="auth-submit-btn">
              ${mode === "login" ? "Sign In" : "Create Account"}
            </button>
          </form>

          <div style="margin-top:1.25rem;padding-top:1rem;border-top:1px solid var(--border-light);">
            <div style="font-size:0.78rem;font-weight:700;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.04em;margin-bottom:0.55rem;">
              Quick Demo Sign-In (Test All Roles)
            </div>
            <div style="display:grid;grid-template-columns:1fr;gap:0.4rem;">
              ${DEMO_ACCOUNTS.map(
                (acc, idx) => `
                <button type="button" class="btn btn-secondary btn-sm" style="justify-content:space-between;" data-demo-idx="${idx}">
                  <span>${escapeHtml(acc.label)}</span>
                  <span class="badge badge-teal">${escapeHtml(acc.badge)}</span>
                </button>
              `
              ).join("")}
            </div>
          </div>
        </div>
      </div>
    `;

    root.querySelector("#close-auth-modal")?.addEventListener("click", actions.closeModal);
    root.querySelector("#auth-backdrop")?.addEventListener("click", (e) => {
      if (e.target.id === "auth-backdrop") actions.closeModal();
    });
    root.querySelector("#switch-to-login")?.addEventListener("click", () => {
      actions.openAuth("login");
    });
    root.querySelector("#switch-to-register")?.addEventListener("click", () => {
      actions.openAuth("register");
    });

    root.querySelectorAll("[data-pick-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedRole = btn.dataset.pickRole;
        draw({}, "", {
          full_name: root.querySelector("#auth-name")?.value || "",
          email: root.querySelector("#auth-email")?.value || "",
        });
      });
    });

    root.querySelectorAll("[data-demo-idx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const acc = DEMO_ACCOUNTS[Number(btn.dataset.demoIdx)];
        try {
          const res = await api.login({ email: acc.email, password: acc.pass });
          actions.onAuthSuccess(res.user);
        } catch (err) {
          draw({}, err.message);
        }
      });
    });

    root.querySelector("#auth-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.target;
      const valuesNow = {
        full_name: form.full_name?.value?.trim() || "",
        company_name: form.company_name?.value?.trim() || "",
        email: form.email.value.trim(),
        password: form.password.value,
        role: selectedRole,
      };

      const clientErrors = {};
      if (!validateEmail(valuesNow.email)) clientErrors.email = "Enter a valid email address.";
      if (mode === "register") {
        if (valuesNow.full_name.length < 2) clientErrors.full_name = "Full name is required.";
        if (valuesNow.password.length < 8) clientErrors.password = "Password must be at least 8 characters.";
        if (selectedRole === "employer" && valuesNow.company_name.length < 2) {
          clientErrors.company_name = "Company name is required.";
        }
      } else if (!valuesNow.password) {
        clientErrors.password = "Password is required.";
      }

      if (Object.keys(clientErrors).length > 0) {
        draw(clientErrors, "", valuesNow);
        return;
      }

      const btn = root.querySelector("#auth-submit-btn");
      btn.disabled = true;
      btn.textContent = mode === "login" ? "Signing in..." : "Creating account...";
      try {
        const res =
          mode === "login"
            ? await api.login({ email: valuesNow.email, password: valuesNow.password })
            : await api.register(valuesNow);
        actions.onAuthSuccess(res.user);
      } catch (err) {
        draw(err.fieldErrors || {}, err.message, valuesNow);
      }
    });
  };

  draw();
}
