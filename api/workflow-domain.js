import { createHash, createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);
const MAX_FORM_AGE_MS = 2 * 60 * 60 * 1000;
const MIN_FORM_AGE_MS = 3000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export const applicationStatuses = Object.freeze(["submitted", "in_review", "accepted", "declined"]);

const allowedCrafts = new Set([
  "Clothing and ready-to-wear",
  "Tailoring and bespoke garments",
  "Knitwear",
  "Traditional and heritage garments",
  "Leather goods",
  "Footwear",
  "Handwoven textiles",
  "Embroidery and surface embellishment",
  "Natural dyeing and textile printing",
  "Spinning, fibre and yarn",
  "Quilting and patchwork",
  "Bags and small accessories",
  "Jewellery and metalwork",
  "Beadwork and adornment",
  "Scarves and soft accessories",
  "Ceramics and clay",
  "Basketry and plant fibre",
  "Woodcraft and carving",
  "Homeware and functional objects",
  "Art, illustration and wearable art",
  "Other craft practice",
]);

function boundedText(value, maximum, optional = false) {
  if (typeof value !== "string") return optional && value == null ? "" : null;
  const text = value.trim();
  return text.length <= maximum && (optional || text.length > 0) ? text : null;
}

function validEmail(value) {
  return typeof value === "string"
    && value.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
    && !/[\r\n]/.test(value);
}

function validWebAddress(value, optional = false) {
  if (optional && value === "") return true;
  if (typeof value !== "string" || value.length > 2000) return false;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export function validateApplicationInput(body, now = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body)
    || (typeof body.companyWebsite === "string" && body.companyWebsite.trim())) return null;

  const startedAt = Number(body.startedAt);
  if (!Number.isFinite(startedAt) || now - startedAt < MIN_FORM_AGE_MS || now - startedAt > MAX_FORM_AGE_MS) return null;

  const application = {
    fullName: boundedText(body.fullName, 120),
    email: boundedText(body.email, 254),
    country: boundedText(body.country, 100),
    city: boundedText(body.city, 120),
    studioName: boundedText(body.studioName, 160),
    craft: boundedText(body.craft, 80),
    portfolio: boundedText(body.portfolio, 2000),
    bio: boundedText(body.bio, 800),
    whyLegacies: boundedText(body.whyLegacies, 800),
    samples: boundedText(body.samples, 2000, true),
  };

  if (Object.values(application).some(value => value === null)
    || !validEmail(application.email)
    || !allowedCrafts.has(application.craft)
    || !validWebAddress(application.portfolio)
    || !validWebAddress(application.samples, true)
    || ![true, "true", "on"].includes(body.consent)) return null;

  return application;
}

export function isApplicationStatus(status) {
  return applicationStatuses.includes(status);
}

export function createOpaqueToken() {
  const token = randomBytes(32).toString("hex");
  return { token, hash: sha256(token) };
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function renderBrandedEmail({ preheader, heading, message, actionLabel = null, actionUrl = null }) {
  if ((actionLabel === null) !== (actionUrl === null)) {
    throw new TypeError("Email action label and URL must be provided together.");
  }

  let action = "";
  if (actionUrl !== null) {
    let url;
    try {
      url = new URL(actionUrl);
    } catch {
      throw new TypeError("Email action URL must use HTTPS.");
    }
    if (url.protocol !== "https:" || !url.hostname) throw new TypeError("Email action URL must use HTTPS.");
    action = `<p style="margin:28px 0"><a href="${escapeHtml(url.href)}" style="display:inline-block;background:#1d1d1f;color:#fff;padding:13px 22px;border-radius:999px;text-decoration:none;font-weight:600">${escapeHtml(actionLabel)}</a></p>`;
  }

  const safeMessage = escapeHtml(message).replace(/\r\n|\r|\n/g, "<br>");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(heading)}</title></head><body style="margin:0;background:#f4f1ee;color:#1d1d1f;font-family:Arial,Helvetica,sans-serif"><div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f1ee;padding:32px 12px"><tr><td align="center"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #e2ddd9"><tr><td style="padding:30px 36px 22px;border-bottom:3px solid #1d1d1f"><img src="https://legacies.global/assets/img/legacies-global-logo.png" width="120" height="120" alt="Legacies Global" style="display:block;width:120px;height:auto"><p style="margin:16px 0 0;color:#75757a;font-size:11px;letter-spacing:2px;text-transform:uppercase">Legacies Global &middot; Craft across borders</p></td></tr><tr><td style="padding:34px 36px 40px"><h1 style="margin:0 0 18px;font-family:Georgia,serif;font-size:30px;font-weight:400;line-height:1.2">${escapeHtml(heading)}</h1><p style="margin:0;color:#5a5a5e;font-size:16px;line-height:1.75">${safeMessage}</p>${action}<p style="margin:30px 0 0;color:#5a5a5e;font-size:14px;line-height:1.7">With care,<br><strong>Legacies Global</strong></p></td></tr><tr><td style="padding:20px 36px;background:#1d1d1f;color:#f4f1ee;font-size:12px;line-height:1.6">A considered partnership begins with a conversation.<br><a href="https://legacies.global" style="color:#f4f1ee">legacies.global</a> &nbsp;&middot;&nbsp; <a href="mailto:legacies@legacies.global" style="color:#f4f1ee">legacies@legacies.global</a></td></tr></table></td></tr></table></body></html>`;
}

export function createSessionToken({ type, id }, secret, now = Date.now()) {
  if (!["admin", "applicant"].includes(type) || !Number.isSafeInteger(Number(id)) || !secret) {
    throw new TypeError("Session settings are invalid.");
  }
  const payload = Buffer.from(JSON.stringify({
    type,
    id: Number(id),
    csrf: randomBytes(32).toString("hex"),
    expiresAt: now + SESSION_TTL_MS,
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifySessionToken(token, secret, now = Date.now()) {
  if (typeof token !== "string" || !secret) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let provided;
  try {
    provided = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!["admin", "applicant"].includes(session.type)
      || !Number.isSafeInteger(session.id)
      || typeof session.csrf !== "string"
      || !Number.isSafeInteger(session.expiresAt)
      || session.expiresAt <= now) return null;
    return session;
  } catch {
    return null;
  }
}

export function isValidPassword(password) {
  return typeof password === "string" && password.length >= 12 && password.length <= 200;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifyPassword(password, encoded) {
  if (typeof encoded !== "string") return false;
  const [algorithm, saltHex, hashHex, extra] = encoded.split("$");
  if (algorithm !== "scrypt" || !/^[a-f0-9]{32}$/.test(saltHex) || !/^[a-f0-9]{128}$/.test(hashHex) || extra !== undefined) return false;
  const expected = Buffer.from(hashHex, "hex");
  const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
  return timingSafeEqual(actual, expected);
}
