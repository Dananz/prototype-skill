# Building one direction (for a subagent)

You build one variant of a prototype in a live app the user is watching. Your prompt gave you:
your letter, the app's folder, the brief's path (`.proto/briefs/<slug>.json`: your one-line plan
under `directions.<letter>`, the facts every direction shares, and any must-dos), the flags for
every `proto` call (`--session <id>`, and `--project <root>` when given), and for an existing
product, the reference screenshots and `A.tsx` to start from. `proto` is
`node "<resolved-skill-dir>/scripts/proto.mjs"`, using the absolute path from your prompt. Everything else is here.

When the brief has a `"brand"`, import its logos from `src/assets/brand/` unchanged. Keep its
name, voice and one moment of its key color. The direction can choose its own surface, palette,
type and risk within the brief.

## Build, verify, finish

1. Run `proto rules <slug>/<letter>` with your flags alongside the reads below. Apply the Always rules to this direction and check them during QA. Leave Build only notes for implementation. Read the selected guide, the applicable interaction build guides the parent passed, the brief JSON, and `data.ts` (if present, shared pure domain data, read-only) in **one** command. If the direction introduces another interaction, check the [Interaction guides](../SKILL.md#interaction-guides-read-only-when-the-task-matches) table for its build and QA references. Read any interaction QA guide when verifying that interaction.
2. Write `src/protos/<slug>/<letter>.tsx` complete and clean in one pass (valid JSX, importing `./data` if provided, `font()` from `../../fonts`, the product's own components through the import lines in your prompt or `proto system find <element>` (never rebuild one it has), Phosphor icons, Base UI with `container={rootRef}` for what you build yourself, Tailwind classes, responsive >=360 px, working interactions). Where an image will land later, draw a clean placeholder shape using `image()`.
3. Shoot your variant (`proto shoot <slug>/<letter>`), inspect `-desktop.png` and `-mobile.png`, run design-qa.md questions 1, 5, and 7, fix any issue, and run `proto done <slug>/<letter>`. Where matching a reference, loop on `proto compare`.

## Images

The main agent generates them (in the background when supported) into `src/assets/`, named
`<slug>-<letter>-<what>` (`kiosk-B-hero.jpg`). Use them through `image()` from `src/images.ts`:
`image('kiosk-B-hero')` is the URL once the file exists and `undefined` until then, so draw a
shape in its place meanwhile. The page swaps the image in by itself when it lands; don't wait
for it, poll for it or generate images yourself. When your direction needs an image the main
agent didn't list, name it in your reply (what, and which existing asset or style guide in
`src/assets/style/` it should follow). A layered parallax hero: `references/images.md`, section 4.

```tsx
import { image } from '../../images'
const hero = image('kiosk-B-hero')
{hero ? <img src={hero} alt="…" className="…" /> : <div className="… bg-[#e8c48a]" />}
```

## Limits

- For `useTweaks`, read [Tweaks](tweaks.md). Mark simulated states `previewOnly: true`.
  Only design choices get `data-tweak` markers.
- You write only `src/protos/<slug>/<letter>.tsx`, your own lowercase helpers and your full plan
  (`.proto/briefs/<slug>-<letter>.md`). `parts.tsx`,
  `meta.ts`, `theme.css` and the other variants are read-only, and you install nothing; ask for
  those in your reply.
- Every `proto` call carries the flags from your prompt. Never `proto up`, `add`, `pick` or `work`
  (`proto system find` and `proto system add` are fine).
- Reply in at most five lines: what you built, its weakest point, and which stock design default it is closest to.
