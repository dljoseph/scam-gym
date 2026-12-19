// Reading the agent's Markdown files (../agent at the root of the repository).
//
// Julie, Sam, the drills and the tools are written as Markdown so that any
// person or AI can read and change them without touching code. Each file has
// optional YAML-style front matter, a title and an introduction for readers,
// then "## " sections. Only the sections are used at run time: the server
// looks a section up by its heading and fills in its {{placeholders}}.
//
// Template rules, kept deliberately small:
//   {{name}} or {{a.b}}     the value (a missing value is an error, so typos fail tests)
//   {{#name}}...{{/name}}   the text inside, only when the value is set and not empty
//   {{^name}}...{{/name}}   the text inside, only when the value is missing or empty
//                           (blocks can nest inside a block of a different name)
//   <!-- ... -->            a note for readers, never sent to the model

export interface AgentDoc {
  /** Front matter, as plain strings. */
  meta: Record<string, string>;
  /** Section bodies by heading, in lower case. */
  sections: Map<string, string>;
}

export type Vars = { [key: string]: unknown };

export function parseDoc(source: string, path = "agent file"): AgentDoc {
  let text = source.replace(/\r\n/g, "\n");
  const meta: Record<string, string> = {};
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (fm) {
    for (const line of fm[1].split("\n")) {
      const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
      if (m) meta[m[1]] = m[2].trim().replace(/^"(.*)"$/, "$1");
    }
    text = text.slice(fm[0].length);
  }
  text = text.replace(/<!--[\s\S]*?-->\n?/g, "");
  const sections = new Map<string, string>();
  let current: string | undefined;
  let lines: string[] = [];
  const flush = () => {
    if (current === undefined) return;
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    if (sections.has(current)) throw new Error(`${path}: two sections called "${current}"`);
    sections.set(current, lines.join("\n"));
  };
  for (const line of text.split("\n")) {
    const h = /^## (.+?)\s*$/.exec(line);
    if (h) {
      flush();
      current = h[1].toLowerCase();
      lines = [];
    } else if (current !== undefined) {
      lines.push(line);
    }
  }
  flush();
  return { meta, sections };
}

export function section(doc: AgentDoc, heading: string, path = "agent file"): string {
  const body = doc.sections.get(heading.toLowerCase());
  if (body === undefined) throw new Error(`${path}: no "## ${heading}" section`);
  return body;
}

/** A section written as a bullet list, one item per "- " line. */
export function listSection(doc: AgentDoc, heading: string, path = "agent file"): string[] {
  return section(doc, heading, path)
    .split("\n")
    .map((l) => /^\s*-\s+(.*)$/.exec(l)?.[1]?.trim())
    .filter((l): l is string => !!l);
}

/** The JSON inside a section's ```json fence. */
export function jsonSection(doc: AgentDoc, heading: string, path = "agent file"): unknown {
  const m = /```json\n([\s\S]*?)\n```/.exec(section(doc, heading, path));
  if (!m) throw new Error(`${path}: "## ${heading}" has no json block`);
  return JSON.parse(m[1]);
}

function lookup(vars: Vars, name: string): unknown {
  let v: unknown = vars;
  for (const part of name.split(".")) {
    if (v === null || typeof v !== "object" || !(part in (v as object))) return undefined;
    v = (v as Record<string, unknown>)[part];
  }
  return v;
}

const isSet = (v: unknown) => !(v === undefined || v === null || v === false || v === "" || (Array.isArray(v) && v.length === 0));

/** Fill in a template's placeholders. Values are inserted as they are and never read as templates. */
export function render(template: string, vars: Vars, path = "agent file"): string {
  const blocks = /\{\{([#^])([\w.]+)\}\}([\s\S]*?)\{\{\/\2\}\}/g;
  let out = template;
  // Resolve blocks first, outermost first, until none are left, so a block can
  // sit inside a block of another name.
  for (let pass = 0; pass < 5; pass++) {
    const next = out.replace(blocks, (_m, kind: string, name: string, inner: string) => {
      const on = isSet(lookup(vars, name));
      return (kind === "#" ? on : !on) ? inner : "";
    });
    if (next === out) break;
    out = next;
  }
  return out.replace(/\{\{([\w.]+)\}\}/g, (_m, name: string) => {
    const v = lookup(vars, name);
    if (v === undefined || v === null) throw new Error(`${path}: no value for {{${name}}}`);
    return String(v);
  });
}
