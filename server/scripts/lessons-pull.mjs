// Prints each drill's recent lessons as dated lines, ready to review and paste
// into that drill's "Lessons" section in agent/skills/<drill>/SKILL.md.
//
//   SCAM_GYM_URL=https://<your worker> SCAM_GYM_CODE=<access code> npm run lessons:pull
//
// Only lines a person has read and kept should go into the skill files: they are
// sent to Julie or Sam on every call of that drill.

const base = (process.env.SCAM_GYM_URL ?? "").replace(/\/+$/, "");
const code = process.env.SCAM_GYM_CODE ?? "";
if (!base || !code) {
  console.error("Set SCAM_GYM_URL (the call server's address) and SCAM_GYM_CODE (an access code).");
  process.exit(1);
}

const res = await fetch(`${base}/lessons`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ code }),
});
const data = await res.json().catch(() => ({}));
if (!res.ok || !data.ok) {
  console.error(`The server said no (${res.status}): ${data.error ?? "no reason given"}`);
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
if (!data.learning) console.log("Note: learning is switched off on this server (LEARNING is not \"on\").\n");
for (const [drill, { recent, reviewed }] of Object.entries(data.drills)) {
  const known = new Set([...reviewed.julie, ...reviewed.sam].map((x) => x.toLowerCase()));
  const fresh = (who, notes) => notes.filter((n) => !known.has(n.toLowerCase())).map((n) => `- ${today}, for ${who}: ${n}`);
  const lines = [...fresh("Julie", recent.julie), ...fresh("Sam", recent.sam)];
  console.log(`## ${drill} (learned from ${recent.drills} drill${recent.drills === 1 ? "" : "s"})`);
  console.log(lines.length ? lines.join("\n") : "(nothing new)");
  console.log("");
}
