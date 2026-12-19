import assert from "node:assert/strict";
import test from "node:test";
import * as workflow from "../../api/apply.js";

const validApplication = () => ({
  fullName: "Amina Maker",
  email: "amina@example.com",
  country: "Ghana",
  city: "Accra",
  studioName: "Amina Studio",
  craft: "Handwoven textiles",
  portfolio: "https://example.com/portfolio",
  bio: "A practice rooted in handwoven textiles.",
  whyLegacies: "I would like to share this work with a wider audience.",
  samples: "",
  consent: true,
  startedAt: Date.now() - 5000,
});

test("application validation returns normalized fields for valid submissions", () => {
  assert.equal(typeof workflow.validateApplicationInput, "function");
  const result = workflow.validateApplicationInput(validApplication());
  assert.equal(result.email, "amina@example.com");
  assert.equal(result.samples, "");
  assert.equal(result.country, "Ghana");
});

test("application validation rejects unsafe URLs, unsupported crafts, and stale forms", () => {
  assert.equal(typeof workflow.validateApplicationInput, "function");
  assert.equal(workflow.validateApplicationInput({ ...validApplication(), portfolio: "javascript:alert(1)" }), null);
  assert.equal(workflow.validateApplicationInput({ ...validApplication(), craft: "Unknown craft" }), null);
  assert.equal(workflow.validateApplicationInput({ ...validApplication(), startedAt: Date.now() }), null);
});

test("one-time tokens are random and stored as SHA-256 digests", () => {
  assert.equal(typeof workflow.createOpaqueToken, "function");
  const first = workflow.createOpaqueToken();
  const second = workflow.createOpaqueToken();
  assert.match(first.token, /^[a-f0-9]{64}$/);
  assert.equal(first.hash, workflow.sha256(first.token));
  assert.notEqual(first.token, second.token);
});

test("branded email escapes dynamic content and accepts only HTTPS actions", () => {
  assert.equal(typeof workflow.renderBrandedEmail, "function");
  const html = workflow.renderBrandedEmail({
    preheader: "Application update",
    heading: "<Accepted>",
    message: "Hello <maker> & welcome.",
    actionLabel: "View progress",
    actionUrl: "https://legacies.global/onboarding/progress",
  });
  assert.match(html, /assets\/img\/legacies-global-logo\.png/);
  assert.match(html, /width="120" height="120"/);
  assert.match(html, /&lt;Accepted&gt;/);
  assert.match(html, /Hello &lt;maker&gt; &amp; welcome\./);
  assert.throws(() => workflow.renderBrandedEmail({
    preheader: "Update",
    heading: "Unsafe action",
    message: "Message",
    actionLabel: "Open",
    actionUrl: "javascript:alert(1)",
  }), /HTTPS/);
});

test("signed sessions reject tampering and expiration", () => {
  assert.equal(typeof workflow.createSessionToken, "function");
  assert.equal(typeof workflow.verifySessionToken, "function");
  const now = 1_800_000_000_000;
  const token = workflow.createSessionToken({ type: "admin", id: 1 }, "test-secret", now);
  assert.equal(workflow.verifySessionToken(token, "test-secret", now).type, "admin");
  assert.equal(workflow.verifySessionToken(`${token}x`, "test-secret", now), null);
  assert.equal(workflow.verifySessionToken(token, "test-secret", now + 8 * 60 * 60 * 1000 + 1), null);
});

test("Express workflow handlers are available for the application routes", () => {
  assert.equal(typeof workflow.createWorkflowHandlers, "function");
});

function fakeResponse() {
  return {
    headers: {},
    statusCode: 0,
    payload: null,
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(value) {
      this.statusCode = value;
      return this;
    },
    json(value) {
      this.payload = value;
      return this;
    },
  };
}

function fakePool() {
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      statements.push(sql);
      return [{ insertId: 71, affectedRows: 1 }];
    },
  };
  return {
    statements,
    async getConnection() {
      return connection;
    },
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }];
    },
  };
}

function authenticatedRequest(type, action, body = {}, method = "POST", secret = "a-session-secret-with-at-least-thirty-two-characters") {
  const token = workflow.createSessionToken({ type, id: type === "admin" ? 1 : 19 }, secret);
  const session = workflow.verifySessionToken(token, secret);
  return {
    method,
    query: { action },
    body: { ...body, csrfToken: session.csrf },
    headers: {
      cookie: `__Host-legacies_session=${token}`,
      "x-csrf-token": session.csrf,
    },
  };
}

test("Express application endpoint validates before requiring a database", async () => {
  const handlers = workflow.createWorkflowHandlers({ env: {} });
  const response = fakeResponse();
  await handlers.application({ method: "POST", body: { ...validApplication(), portfolio: "javascript:alert(1)" } }, response);
  assert.equal(response.statusCode, 400);
  assert.equal(response.payload.ok, false);
});

test("Express application endpoint saves first and sends both branded notifications", async () => {
  const pool = fakePool();
  const messages = [];
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: { ADMIN_NOTIFICATION_EMAIL: "admin@example.com" },
    sendEmail: async message => messages.push(message),
  });
  const response = fakeResponse();
  await handlers.application({
    method: "POST",
    body: validApplication(),
    ip: "test-application-success",
  }, response);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.payload, { ok: true, notificationsSent: true });
  assert.equal(pool.statements.filter(sql => sql.startsWith("INSERT INTO applications")).length, 1);
  assert.equal(pool.statements.filter(sql => sql.includes("INSERT INTO email_notifications")).length, 2);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].subject, "We received your Legacies Global application");
  assert.ok(messages.every(message => message.html.includes("Legacies Global")));
});

test("Express application reports a saved submission when email delivery fails", async () => {
  const pool = fakePool();
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: {},
    sendEmail: async () => { throw new Error("provider unavailable"); },
  });
  const response = fakeResponse();
  await handlers.application({
    method: "POST",
    body: validApplication(),
    ip: "test-application-mail-failure",
  }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.ok, true);
  assert.equal(response.payload.notificationsSent, false);
  assert.match(response.payload.message, /please do not submit it again/i);
});

test("admin login establishes a signed session and CSRF token", async () => {
  const password = "a strong admin password";
  const env = {
    ADMIN_USERNAME: "reviewer",
    ADMIN_PASSWORD_HASH: await workflow.hashPassword(password),
    SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters",
  };
  const handlers = workflow.createWorkflowHandlers({ env });
  const loginResponse = fakeResponse();
  await handlers.admin({
    method: "POST",
    query: { action: "login" },
    body: { username: "reviewer", password },
    ip: "test-admin-login",
  }, loginResponse);
  assert.equal(loginResponse.statusCode, 200);
  assert.match(loginResponse.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Lax/);

  const sessionResponse = fakeResponse();
  await handlers.admin({
    method: "GET",
    query: { action: "session" },
    headers: { cookie: loginResponse.headers["Set-Cookie"].split(";")[0] },
  }, sessionResponse);
  assert.equal(sessionResponse.payload.authenticated, true);
  assert.match(sessionResponse.payload.csrfToken, /^[a-f0-9]{64}$/);
});

test("admin protected writes reject missing CSRF before touching the database", async () => {
  const sessionCookie = workflow.createSessionToken({ type: "admin", id: 1 }, "a-session-secret-with-at-least-thirty-two-characters");
  const handlers = workflow.createWorkflowHandlers({
    env: { SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters" },
  });
  const response = fakeResponse();
  await handlers.admin({
    method: "POST",
    query: { action: "status" },
    body: { applicationId: 1, status: "accepted" },
    headers: { cookie: `__Host-legacies_session=${sessionCookie}` },
  }, response);
  assert.equal(response.statusCode, 403);
});

test("applicant progress remains private without an authenticated session", async () => {
  const handlers = workflow.createWorkflowHandlers({ env: {} });
  const response = fakeResponse();
  await handlers.applicant({ method: "GET", query: { action: "progress" }, headers: {} }, response);
  assert.equal(response.statusCode, 401);
  assert.deepEqual(response.payload, { ok: false, error: "Please sign in to view your onboarding progress." });
});

test("admin logout requires CSRF and clears the secure session cookie", async () => {
  const secret = "a-session-secret-with-at-least-thirty-two-characters";
  const token = workflow.createSessionToken({ type: "admin", id: 1 }, secret);
  const session = workflow.verifySessionToken(token, secret);
  const handlers = workflow.createWorkflowHandlers({ env: { SESSION_SECRET: secret } });
  const response = fakeResponse();
  await handlers.admin({
    method: "POST",
    query: { action: "logout" },
    body: { csrfToken: session.csrf },
    headers: {
      cookie: `__Host-legacies_session=${token}`,
      "x-csrf-token": session.csrf,
    },
  }, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["Set-Cookie"], /Max-Age=0; HttpOnly; Secure; SameSite=Lax/);
});

test("malformed session cookies are treated as anonymous instead of breaking requests", async () => {
  const handlers = workflow.createWorkflowHandlers({ env: { SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters" } });
  const response = fakeResponse();
  await handlers.admin({
    method: "GET",
    query: { action: "session" },
    headers: { cookie: "__Host-legacies_session=%ZZ" },
  }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.authenticated, false);
});

test("applicant login uses the same response for unknown accounts", async () => {
  const handlers = workflow.createWorkflowHandlers({
    pool: { async execute() { return [[], []]; } },
    env: {},
  });
  const response = fakeResponse();
  await handlers.applicant({
    method: "POST",
    query: { action: "login" },
    body: { email: "unknown@example.com", password: "a valid-looking password" },
    ip: "test-applicant-login",
  }, response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.payload.error, "The email or password was not recognized.");
});

test("application endpoint rejects unsupported methods and reports unavailable storage", async () => {
  const handlers = workflow.createWorkflowHandlers({ env: {} });
  const methodResponse = fakeResponse();
  await handlers.application({ method: "GET" }, methodResponse);
  assert.equal(methodResponse.statusCode, 405);
  assert.equal(methodResponse.headers.Allow, "POST");

  const storageResponse = fakeResponse();
  await handlers.application({ method: "POST", body: validApplication(), ip: "test-application-no-db" }, storageResponse);
  assert.equal(storageResponse.statusCode, 503);
  assert.equal(storageResponse.payload.ok, false);
});

test("default Resend transport posts branded messages and records provider failures", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: requests.length === 1, status: requests.length === 1 ? 200 : 503 };
  };
  try {
    const handlers = workflow.createWorkflowHandlers({
      pool: fakePool(),
      env: {
        RESEND_API_KEY: "re_test_key",
        RESEND_FROM: "Application <applications@example.com>",
      },
    });
    const response = fakeResponse();
    await handlers.application({
      method: "POST",
      body: validApplication(),
      ip: "test-default-resend-transport",
    }, response);
    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.notificationsSent, false);
    assert.equal(requests.length, 2);
    assert.ok(requests.every(({ url }) => url === "https://api.resend.com/emails"));
    assert.ok(requests.every(({ options }) => options.headers.Authorization === "Bearer re_test_key"));
    assert.ok(requests.every(({ options }) =>
      JSON.parse(options.body).from === "Legacies Global <applications@example.com>"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("admin application list returns paginated applications with delivery history", async () => {
  const application = {
    id: 42,
    full_name: "Amina Maker",
    email: "amina@example.com",
    country: "Ghana",
    city: "Accra",
    studio_name: "Amina Studio",
    craft: "Handwoven textiles",
    portfolio: "https://example.com/portfolio",
    bio: "A practice rooted in handwoven textiles.",
    why_legacies: "I would like to share this work with a wider audience.",
    samples: "",
    status: "submitted",
    created_at: "2025-01-01",
    updated_at: "2025-01-01",
  };
  const notification = {
    id: 7,
    application_id: 42,
    notification_type: "application_received",
    delivery_status: "sent",
  };
  const pool = {
    async execute(sql) {
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total_count: 1 }], []];
      if (sql.startsWith("SELECT id, full_name")) return [[application], []];
      if (sql.startsWith("SELECT id, application_id")) return [[notification], []];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: { SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters" },
  });
  const response = fakeResponse();
  await handlers.admin(authenticatedRequest("admin", "applications", {}, "GET"), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.totalCount, 1);
  assert.equal(response.payload.nextOffset, null);
  assert.deepEqual(response.payload.applications[0].notifications, [notification]);
});

test("admin can decline an application and sends the branded decision email", async () => {
  const application = {
    id: 83,
    full_name: "Amina Maker",
    email: "amina@example.com",
    country: "Ghana",
    city: "Accra",
    studio_name: "Amina Studio",
    craft: "Handwoven textiles",
    portfolio: "https://example.com/portfolio",
    bio: "A practice rooted in handwoven textiles.",
    why_legacies: "I would like to share this work with a wider audience.",
    samples: "",
    status: "submitted",
  };
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      statements.push(sql);
      if (sql.startsWith("SELECT * FROM applications")) return [[application], []];
      return [{ affectedRows: 1 }, []];
    },
  };
  const pool = {
    async getConnection() { return connection; },
    async execute(sql) { statements.push(sql); return [{ affectedRows: 1 }, []]; },
  };
  const messages = [];
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: { SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters" },
    sendEmail: async message => messages.push(message),
  });
  const response = fakeResponse();
  await handlers.admin(authenticatedRequest("admin", "status", { applicationId: 83, status: "declined" }), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.notificationSent, true);
  assert.match(messages[0].subject, /update on your Legacies Global application/);
  assert.match(messages[0].html, /Thank you for sharing your practice/);
  assert.ok(statements.some(sql => sql.startsWith("UPDATE applications SET status")));
  assert.ok(!statements.some(sql => sql.includes("applicant_accounts")));
});

test("applicant can sign in and view only their linked application progress", async () => {
  const secret = "a-session-secret-with-at-least-thirty-two-characters";
  const passwordHash = await workflow.hashPassword("a valid long applicant password");
  const application = { id: 82, status: "in_review", created_at: "2025-01-01", updated_at: "2025-01-02" };
  const pool = {
    async execute(sql) {
      if (sql.startsWith("SELECT aa.id, aa.password_hash")) return [[{ id: 19, password_hash: passwordHash }], []];
      if (sql.startsWith("SELECT id, status, created_at")) return [[application], []];
      throw new Error(`Unexpected query: ${sql}`);
    },
  };
  const handlers = workflow.createWorkflowHandlers({ pool, env: { SESSION_SECRET: secret } });
  const loginResponse = fakeResponse();
  await handlers.applicant({
    method: "POST",
    query: { action: "login" },
    body: { email: "amina@example.com", password: "a valid long applicant password" },
    ip: "test-applicant-valid-login",
  }, loginResponse);
  assert.equal(loginResponse.statusCode, 200);

  const progressResponse = fakeResponse();
  await handlers.applicant({
    method: "GET",
    query: { action: "progress" },
    headers: { cookie: loginResponse.headers["Set-Cookie"].split(";")[0] },
  }, progressResponse);
  assert.equal(progressResponse.statusCode, 200);
  assert.deepEqual(progressResponse.payload.applications, [application]);
});

test("applicant password recovery sends a branded one-hour reset link", async () => {
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) { statements.push(sql); return [{ affectedRows: 1 }, []]; },
  };
  const pool = {
    async getConnection() { return connection; },
    async execute(sql) {
      statements.push(sql);
      if (sql.startsWith("SELECT aa.id, aa.email")) {
        return [[{ id: 19, email: "amina@example.com", full_name: "Amina Maker" }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
  };
  const messages = [];
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: { BASE_URL: "https://legacies.global" },
    sendEmail: async message => messages.push(message),
  });
  const response = fakeResponse();
  await handlers.applicant({
    method: "POST",
    query: { action: "recover" },
    body: { email: "amina@example.com" },
    ip: "test-applicant-recovery",
  }, response);
  assert.equal(response.statusCode, 200);
  assert.match(messages[0].html, /onboarding\/progress\?token=[a-f0-9]{64}&amp;purpose=reset/);
  assert.ok(statements.some(sql => sql.includes("INTERVAL 3600 SECOND")));
  assert.ok(statements.some(sql => sql.includes("'password_reset'")));
});

test("applicant can activate an account using a valid one-time token", async () => {
  const statements = [];
  let tokenConsumed = false;
  let storedPasswordHash = null;
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, parameters) {
      statements.push(sql);
      if (sql.startsWith("SELECT t.id AS token_id")) {
        return [tokenConsumed ? [] : [{ token_id: 9, applicant_id: 19, password_hash: null }], []];
      }
      if (sql.startsWith("UPDATE applicant_accounts SET password_hash")) storedPasswordHash = parameters[0];
      if (sql.startsWith("UPDATE applicant_tokens SET used_at")) tokenConsumed = true;
      return [{ affectedRows: 1 }, []];
    },
  };
  const handlers = workflow.createWorkflowHandlers({
    pool: { async getConnection() { return connection; } },
    env: { SESSION_SECRET: "a-session-secret-with-at-least-thirty-two-characters" },
  });
  const activationRequest = {
    method: "POST",
    query: { action: "activate" },
    body: { token: "a".repeat(64), password: "a newly chosen strong password" },
    headers: {},
  };
  const response = fakeResponse();
  await handlers.applicant(activationRequest, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Lax/);
  assert.ok(await workflow.verifyPassword("a newly chosen strong password", storedPasswordHash));
  assert.notEqual(storedPasswordHash, "a newly chosen strong password");
  assert.ok(statements.some(sql => sql.includes("SET used_at = UTC_TIMESTAMP()")));

  const reusedLinkResponse = fakeResponse();
  await handlers.applicant(activationRequest, reusedLinkResponse);
  assert.equal(reusedLinkResponse.statusCode, 400);
});

test("admin acceptance creates an applicant setup token and sends a branded invitation", async () => {
  const application = {
    id: 82,
    full_name: "Amina Maker",
    email: "amina@example.com",
    country: "Ghana",
    city: "Accra",
    studio_name: "Amina Studio",
    craft: "Handwoven textiles",
    portfolio: "https://example.com/portfolio",
    bio: "A practice rooted in handwoven textiles.",
    why_legacies: "I would like to share this work with a wider audience.",
    samples: "",
    status: "submitted",
  };
  let account = null;
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      statements.push(sql);
      if (sql.startsWith("SELECT * FROM applications")) return [[application], []];
      if (sql.startsWith("SELECT id, password_hash FROM applicant_accounts")) return [account ? [account] : [], []];
      if (sql.startsWith("INSERT INTO applicant_accounts")) {
        account = { id: 19, password_hash: null };
        return [{ insertId: account.id }, []];
      }
      return [{ affectedRows: 1, insertId: 1 }, []];
    },
  };
  const pool = {
    async getConnection() { return connection; },
    async execute(sql) {
      statements.push(sql);
      return [{ affectedRows: 1 }, []];
    },
  };
  const sessionSecret = "a-session-secret-with-at-least-thirty-two-characters";
  const sessionToken = workflow.createSessionToken({ type: "admin", id: 1 }, sessionSecret);
  const session = workflow.verifySessionToken(sessionToken, sessionSecret);
  const messages = [];
  const handlers = workflow.createWorkflowHandlers({
    pool,
    env: { SESSION_SECRET: sessionSecret },
    sendEmail: async message => messages.push(message),
  });
  const response = fakeResponse();
  await handlers.admin({
    method: "POST",
    query: { action: "status" },
    body: { applicationId: "82", status: "accepted", csrfToken: session.csrf },
    headers: {
      cookie: `__Host-legacies_session=${sessionToken}`,
      "x-csrf-token": session.csrf,
    },
  }, response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.payload.notificationSent, true);
  assert.ok(statements.some(sql => sql.startsWith("INSERT INTO applicant_tokens")));
  assert.equal(messages[0].subject, "We received your Legacies Global application");
  assert.match(messages[0].html, /onboarding\/progress\?token=[a-f0-9]{64}/);
});
