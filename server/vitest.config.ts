import { defineConfig } from "vitest/config";

export default defineConfig({
  // Load the agent's Markdown files as text, as Wrangler does when it bundles the Worker.
  plugins: [
    {
      name: "markdown-as-text",
      transform(code, id) {
        if (id.endsWith(".md")) return { code: `export default ${JSON.stringify(code)};`, map: null };
      },
    },
  ],
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
