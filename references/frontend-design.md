# Frontend Design

Approach this as the design lead at a design studio known for giving every client a distinct visual identity that is not mistaken for anyone else's. This client has already rejected proposals that felt cliché or templated, and is paying for a distinctive point of view: make deliberate, opinionated choices about palette, typography, and layout that are specific to this brief, and give every direction one real aesthetic risk taken from the subject's world.

## 1. Ground it in the subject

- **Brand is an anchor, not a template:** When an existing brand is referenced (`src/assets/brand/` + `"brand"` in the brief), keep its logo untouched (never redraw/recolor), its name, voice, and one moment of its key color—while giving each direction its own surface, palette, type, and composition (at most one direction lives entirely in the brand's palette).
- If the brief leaves the subject open, pin down one concrete subject, audience, and single job immediately. Build with real, specific domain content throughout (no lorem ipsum, no generic filler).
- Make the primary action obvious at a glance with familiar controls. Look to the subject's own artifacts for composition, such as a price board, ticket, lab sheet or dispatch board.

## 2. Design principles

- **Hero is a thesis:** Open with the subject's most characteristic artifact/moment (headline, photo, live interactive control, or key data)—not a template stat-row over a gradient blob.
- **Typography carries personality:** Pair a characterful display face (large, sparing, 2.5–3x body) with a plain readable body face. Body lines stay under 80 characters. Avoid type tells: single italic/colored gimmick words inside headlines, all-caps eyebrows over every heading, and empty labels.
- **Structure is information:** Use numbering (`01/02`), dividers, and labels only when order or grouping carries real meaning.
- **Motion answers people:** Prefer purposeful interaction feedback (open, expand, confirm) over decorative scroll fades or hover-lifts on every card. If a reveal earns its place, use one orchestrated moment.

## 3. Anti-defaults & planning

Where the brief leaves an axis free, do **not** spend that freedom on AI defaults:
- **Type:** Inter, Roboto, Arial, Open Sans, system font, Space Grotesk, Fraunces, or Instrument Serif as display faces; one family/weight everywhere.
- **Color:** Warm cream (`#F4F1EA`) + serif + terracotta/clay (`#D97757`); near-black + single bright acid-green/vermilion accent; purple/blue-violet gradient on white; even color spread with no hierarchy. (`proto plan` rejects cream+clay and near-black+bright-accent unless `defaultWhy` says the brief asks for it.)
- **Layout:** Broadsheet hairline newspaper columns; identical rounded SaaS icon cards with uniform shadows and left colored borders; centered hero + 2 buttons over a gradient blob; identical sticky bottom bar in every direction.
- **Details & motion:** Tracked all-caps eyebrows, `→` appended to every button, `A · B · C` dot chains, `WORD — fragment` labels, monospace on non-numeric labels, emoji as icons, glass on every surface, fade-slide-up on every section.

Put each direction's complete plan directly in `<session-dir>/.proto/briefs/<slug>.json` (`{ facts, script, directions: { A: { name, concept, display, body, surface, ink, accent, signature }, … } }`) and run `proto plan <slug>`. Make sure each direction takes **one real aesthetic risk** from the subject's world and varies structure, alignment (left, centered, or justified when appropriate), and interaction—not just color. (No separate `<slug>-<letter>.md` wireframe files needed.)

**Review the plan before writing the brief file or any code.** For each direction, ask what you would design for a similar brief about the same subject. If the concept, display face or palette is the first one you would reach for there too, replace that part with a choice only this brief leads to. Keep anything the brief, the brand or an existing design system fixes. A replacement must still help people do the page's main job, not just look different.

Pick the risk first and use this list for calibration. Avoiding these defaults alone can still leave a generic plan.

## 4. Restraint & tooling rules

- Spend boldness in one place (the signature); cut every accessory that doesn't serve the brief.
- **Concentric corners:** inner radius <= outer radius minus padding.
- **Quiet utility chrome:** secondary tools (clear, settings, filters) stay 32–36 px icon buttons or text links, never competing pills.
- **Icons:** `@phosphor-icons/react` (one weight per design). Never use emoji, Unicode arrows (`→`, `▾`, `✓`, `★`), or dingbats as icons.
- **Overlays:** Base UI (`@base-ui/react`) with `container={rootRef}` inside the variant.
- **Styling:** Tailwind classes (inline styles only for computed values); responsive >=360 px; touch targets >=36 px (44 px primary); WCAG AA contrast; visible focus; `prefers-reduced-motion`; a harmonious palette.

## 5. Type: the font kit

- Import `font` from `../../fonts` and call `font('Display:wght@…', 'Body:wght@…')` at module top; apply via Tailwind `font-['Family_Name']` on the variant root/headings—never in `@theme` (which restyles the shell).
- **Title faces MUST come from `proto fonts` (`references/fonts.json`)** (or `brandFonts` in the brief); `proto plan` rejects anything else. Use sans-serif when the project requires it. Avoid thin faces whose strokes vanish on mobile, casual scripts/novelty fonts, book/UI text faces, or defaults (`Inter`, `Heebo`, `Assistant`, `Noto`).
- **Hebrew/Arabic/RTL (`references/rtl.md`):** Every face must support the script (e.g. Hebrew display: Karantina, Secular One, Rubik 800+; body: Assistant, Heebo, IBM Plex Sans Hebrew). No letter-spacing, italics, or uppercase in RTL.
- Use `tabular-nums` for prices, counts, timers, and tables; verify tight display line-heights don't collide on mobile.

## 6. Imagery & depth

Preference order: (1) project's own images (`@project/...`), (2) generated images via available image tool for photo-led subjects (`references/images.md`, saved to `src/assets/<slug>-<letter>-<what>` and read via `image()` from `../../images`; skip if no image tool is available), (3) purposeful SVG/charts/grain from the subject's world. Never leave empty gray placeholder boxes.

## 7. Motion

`motion/react` (or `motion-v`) is installed. When using `useMotion` (`references/motion.md`), animate via CSS or `element.animate()`. Always respect `prefers-reduced-motion`.

## 8. Words

Write from the user's side: concrete verbs ("Reserve seats", not "Submit"), consistent state names (Publish → Published), helpful empty/error states without apologizing, sentence case, zero marketing fluff.
