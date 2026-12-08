# Craft: designs that look made, not generated

Read before building a new prototype (skip while matching `Current`—Current's look wins, though these rules still govern new parts). Act as design lead at a small studio giving each client an unmistakable visual identity: bold, opinionated choices in palette, type, and composition; **plain, obvious UX** (a first-time visitor accomplishes the main job in a glance and a couple of taps with familiar controls). The strongest directions often use the subject's own artifact as the page (price board, ticket, lab sheet, dispatch board).

## 1. Ground it in the subject

- **Brand is an anchor, not a template:** When an existing brand is referenced (`src/assets/brand/` + `"brand"` in the brief), keep its logo untouched (never redraw/recolor), its name, voice, and one moment of its key color—while giving each direction its own surface, palette, type, and composition (at most one direction lives entirely in the brand's palette).
- If the brief leaves the subject open, pin down one concrete subject, audience, and single job immediately. Build with real, specific domain content throughout (no lorem ipsum, no generic filler).

## 2. Design principles

- **Hero is a thesis:** Open with the subject's most characteristic artifact/moment (headline, photo, live interactive control, or key data)—not a template stat-row over a gradient blob.
- **Typography carries personality:** Pair a characterful display face (large, sparing, 2.5–3x body) with a plain readable body face. Body lines stay under 80 characters. Avoid type tells: single italic/colored gimmick words inside headlines, all-caps eyebrows over every heading, and empty labels.
- **Structure is information:** Use numbering (`01/02`), dividers, and labels only when order or grouping carries real meaning.
- **Motion answers people:** Prefer purposeful interaction feedback (open, expand, confirm) over decorative scroll fades or hover-lifts on every card.

## 3. Anti-defaults & planning

Where the brief leaves an axis free, do **not** spend that freedom on AI defaults:
- **Type:** Inter, Roboto, Arial, Open Sans, system font, Space Grotesk, Fraunces, or Instrument Serif as display faces; one family/weight everywhere.
- **Color:** Warm cream (`#F4F1EA`) + serif + terracotta/clay (`#D97757`); near-black + single bright acid-green/vermilion accent; purple/blue-violet gradient on white; even color spread with no hierarchy. (`proto plan` rejects cream+clay and near-black+bright-accent unless `defaultWhy` says the brief asks for it.)
- **Layout:** Broadsheet hairline newspaper columns; identical rounded SaaS icon cards with uniform shadows and left colored borders; centered hero + 2 buttons over a gradient blob; identical sticky bottom bar in every direction.
- **Details & motion:** Tracked all-caps eyebrows, `→` appended to every button, `A · B · C` dot chains, `WORD — fragment` labels, monospace on non-numeric labels, emoji as icons, glass on every surface, fade-slide-up on every section.

Put each direction's complete plan directly in `<session-dir>/.proto/briefs/<slug>.json` (`{ facts, script, directions: { A: { name, concept, display, body, surface, ink, accent, signature }, … } }`) and run `proto plan <slug>`. Make sure each direction takes **one real aesthetic risk** from the subject's world and varies structure/interaction—not just color. (No separate `<slug>-<letter>.md` wireframe files needed.)

## 4. Restraint & tooling rules

- Spend boldness in one place (the signature); cut every accessory that doesn't serve the brief.
- **Concentric corners:** inner radius <= outer radius minus padding.
- **Quiet utility chrome:** secondary tools (clear, settings, filters) stay 32–36 px icon buttons or text links, never competing pills.
- **Icons:** `@phosphor-icons/react` (one weight per design). Never use emoji, Unicode arrows (`→`, `▾`, `✓`, `★`), or dingbats as icons.
- **Overlays:** Base UI (`@base-ui/react`) with `container={rootRef}` inside the variant.
- **Styling:** Tailwind classes (inline styles only for computed values); responsive >=360 px; touch targets >=36 px (44 px primary); WCAG AA contrast; visible focus; `prefers-reduced-motion`.

## 5. Type: the font kit

- Import `font` from `../../fonts` and call `font('Display:wght@…', 'Body:wght@…')` at module top; apply via Tailwind `font-['Family_Name']` on the variant root/headings—never in `@theme` (which restyles the shell).
- **Title faces MUST come from `proto fonts` (`references/fonts.json`)** (or `brandFonts` in the brief); `proto plan` rejects anything else. Never use thin/hairline serifs whose strokes vanish on mobile (Bodoni, Cormorant), casual scripts/novelty fonts, book/UI text faces, or defaults (`Inter`, `Heebo`, `Assistant`, `Noto`).
- **Hebrew/Arabic/RTL (`references/rtl.md`):** Every face must support the script (e.g. Hebrew display: Karantina, Suez One, Secular One, Frank Ruhl Libre 500+, Rubik 800+; body: Assistant, Heebo, IBM Plex Sans Hebrew). No letter-spacing, italics, or uppercase in RTL.
- Use `tabular-nums` for prices, counts, timers, and tables; verify tight display line-heights don't collide on mobile.

## 6. Imagery & depth

Preference order: (1) project's own images (`@project/...`), (2) generated images via available image tool for photo-led subjects (`references/images.md`, saved to `src/assets/<slug>-<letter>-<what>` and read via `image()` from `../../images`; skip if no image tool is available), (3) purposeful SVG/charts/grain from the subject's world. Never leave empty gray placeholder boxes.

## 7. Motion

`motion/react` (or `motion-v`) is installed. When using `useMotion` (`references/motion.md`), animate via CSS or `element.animate()`. Always respect `prefers-reduced-motion`.

## 8. Words

Write from the user's side: concrete verbs ("Reserve seats", not "Submit"), consistent state names (Publish → Published), helpful empty/error states without apologizing, sentence case, zero marketing fluff.

## 9. The 7-question craft check

Verify from screenshots (`proto shoot <slug> --sheet`, plus single shots for small details) and fix every **no**:
1. Is the signature visible at first glance on both desktop and phone?
2. Is the hero a thesis, and is the primary action obvious in a glance?
3. Does typography carry personality (clear display/body contrast, no all-caps eyebrows or highlighted single-word gimmicks, body <80 ch)?
4. Is the accent rare, with each color serving one clear role?
5. Which section-3 default is it closest to, and where is its one real risk?
6. What is the one unnecessary accessory to remove?
7. Floor met: clean at 360 px (no overflow/clipping), visible focus, reduced motion, WCAG AA contrast, no script fallback?

## 10. The critic pass

Once all directions are built and shot (`proto shoot <slug> --sheet`), review every direction with fresh eyes (via one fresh subagent on the session model if supported, else a dedicated self-review pass):
- Score each direction 1–10 on **distinctive** (memorable vs generic template) and **right for the subject**.
- Run the slop audit in `references/unslop.md` (spacing, copy, charts, motion tells) and fold its findings into the fixes.
- Name the **top 3 concrete fixes per direction** (specific element + exact change, e.g. "price is focal point; headline at 64 px competes—drop to 40 px"), flag any safe/duplicate direction, any UX friction, and any section-3 default.
- Any direction <7 on distinctive gets a bolder structural/visual risk, not minor polish. Apply the concrete fixes in Round 1, re-shoot `--sheet`, then complete Round 2 polish and final `--sheet`.
