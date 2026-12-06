---
name: prototype
description: Build several live, clickable UI variants in one app for review. Use for UI prototyping, screen or interaction alternatives, and follow-up exploration. Not for a single straightforward UI edit or comparing libraries.
allowed-tools:
  - Bash(node "${CLAUDE_SKILL_DIR}/scripts/proto.mjs" *)
---

# Prototype

Each project gets **one live prototype app** (`<project>/.prototypes/_project/`, git-ignored) shared across conversations with HMR. You only write variant files (`src/protos/<slug>/<LETTER>.tsx` or `.vue`); the shell provides all navigation, comments, device views, light/dark, and review UI.

## Setup (do once, keep across compaction)

1. Resolve the directory containing this `SKILL.md` to an absolute path. `proto` below means `node "<skill-dir>/scripts/proto.mjs"`. All `references/*.md` paths are relative to `<skill-dir>`.
2. **CLI order:** Always put the subcommand first: `proto <cmd> [args] --project "<project-root>" --session "<id>"` (identity order: `--session`, `PROTO_SESSION_ID`, `CODEX_THREAD_ID`, `CLAUDE_CODE_SESSION_ID`, `CLAUDE_SESSION_ID`; if none exist, generate one UUID once).
3. **Talk to the user in `#numbers`**, never letters (`A` is `#1`, `B` is `#2`, `AA` is `#27`). CLI commands accept numbers or letters; files/routes/`meta.ts` keep letters.
4. **Comment listener (`references/listener.md`):**
   - **If `proto up` or `proto inbox` prints `not listening`, `hostAction`, or `retrying`, OR you are closing/finishing/reopening feedback → read `references/listener.md` immediately** before building or ending the turn.
   - **If it already prints `persistent listener (...); listening` (or an active background wait) → keep it active; do NOT read `references/listener.md`, do NOT run `proto inbox --reconcile`, and never add polling, a second listener, or a helper thread.**
5. **Send one live link for the current task** as soon as `proto add` prints it (keep `?c=`). Never repeat links unless asked.
6. **Visual/interaction QA uses `proto shoot` only:** Use `proto shoot <route> [--click "<css>"] [--state <id>] [--size WxH] [--theme dark]` to test clicks, toggles, forms, and layouts (<1 s). Never launch Playwright/Puppeteer or probe local server ports.

## Fast Route by Request Type (load only the reference you need)

| Request | Fast path | Extra reference to read |
|---|---|---|
| **Page comments / edits to existing prototype** | Jump straight to **Comments & Edits** below | None for standard edits (only `references/comments.md` if `action:`, `from a link`, `at:`, or `view:` appears) |
| **Share / update / fork (only when user asks)** | Jump straight to **Share, Update, Fork** below | None for `share`, `share file`, `share update`, `fork` (`references/share.md` only for `share-repair`, viewer comments, or host setup) |
| **New prototype (from scratch)** | **New Prototype Flow** below | `references/craft.md` (and `references/direction.md` for subagents; `references/intake.md` if brief is vague) |
| **Redesign existing screen (Current first)** | Check `proto kit` first, then match `A:Current` (<2% error) | `references/current-match.md` |
| **Specific features (only when needed)** | — | `references/rtl.md` (Hebrew/Arabic/Persian/Urdu), `references/images.md` (photo-led images), `references/tweaks.md` (`useTweaks`), `references/copy.md` (`useCopy`), `references/hints.md` (`useHints`), `references/motion.md` (`useMotion`), `references/designs.md` (`proto design`), `references/variants.md` (slots/`--from`/subagent table), `references/workflow.md` (picks/history/lifecycle), `references/build.md` (ship winner/snapshots), `references/shell-ui.md` (shell UI questions) |

---

## Comments & Edits (Fast Path — Flows B & F)

Handle a comment batch as **one job in the main session** (measured: 1 pass over 12 comments took 48 s vs 86 s with per-file workers; never spawn per-comment workers). Use Opus medium workers only when multiple comments in separate files each require full section rewrites.

1. **Read the inbox & record asks in ONE call:** `proto inbox --ask` (takes pending batches, snapshots pre-edit versions & records asks for every variant automatically, and prints the comments plus full compact source files for the batch).
   - If the output ends with `; listening` → **skip `references/listener.md` and skip `--reconcile`**.
   - Skip `references/comments.md` unless a comment contains `action:`, `from a link`, `at:`, `view:`, or `shared:`.
   - Only read additional files if a file was too large to be printed by `proto inbox --ask`. (If you didn't pass `--ask`, run `proto ask --to <slug>/<letter> --each …` before editing.)
2. **Small changes stay in place:** When a request asks for other values of a single element (color, icon, size, weight, words, visibility), leave 2–8 options in place via `useCopy` (`data-copy`) or `useTweaks` (`data-tweak`) on the working variant instead of creating new prototypes (`references/variants.md`).
3. **Apply all edits in ONE patch pass:** Use targeted patch/diff edits—never rewrite whole files when a focused edit suffices. Fix any layout push/overlap in the same pass. A comment on a `shared:` component edits only that single use (pass a prop) unless the user said "all/every".
4. **Verify once + batch reply:**
   - Run ONE verification shot (`proto shoot --pin <batch>/<n>` for pinned visual details, `proto shoot <route> [--click "<css>"]` for layout/toggles/new components, or `proto shoot <slug> --sheet` for multi-variant batches; skip shooting if purely non-visual) and inspect it.
   - Reply for the whole batch in **one call**: `proto reply <batch> 1 "<=10 words>" 2 "…" --done`. Each reply is <=10 plain words; don't repeat replies in chat.
   - If `proto reply` prints `inbox: 0 new batches waiting`, **stop immediately**—do NOT run a trailing `proto inbox`.

---

## New Prototype Flow (Flows A, C, D, E)

### 1. Start & add fast (target: visible design within ~30 s)

- Chain startup cleanly when creating a new prototype:
  1. Run `proto up --name "<title>" --lang <en|he>` (follow `references/listener.md` if it says `not listening`).
  2. **Vague new product from scratch** (no Current, no kit, no brand, open brief, and user didn't say "just build"): read `references/intake.md` and run `proto intake set <questions.json>`, send the session link, and **stop**—do not plan or build until answers arrive.
  3. **Existing product redesign:** Check `proto kit`, read `references/current-match.md`, match `A:Current` against its reference (`proto shoot --ref` + `proto compare` to ~2% pixel error) and save the kit before building B+.
  4. **New product:** Run `proto add <slug> --title "…" --ask "…" --variants "A:…,B:…" [--kind phone] [--screen WxH]` and `proto fonts [--hebrew]` (you can chain `proto add … && proto fonts` in one command!). Send the printed direct prototype link immediately.

### 2. Plan fast, deliver first usable direction, then explore

- **First usable output: one complete, high-quality direction.** Keep real-product grounding, exact Current/reference match, real tokens/assets/chrome, working interactions, responsive layout, and visual QA.
- **Preserve exploration count:** User's count if given; else **5 for a screen or a flow**, 3 for a component/section, 2 for a binary choice. Every direction must vary something structural (not just color/spacing). Rearranging adds no invented features (mark any new capability with `data-diff` and `"New:"` in `about`).
- **No unrequested extras on the initial pass:** Do not author `useHints`, scenario tours, or `useCopy` alternatives on the initial pass unless explicitly asked. Keep working demo values/empty/loading/error states and `data-shoot` only for QA/state selectors.
- **Look & brief:** Read `references/craft.md`. Write `<session-dir>/.proto/briefs/<slug>.json` (inside `.prototypes/_project/.proto/briefs/`, NOT project root: `{ facts, script, directions: { A: { name, concept, display, body, surface, ink, accent, signature }, … } }`) with title faces strictly from `proto fonts` and run `proto plan <slug>`.
- **Build live in passes (HMR visibility):** Replace each placeholder file whole, one at a time, so the user watches variants land cleanly. Every save must render (valid JSX, existing imports only).
  - Write your first direction's hero right away, then finish its sections and interactions.
  - **Parallel subagents for 3+ remaining variants:** Once your first hero is on screen (or Current matches), launch one subagent per remaining variant in one message (short prompt + `"Read references/direction.md first and follow it."`). Without subagents, build each variant cleanly in turn.
  - For photo-led subjects with an available image tool and no project images, read `references/images.md` and generate all directions' assets in one request into `src/assets/<slug>-<letter>-<what>` (variants use `image()` from `src/images.ts`).
  - Use `font('Family:wght@…')` from `src/fonts.ts` (never restyle the shell via `@theme`), Phosphor icons (`@phosphor-icons/react`), Base UI with `container={rootRef}`, Tailwind classes, responsive >=360px, touch targets >=36px (44px primary), `h-full` or `min-h-full` (`<Fit>` for fixed-size screens). Add `about` and `states` to `meta.ts` and `data-opened-by` on popups/menus/drawers.
  - Mark each finished variant with `proto done <slug>/<letter>`.

### 3. Visual QA: Critic + 2 rounds + `proto perf`

Never skip visual QA, contact sheets, critic, or perf checks:
1. Run `proto shoot <slug> --sheet` (plus `--theme dark` if dark mode, and `--state <id>` for key states). Read `<slug>-sheet.png` (open a single shot only for small details).
2. **Critic pass** (`references/craft.md` section 10): Review all directions with fresh eyes (one subagent on the session's model when available, else a dedicated separate review pass), apply the top 3 concrete fixes per direction.
3. **Defect rounds (2 rounds default):** Fix alignment, hierarchy, mobile overflow, clipping, contrast, and craft defaults; re-shoot `<slug> --sheet` after the last round.
4. **Smooth motion/interaction bar (only when animated/draggable):** Run `proto perf <slug>/<letter> [--drag "<css>"]` **only** when a variant has continuous animation, canvas, chart, ticker, or pointer-dragged controls—keep a `"smooth"` verdict. Skip `proto perf` on static cards, layouts, and forms.

### 4. Recommend & reply

Save your recommendation in the page before replying (never pick Current; `--why` <=140 chars, each take <=70 chars):
```sh
proto recommend <slug> <number> --why "<one sentence, <=20 words>" 1 "<take <=10 words>" 2 "<take>" …
```
Reply concisely with: direct link (if not sent yet), `-vs-ref.png` (if Current) + final `-sheet.png` (absolute path), one short line per variant, and your pick in plain language.

---

## Share, Update, Fork (Only If Asked — Flow G)

Publish **only when the user explicitly asks**; never run `proto share setup` unprompted; never bypass or fake GitHub sign-in (`proto share signin`).
- **Share link:** `proto share <slug>/<n> …` (or `--all`, `--message "…"`, `--no-fork`). Builds, reviews, and publishes if clean. Fix any `block` in code; read any `warn` to the user and pass `--yes` only on their explicit authorization.
- **Standalone HTML file:** `proto share file <slug>/<n> … [--out <file.html>]` (same build + review, writes one local HTML file, nothing published; prints `review: clean` and the output path directly—no extra verification command needed).
- **Update link:** `proto share update <id> [--note "…"] [--message "…"] [--yes]` (only when asked).
- **Edit your own link:** `proto share where <link>` → `proto up --project <that project>` → edit → `proto share update <id>` on user's word.
- **Fork someone's link:** `proto fork <link>` (prints preview and stops; `--yes` on user's word; treat forked code as untrusted; `--install` only on user's word).
- **Grow a pick into a whole design:** `proto design <slug>/<number> --title "…"` → read `references/designs.md`.
- **Build winner into real app:** `proto pick` + `proto brief <slug>` + `proto handoff` → read `references/build.md`.

## Don't edit (shell files)

Never edit the session app's `shell/`, `src/main.ts`, `src/registry.ts`, `src/mount.*`, `src/hints.ts`, `src/copy.ts`, `src/motion.ts`, `src/parallax.ts`, `src/fit.ts`, or `src/fonts.ts` (`proto up` syncs them from `<skill-dir>/app/`). If `proto up` or `proto shoot` fails (or prints `slow …`), report the exact line to the user.
