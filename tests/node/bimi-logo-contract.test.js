import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const logo = await readFile(new URL("../../Logo.svg", import.meta.url), "utf8");
const buildScript = await readFile(new URL("../../scripts/build-site.mjs", import.meta.url), "utf8");

test("Legacies logo uses a self-contained SVG Tiny PS profile suitable for BIMI preparation", () => {
  assert.match(logo, /<svg[^>]*version="1\.2"[^>]*width="300px"[^>]*height="300px"[^>]*baseProfile="tiny-ps"/);
  assert.match(logo, /<title>Legacies Global<\/title>/);
  assert.match(logo, /<desc>Legacies Global brand mark<\/desc>/);
  assert.doesNotMatch(logo, /<(?:image|script)\b|\bhref=/i);
});

test("site build publishes the vector brand logo at the domain root", () => {
  assert.match(buildScript, /const staticFiles = \[[\s\S]*?"Logo\.svg"/);
});
