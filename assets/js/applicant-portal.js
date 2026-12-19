const signInSection = document.getElementById("applicantSignInSection");
const loginForm = document.getElementById("applicantLoginForm");
const loginStatus = document.getElementById("applicantLoginStatus");
const recoveryForm = document.getElementById("applicantRecoveryForm");
const recoveryStatus = document.getElementById("applicantRecoveryStatus");
const credentialSection = document.getElementById("applicantCredentialSection");
const credentialForm = document.getElementById("applicantCredentialForm");
const credentialStatus = document.getElementById("applicantCredentialStatus");
const progressSection = document.getElementById("applicantProgressSection");
const progressStatus = document.getElementById("applicantProgressStatus");
const applicationsContainer = document.getElementById("applicantApplications");
const url = new URL(location.href);
let csrfToken = "";
let linkToken = url.searchParams.get("token");
let linkPurpose = url.searchParams.get("purpose") === "reset" ? "reset" : "activate";

if (linkToken) {
  history.replaceState(null, "", location.pathname);
  signInSection.hidden = true;
  credentialSection.hidden = false;
  document.getElementById("applicantCredentialTitle").textContent = linkPurpose === "reset" ? "Reset your password" : "Set your password";
  document.getElementById("applicantCredentialButton").textContent = linkPurpose === "reset" ? "Reset password" : "Save password";
}

async function request(action, payload, authenticated = false) {
  const response = await fetch(`/api/applicant?action=${encodeURIComponent(action)}`, {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      ...(authenticated ? { "X-CSRF-Token": csrfToken } : {}),
    },
    body: JSON.stringify({ ...payload, action, ...(authenticated ? { csrfToken } : {}) }),
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) throw new Error(result.error || "The request could not be completed.");
  return result;
}

function appendText(parent, tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text == null ? "" : String(text);
  parent.append(element);
  return element;
}

function renderApplication(application) {
  const card = document.createElement("article");
  card.className = "application-card applicant-progress-card";
  const title = appendText(card, "p", "editorial-kicker", `Application #${application.id}`);
  title.setAttribute("aria-label", `Application number ${application.id}`);

  if (application.status === "declined") {
    appendText(card, "h2", "", "Decision shared");
    appendText(card, "p", "application-copy", "Your application is not moving forward at this time. Thank you for sharing your practice with us.");
    appendText(card, "p", "application-meta", `Last updated ${application.updated_at}`);
    return card;
  }

  appendText(card, "h2", "", application.status === "accepted" ? "Accepted for the next stage" : "Your application journey");
  appendText(card, "p", "application-meta", `Submitted ${application.created_at} · Updated ${application.updated_at}`);

  const labels = ["Application received", "Under review", "Decision"];
  const activeStage = application.status === "submitted" ? 0 : application.status === "in_review" ? 1 : 2;
  const track = document.createElement("ol");
  track.className = "application-progress-track";
  labels.forEach((label, index) => {
    const item = document.createElement("li");
    if (index < activeStage) item.dataset.state = "complete";
    if (index === activeStage) {
      item.dataset.state = "current";
      item.setAttribute("aria-current", "step");
    }
    appendText(item, "span", "application-progress-marker", index < activeStage ? "✓" : String(index + 1));
    appendText(item, "span", "application-progress-label", label);
    track.append(item);
  });
  card.append(track);
  appendText(
    card,
    "p",
    "application-copy",
    application.status === "accepted"
      ? "Your application has been accepted. We will be in touch by email about the next steps."
      : application.status === "in_review"
        ? "Our team is reviewing your application. We will email you when there is a decision."
        : "Your application has been received. Our team will email you when there is an update."
  );
  return card;
}

async function loadProgress() {
  progressStatus.textContent = "Loading your progress…";
  const response = await fetch("/api/applicant?action=progress", {
    credentials: "same-origin",
    headers: { "Accept": "application/json" },
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) throw new Error(result.error || "Your progress could not be loaded.");
  applicationsContainer.replaceChildren(...result.applications.map(renderApplication));
  progressStatus.textContent = result.applications.length
    ? `${result.applications.length} application${result.applications.length === 1 ? "" : "s"} found.`
    : "No applications are linked to this account yet.";
  signInSection.hidden = true;
  credentialSection.hidden = true;
  progressSection.hidden = false;
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  loginStatus.textContent = "";
  const button = loginForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await request("login", Object.fromEntries(new FormData(loginForm)));
    csrfToken = result.csrfToken;
    await loadProgress();
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

recoveryForm.addEventListener("submit", async event => {
  event.preventDefault();
  recoveryStatus.textContent = "";
  const button = recoveryForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const result = await request("recover", Object.fromEntries(new FormData(recoveryForm)));
    recoveryStatus.textContent = result.message;
  } catch (error) {
    recoveryStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

credentialForm.addEventListener("submit", async event => {
  event.preventDefault();
  credentialStatus.textContent = "";
  const button = credentialForm.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const action = linkPurpose === "reset" ? "reset" : "activate";
    const result = await request(action, {
      token: linkToken,
      password: new FormData(credentialForm).get("password"),
    });
    csrfToken = result.csrfToken;
    linkToken = null;
    await loadProgress();
  } catch (error) {
    credentialStatus.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

document.getElementById("applicantSignOut").addEventListener("click", async () => {
  try {
    await request("logout", {}, true);
    csrfToken = "";
    progressSection.hidden = true;
    signInSection.hidden = false;
    loginStatus.textContent = "You have signed out.";
  } catch (error) {
    progressStatus.textContent = error.message;
  }
});

document.getElementById("backToApplicantSignIn").addEventListener("click", () => {
  linkToken = null;
  credentialSection.hidden = true;
  signInSection.hidden = false;
});

if (!linkToken) {
  fetch("/api/applicant?action=session", { credentials: "same-origin", headers: { "Accept": "application/json" } })
    .then(response => response.json().then(result => ({ response, result })))
    .then(async ({ response, result }) => {
      if (!response.ok || result.ok !== true) throw new Error(result.error || "Could not check your account.");
      if (result.authenticated) {
        csrfToken = result.csrfToken;
        await loadProgress();
      }
    })
    .catch(error => {
      loginStatus.textContent = error.message;
    });
}
