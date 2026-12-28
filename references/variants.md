# Variant authoring, nesting, slots, and subagents

## Nesting & composition (`--from`, `--next`, `--slot`, `--from-picks`)

- **New variants from one variant always nest under it** (never new letters beside it, except single-element value options which stay in place via `useTweaks`/`useCopy`):
  ```sh
  proto add <new-slug> --from <slug>/<letter> --next --title "…" --variants "A:…,B:…"
  ```
  Use `--next` when the new prototype is the parent's next version (picking one also picks and rebuilds into the parent). Use `--reference-only` only when it is intentionally a separate study that should not replace anything in the parent.
- **Composing multiple variants:** `proto add <slug> --from layout/E,style/B [--next] …` (structural parent first). `--from-picks` uses all picked variants in the session (reference-only by default; pass `--next` if replacing the first parent).
- **Plug a variant into what it was made from (`<Slot>`):** When replacing one element of an existing variant with structural/behavioral alternatives (React only), wrap that use before `proto add`:
  ```tsx
  import { Slot } from '../../slot'
  <Slot proto="home" id="cta" label="Continue" onClick={next}><button …>Continue</button></Slot>
  ```
  Keep `proto` then `id` first. Then `proto add button --from home/B --slot cta --variants "A:Current,B:…,C:…"`. A is the lifted markup; B+ read the slot props with sensible defaults so they render standalone too. Verify the registered slot, parent rendering, and drop-in props before presenting.

## Small changes stay in place (`useTweaks` & `useCopy`)

When a request explores alternatives for one element or region (color, icon, size, weight, corners, words, style, or visibility, including repeated elements changing together):
- Start with 2–8 live choices on the working variant (`proto ask` first) and extend the existing set when asked for more:
  - Words → `useCopy` (`references/copy.md`) with `data-copy="<id>"`.
  - Any other value → one `useTweaks` control (`references/tweaks.md`) (`select` with plain names, `color` with presets, or `toggle`) with `data-tweak="<id>"` on the element (today's value first; label names the element).
- 3+ small decisions on one variant trigger a round of decisions (`data-round` forces one; `data-round="off"` disables).
- Use a slot prototype (`proto add <new-slug> --from <slug>/<letter> --slot <id>`) for structural or behavioral alternatives, or when the user explicitly asks for separate designs to compare side by side.

## Technical rules for variants

- **Root sizing:** `h-full` for single-screen apps/overlays, `min-h-full` for scrolling pages. Fixed-size designs (kiosk, plugin, TV) MUST wrap in `<Fit width={W} height={H}>…</Fit>` from `src/fit.ts` (never `transform: scale()`, which exhausts mobile Safari memory; `zoom` is used by `<Fit>`). Release WebGL on unmount.
- **Portals:** Pass `container={rootRef}` to Base UI `Drawer.Portal`/`Dialog.Portal`/`Popover.Portal`/`Toast.Portal` (Vue `<Teleport>`) so backdrops stay inside the stage.
- **Window size overrides:** Save/restore `Object.getOwnPropertyDescriptor(window, k)` rather than `delete`.
- **Esc key:** Call `e.preventDefault()` on keydown when closing a variant's own menu/dialog so the shell doesn't navigate back.
- **States & `meta.ts`:** Add `about` (one line per variant) and `states` (`[{ id, name, click: ["[data-shoot=…]"], only?, about? }]`) to `meta.ts` after `proto add`. Mark added features with `data-diff`. Mark popups/menus/drawers with `data-opened-by="<control selector>"` so comment pins open them automatically. Never overwrite `count` in `meta.ts`.
- **Tweaks:** Use `previewOnly: true` without a `data-tweak` marker for simulated states and test data. Reserve markers for design choices (see `references/tweaks.md`). Never add theme controls automatically or a second Tweaks toolbar.

## Subagent model & effort routing (Claude harnesses)

Use these settings only when the active harness exposes these Claude models and effort controls (on Codex/other providers, keep the session's model and effort):

| Job | Model, effort | Measured (plugin UI, 2–3 runs/arm) |
|---|---|---|
| Build/rebuild region from written spec | Sonnet, medium | 21–23 s, 2.43–2.50% off (with one-SVG line) vs Opus high 130 s without |
| Polish region toward screenshot | Opus, high | Only arm that kept improving past first build (2.46%, 2.68%) |
| Comment worker (pin needing real design work) | Opus, medium | Sonnet missed coupled menu moves (0/6); Opus high/medium caught them (4/4) |
| New direction without spec, spec writing, critic | Session's model | — |
| Claude jobs | Avoid Haiku | Slower than Sonnet, no more accurate |

A subagent's prompt stays short: its letter, app folder, brief path (`.proto/briefs/<slug>.json`), flags (`--session`, `--project`), resolved CLI path, Current refs/`A.tsx` if any, and `"Read references/direction.md first and follow it."`
