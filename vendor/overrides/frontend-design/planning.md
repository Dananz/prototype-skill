## 3. Anti-defaults & planning

Where the brief leaves an axis free, do **not** spend that freedom on AI defaults:
- **Type:** Inter, Roboto, Arial, Open Sans, system font, Space Grotesk, Fraunces, or Instrument Serif as display faces; one family/weight everywhere.
- **Color:** Warm cream (`#F4F1EA`) + serif + terracotta/clay (`#D97757`); near-black + single bright acid-green/vermilion accent; purple/blue-violet gradient on white; even color spread with no hierarchy. (`proto plan` rejects cream+clay and near-black+bright-accent unless `defaultWhy` says the brief asks for it.)
- **Layout:** Broadsheet hairline newspaper columns; identical rounded SaaS icon cards with uniform shadows and left colored borders; centered hero + 2 buttons over a gradient blob; identical sticky bottom bar in every direction.
- **Details & motion:** Tracked all-caps eyebrows, `→` appended to every button, `A · B · C` dot chains, `WORD — fragment` labels, monospace on non-numeric labels, emoji as icons, glass on every surface, fade-slide-up on every section.

Put each direction's complete plan directly in `<session-dir>/.proto/briefs/<slug>.json` (`{ facts, script, directions: { A: { name, concept, display, body, surface, ink, accent, signature }, … } }`) and run `proto plan <slug>`. Make sure each direction takes **one real aesthetic risk** from the subject's world and varies structure, alignment (left, centered, or justified when appropriate), and interaction—not just color. (No separate `<slug>-<letter>.md` wireframe files needed.)

**Review the plan before writing the brief file or any code.** For each direction, ask what you would design for a similar brief about the same subject. If the concept, display face or palette is the first one you would reach for there too, replace that part with a choice only this brief leads to. Keep anything the brief, the brand or an existing design system fixes. A replacement must still help people do the page's main job, not just look different.

Pick the risk first and use this list for calibration. Avoiding these defaults alone can still leave a generic plan.
