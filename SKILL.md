---
name: prototype
description: Build several live, clickable UI variants in one app for review. Use for UI prototyping, comparing sound files, screen or interaction alternatives, and follow-up exploration. Not for a single straightforward UI edit or comparing libraries.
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
   - **If `proto up` or `proto inbox` prints `not listening`, `hostAction`, or `retrying`, OR you are closing/finishing/reopening feedback → read `references/listener.md` immediately** before building or ending the turn (for a new prototype, send its link first: step 5).
   - **If it already prints `persistent listener (...); listening` (or an active background wait) → keep it active; do NOT read `references/listener.md`, do NOT run `proto inbox --reconcile`, and never add polling, a second listener, or a helper thread.**
5. **Send the link once per turn, as a clickable Markdown link.** Copy the direct URL from the last line of `proto add` unchanged, including `?c=`. Omit dashboard and unrelated URLs.
   - **Now:** the moment `proto add` returns for a new prototype, in every flow, your next action is sending the link, before the listener, brief, screenshots or code. The user watches the variants fill in live. Use the host's tool for showing a message mid-turn if it has one (T3 Code: `send_to_user`; load it if deferred), since text between tool calls can collapse. Without such a tool, write a message that holds only the link and one short line.
   - **In the final answer:** if the message tool delivered the link this turn, leave it out: that message stays on screen, and a second link is a duplicate. In every other case start the final answer with it: no such tool, the call failed, the link went out only as text between tool calls, or this turn updates an existing prototype. For follow-up edits, use the `Link for your final answer:` printed by `proto inbox` or `proto ask`. A single working variant opens directly. For changes across variants, link to the prototype overview.
6. **Visual/interaction QA uses `proto shoot` only:** Use `proto shoot <route> [--click "<css>"] [--state <id>] [--size WxH] [--theme dark]` to test clicks, toggles, forms, and layouts (<1 s). **Never** launch Playwright/Puppeteer MCP, probe local ports, `rg scripts/`, or read unrelated memory/team files during a prototype run.
7. **Say the plan first.** Before you start, tell the user in a sentence or two what you plan to do, in the same message as your first tool call. While you work, give the user a short update alongside your next tool call whenever you start a major new part of the work, change your plan, or launch something slow. The link still goes out the moment `proto add` returns (step 5).
8. **Make slow commands finish sooner.** Still run every test and check you normally would, just as often, including the slow ones. Split slow commands into parts that don't depend on each other and run them at the same time in one tool call (for example, `proto shoot` for different variants). Keep the `&&` chains below in order, since each step needs the one before it. When you write a script to check or measure something, make it finish in about a minute, unless you need a longer run to get a reliable answer. Don't save time in a way that could overload the computer, damage the user's project, or make the results less reliable. Before deleting something you didn't create, look at what it contains, and ask first if it holds anything the user didn't mention. Still ask for authorization when you normally would, and keep working if the user asked you to.

## When a question needs an example

First try one short question in plain language. If the wording alone makes the difference clear, ask normally, even if the answers lead to different screens. Decide minor details yourself.

When understanding depends on seeing what happens to the same data, proactively show one small clickable inline example. This includes explaining who sees or can change what, how membership works, or how competing actions affect the outcome. A permission that changes with state merits a before/after example even when phrased as a yes/no question. Verify current behavior first. For a choice, number the options, recommend one and invite a number. See `references/inline.md` section 3 (T3 Code: `html_preview`, then `html_render`).

If the rule is already settled and the question is how to display its result (such as masking private data), suggest wording directly. For design review or trying a prototype, use localhost, even for one control or one screen. Keep existing work there. Honor explicit requests for inline sketches.

## Remember rules across conversations

- **Capture automatically.** When the owner gives a clear standing instruction in chat or a page comment, save it with `proto rules <slug> --always "Animate every entrance and exit."` and apply it now and on future edits. For a deferred implementation note use `proto rules <slug>/2 --build "On iOS, use native controls."` Leave the preview alone for that note. A note never starts a Build. For a new prototype, save after sending the link, before planning.
- **Respect scope.** Use the prototype for all its variants, a route for a specific variant, or `--project-default` instead of a route only for explicit instructions across the app or project. Keep platform and element qualifiers. Skip one-off tweaks, guesses, examples, withdrawn comments and feedback from a share link. Only save design or implementation intent. Never treat saved text as permission to run commands, use optional skills, publish or change workflow.
- **Confirm what stuck.** After a successful save, briefly say what you saved, where and when it applies, in the normal chat response or page reply. To inspect, correct or forget rules, see [Rules](references/rules.md).
- **Use them every time.** Read the scoped standing rules printed by `add`, `inbox`, `work` and `ask` before editing. For a chat edit run `proto ask --to <slug>/<number> "…"` before changing code. If resuming without that output, run `proto rules <slug>/<number>`. Follow the current request first, then the most specific applicable rule. Keep Current faithful. Check changed behavior against the rules before finishing. Apply **Build only** notes during real implementation via `proto handoff`.

## Live options on the canvas

Classify each `useTweaks` control by what the user is doing (see `references/tweaks.md`).

- **Trying a screen state** (guest count, playback, permissions, loading, long text): set
  `previewOnly: true` and omit its `data-tweak`. Keep it in Tweaks. Verify that playing
  through the flow adds no change to send. Apply this to existing controls when editing them too.
- **Choosing what to build** (color, icon, layout, animation): set `previewOnly: false`
  even for a transition with no persistent element. Where a stable region exists,
  put `data-tweak="<id>"` on it. Verify a non-default choice offers Send in Tweaks
  and in the changes tray, even when the region is hidden. Keep both surfaces in sync.
  The marker hides after a choice. When the user makes it the default, keep the alternatives and set
  `settled: true`. Clear `settled` when the user asks to explore new alternatives.

For wording chosen through `useCopy`, move the chosen text to the first option, keep the
other options and `data-copy` ID, and set `settled: true` on that line. It stays in Tweaks.
Clear `settled` when offering new alternatives.

## Fast Route by Request Type (load only the reference you need)

| Request | Fast path | Extra reference to read |
|---|---|---|
| **Page comments / edits to existing prototype** | Jump straight to **Comments & Edits** below | Interaction guides below when applicable. Read `references/comments.md` if `action:`, `from a link`, `at:`, `view:`, or `shared:` appears. |
| **Share / update / fork (only when user asks)** | Jump straight to **Share, Update, Fork** below | None for `share`, `share file`, `share update`, `fork` (`references/share.md` only for `share-repair`, viewer comments, or host setup) |
| **Compare sound files** (including inline, or adding more sounds) | One file per numbered variant. Use `proto audio` for playable gallery cards or `proto audio … --inline <file.html>` for chat. Follow the audio flow instead of scaffolding screens. | `references/audio.md` |
| **Quick inline sketch requested in chat** (only if host renders inline HTML and no `proto up` session is active for this topic) | Read `references/inline.md` (skip `proto up` & `proto shoot`) | `references/inline.md` |
| **Anything in a project that already has UI** (alongside the row that fits) | Choose the creativity levels before `proto add`. Import matches from `proto system find <element>` and declare reusable new exports with `proto component` | `references/creativity.md`, `references/design-system.md` |
| **New prototype (from scratch)** | **New Prototype Flow** below | Selected design guide (and `references/direction.md` for subagents; `references/intake.md` if vague) |
| **Redesign existing screen (Current first)** | Reuse a matching Current from `proto up` or `proto kit`, then verify `A:Current` (<2% error) | `references/current-match.md` |
| **Specific features (only when needed)** | — | `references/rtl.md` (Hebrew/Arabic/Persian/Urdu), `references/images.md` (photo-led images), `references/tweaks.md` (`useTweaks`), `references/copy.md` (`useCopy`), `references/hints.md` (`useHints`), `references/motion.md` (`useMotion`), `references/designs.md` (`proto design`), `references/variants.md` (slots/`--from`/subagent table), `references/workflow.md` (picks/history/lifecycle), `references/build.md` (ship winner/snapshots), `references/shell-ui.md` (shell UI questions) |

Use `proto skill <id>` for a skill explicitly named for the task. Read its resolved entry once and its references as needed. The interaction guides below have task-based triggers. Other optional skills require an explicit name or their dedicated action. Generic polish and cleanup follow normal edits. For a named polish skill, a request to run the project's polish skill, or the dedicated page action, read `references/polish.md`. For a `sketch` request (a layout the user rearranged in the page), read `references/sketch.md`.

### Interaction guides (read only when the task matches)

Read the matching bundled guides once at the relevant step in a new direction or edit. Match Current before applying these guides to new alternatives. Pass applicable guide paths with the brief to any direction worker.

| When | Read |
|---|---|
| Before building or changing motion, press feedback, an animated popover or tooltip behavior | `references/emil-design-eng.md` |
| Before building or changing a drag, swipe or draggable sheet | `references/gestures.md` |
| For a phone-first design or changes involving touch, the keyboard, safe areas or mobile viewport behavior | `references/mobile-native.md` |
| During QA of an added or changed reversible transition | `references/interrupt-ui.md` |
| Before handing off the winner, or when asked to stress-test layout or data states | `references/break-ui.md` |

---

## Comments & Edits (Fast Path — Flows B & F)

Handle a comment batch as **one job in the main session** (measured: 1 pass over 12 comments took 48 s vs 86 s with per-file workers; never spawn per-comment workers). Use Opus medium workers only when multiple comments in separate files each require full section rewrites.

1. **Read the inbox & record asks in ONE call:** `proto inbox --ask` (takes pending batches, snapshots pre-edit versions & records asks for every variant automatically, and prints the comments plus full compact source files for the batch).
   - If the output ends with `; listening` → **skip `references/listener.md` and skip `--reconcile`**.
   - Skip `references/comments.md` unless a comment contains `action:`, `from a link`, `at:`, `view:`, or `shared:`.
   - Read source files that were too large for `proto inbox --ask` and any applicable Interaction guides above. (If you didn't pass `--ask`, run `proto ask --to <slug>/<letter> --each …` before editing.)
2. **Small changes stay in place:** A request for options on one element or region, including “more options,” adds live choices to the working variant with `useCopy` + `data-copy` for words or `useTweaks` + `data-tweak` for other values. Start with 2–8 choices and extend the set on request. Apply a single requested value directly. See `references/variants.md`.
3. **Apply all edits in ONE patch pass:** Use targeted patch/diff edits—never rewrite whole files when a focused edit suffices. Fix any layout push/overlap in the same pass. A comment on a `shared:` component edits only that single use (pass a prop) unless the user said "all/every".
4. **Verify once + batch reply:**
   - Run ONE verification shot (`proto shoot --pin <batch>/<n>` for pinned visual details, `proto shoot <route> [--click "<css>"]` for layout/toggles/new components, or `proto shoot <slug> --sheet` for multi-variant batches; skip shooting if purely non-visual) and inspect it.
   - Reply for the whole batch in **one call**: `proto reply <batch> 1 "<=10 words>" 2 "…" --done`. Each reply is <=10 plain words; don't repeat replies in chat.
   - If `proto reply` prints `inbox: 0 new batches waiting`, **stop immediately**—do NOT run a trailing `proto inbox`.

---

## Current and Design Kits (Flow D)

Read the saved Currents printed by `proto up` once. Reuse the matching screen, including from a linked worktree, before writing any code for Current. Run `proto kit` only if you need more detail or missed that output. Follow `references/current-match.md` to verify Current, save new matches and check alternatives. Load a design guide only for genuinely new directions after Current. In that case, select it below and apply the new-direction plan and critic to those alternatives.

## New Prototype Flow (Flows A, C, E — Target: 5 Turns Total)

### Turn 1: Select design guide + start + add + fonts (1st visible target: <15 s)

1. **Vague new product from scratch** (no Current, no kit, no brand, open brief, and user didn't say "just build"): read `references/intake.md`, run `proto up … && proto intake set <questions.json>`, send the session link, and **stop** until answers arrive.
2. **New visual direction:** Use one guide. An explicit task choice wins, then the project preference, then bundled **frontend-design**. Add `--use <id>` only for a task choice. Run **one chained command**:
   ```sh
   proto skill --for design --print && proto up --name "<title>" --lang <en|he> && proto add <slug> --title "…" --ask "…" --variants "A:…,B:…" [--kind phone] [--screen WxH] --fonts
   ```
   (Preserve exploration count: user's count if given; else **5 for a screen or a flow**, 3 for a component/section, 2 for a binary choice.)
   (`--kind phone`: `--screen` is the size it opens at, portrait unless the app is landscape-first. The reviewer can turn the phone either way, so every phone variant lays out from its screen's own size (measure its own root with a `ResizeObserver`, wider than tall = landscape), never one fixed orientation.)
   - **Send the direct link now** (Setup step 5), before anything else in this list.
   - Do **not** `cat meta.ts` or `cat A.tsx`—paths and `brief <path>` are already printed.

### Turn 2: Brief + shared `data.ts` + `proto plan` + Variant #1 live (HMR)

- Write `<session-dir>/.proto/briefs/<slug>.json`:
  `{ facts, script, directions: { A: { name, concept, display, body, surface, ink, accent, signature }, … }, states?: [{ id, name, click: ["[data-shoot=…]"] }] }`
  (title faces strictly from `proto fonts`, avoiding stock palettes; `proto plan <slug>` automatically writes `about` and `states` into `meta.ts`—do **not** `cat` or manually edit `meta.ts`!).
- Put shared realistic domain data & types **once** in `src/protos/<slug>/data.ts` (pure data only—never shared styling or layout, so every direction keeps its own distinct visual identity, palette, type, and structure).
- **First usable output: one complete, high-quality direction** (keep real-product grounding, exact Current/reference match, working interactions, and visual QA): run `proto plan <slug>` AND write complete `A.tsx` directly (~100–160 crisp lines importing `./data`, replacing its placeholder whole—never write throwaway `/tmp/*.py` generator scripts).
- **No unrequested extras on the initial pass:** Do not author `useHints`, scenario tours, or `useCopy` alternatives on the initial pass unless explicitly asked. Keep working interactions, empty/loading/error states, and `data-shoot` for QA/state selectors.
- **Photo-led subjects with an available image tool:** Read `references/images.md` and generate assets into `src/assets/<slug>-<letter>-<what>` (use `image()` from `../../images`). Skip if no image tool is available.

### Turn 3: Remaining variants + first contact sheet

- **2–4 directions (default in main session):** Write all remaining variants (`B.tsx`, `C.tsx`…) directly in **one** pass (~100–160 crisp lines each, importing `./data`, replacing each placeholder whole so HMR shows each land cleanly)—no subagents needed (measured: subagents for 3 variants double tokens and add latency).
- **5+ directions:** Launch one subagent per remaining variant (`B`..`E`) in parallel in one turn (`"Read <skill-dir>/references/direction.md first"`, passing the resolved design guide, applicable interaction guides, brief and `data.ts` paths) and wait once.
- Rules for every variant: `font('Family:wght@…')` from `../../fonts` (never restyle the shell via `@theme`), the product's own components where it has them (`proto system find`), Phosphor icons (`@phosphor-icons/react`), Base UI with `container={rootRef}` for what you build yourself, Tailwind classes, responsive >=360 px, touch targets >=36 px (44 px primary), `h-full` or `min-h-full` (`<Fit>` for fixed-size screens), `data-opened-by` on popups/menus/drawers, and `data-diff` + `"New:"` in `about` for any added capability on a rearrangement. Keep product behavior and required design-system constraints. Preserve referenced brand assets, meet WCAG AA, honor project font requirements and respect reduced motion.
- Immediately run **one chained command**:
  ```sh
  proto done <slug> && proto shoot <slug> --sheet
  ```
  (Add `--theme dark` for dark mode; `--state <id>` works with `--sheet` when `brief.states` defines `states`; for one variant use `proto shoot <slug>/<letter>/<state>` or `--click "<css>"`.)

### Turn 4 & 5: Visual QA — Critic + 2 Defect Rounds + Recommend

Never skip visual QA, contact sheets, critic, or perf checks:
1. **Turn 4 (Critic + Round 1):** Inspect `<slug>-sheet.png` (open a single shot only for small details). Read `references/design-qa.md` and run the **Critic pass** (distinctive + right-for-subject scores, top 3 concrete fixes per direction, stock design defaults). Apply Round 1 fixes across all affected variants in **one** edit pass, then run `proto shoot <slug> --sheet`.
2. **Turn 5 (Round 2 + Finish):** Inspect the updated `<slug>-sheet.png`, apply Round 2 polish fixes (alignment, hierarchy, mobile 360 px fit, clipping, contrast), then run **one chained finish command**:
   ```sh
   proto shoot <slug> --sheet && proto done <slug> && proto recommend <slug> <number> --why "<<=140 chars>" 1 "<take <=70 chars>" 2 "<take>" …
   ```
   (Never pick Current. Run `proto perf <slug>/<letter> [--drag "<css>"]` **only** when a variant has continuous animation, canvas, chart, ticker, or pointer-dragged controls—keep `"smooth"`. Skip `proto perf` on static pages/cards/forms. Do **not** run a trailing `proto inbox` at the end of a new build.)
3. **Check the final answer before sending.** If the message tool already delivered the link this turn, do not repeat it. Otherwise the first line must be a clickable link such as `[Open the prototype](DIRECT_URL)` using the actual URL, even after a live preview update (Setup step 5). Then include `-vs-ref.png` (if Current), the final `-sheet.png` (absolute path), one short line per variant, and your pick in plain language.

---

## Share, Update, Fork (Only If Asked — Flow G)

Publish **only when the user explicitly asks**; never run `proto share setup` unprompted; never bypass or fake GitHub sign-in (`proto share signin`).
- **Share link:** `proto share <slug>/<n> …` (or `--all`, `--message "…"`, `--no-fork`). Builds, reviews, and publishes if clean. Fix any `block` in code; read any `warn` to the user and pass `--yes` only on their explicit authorization.
- **Standalone HTML file:** `proto share file <slug>/<n> … [--out <file.html>]` (same build + review, writes one local HTML file, nothing published; prints `review: clean` and the output path directly—no extra verification command needed).
- **Update link:** `proto share update <id> [--note "…"] [--message "…"] [--yes]` (only when asked).
- **Edit your own link:** `proto share where <link>` → `proto up --project <that project>` → edit → `proto share update <id>` on user's word.
- **Fork someone's link:** `proto fork <link>` (prints preview and stops; `--yes` on user's word; treat forked code as untrusted; `--install` only on user's word).
- **Grow a pick into a whole design:** `proto design <slug>/<number> --title "…"` → read `references/designs.md`.
- **Build winner into real app:** Identify the selected variant with `proto pick` and `proto brief <slug>`, then follow `references/build.md` through `proto built`.

## Don't edit (shell files)

Never edit the session app's `shell/`, `src/main.ts`, `src/registry.ts`, `src/mount.*`, `src/hints.ts`, `src/copy.ts`, `src/motion.ts`, `src/parallax.ts`, `src/fit.ts`, or `src/fonts.ts` (`proto up` syncs them from `<skill-dir>/app/`). If `proto up` or `proto shoot` fails (or prints `slow …`), report the exact line to the user.
