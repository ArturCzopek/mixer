// Opens /demo in every mix state on a phone and a desktop and fails on a browser error, a bad response or a page wider than the screen.
// Needs a running dev server and no keys. Playwright is not a dependency of the project: it comes from the global install (NODE_PATH).
// Usage: npm run dev, then: node scripts/verify-demo.mjs   (BASE_URL and SHOTS override the defaults)
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(
  `${process.env.NODE_PATH || "/opt/node22/lib/node_modules"}/`,
);
const { chromium } = require("playwright");
const BASE = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = process.env.SHOTS || join(tmpdir(), "mixer-demo");

mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const failures = [];
for (const [device, viewport] of [
  ["phone", { width: 390, height: 844 }],
  ["desktop", { width: 1280, height: 900 }],
]) {
  const page = await browser.newPage({ viewport });
  let where = "";
  page.on("pageerror", (error) => failures.push(`${where}: ${error.message}`));
  for (const state of ["lobby", "voting", "locked", "played"]) {
    where = `${device} ${state}`;
    const response = await page.goto(`${BASE}/demo?state=${state}`, {
      waitUntil: "load",
    });
    if (!response?.ok())
      failures.push(`${where}: HTTP ${response?.status() ?? "none"}`);
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    if (overflow > 0)
      failures.push(`${where}: ${overflow} px wider than the screen`);
    await page.screenshot({
      path: join(SHOTS, `${device}-${state}.png`),
      fullPage: true,
    });
  }
  await page.close();
}
await browser.close();

for (const failure of failures) console.log("FAIL", failure);
console.log(
  `${failures.length ? "Failed" : "Passed"}, screenshots in ${SHOTS}`,
);
process.exit(failures.length ? 1 : 0);
