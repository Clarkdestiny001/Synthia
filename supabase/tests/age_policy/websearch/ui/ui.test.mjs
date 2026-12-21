// Real browser test: the composer has no web search setting any more, and real source links still render.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
const BASE = process.env.BASE ?? "http://127.0.0.1:5199/tests/websearch/ui/index.html";
const SHOTS = process.env.SHOTS ?? "/tmp/ws-shots";
mkdirSync(SHOTS, { recursive: true });
const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox"] });
let pass = 0, fail = 0;
const ok = (n, c, x = "") => { if (c) { pass++; console.log("PASS", n); } else { fail++; console.log("FAIL", n, x); } };

async function run(label, setup, shot) {
  const page = await browser.newPage();
  await setup(page);
  await page.goto(BASE);
  await page.waitForSelector("textarea");
  const log = async () => JSON.parse(await page.$eval("#log", (e) => e.textContent));
  await page.click('button[aria-expanded]');
  const labels = await page.$$eval('[role="menu"] button', (bs) => bs.map((b) => b.textContent.trim()));
  ok(`${label}: menu still has Camera, Photos, Files`, ["Camera", "Photos", "Files"].every((n) => labels.some((l) => l.includes(n))), JSON.stringify(labels));
  ok(`${label}: nothing about web search in the menu`, !labels.some((l) => /search|web/i.test(l)) && !(await page.$('[role="menuitemcheckbox"]')), JSON.stringify(labels));
  ok(`${label}: no web search indicator on the plus button`, !(await page.$('[data-testid="web-search-dot"]')));
  ok(`${label}: nothing stored in the browser for web search`, await page.evaluate(() => !Object.keys(localStorage).some((k) => /search/i.test(k))));
  await page.screenshot({ path: `${SHOTS}/${shot}-menu.png` });
  await page.mouse.click(5, 5);
  await page.focus("textarea");
  await page.keyboard.type("latest news");
  await page.keyboard.press("Enter");
  ok(`${label}: Enter adds a newline and does not send`, (await log()).length === 0 && (await page.$eval("textarea", (t) => t.value)) === "latest news\n");
  const bs = await page.$$("button");
  await bs[bs.length - 1].click();
  const l = await log();
  ok(`${label}: Send sends once`, l.length === 1 && l[0].draft.startsWith("latest news"), JSON.stringify(l));
  const real = await page.$eval("#real", (e) => e.textContent);
  ok(`${label}: no links and no Sources text inside the bubble body`, (await page.$$("#real p a")).length === 0 && !real.includes("](https") && !real.includes("Lagos Weather Forecast"), real);
  ok(`${label}: Sources button appears for a sourced reply only`, (await page.$$('#real [data-testid="sources-button"]')).length === 1 && (await page.$$('#plain [data-testid="sources-button"]')).length === 0);
  await page.screenshot({ path: `${SHOTS}/${shot}-chip.png` });
  await page.click('#real [data-testid="sources-button"]');
  await page.waitForSelector('[data-testid="sources-sheet"]');
  const links = await page.$$eval('[data-testid="sources-sheet"] a', (as) => as.map((a) => ({ href: a.href, rel: a.rel, target: a.target, text: a.textContent })));
  ok(`${label}: sheet lists every source`, links.length === 2 && links[0].text.includes("Lagos Weather Forecast") && links[1].text.includes("bbc.com"), JSON.stringify(links));
  ok(`${label}: links open in a new tab safely`, links.every((x) => x.target === "_blank" && x.rel.includes("noopener") && x.rel.includes("noreferrer")));
  await page.screenshot({ path: `${SHOTS}/${shot}-sheet.png` });
  await page.click('[data-testid="sources-sheet"] button');
  ok(`${label}: sheet closes`, (await page.$('[data-testid="sources-sheet"]')) === null);
  ok(`${label}: a forged link or block in a reply is NOT clickable and gets no Sources button`, (await page.$$("#fake a")).length === 0 && (await page.$$('#fake [data-testid="sources-button"]')).length === 0);
  ok(`${label}: no horizontal page overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.close();
}
await run("desktop 1280x800", (p) => p.setViewport({ width: 1280, height: 800 }), "desktop");
await run("mobile iPhone 390x844", async (p) => {
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await p.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
}, "mobile");
await browser.close();
console.log(`RESULT ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
