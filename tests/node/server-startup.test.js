import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("application schema can be safely initialized more than once", () => {
  const schema = readFileSync(path.join(root, "database", "application-schema.sql"), "utf8");
  const tables = ["applicant_accounts", "applications", "applicant_tokens", "email_notifications"];
  for (const table of tables) {
    assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`, "i"));
  }
});

test("Express entry point can be loaded synchronously by Hostinger's Node.js runner", () => {
  const env = { ...process.env, PORT: "3000" };
  for (const key of ["DATABASE_URL", "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_USERNAME", "DB_PASSWORD"]) {
    delete env[key];
  }
  const result = spawnSync(process.execPath, [
    "-e",
    "require('./server.js'); console.log('SYNC_SERVER_IMPORT_OK'); process.exit(0);",
  ], {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 10000,
  });

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /SYNC_SERVER_IMPORT_OK/);
});
