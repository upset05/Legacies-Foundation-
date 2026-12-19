import { timingSafeEqual } from "node:crypto";
import {
  createOpaqueToken,
  createSessionToken,
  isApplicationStatus,
  isValidPassword,
  renderBrandedEmail,
  sha256,
  validateApplicationInput,
  verifyPassword,
  verifySessionToken,
  hashPassword,
} from "./workflow-domain.js";

const SESSION_COOKIE = "__Host-legacies_session";
const SESSION_AGE_MS = 8 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const applicationEmailSubject = "We received your Legacies Global application";
const rateCounts = new Map();
const applicationNoticeTypes = new Set(["application_received", "admin_new_application", "accepted", "declined"]);

function respond(response, status, payload) {
  response.set("Cache-Control", "no-store");
  return response.status(status).json(payload);
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function getAction(request) {
  return String(request.query?.action ?? request.body?.action ?? (request.method === "GET" ? "session" : ""));
}

function getPool(pool) {
  if (!pool) throw new Error("Hostinger MySQL is not configured.");
  return pool;
}

function getCookie(request) {
  const cookies = String(request.headers?.cookie ?? "").split(";");
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator > 0 && cookie.slice(0, separator).trim() === SESSION_COOKIE) {
      try {
        return decodeURIComponent(cookie.slice(separator + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function getSession(request, env, expectedType) {
  const token = getCookie(request);
  const session = verifySessionToken(token, env.SESSION_SECRET);
  return session?.type === expectedType ? session : null;
}

function setSession(response, env, type, id, now) {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
  }
  const token = createSessionToken({ type, id }, env.SESSION_SECRET, now);
  const session = verifySessionToken(token, env.SESSION_SECRET, now);
  response.setHeader("Set-Cookie", `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_AGE_MS / 1000}; HttpOnly; Secure; SameSite=Lax`);
  return session.csrf;
}

function clearSession(response) {
  response.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
}

function validCsrf(request, session) {
  const supplied = request.get?.("X-CSRF-Token") ?? request.headers?.["x-csrf-token"] ?? request.body?.csrfToken;
  return Boolean(session && safeEqual(session.csrf, supplied));
}

function consumeRateLimit(key, limit = 10, now = Date.now()) {
  const current = rateCounts.get(key);
  if (current && now - current.startedAt < RATE_WINDOW_MS && current.count >= limit) return false;
  rateCounts.set(key, !current || now - current.startedAt >= RATE_WINDOW_MS
    ? { startedAt: now, count: 1 }
    : { ...current, count: current.count + 1 });
  if (rateCounts.size > 5000) {
    for (const [entry, value] of rateCounts) {
      if (now - value.startedAt >= RATE_WINDOW_MS) rateCounts.delete(entry);
    }
  }
  return true;
}

function requestIp(request) {
  return request.ip || request.socket?.remoteAddress || request.connection?.remoteAddress || "unknown";
}

async function sendResendEmail(env, message) {
  if (!env.RESEND_API_KEY || !env.RESEND_FROM) throw new Error("Resend environment is not configured.");
  const configuredSender = String(env.RESEND_FROM).trim();
  const senderAddress = configuredSender.match(/<([^<>]+)>/)?.[1] ?? configuredSender;
  if (!/^[^\s<>@]+@[^\s<>@]+$/.test(senderAddress)) {
    throw new Error("Resend sender address is invalid.");
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: `Legacies Global <${senderAddress}>`,
      to: [message.recipient],
      subject: message.subject,
      html: message.html,
      ...(message.replyTo ? { reply_to: message.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`Resend returned HTTP ${response.status}.`);
}

function notificationContent(application, type, token, env) {
  const baseUrl = String(env.BASE_URL || "https://legacies.global").replace(/\/+$/, "");
  const name = application.full_name;
  const email = application.email;
  let recipient;
  let subject;
  let heading;
  let message;
  let actionUrl = null;
  let actionLabel = null;

  if (type === "application_received") {
    recipient = email;
    subject = applicationEmailSubject;
    heading = "Your application is with us.";
    message = `Hello ${name},\n\nThank you for taking the time to introduce your practice to Legacies Global. We have received your application and our team will review it. We will email you when there is an update.`;
  } else if (type === "admin_new_application") {
    recipient = env.ADMIN_NOTIFICATION_EMAIL || "legacies@legacies.global";
    subject = "New Legacies Global partner application";
    heading = "A new partner application has arrived.";
    message = [
      `Application #${application.id}`,
      `Applicant: ${name}`,
      `Email: ${email}`,
      `Studio: ${application.studio_name}`,
      `Location: ${application.city}, ${application.country}`,
      `Craft: ${application.craft}`,
      `Portfolio: ${application.portfolio}`,
      `Bio: ${application.bio}`,
      `Why Legacies: ${application.why_legacies}`,
      `Samples: ${application.samples || "Not provided"}`,
      "",
      `Review applications at ${baseUrl}/admin`,
    ].join("\n");
    actionUrl = `${baseUrl}/admin`;
    actionLabel = "Review application";
  } else if (type === "accepted") {
    recipient = email;
    subject = applicationEmailSubject;
    heading = "We would love to continue the conversation.";
    message = `Hello ${name},\n\nWe are pleased to let you know that your application has been accepted for the next stage. ${token ? "Use the private link below to set up your applicant account and follow your onboarding progress." : "Sign in to your applicant account using the link below to follow your onboarding progress."}`;
    actionUrl = token
      ? `${baseUrl}/onboarding/progress?token=${encodeURIComponent(token)}`
      : `${baseUrl}/onboarding/progress`;
    actionLabel = "Open your onboarding";
  } else if (type === "declined") {
    recipient = email;
    subject = "An update on your Legacies Global application";
    heading = "Thank you for sharing your practice.";
    message = `Hello ${name},\n\nThank you for applying to work with Legacies Global and for sharing your work with us. After careful review, we are unable to move forward with this application at this time. We are grateful for your interest and wish you well in your work.`;
  } else {
    throw new Error("Unsupported application notification.");
  }

  return {
    recipient,
    subject,
    replyTo: type === "admin_new_application" ? email : null,
    html: renderBrandedEmail({ preheader: subject, heading, message, actionLabel, actionUrl }),
  };
}

async function issueApplicantToken(connection, applicantId, purpose, lifetimeSeconds = 86400) {
  await connection.execute(
    "UPDATE applicant_tokens SET used_at = UTC_TIMESTAMP() WHERE applicant_id = ? AND purpose = ? AND used_at IS NULL",
    [applicantId, purpose],
  );
  const token = createOpaqueToken();
  await connection.execute(
    `INSERT INTO applicant_tokens (applicant_id, token_hash, purpose, expires_at)
     VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL ${Number(lifetimeSeconds)} SECOND))`,
    [applicantId, token.hash, purpose],
  );
  return token.token;
}

async function inTransaction(pool, callback) {
  const connection = await getPool(pool).getConnection();
  try {
    await connection.beginTransaction();
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function recordNotification(pool, applicationId, type, message, sendEmail) {
  let status = "sent";
  let providerError = null;
  try {
    await sendEmail(message);
  } catch (error) {
    status = "failed";
    providerError = "Email delivery failed. Retry from the admin dashboard.";
    console.error(`Legacies email delivery failed for application ${applicationId} (${type}).`);
  }
  try {
    await getPool(pool).execute(
      `INSERT INTO email_notifications
        (application_id, notification_type, recipient, delivery_status, provider_error)
       VALUES (?, ?, ?, ?, ?)`,
      [applicationId, type, message.recipient, status, providerError],
    );
  } catch {
    console.error(`Legacies notification status could not be recorded for application ${applicationId} (${type}).`);
    return false;
  }
  return status === "sent";
}

async function recordPasswordReset(pool, accountId, email, name, token, env, sendEmail) {
  const baseUrl = String(env.BASE_URL || "https://legacies.global").replace(/\/+$/, "");
  const subject = "Reset your Legacies Global password";
  const html = renderBrandedEmail({
    preheader: subject,
    heading: "Reset your password.",
    message: `Hello ${name},\n\nWe received a request to reset the password for your Legacies Global applicant account. If you made this request, use the private link below. The link expires in one hour. If you did not ask for a reset, you can ignore this message.`,
    actionLabel: "Reset password",
    actionUrl: `${baseUrl}/onboarding/progress?token=${encodeURIComponent(token)}&purpose=reset`,
  });
  let status = "sent";
  let providerError = null;
  try {
    await sendEmail({ recipient: email, subject, html });
  } catch {
    status = "failed";
    providerError = "Email delivery failed.";
    console.error(`Legacies password reset email delivery failed for account ${accountId}.`);
  }
  await getPool(pool).execute(
    `INSERT INTO email_notifications
      (application_id, notification_type, recipient, delivery_status, provider_error)
     VALUES (NULL, 'password_reset', ?, ?, ?)`,
    [email, status, providerError],
  );
}

export function createWorkflowHandlers({
  pool = null,
  env = process.env,
  sendEmail = message => sendResendEmail(env, message),
  now = () => Date.now(),
} = {}) {
  async function application(request, response) {
    if (request.method !== "POST") {
      response.set("Allow", "POST");
      return respond(response, 405, { ok: false, error: "Use POST to submit an application." });
    }
    const data = validateApplicationInput(request.body, now());
    if (!data) return respond(response, 400, { ok: false, error: "Please check that all required fields are complete and valid." });
    if (!consumeRateLimit(`application:${requestIp(request)}`, 5, now())) {
      return respond(response, 429, { ok: false, error: "Too many applications were submitted from this connection. Please try again later." });
    }

    try {
      const applicationRecord = await inTransaction(pool, async connection => {
        const [result] = await connection.execute(
          `INSERT INTO applications
            (full_name, email, country, city, studio_name, craft, portfolio, bio, why_legacies, samples)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [data.fullName, data.email, data.country, data.city, data.studioName, data.craft, data.portfolio, data.bio, data.whyLegacies, data.samples],
        );
        return { ...data, id: result.insertId, status: "submitted" };
      });

      const sent = await Promise.all([
        recordNotification(pool, applicationRecord.id, "application_received", notificationContent(applicationRecord, "application_received", null, env), sendEmail),
        recordNotification(pool, applicationRecord.id, "admin_new_application", notificationContent(applicationRecord, "admin_new_application", null, env), sendEmail),
      ]);
      const notificationsSent = sent.every(Boolean);
      return respond(response, 200, {
        ok: true,
        notificationsSent,
        ...(notificationsSent ? {} : { message: "Your application was saved, but we could not confirm email delivery. Our team will follow up; please do not submit it again." }),
      });
    } catch (error) {
      console.error("Legacies application could not be saved.");
      return respond(response, 503, { ok: false, error: "Your application could not be saved right now. Please try again later." });
    }
  }

  async function admin(request, response) {
    const action = getAction(request);
    const session = getSession(request, env, "admin");
    if (request.method === "GET" && action === "session") {
      return respond(response, 200, { ok: true, authenticated: Boolean(session), csrfToken: session?.csrf ?? null });
    }
    if (request.method === "POST" && action === "login") {
      const { username, password } = request.body ?? {};
      if (typeof username !== "string" || typeof password !== "string" || !username.trim() || !password || password.length > 200) {
        return respond(response, 400, { ok: false, error: "Enter your admin username and password." });
      }
      if (!consumeRateLimit(`admin-login:${requestIp(request)}`, 10, now())) {
        return respond(response, 429, { ok: false, error: "Too many sign-in attempts. Please try again later." });
      }
      if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD_HASH || !env.SESSION_SECRET) {
        return respond(response, 503, { ok: false, error: "Admin sign-in is not configured yet." });
      }
      try {
        const valid = safeEqual(env.ADMIN_USERNAME, username.trim())
          && await verifyPassword(password, env.ADMIN_PASSWORD_HASH);
        if (!valid) return respond(response, 401, { ok: false, error: "The username or password was not recognized." });
        const csrfToken = setSession(response, env, "admin", 1, now());
        return respond(response, 200, { ok: true, csrfToken });
      } catch {
        console.error("Legacies admin sign-in could not be completed.");
        return respond(response, 503, { ok: false, error: "Admin sign-in is temporarily unavailable." });
      }
    }
    if (request.method !== "GET" && request.method !== "POST") {
      response.set("Allow", "GET, POST");
      return respond(response, 405, { ok: false, error: "Use GET or POST for this endpoint." });
    }
    if (!session) return respond(response, 401, { ok: false, error: "Please sign in to the admin dashboard." });
    if (request.method === "POST" && !validCsrf(request, session)) {
      return respond(response, 403, { ok: false, error: "Your session expired. Refresh the page and try again." });
    }

    try {
      if (request.method === "POST" && action === "logout") {
        clearSession(response);
        return respond(response, 200, { ok: true });
      }
      const db = getPool(pool);
      if (request.method === "GET" && action === "applications") {
        const rawOffset = request.query?.offset ?? "0";
        const offset = Number(rawOffset);
        if (!/^\d+$/.test(String(rawOffset)) || !Number.isSafeInteger(offset)) {
          return respond(response, 400, { ok: false, error: "Application page is invalid." });
        }
        const [[countRows], [applications]] = await Promise.all([
          db.execute("SELECT COUNT(*) AS total_count FROM applications"),
          db.execute(
            `SELECT id, full_name, email, country, city, studio_name, craft, portfolio, bio, why_legacies, samples, status, consent_at, created_at, updated_at
             FROM applications ORDER BY created_at DESC, id DESC LIMIT 50 OFFSET ?`,
            [offset],
          ),
        ]);
        const ids = applications.map(item => item.id);
        let notifications = [];
        if (ids.length) {
          const [rows] = await db.execute(
            `SELECT id, application_id, notification_type, delivery_status, provider_error, created_at
             FROM email_notifications WHERE application_id IN (${ids.map(() => "?").join(",")})
             ORDER BY created_at DESC`,
            ids,
          );
          notifications = rows;
        }
        const grouped = new Map();
        for (const item of notifications) grouped.set(item.application_id, [...(grouped.get(item.application_id) ?? []), item]);
        const totalCount = Number(countRows[0]?.total_count ?? 0);
        const nextOffset = offset + applications.length;
        return respond(response, 200, {
          ok: true,
          applications: applications.map(item => ({ ...item, notifications: grouped.get(item.id) ?? [] })),
          totalCount,
          nextOffset: nextOffset < totalCount ? nextOffset : null,
        });
      }
      if (request.method === "POST" && action === "status") {
        const id = Number(request.body?.applicationId);
        const status = request.body?.status;
        if (!Number.isSafeInteger(id) || id < 1 || !isApplicationStatus(status)) {
          return respond(response, 400, { ok: false, error: "Choose a valid application and status." });
        }
        const { application: updated, token, changed } = await inTransaction(db, async connection => {
          const [rows] = await connection.execute("SELECT * FROM applications WHERE id = ? FOR UPDATE", [id]);
          const record = rows[0];
          if (!record) return { application: null };
          if (record.status === status) return { application: record, changed: false };
          let setupToken = null;
          if (status === "accepted") {
            const [accounts] = await connection.execute("SELECT id, password_hash FROM applicant_accounts WHERE email = ? FOR UPDATE", [record.email]);
            let account = accounts[0];
            if (!account) {
              await connection.execute("INSERT INTO applicant_accounts (email) VALUES (?)", [record.email]);
              const [created] = await connection.execute("SELECT id, password_hash FROM applicant_accounts WHERE email = ? FOR UPDATE", [record.email]);
              account = created[0];
            }
            if (!account) throw new Error("Applicant account could not be prepared.");
            await connection.execute("UPDATE applications SET applicant_id = ? WHERE id = ?", [account.id, id]);
            if (account.password_hash === null) setupToken = await issueApplicantToken(connection, account.id, "setup");
          }
          await connection.execute("UPDATE applications SET status = ? WHERE id = ?", [status, id]);
          return { application: { ...record, status }, token: setupToken, changed: true };
        });
        if (!updated) return respond(response, 404, { ok: false, error: "That application could not be found." });
        if (!changed) return respond(response, 200, { ok: true, changed: false, notificationSent: null });
        let notificationSent = null;
        if (["accepted", "declined"].includes(status)) {
          const message = notificationContent(updated, status, token, env);
          notificationSent = await recordNotification(db, id, status, message, sendEmail);
        }
        return respond(response, 200, { ok: true, changed: true, status, notificationSent });
      }
      if (request.method === "POST" && action === "resend") {
        const id = Number(request.body?.applicationId);
        const type = request.body?.notificationType;
        if (!Number.isSafeInteger(id) || id < 1 || !applicationNoticeTypes.has(type)) {
          return respond(response, 400, { ok: false, error: "Choose a valid notification to retry." });
        }
        const [rows] = await db.execute("SELECT * FROM applications WHERE id = ?", [id]);
        const record = rows[0];
        if (!record) return respond(response, 404, { ok: false, error: "That application could not be found." });
        if ((type === "accepted" && record.status !== "accepted") || (type === "declined" && record.status !== "declined")) {
          return respond(response, 409, { ok: false, error: "That notification does not match the current application status." });
        }
        let token = null;
        if (type === "accepted") {
          const [accounts] = await db.execute("SELECT id, password_hash FROM applicant_accounts WHERE email = ?", [record.email]);
          if (!accounts[0]) return respond(response, 409, { ok: false, error: "The applicant account is not available for this application." });
          if (accounts[0].password_hash === null) {
            token = await inTransaction(db, connection => issueApplicantToken(connection, accounts[0].id, "setup"));
          }
        }
        const sent = await recordNotification(db, id, type, notificationContent(record, type, token, env), sendEmail);
        return respond(response, 200, { ok: true, notificationSent: sent });
      }
      return respond(response, 400, { ok: false, error: "Choose a supported admin action." });
    } catch (error) {
      console.error("Legacies admin request failed.");
      return respond(response, 503, { ok: false, error: "The admin request could not be completed right now." });
    }
  }

  async function applicant(request, response) {
    const action = getAction(request);
    const session = getSession(request, env, "applicant");
    if (request.method === "GET" && action === "session") {
      return respond(response, 200, { ok: true, authenticated: Boolean(session), csrfToken: session?.csrf ?? null });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      response.set("Allow", "GET, POST");
      return respond(response, 405, { ok: false, error: "Use GET or POST for this endpoint." });
    }
    if (request.method === "POST" && action === "login") {
      const email = typeof request.body?.email === "string" ? request.body.email.trim() : "";
      const password = request.body?.password;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || typeof password !== "string" || !password || password.length > 200) {
        return respond(response, 400, { ok: false, error: "Enter a valid email address and password." });
      }
      if (!consumeRateLimit(`applicant-login:${requestIp(request)}:${sha256(email.toLowerCase())}`, 10, now())) {
        return respond(response, 429, { ok: false, error: "Too many sign-in attempts. Please try again later." });
      }
      try {
        const [rows] = await getPool(pool).execute(
          `SELECT aa.id, aa.password_hash FROM applicant_accounts aa
           WHERE aa.email = ? AND aa.password_hash IS NOT NULL
             AND EXISTS (SELECT 1 FROM applications a WHERE a.applicant_id = aa.id AND a.status = 'accepted')
           LIMIT 1`,
          [email],
        );
        if (!rows[0] || !await verifyPassword(password, rows[0].password_hash)) {
          return respond(response, 401, { ok: false, error: "The email or password was not recognized." });
        }
        const csrfToken = setSession(response, env, "applicant", rows[0].id, now());
        return respond(response, 200, { ok: true, csrfToken });
      } catch {
        console.error("Legacies applicant sign-in could not be completed.");
        return respond(response, 503, { ok: false, error: "Sign-in is temporarily unavailable. Please try again later." });
      }
    }
    if (request.method === "POST" && action === "recover") {
      const email = typeof request.body?.email === "string" ? request.body.email.trim() : "";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        return respond(response, 400, { ok: false, error: "Enter a valid email address." });
      }
      if (!consumeRateLimit(`applicant-recovery:${requestIp(request)}`, 5, now())) {
        return respond(response, 429, { ok: false, error: "Too many recovery requests. Please try again later." });
      }
      try {
        const db = getPool(pool);
        const [rows] = await db.execute(
          `SELECT aa.id, aa.email, MIN(a.full_name) AS full_name
           FROM applicant_accounts aa INNER JOIN applications a ON a.applicant_id = aa.id AND a.status = 'accepted'
           WHERE aa.email = ? GROUP BY aa.id, aa.email`,
          [email],
        );
        if (rows[0]) {
          const token = await inTransaction(db, connection => issueApplicantToken(connection, rows[0].id, "reset", 3600));
          await recordPasswordReset(db, rows[0].id, rows[0].email, rows[0].full_name, token, env, sendEmail);
        }
        return respond(response, 200, { ok: true, message: "If an accepted applicant account exists for that address, we will email a reset link. If it does not arrive, contact legacies@legacies.global." });
      } catch {
        console.error("Legacies password recovery could not be completed.");
        return respond(response, 503, { ok: false, error: "Password recovery is temporarily unavailable. Please try again later." });
      }
    }
    if (request.method === "POST" && action === "logout") {
      if (!session) return respond(response, 401, { ok: false, error: "You are not signed in." });
      if (!validCsrf(request, session)) return respond(response, 403, { ok: false, error: "Your session expired. Refresh the page and try again." });
      clearSession(response);
      return respond(response, 200, { ok: true });
    }
    if (request.method === "POST" && ["activate", "reset"].includes(action)) {
      const { token, password } = request.body ?? {};
      if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !isValidPassword(password)) {
        return respond(response, 400, { ok: false, error: "Use a valid link and a password of at least 12 characters." });
      }
      const purpose = action === "activate" ? "setup" : "reset";
      try {
        const accountId = await inTransaction(pool, async connection => {
          const [rows] = await connection.execute(
            `SELECT t.id AS token_id, t.applicant_id, a.password_hash
             FROM applicant_tokens t INNER JOIN applicant_accounts a ON a.id = t.applicant_id
             WHERE t.token_hash = ? AND t.purpose = ? AND t.used_at IS NULL
               AND t.expires_at > UTC_TIMESTAMP()
               AND EXISTS (SELECT 1 FROM applications x WHERE x.applicant_id = a.id AND x.status = 'accepted')
             FOR UPDATE`,
            [sha256(token), purpose],
          );
          const account = rows[0];
          if (!account || (purpose === "setup" && account.password_hash !== null)) return null;
          await connection.execute("UPDATE applicant_accounts SET password_hash = ? WHERE id = ?", [await hashPassword(password), account.applicant_id]);
          await connection.execute(
            "UPDATE applicant_tokens SET used_at = UTC_TIMESTAMP() WHERE applicant_id = ? AND purpose = ? AND used_at IS NULL",
            [account.applicant_id, purpose],
          );
          return account.applicant_id;
        });
        if (!accountId) return respond(response, 400, { ok: false, error: "This link is invalid or has expired. Request a new one and try again." });
        const csrfToken = setSession(response, env, "applicant", accountId, now());
        return respond(response, 200, { ok: true, csrfToken });
      } catch {
        console.error("Legacies applicant credential update failed.");
        return respond(response, 503, { ok: false, error: "Your account could not be updated right now. Please try again." });
      }
    }
    if (request.method === "GET" && action === "progress") {
      if (!session) return respond(response, 401, { ok: false, error: "Please sign in to view your onboarding progress." });
      try {
        const [applications] = await getPool(pool).execute(
          "SELECT id, status, created_at, updated_at FROM applications WHERE applicant_id = ? ORDER BY created_at DESC",
          [session.id],
        );
        return respond(response, 200, { ok: true, applications });
      } catch {
        console.error("Legacies applicant progress could not be loaded.");
        return respond(response, 503, { ok: false, error: "Your progress is temporarily unavailable. Please try again later." });
      }
    }
    if (request.method === "GET" || request.method === "POST") {
      if (!session) return respond(response, 401, { ok: false, error: "Please sign in to view your onboarding progress." });
      return respond(response, 400, { ok: false, error: "Choose a supported applicant action." });
    }
  }

  return { application, admin, applicant };
}
