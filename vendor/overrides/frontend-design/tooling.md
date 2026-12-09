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
