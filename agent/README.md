# The Scam Gym agent

This folder is Scam Gym's agent: who Julie and Sam are, how each drill is run, the tools they can use and what is remembered. It is plain Markdown so that a person, or any AI model, can read and change it without touching code. The call server (`../server/`) reads these files when it is built, so what you read here is what the characters are told.

| Folder | What's in it |
|---|---|
| [`identity/`](identity/) | Who's who: [Scam Gym](identity/scam-gym.md) and its rules, [Julie](identity/julie.md) the scam caller, [Sam](identity/sam.md) the coach, [how they talk on the phone](identity/voice.md) and [who the callers are](identity/callers.md) |
| [`skills/`](skills/) | How each job is done, in the Agent Skills format (`<skill>/SKILL.md`): the [bank fraud](skills/bank-fraud-call/SKILL.md), [parcel fee](skills/parcel-fee-call/SKILL.md) and [tech support](skills/tech-support-call/SKILL.md) drills, the [debrief](skills/debrief/SKILL.md), the [scorecard review](skills/scorecard-review/SKILL.md) and [learning from each drill](skills/learn-from-a-drill/SKILL.md) |
| [`tools/`](tools/) | The tools Julie and Sam can call during a call, and the services and MCP servers used to build Scam Gym |
| [`memory/`](memory/) | What is kept, for how long and why |

## How a call puts it together

1. **Welcome:** the "Welcome greeting" in `identity/scam-gym.md`, spoken while the call connects.
2. **Julie:** her instructions are the "System prompt" in `identity/julie.md`, with the drill's "Story" from its skill, today's date and season, and the speech rules from `identity/voice.md`. Her first line is the skill's "Opening line", so she speaks without waiting for the model. She may use the tools listed in her front matter.
3. **Sam:** when the drill ends, Sam's first words are the matching "Handover" in `identity/sam.md`. Sam's instructions are its "System prompt", with the steps from `skills/debrief/SKILL.md` and the drill's red flags and rule from its skill.
4. **After the call:** the review in `skills/scorecard-review/SKILL.md` marks the red flags and good moves on the scorecard page. Then `skills/learn-from-a-drill/SKILL.md` updates the drill's playbook, so Julie and Sam start the next call of that drill a little wiser.

## Changing it

- Edit the sections under `## ` headings. A section is used word for word; `{{placeholders}}` are filled in for each call and are listed at the top of each file. Text in `<!-- -->` and before the first `## ` heading is for readers only.
- Keep section headings as they are: the server looks sections up by heading, and the tests fail if one is missing or a placeholder is misspelt.
- Run `npm test` in `../server/`. A change reaches live calls when it is merged to `main`.
- A new drill is a new skill folder plus its story details in `server/src/locale.ts`.
