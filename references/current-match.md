# Grounding in the real product: Current first & design kits

When changing something that already exists (a screen, tab, or component), variant **A is "Current"**: a faithful rebuild of what ships today, close enough that the user cannot tell it from a screenshot of the real app at a glance. Every other variant starts as a copy of Current and changes only what its direction is about.

> **Speed rule:** Skip the design guide while matching Current or building alternatives within the product’s design system. For a new visual direction after Current, resolve `proto skill --for design --print` as described in SKILL.md. Chain `proto up … && proto add …` in one command, send the live link immediately (SKILL.md, Setup step 5: once per turn), and skip `proto perf` unless a variant has animation, canvas, or drag.

## 1. Check the project's design kit first

Use the saved screens printed by `proto up`. Run `proto kit` only for missing details. A kit stores matched `src/theme.css`, shared chrome (`parts`), extra packages, phone screen size and saved Currents. Read `references/design-system.md` and run `proto system` for the product's DESIGN.md.

For the same screen in a new prototype, reuse Current before rebuilding. Prefer an up-to-date local match. `--current <screen>` finds the default kit or a unique named kit. For duplicates, specify `--kit=<name>`. If another linked Git worktree has the match, use the exact `--kit=<name> --current <screen> --from-worktree` flags printed for it. This copies into a new prototype and leaves the original alone. The CLI checks the tracked files again at add time. If they changed, match locally. For edits to an existing prototype keep its Current in place.

If a kit exists, add the prototype on it:

```sh
proto add <slug> --title "…" --variants "A:Current,B:…" --kit [--current <screen>]
```

- **Up to date:** Steps 2–5 below are done. With `--current <screen>`, shoot once against its reference (command printed). Check the same state, size and theme. If it matches, go straight to the other variants without rewriting or re-saving Current. If it differs or lacks a reference, capture the real screen and correct the mismatch first. For a new screen, capture its reference and match Current on the kit's theme/parts.
- **Out of date** (names changed files): update `theme.css`/parts for those files only, capture a fresh screenshot, re-match Current, and re-save the kit.
- **Commits since save, tracked files unchanged:** kit holds; compare a fresh screenshot against the saved reference.

## 2. Building Current from scratch (no kit yet)

1. **Reference screenshots** into `.proto/ref/<slug>/`, and inspect each:
   - Web: 1440px wide (desktop) or 390px at 3x (phone).
   - iOS simulator: lease via Simlock (`device_open` on "Simlock" host, never `xcrun simctl list`), then `device_screenshot`.
   - Mac app: `screencapture -l <window id> <file>`.
   - Nothing running: ask the user (or use existing repo/doc screenshots).
2. **Real assets:** Import images/illustrations/fonts directly via `@project/<path>`. Add matching web icon packages (`pnpm add --ignore-workspace`) before writing variants. Never substitute emoji or text glyphs for icons.
3. **Real tokens:** For web, `proto system theme` puts them in `src/theme.css` (`proto add` already did if the theme was empty). Never `@import` the product's global stylesheet: it restyles the page around the designs. For native (RN/SwiftUI/Android), copy exact values into `src/theme.css` with source-file comments. New token names go in `@theme {}`; overrides of Tailwind's own (`--font-sans`, `--text-xs`, `--radius-2xl`) go on a wrapper class (`.app { … }`) so the shell isn't restyled.
4. **Real components first:** `proto system find <element>` for each button, card, sheet or header, and import what it finds (`references/design-system.md`). Only chrome that has no component of its own goes in `src/protos/<slug>/parts.tsx`, once, measured from source (screenshot wins when source and screenshot disagree). For iPhone status bars, use bundled `src/phone-status/ios.svg` as a `currentColor` mask (see `src/phone-status/README.md`).
5. **Device size:** Pass `--screen <w>x<h>` in points for phone references (e.g. `--screen 402x874` for iPhone 17). Give it portrait unless the app opens landscape (`874x402` opens on its side). Either way the reviewer can turn the phone, so lay out from the screen's own size, not one orientation.
6. **CSS isolation tip (avoids wasted compare rounds):** The prototype shell loads Tailwind Preflight (`line-height: 1.5`) and sets `-webkit-font-smoothing: antialiased` on `[data-mount]`. On Current's root element, explicitly set `lineHeight: 'normal'` (or the source's exact `line-height`), exact `fontFamily`, `boxSizing: 'border-box'`, and `WebkitFontSmoothing: 'auto'` (when matching a standard browser/non-antialiased screenshot) on your very first write so typography and element heights match immediately on try 1. When matching one element (`--el`), place it top-left with whole-pixel padding (e.g. `p-6`) instead of centering it: centering can put it on a half pixel, which blurs its text and borders and reads as pixel error. Never write Python PIL diff scripts or launch Playwright—`proto compare` already computes exact per-column/per-third pixel error and writes `-compare.png`.
7. **Match loop (target <= ~2% pixel error):**
   Write `A.tsx` matching the source + reference, then run `proto compare` first (it renders reference, build, and 4x diff plus exact % error in ~0.55 s):
   ```sh
   proto compare <slug>/A --ref .proto/ref/<slug>/<file>.png [--el "<css>"]
   ```
   Inspect `<slug>-A-compare.png` (and column/third error numbers). Fix any real differences and re-run `proto compare` until pixel error is under ~2% (or two tries in a row stop lowering it). Once matched, chain the `-vs-ref.png` overlay, `done`, and kit save in **one** command:
8. **Save the kit immediately after Current matches (one chained call):**
   ```sh
   proto shoot <slug>/A --ref .proto/ref/<slug>/<file>.png && proto done <slug>/A && proto kit save <slug> --sources <theme and chrome source files> && proto kit screen <screen> <slug>/A --sources <screen component files>
   ```
   Add what the code can't show to the DESIGN.md it names, concisely (product, what key tokens are for, invented values, parts, pitfalls). For a kit-preserving variant, build B+ directly. Skip `proto plan` and the new-direction guide and critic reference. Use these checks for B+: inspect `proto shoot <slug> --sheet`, check the layout at 360 px plus contrast, focus and real interactions (`--click` for toggles), correct defects and re-shoot. Finish with `proto done <slug>/B && proto recommend <slug> …`.

## 3. Reusable region specs (for multi-round rebuilds)

When refining the same complex region over many rounds, extract its measurements once into `src/protos/<slug>/spec/<region>.md` (boxes, colors, fonts, icon paths, layers with source lines, screenshot winning on conflict) plus the one-SVG rule (draw all non-text graphics in one absolutely positioned SVG in region coordinates; only text is HTML boxes on top).
- Measured baseline: builds from source took 150–470 s; builds from a spec took 30–90 s; writing a spec costs 3–9 min (pays off from rebuild 2–3+, not one-off rounds).
- Measured on a plugin toolbar: with the one-SVG line, Sonnet medium hit 2.43–2.50% pixel error on first build in 21–23 s (vs 3.64% without, or Opus high 130 s to discover SVG).

## 4. External brand source

When a request points to an external repo, website, or App Store page (not Current—nothing ships to match), inspect it first (`gh repo view`, `gh api`, or browser) and save real logos/assets to `src/assets/brand/`, plus notes under `"brand"` and `"brandFonts"` in `.proto/briefs/<slug>.json`. Keep the logo untouched, name, voice and one moment of key color. Allow new directions their own composition and palette within the brief.
