import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const adminHtml = await readFile(new URL("../../admin/index.html", import.meta.url), "utf8");
const deployedAdminHtml = await readFile(new URL("../../public_html/admin/index.html", import.meta.url), "utf8");
const styles = await readFile(new URL("../../styles.css", import.meta.url), "utf8");
const deployedStyles = await readFile(new URL("../../public_html/styles.css", import.meta.url), "utf8");

test("admin login presents a premium private-workspace layout", () => {
  assert.match(adminHtml, /class="admin-login-shell"/);
  assert.match(adminHtml, /class="admin-login-panel"/);
  assert.match(adminHtml, /id="adminLoginForm"/);
  assert.match(deployedAdminHtml, /class="admin-login-shell"/);
  assert.match(deployedAdminHtml, /class="admin-login-panel"/);
  assert.match(styles, /\.admin-login-shell\s*\{/);
  assert.match(deployedStyles, /\.admin-login-shell\s*\{/);
  assert.match(styles, /\.admin-login-panel\s*\{/);
});

test("application review retains its controls inside the premium dashboard shell", () => {
  assert.match(adminHtml, /class="admin-dashboard-header"/);
  assert.match(adminHtml, /id="refreshApplications"/);
  assert.match(adminHtml, /id="adminSignOut"/);
  assert.match(adminHtml, /id="applicationList"/);
  assert.match(adminHtml, /id="loadMoreApplications"/);
  assert.match(deployedAdminHtml, /class="admin-dashboard-header"/);
  assert.match(deployedAdminHtml, /id="applicationList"/);
  assert.match(styles, /\.application-admin-page\s*\{/);
  assert.match(deployedStyles, /\.application-admin-page\s*\{/);
  assert.match(styles, /@media\s*\(max-width:\s*640px\)/);
});
