// The agent's Markdown files are bundled as plain text (wrangler.jsonc "rules").
declare module "*.md" {
  const text: string;
  export default text;
}
