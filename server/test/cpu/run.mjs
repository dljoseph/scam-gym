// Bundle the CPU measurement the way Wrangler bundles the Worker (one minified
// file, no on-the-fly TypeScript), warm Node's own lazily loaded web APIs
// (workerd implements fetch and streams natively, so they shouldn't count),
// then run it.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "scam-gym-cpu-"));
const outfile = join(dir, "measure.mjs");
await build({
  entryPoints: [new URL("./measure.ts", import.meta.url).pathname],
  bundle: true,
  platform: "node",
  format: "esm",
  minify: true,
  outfile,
  // The agent's Markdown files, as text (as Wrangler's "rules" do).
  loader: { ".md": "text" },
  logLevel: "warning",
});

const response = new Response(
  new ReadableStream({
    pull(c) {
      c.enqueue(new TextEncoder().encode("event: x\ndata: {}\n\n"));
      c.close();
    },
  }),
  { headers: { "content-type": "text/event-stream" } },
);
const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
while (!(await reader.read()).done) {}
new AbortController();
new Headers({ a: "b" });
structuredClone({ a: [1] });

try {
  await import(pathToFileURL(outfile).href);
} finally {
  setTimeout(() => rmSync(dir, { recursive: true, force: true }), 2000);
}
