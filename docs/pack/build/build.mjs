// Builds the Scam Gym documentation pack: one branded PDF per markdown file in
// docs/pack, plus a combined PDF with a cover. Run from this folder:
//
//   npm install
//   npm run build
//
// Needs a Chromium that Playwright can launch. Set CHROMIUM_PATH to use a
// specific browser binary.

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";
import { chromium } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const packDir = process.env.PACK_DIR ?? join(here, "..");
const outDir = process.env.OUT_DIR ?? join(packDir, "pdf");
mkdirSync(outDir, { recursive: true });

const css = readFileSync(join(here, "theme.css"), "utf8");
const files = readdirSync(packDir).filter((f) => /^\d\d-.+\.md$/.test(f)).sort();

/** Splits `---` front matter (simple `key: value` lines) from the body. */
function parse(file) {
  const raw = readFileSync(join(packDir, file), "utf8");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = {};
  if (m) for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^"(.*)"$/, "$1");
  }
  const body = m ? raw.slice(m[0].length) : raw;
  return { file, slug: basename(file, ".md"), meta, body };
}

/** Inlines local SVG diagrams so their fonts and colours print crisply. */
function inlineDiagrams(html) {
  return html.replace(/<p>\s*<img src="(diagrams\/[^"]+\.svg)" alt="([^"]*)"[^>]*>\s*<\/p>/g, (_, src, alt) => {
    const svg = readFileSync(join(packDir, src), "utf8").replace(/<\?xml[^>]*>\s*/, "");
    return `<figure>${svg}${alt ? `<figcaption>${alt}</figcaption>` : ""}</figure>`;
  });
}

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");

function docHtml(d, index, total) {
  // The H1 in the markdown is the GitHub title; the PDF shows it in the hero.
  const body = d.body.replace(/^# .*\n/m, "");
  return `<section class="doc" id="${d.slug}">
  <div class="hero">
    <div class="top"><span class="badge">${esc(d.meta.kicker ?? `Documentation pack · ${index + 1} of ${total}`)}</span><span class="mark">SCAM <span>GYM</span></span></div>
    <h1>${esc(d.meta.title)}</h1>
    <p class="subtitle">${esc(d.meta.subtitle)}</p>
    <div class="meta">${esc(d.meta.status ?? "")}</div>
    <div class="stripe"></div>
  </div>
  ${inlineDiagrams(marked.parse(body))}
</section>`;
}

function coverHtml(docs) {
  const toc = docs.map((d, i) => `<a href="#${d.slug}"><b>${String(i + 1).padStart(2, "0")}</b><span>${esc(d.meta.title)}</span></a>`).join("");
  return `<section class="cover">
  <span class="badge">Twilio Voice AI Hackathon · Track 2: Voice-First NPC</span>
  <svg class="rings" viewBox="0 0 200 200" aria-hidden="true">
    <circle cx="100" cy="100" r="30" fill="none" stroke="#f22f46" stroke-width="2" opacity=".9"/>
    <circle cx="100" cy="100" r="55" fill="none" stroke="#f22f46" stroke-width="1.5" opacity=".55"/>
    <circle cx="100" cy="100" r="80" fill="none" stroke="#2de2c4" stroke-width="1.2" opacity=".4"/>
    <circle cx="100" cy="100" r="99" fill="none" stroke="#2de2c4" stroke-width="1" opacity=".2"/>
  </svg>
  <div class="wordmark">SCAM<br><span>GYM</span></div>
  <p class="pitch">Spar with a convincing AI scam caller on a real phone call, then get coached.</p>
  <p class="sub">Documentation pack: how it works, why we built it this way, how we keep it safe, how to test it and what it costs.</p>
  <nav class="toc">${toc}</nav>
  <div class="foot"><span>github.com/dljoseph/scam-gym · MIT licence</span><span>${esc(docs[0]?.meta.date ?? "")}</span></div>
</section>`;
}

function page(inner) {
  return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><style>${css}</style></head><body>${inner}</body></html>`;
}

// Runs in the page: turns marked's plain output into the styled components.
function enhance() {
  for (const bq of document.querySelectorAll("blockquote")) {
    const label = (bq.querySelector("strong")?.textContent ?? "").toLowerCase();
    if (/still changing|to confirm|in flux|placeholder/.test(label)) bq.classList.add("flux");
    else if (/warning|risk|watch out|important/.test(label)) bq.classList.add("warn");
    else if (/our red line/.test(label)) bq.classList.add("warn");
    else if (/in short|why it matters|the point|key|tip/.test(label)) bq.classList.add("key");
  }
  // In a decisions document every H3 and what follows it becomes a card.
  for (const doc of document.querySelectorAll("section.doc[data-layout='decisions']")) {
    for (const h3 of [...doc.querySelectorAll(":scope > h3")]) {
      const box = document.createElement("div");
      box.className = "decision";
      h3.before(box);
      let el = h3;
      while (el && !(el !== h3 && /^H[23]$/.test(el.tagName))) {
        const next = el.nextElementSibling;
        box.append(el);
        el = next;
      }
    }
  }
  for (const td of document.querySelectorAll("td, th")) {
    if (/^\s*[~≈]?[$£]?\d[\d.,]*\s*(%|p|¢)?\s*$/.test(td.textContent) || /^\s*\$\d/.test(td.textContent)) td.classList.add("num");
  }
}

const footer = (title) => `<div style="width:100%;padding:0 17mm;font-family:Inter,sans-serif;font-size:7px;color:#7a84a3;display:flex;justify-content:space-between;letter-spacing:.04em">
  <span><b style="color:#0b1530">SCAM <span style="color:#f22f46">GYM</span></b> &nbsp;·&nbsp; ${esc(title)}</span>
  <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;

const docs = files.map(parse);
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const pg = await browser.newPage();

async function render(html, out, title) {
  await pg.setContent(html, { waitUntil: "load" });
  await pg.evaluate(() => document.fonts.ready);
  await pg.evaluate(`(${enhance.toString()})()`);
  await pg.pdf({
    path: out,
    preferCSSPageSize: true,
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: footer(title),
    outline: true,
    tagged: true,
  });
  console.log("wrote", out);
}

const withLayout = (d, html) => (d.meta.layout ? html.replace('<section class="doc"', `<section class="doc" data-layout="${d.meta.layout}"`) : html);

for (const [i, d] of docs.entries()) {
  const html = page(withLayout(d, docHtml(d, i, docs.length)));
  if (process.env.DEBUG_HTML) writeFileSync(join(outDir, `${d.slug}.html`), html);
  await render(html, join(outDir, `${d.slug}.pdf`), d.meta.title);
}

const all = page(coverHtml(docs) + docs.map((d, i) => withLayout(d, docHtml(d, i, docs.length))).join("\n"));
await render(all, join(outDir, "scam-gym-documentation-pack.pdf"), "Documentation pack");
await browser.close();
