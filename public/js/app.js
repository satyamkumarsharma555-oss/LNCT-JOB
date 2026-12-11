/**
 * Main LMT JOBS frontend controller: State, Routing, Modals, and Toasts.
 */

import { api } from "./api.js";
import { renderAdminDashboard } from "./views/adminDash.js";
import { renderAuthModal } from "./views/authModal.js";
import { renderEmployerDashboard } from "./views/employerDash.js";
import { renderJobModal } from "./views/jobModal.js";
import { renderLanding } from "./views/landing.js";
import { renderNavbar } from "./views/navbar.js";
import { renderSeekerDashboard } from "./views/seekerDash.js";

const state = {
  theme: document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  user: null,
  currentView: "landing", // landing | seeker | employer | admin
  dashboardTab: null,
  mobileMenuOpen: false,
  modal: null, // { type: 'auth' | 'job', ... }

  // Public / Landing
  landingFilters: { q: "", location: "", remote: false, category: "" },
  landingJobs: [],
  landingLoading: true,

  // Job Seeker
  seekerProfile: null,
  seekerFilters: { q: "", exp_level: "", salary_min: "", job_type: "", date_posted: "" },
  seekerFeedJobs: [],
  seekerSaved: [],
  seekerApplications: [],

  // Employer
  employerProfile: null,
  employerJobs: [],
  employerApplicants: [],
  employerAtsFilters: { job_id: "", min_match: "", status: "", skill: "" },

  // Admin
  adminAnalytics: null,
  adminEmployers: [],
  adminReports: [],
  adminJobs: [],
};

let landingTimer = null;
let seekerTimer = null;
let employerAtsTimer = null;

const navbarRoot = document.getElementById("navbar-root");
const mainRoot = document.getElementById("main-root");
const modalRoot = document.getElementById("modal-root");
const toastRoot = document.getElementById("toast-root");

function showToast(message, isError = false) {
  const el = document.createElement("div");
  el.className = `toast ${isError ? "toast-error" : ""}`;
  el.textContent = message;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function defaultViewForRole(role) {
  if (role === "job_seeker") return { view: "seeker", tab: "feed" };
  if (role === "employer") return { view: "employer", tab: "jobs" };
  if (role === "admin") return { view: "admin", tab: "analytics" };
  return { view: "landing", tab: null };
}

function renderAll() {
  const activeEl = document.activeElement;
  const activeId = activeEl && mainRoot.contains(activeEl) ? activeEl.id : null;
  const selStart = activeEl && "selectionStart" in activeEl ? activeEl.selectionStart : null;
  const selEnd = activeEl && "selectionEnd" in activeEl ? activeEl.selectionEnd : null;

  renderNavbar(navbarRoot, state, actions);

  if (state.currentView === "seeker" && state.user?.role === "job_seeker") {
    renderSeekerDashboard(mainRoot, state, actions);
  } else if (state.currentView === "employer" && state.user?.role === "employer") {
    renderEmployerDashboard(mainRoot, state, actions);
  } else if (state.currentView === "admin" && state.user?.role === "admin") {
    renderAdminDashboard(mainRoot, state, actions);
  } else {
    state.currentView = "landing";
    renderLanding(mainRoot, state, actions);
  }

  if (activeId) {
    const restored = document.getElementById(activeId);
    if (restored) {
      restored.focus();
      if (selStart !== null && "setSelectionRange" in restored) {
        try {
          restored.setSelectionRange(selStart, selEnd ?? selStart);
        } catch {
          // Ignore for non-text inputs
        }
      }
    }
  }

  renderModal();
}

function renderModal() {
  if (!state.modal) {
    modalRoot.innerHTML = "";
    return;
  }
  if (state.modal.type === "auth") {
    renderAuthModal(modalRoot, state.modal, actions);
  } else if (state.modal.type === "job") {
    renderJobModal(modalRoot, state.modal, state.user, actions);
  }
}

async function fetchLandingJobs(silent = false) {
  if (!silent) {
    state.landingLoading = true;
    renderAll();
  }
  try {
    const f = state.landingFilters;
    const hasFilter = f.q || f.location || f.remote || f.category;
    const res = await api.listJobs({
      q: f.q,
      location: f.location,
      remote: f.remote ? "1" : "",
      category: f.category,
      featured: hasFilter ? "" : "1",
    });
    state.landingJobs = res.jobs || [];
  } catch (err) {
    showToast(err.message || "Failed to load jobs.", true);
  } finally {
    state.landingLoading = false;
    renderAll();
  }
}

async function refreshSeekerData() {
  if (state.user?.role !== "job_seeker") return;
  try {
    const [profRes, feedRes, savedRes, appsRes] = await Promise.all([
      api.getSeekerProfile(),
      api.listJobs(state.seekerFilters),
      api.getSavedJobs(),
      api.getSeekerApplications(),
    ]);
    state.seekerProfile = profRes.profile;
    state.seekerFeedJobs = feedRes.jobs || [];
    state.seekerSaved = savedRes.jobs || [];
    state.seekerApplications = appsRes.applications || [];
    renderAll();
  } catch (err) {
    showToast(err.message || "Could not refresh seeker workspace.", true);
  }
}

async function refreshEmployerData() {
  if (state.user?.role !== "employer") return;
  try {
    const [profRes, jobsRes, appsRes] = await Promise.all([
      api.getEmployerProfile(),
      api.getEmployerJobs(),
      api.getEmployerApplicants(state.employerAtsFilters),
    ]);
    state.employerProfile = profRes.profile;
    state.employerJobs = jobsRes.jobs || [];
    state.employerApplicants = appsRes.applicants || [];
    renderAll();
  } catch (err) {
    showToast(err.message || "Could not refresh employer workspace.", true);
  }
}

async function refreshAdminData() {
  if (state.user?.role !== "admin") return;
  try {
    const [analyticsRes, empRes, repRes, jobsRes] = await Promise.all([
      api.getAdminAnalytics(),
      api.getAdminEmployers(),
      api.getAdminReports(),
      api.getAdminJobs(),
    ]);
    state.adminAnalytics = analyticsRes.analytics;
    state.adminEmployers = empRes.employers || [];
    state.adminReports = repRes.reports || [];
    state.adminJobs = jobsRes.jobs || [];
    renderAll();
  } catch (err) {
    showToast(err.message || "Could not load admin analytics.", true);
  }
}

const actions = {
  showToast,

  toggleTheme() {
    const next = state.theme === "dark" ? "light" : "dark";
    state.theme = next;
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("lmt_theme", next);
    } catch {
      // Ignore storage failures
    }
    renderNavbar(navbarRoot, state, actions);
  },

  toggleMobileMenu() {
    state.mobileMenuOpen = !state.mobileMenuOpen;
    renderNavbar(navbarRoot, state, actions);
  },

  async navigate(view, tab = null) {
    state.mobileMenuOpen = false;
    if (view !== "landing" && !state.user) {
      actions.openAuth("login");
      return;
    }
    if (view === "seeker" && state.user?.role !== "job_seeker") {
      showToast("Job Seeker role required.", true);
      return;
    }
    if (view === "employer" && state.user?.role !== "employer") {
      showToast("Employer role required.", true);
      return;
    }
    if (view === "admin" && state.user?.role !== "admin") {
      showToast("Admin role required.", true);
      return;
    }

    state.currentView = view;
    state.dashboardTab = tab;
    window.location.hash = tab ? `${view}/${tab}` : view;
    renderAll();

    if (view === "landing") await fetchLandingJobs();
    if (view === "seeker") await refreshSeekerData();
    if (view === "employer") await refreshEmployerData();
    if (view === "admin") await refreshAdminData();
  },

  openAuth(mode = "login") {
    state.mobileMenuOpen = false;
    state.modal = { type: "auth", mode };
    renderModal();
  },

  openJobDetail(jobId, focusApply = false) {
    state.modal = { type: "job", jobId, focusApply };
    renderModal();
  },

  closeModal() {
    state.modal = null;
    renderModal();
  },

  async onAuthSuccess(user) {
    state.user = user;
    state.modal = null;
    showToast(`Signed in as ${user.full_name}`);
    const target = defaultViewForRole(user.role);
    await actions.navigate(target.view, target.tab);
  },

  async logout() {
    try {
      await api.logout();
    } finally {
      state.user = null;
      state.seekerProfile = null;
      state.employerProfile = null;
      state.adminAnalytics = null;
      state.currentView = "landing";
      state.dashboardTab = null;
      state.mobileMenuOpen = false;
      window.location.hash = "landing";
      showToast("Signed out.");
      await fetchLandingJobs();
    }
  },

  updateLandingFilters(patch) {
    state.landingFilters = { ...state.landingFilters, ...patch };
    fetchLandingJobs();
  },

  debouncedLandingSearch(patch) {
    state.landingFilters = { ...state.landingFilters, ...patch };
    clearTimeout(landingTimer);
    landingTimer = setTimeout(() => {
      fetchLandingJobs(true);
    }, 260);
  },

  resetLandingFilters() {
    state.landingFilters = { q: "", location: "", remote: false, category: "" };
    fetchLandingJobs();
  },

  async toggleSaveJob(jobId) {
    if (!state.user) {
      actions.openAuth("login");
      showToast("Sign in as a Job Seeker to save jobs.");
      return;
    }
    if (state.user.role !== "job_seeker") {
      showToast("Only Job Seekers can bookmark jobs.", true);
      return;
    }
    try {
      const res = await api.toggleSavedJob(jobId);
      showToast(res.saved ? "Job saved to your dashboard." : "Removed from saved jobs.");
      await actions.refreshCurrentView();
    } catch (err) {
      showToast(err.message, true);
    }
  },

  updateSeekerFilters(patch) {
    state.seekerFilters = { ...state.seekerFilters, ...patch };
    refreshSeekerData();
  },

  debouncedSeekerSearch(patch) {
    state.seekerFilters = { ...state.seekerFilters, ...patch };
    clearTimeout(seekerTimer);
    seekerTimer = setTimeout(() => refreshSeekerData(), 260);
  },

  resetSeekerFilters() {
    state.seekerFilters = { q: "", exp_level: "", salary_min: "", job_type: "", date_posted: "" };
    refreshSeekerData();
  },

  onSeekerProfileUpdated(profile) {
    state.seekerProfile = profile;
    if (state.user) state.user.profile = profile;
    refreshSeekerData();
  },

  onEmployerProfileUpdated(profile) {
    state.employerProfile = profile;
    if (state.user) state.user.profile = profile;
    refreshEmployerData();
  },

  updateEmployerAtsFilters(patch) {
    state.employerAtsFilters = { ...state.employerAtsFilters, ...patch };
    refreshEmployerData();
  },

  debouncedEmployerAtsSearch(patch) {
    state.employerAtsFilters = { ...state.employerAtsFilters, ...patch };
    clearTimeout(employerAtsTimer);
    employerAtsTimer = setTimeout(() => refreshEmployerData(), 260);
  },

  refreshEmployerData,
  refreshAdminData,

  async refreshCurrentView() {
    if (state.currentView === "seeker") await refreshSeekerData();
    else if (state.currentView === "employer") await refreshEmployerData();
    else if (state.currentView === "admin") await refreshAdminData();
    else await fetchLandingJobs();
  },
};

async function bootstrap() {
  try {
    const meRes = await api.me();
    state.user = meRes.user || null;
  } catch {
    state.user = null;
  }

  const hash = window.location.hash.replace(/^#/, "");
  const [viewPart, tabPart] = hash.split("/");
  if (state.user && (viewPart === "seeker" || viewPart === "employer" || viewPart === "admin")) {
    await actions.navigate(viewPart, tabPart || defaultViewForRole(state.user.role).tab);
  } else {
    await fetchLandingJobs();
  }
}

bootstrap();
