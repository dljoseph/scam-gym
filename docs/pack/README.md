# Scam Gym documentation pack

Plain-English documents for hackathon judges and anyone curious about how Scam Gym works. Each one is written in Markdown here and built into a branded PDF in [`pdf/`](pdf/).

| | Document | What it covers | PDF |
| --- | --- | --- | --- |
| 1 | [How Scam Gym works](01-how-it-works.md) | What a drill feels like, the parts and what each does, one turn of conversation, how the winner is decided | [PDF](pdf/01-how-it-works.pdf) |
| 2 | [Why we built it this way](02-design-decisions.md) | Thirteen decisions, the reasons for each and what we gave up | [PDF](pdf/02-design-decisions.pdf) |
| 3 | [Safety and ethics](03-safety-and-ethics.md) | Consent, no real organisations, nothing worth stealing, data kept and deleted, abuse limits | [PDF](pdf/03-safety-and-ethics.pdf) |
| 4 | [Judges' guide: try it in two minutes](04-judges-testing-guide.md) | How to start a drill, what to try, limits and troubleshooting | [PDF](pdf/04-judges-testing-guide.pdf) |
| 5 | [Running costs](05-running-costs.md) | Cost per drill, fixed costs, the judging budget and costs at scale | [PDF](pdf/05-running-costs.pdf) |

All five in one file, with a cover: [scam-gym-documentation-pack.pdf](pdf/scam-gym-documentation-pack.pdf).

The technical reference is [docs/ARCHITECTURE.md](../ARCHITECTURE.md) and [server/README.md](../../server/README.md).

## Rebuilding the PDFs

The PDFs use the same colours as the landing page and the scorecard page, the Inter typeface (falling back to the system font if it isn't installed), and the diagrams in [`diagrams/`](diagrams/).

```bash
cd docs/pack/build
npm install
npm run build        # writes docs/pack/pdf/*.pdf
```

The build needs a Chromium that Playwright can launch (`npx playwright install chromium` if you don't have one, or set `CHROMIUM_PATH`). Callouts are ordinary Markdown quotes: one that starts with **Warning** or **Watch out** prints in red, **In short** or **Tip** in teal.
