const loginSection = document.getElementById("adminLoginSection");
const loginForm = document.getElementById("adminLoginForm");
const loginStatus = document.getElementById("adminLoginStatus");
const dashboard = document.getElementById("adminDashboard");
const dashboardStatus = document.getElementById("adminDashboardStatus");
const applicationList = document.getElementById("applicationList");
const loadMoreButton = document.getElementById("loadMoreApplications");
let csrfToken = "";
let nextOffset = 0;
let totalCount = 0;

const statusLabels = {
  submitted: "Submitted",
  in_review: "In review",
  accepted: "Accepted",
  declined: "Declined",
};

async function request(action, payload, query = {}) {
  const method = payload ? "POST" : "GET";
  const parameters = new URLSearchParams({ action, ...query });
  const response = await fetch(`/api/admin?${parameters}`, {
    method,
    credentials: "same-origin",
    headers: payload ? {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "X-CSRF-Token": csrfToken,
    } : { "Accept": "application/json" },
    body: payload ? JSON.stringify({ ...payload, action, csrfToken }) : undefined,
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) throw new Error(result.error || "The admin request could not be completed.");
  return result;
}

function appendText(parent, tag, className, value) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = value == null ? "" : String(value);
  parent.append(element);
  return element;
}

function safeLink(parent, label, value) {
  if (typeof value !== "string" || !value) return;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) return;
    const link = document.createElement("a");
    link.href = url.href;
    link.rel = "noopener noreferrer";
    link.target = "_blank";
    link.textContent = label;
    parent.append(link);
  } catch {
    return;
  }
}

function createApplicationCard(application) {
  const card = document.createElement("article");
  card.className = "application-card";
  appendText(card, "p", "editorial-kicker", `Application #${application.id} · ${statusLabels[application.status] || "Unknown"}`);
  appendText(card, "h3", "", application.full_name);
  appendText(card, "p", "application-meta", `${application.email} · ${application.studio_name} · ${application.city}, ${application.country}`);
  appendText(card, "p", "application-meta", `Craft: ${application.craft} · Submitted ${application.created_at}`);

  const links = document.createElement("p");
  links.className = "application-links";
  safeLink(links, "Open portfolio", application.portfolio);
  safeLink(links, "Open work samples", application.samples);
  card.append(links);

  appendText(card, "h4", "", "About the practice");
  appendText(card, "p", "application-copy", application.bio);
  appendText(card, "h4", "", "Why Legacies");
  appendText(card, "p", "application-copy", application.why_legacies);

  const controls = document.createElement("form");
  controls.className = "application-status-form";
  controls.dataset.currentStatus = application.status;
  const label = document.createElement("label");
  label.htmlFor = `application-status-${application.id}`;
  label.textContent = "Decision";
  const select = document.createElement("select");
  select.id = label.htmlFor;
  select.name = "status";
  select.required = true;
  for (const [value, text] of Object.entries(statusLabels)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    option.selected = value === application.status;
    select.append(option);
  }
  const id = document.createElement("input");
  id.type = "hidden";
  id.name = "applicationId";
  id.value = application.id;
  const save = document.createElement("button");
  save.className = "submit-btn";
  save.type = "submit";
  save.textContent = "Save decision";
  controls.append(label, select, id, save);
  card.append(controls);

  if (["accepted", "declined"].includes(application.status)) {
    const resend = document.createElement("button");
    resend.type = "button";
    resend.className = "application-retry-button";
    resend.dataset.applicationId = application.id;
    resend.dataset.notificationType = application.status;
    resend.textContent = `Send ${application.status} email again`;
    card.append(resend);
  }

  if (Array.isArray(application.notifications) && application.notifications.length) {
    appendText(card, "h4", "", "Email delivery");
    const notifications = document.createElement("ul");
    notifications.className = "application-notifications";
    for (const notification of application.notifications) {
      const item = document.createElement("li");
      appendText(item, "span", "", `${notification.notification_type.replaceAll("_", " ")}: ${notification.delivery_status}`);
      if (notification.delivery_status === "failed") {
        const retry = document.createElement("button");
        retry.type = "button";
        retry.className = "application-retry-button";
        retry.dataset.applicationId = application.id;
        retry.dataset.notificationType = notification.notification_type;
        retry.textContent = "Retry email";
        item.append(retry);
      }
      notifications.append(item);
    }
    card.append(notifications);
  }

  return card;
}

async function loadApplications(reset = true) {
  if (reset) {
    nextOffset = 0;
    applicationList.replaceChildren();
  }
  dashboardStatus.textContent = "Loading applications…";
  const result = await request("applications", undefined, { offset: String(nextOffset) });
  totalCount = result.totalCount;
  nextOffset = result.nextOffset;
  applicationList.append(...result.applications.map(createApplicationCard));
  loadMoreButton.hidden = nextOffset === null;
  dashboardStatus.textContent = totalCount
    ? `Showing ${applicationList.children.length} of ${totalCount} applications.`
    : "No applications have been submitted yet.";
}

function showDashboard() {
  loginSection.hidden = true;
  dashboard.hidden = false;
  loadApplications().catch(error => {
    dashboardStatus.textContent = error.message;
  });
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginStatus.textContent = "";
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const response = await fetch("/api/admin?action=login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ ...Object.fromEntries(new FormData(loginForm)), action: "login" }),
    });
    const result = await response.json();
    if (!response.ok || result.ok !== true) throw new Error(result.error || "Sign-in failed.");
    csrfToken = result.csrfToken;
    showDashboard();
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

applicationList.addEventListener("submit", async event => {
  const form = event.target.closest(".application-status-form");
  if (!form) return;
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(form));
  if (fields.status !== form.dataset.currentStatus && ["accepted", "declined"].includes(fields.status)
    && !window.confirm(`Set this application to ${statusLabels[fields.status].toLowerCase()} and email the applicant?`)) {
    return;
  }
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  dashboardStatus.textContent = "Saving application decision…";
  try {
    const result = await request("status", fields);
    dashboardStatus.textContent = result.notificationSent === false
      ? "The decision was saved, but its email could not be delivered. Retry it from Email delivery."
      : "Application decision saved.";
    await loadApplications();
  } catch (error) {
    dashboardStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

applicationList.addEventListener("click", async event => {
  const button = event.target.closest(".application-retry-button");
  if (!button) return;
  if (!window.confirm("Send this email to the applicant again?")) return;
  button.disabled = true;
  dashboardStatus.textContent = "Retrying email delivery…";
  try {
    const result = await request("resend", {
      applicationId: button.dataset.applicationId,
      notificationType: button.dataset.notificationType,
    });
    dashboardStatus.textContent = result.notificationSent
      ? "Email sent."
      : "Email delivery failed again. Check the Resend configuration and retry.";
    await loadApplications();
  } catch (error) {
    dashboardStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("refreshApplications").addEventListener("click", () => {
  loadApplications().catch(error => { dashboardStatus.textContent = error.message; });
});

loadMoreButton.addEventListener("click", () => {
  loadMoreButton.disabled = true;
  loadApplications(false)
    .catch(error => { dashboardStatus.textContent = error.message; })
    .finally(() => { loadMoreButton.disabled = false; });
});

document.getElementById("adminSignOut").addEventListener("click", async () => {
  try {
    await request("logout", {});
    csrfToken = "";
    dashboard.hidden = true;
    loginSection.hidden = false;
    loginStatus.textContent = "You have signed out.";
  } catch (error) {
    dashboardStatus.textContent = error.message;
  }
});

fetch("/api/admin?action=session", { credentials: "same-origin", headers: { "Accept": "application/json" } })
  .then(response => response.json().then(result => ({ response, result })))
  .then(({ response, result }) => {
    if (!response.ok || result.ok !== true) throw new Error(result.error || "Could not check the admin session.");
    if (result.authenticated) {
      csrfToken = result.csrfToken;
      showDashboard();
    }
  })
  .catch(error => {
    loginStatus.textContent = error.message;
  });
