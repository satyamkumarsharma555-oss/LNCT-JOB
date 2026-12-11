/**
 * Client-side form validation helpers for instant UX feedback.
 */

const EMAIL_RE = /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/;

export function validateEmail(email) {
  return EMAIL_RE.test(String(email || "").trim());
}

export function validateResumeFile(file) {
  if (!file) return "Please select a resume file.";
  const name = file.name.toLowerCase();
  if (!name.endsWith(".pdf") && !name.endsWith(".docx")) {
    return "Only .pdf and .docx resumes are supported.";
  }
  if (file.size > 5 * 1024 * 1024) {
    return "Resume must be 5 MB or smaller.";
  }
  if (file.size === 0) {
    return "Resume file cannot be empty.";
  }
  return "";
}

export function validateJobForm(data) {
  const errors = {};
  if (!data.title || data.title.trim().length < 3) {
    errors.title = "Role title must be at least 3 characters.";
  }
  if (!data.department || data.department.trim().length < 2) {
    errors.department = "Department is required.";
  }
  if (!data.location || data.location.trim().length < 2) {
    errors.location = "Location is required.";
  }
  const minSal = Number(data.salary_min_lpa);
  const maxSal = Number(data.salary_max_lpa);
  if (!(minSal > 0) || !(maxSal > 0)) {
    errors.salary_min_lpa = "Enter valid positive LPA values.";
  } else if (minSal > maxSal) {
    errors.salary_max_lpa = "Max LPA must be greater than or equal to Min LPA.";
  }
  const minExp = Number(data.experience_min);
  const maxExp = Number(data.experience_max);
  if (Number.isNaN(minExp) || Number.isNaN(maxExp) || minExp < 0 || maxExp < minExp) {
    errors.experience_min = "Provide a valid experience range.";
  }
  if (!Array.isArray(data.skills) || data.skills.length < 1) {
    errors.skills = "Add at least 1 required skill.";
  }
  const plainText = (data.description_html || "").replace(/<[^>]+>/g, " ").trim();
  if (plainText.length < 30) {
    errors.description_html = "Job description must be at least 30 characters.";
  }
  return errors;
}

export function validateCompanyForm(data) {
  const errors = {};
  if (!data.company_name || data.company_name.trim().length < 2) {
    errors.company_name = "Company name must be at least 2 characters.";
  }
  if (!data.bio || data.bio.trim().length < 20) {
    errors.bio = "Company bio must be at least 20 characters.";
  }
  if (!data.industry || data.industry.trim().length < 2) {
    errors.industry = "Industry is required.";
  }
  if (data.website && data.website.trim()) {
    try {
      const url = new URL(data.website.trim());
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        errors.website = "Website must start with http:// or https://.";
      }
    } catch {
      errors.website = "Enter a valid website URL (e.g. https://company.com).";
    }
  }
  return errors;
}
