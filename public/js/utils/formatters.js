/**
 * Formatting and HTML escaping helpers for LMT JOBS.
 */

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatSalaryLpa(minLpa, maxLpa) {
  const minVal = Number(minLpa);
  const maxVal = Number(maxLpa);
  if (Number.isNaN(minVal) || Number.isNaN(maxVal)) return "Competitive";
  const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  if (minVal === maxVal) return `${fmt(minVal)} LPA`;
  return `${fmt(minVal)} – ${fmt(maxVal)} LPA`;
}

export function formatRelativeDate(isoStr) {
  if (!isoStr) return "Recently";
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return "Recently";
  const diffMs = Date.now() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) return "Just now";
  if (diffHours < 24) return "Today";
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "1 day ago";
  if (diffDays < 30) return `${diffDays} days ago`;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function formatBytes(bytes) {
  const num = Number(bytes || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function getStatusBadgeClass(status) {
  switch (status) {
    case "Applied":
      return "badge-info";
    case "Under Review":
      return "badge-warning";
    case "Interview Scheduled":
      return "badge-teal";
    case "Offer":
      return "badge-success";
    case "Closed":
      return "badge-danger";
    case "verified":
      return "badge-success";
    case "pending":
      return "badge-warning";
    case "rejected":
      return "badge-danger";
    default:
      return "badge-neutral";
  }
}

export function computeProfileCompleteness(profile) {
  if (!profile) return 0;
  let score = 0;
  if (profile.headline?.trim()) score += 15;
  if (profile.location?.trim()) score += 10;
  if (profile.phone?.trim()) score += 10;
  if (Array.isArray(profile.skills) && profile.skills.length >= 2) score += 20;
  if (Array.isArray(profile.education) && profile.education.length >= 1) score += 15;
  if (Array.isArray(profile.experience) && profile.experience.length >= 1) score += 10;
  if (profile.has_resume) score += 20;
  return Math.min(100, score);
}

/**
 * Safely render server-sanitized rich text HTML while stripping any unexpected script nodes.
 */
export function safeRichHtml(rawHtml) {
  const template = document.createElement("template");
  template.innerHTML = rawHtml || "";
  template.content.querySelectorAll("script, style, iframe, object, embed").forEach((el) => el.remove());
  template.content.querySelectorAll("*").forEach((el) => {
    [...el.attributes].forEach((attr) => el.removeAttribute(attr.name));
  });
  return template.innerHTML;
}
