/**
 * Centralized REST API client for LMT JOBS.
 */

class ApiError extends Error {
  constructor(message, status, fieldErrors = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

async function request(path, options = {}) {
  const config = {
    credentials: "same-origin",
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(options.headers || {}),
    },
    ...options,
  };

  const response = await fetch(path, config);
  const contentType = response.headers.get("Content-Type") || "";
  const isJson = contentType.includes("application/json");
  const data = isJson ? await response.json() : null;

  if (!response.ok) {
    throw new ApiError(
      data?.error || `Request failed (${response.status})`,
      response.status,
      data?.field_errors || {}
    );
  }
  return data;
}

export const api = {
  ApiError,

  // Auth
  me: () => request("/api/auth/me"),
  login: (payload) =>
    request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) }),
  register: (payload) =>
    request("/api/auth/register", { method: "POST", body: JSON.stringify(payload) }),
  logout: () => request("/api/auth/logout", { method: "POST" }),

  // Jobs (Public & Seeker)
  listJobs: (params = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        search.set(k, String(v));
      }
    });
    const qs = search.toString();
    return request(`/api/jobs${qs ? `?${qs}` : ""}`);
  },
  getJob: (jobId) => request(`/api/jobs/${jobId}`),
  applyToJob: (jobId, coverNote = "") =>
    request(`/api/jobs/${jobId}/apply`, {
      method: "POST",
      body: JSON.stringify({ cover_note: coverNote }),
    }),
  reportJob: (jobId, payload) =>
    request(`/api/jobs/${jobId}/report`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Seeker
  getSeekerProfile: () => request("/api/seeker/profile"),
  updateSeekerProfile: (payload) =>
    request("/api/seeker/profile", { method: "PUT", body: JSON.stringify(payload) }),
  uploadResume: (file) => {
    const form = new FormData();
    form.append("resume", file);
    return request("/api/seeker/resume", { method: "POST", body: form });
  },
  getSavedJobs: () => request("/api/seeker/saved"),
  toggleSavedJob: (jobId) =>
    request(`/api/seeker/saved/${jobId}`, { method: "POST" }),
  getSeekerApplications: () => request("/api/seeker/applications"),

  // Employer
  getEmployerProfile: () => request("/api/employer/profile"),
  updateEmployerProfile: (payload) =>
    request("/api/employer/profile", { method: "PUT", body: JSON.stringify(payload) }),
  getEmployerJobs: () => request("/api/employer/jobs"),
  createJob: (payload) =>
    request("/api/employer/jobs", { method: "POST", body: JSON.stringify(payload) }),
  updateJob: (jobId, payload) =>
    request(`/api/employer/jobs/${jobId}`, { method: "PUT", body: JSON.stringify(payload) }),
  getEmployerApplicants: (params = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        search.set(k, String(v));
      }
    });
    const qs = search.toString();
    return request(`/api/employer/applicants${qs ? `?${qs}` : ""}`);
  },
  updateApplicationAts: (appId, payload) =>
    request(`/api/employer/applications/${appId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Admin
  getAdminAnalytics: () => request("/api/admin/analytics"),
  getAdminEmployers: () => request("/api/admin/employers"),
  verifyEmployer: (userId, payload) =>
    request(`/api/admin/employers/${userId}/verify`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getAdminReports: () => request("/api/admin/reports"),
  resolveReport: (reportId, payload) =>
    request(`/api/admin/reports/${reportId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getAdminJobs: () => request("/api/admin/jobs"),
  moderateJob: (jobId, payload) =>
    request(`/api/admin/jobs/${jobId}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
};
