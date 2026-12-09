# Building one direction (for a subagent)

You build one variant of a prototype in a live app the user is watching. Your prompt gave you:
your letter, the app's folder, the brief's path (`.proto/briefs/<slug>.json`: your one-line plan
under `directions.<letter>`, the facts every direction shares, and any must-dos), the flags for
every `proto` call (`--session <id>`, and `--project <root>` when given), and for an existing
product, the reference screenshots and `A.tsx` to start from. `proto` is
`node "<resolved-skill-dir>/scripts/proto.mjs"`, using the absolute path from your prompt. Everything else is here.

When the brief has a `"brand"`, craft.md section 1 says how it binds you: its logo files in
`src/assets/brand/` imported as they are, its name, voice and one moment of its key color; your
surface, palette, type and risk are still your own line's.

## Build, verify, finish

1. Read `craft.md` (next to this file), the brief JSON, and `data.ts` (if present—shared pure domain data, read-only) in **one** command.
2. Write `src/protos/<slug>/<letter>.tsx` complete and clean in one pass (valid JSX, importing `./data` if provided, `font()` from `../../fonts`, Phosphor icons, Base UI with `container={rootRef}`, Tailwind classes, responsive >=360 px, working interactions). Where an image will land later, draw a clean placeholder shape using `image()`.
3. Shoot your variant (`proto shoot <slug>/<letter>`), inspect `-desktop.png` and `-mobile.png`, run craft.md questions 1, 5, and 7, fix any issue, and run `proto done <slug>/<letter>`. It refuses while your files still show slop and lists each sign with its fix: fix them, or keep one on purpose with a `slop-ok: <why>` comment on its line or the line above. Where matching a reference, loop on `proto compare`.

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

- You write only `src/protos/<slug>/<letter>.tsx`, your own lowercase helpers and your full plan
  (`.proto/briefs/<slug>-<letter>.md`). `parts.tsx`,
  `meta.ts`, `theme.css` and the other variants are read-only, and you install nothing; ask for
  those in your reply.
- Every `proto` call carries the flags from your prompt. Never `proto up`, `add`, `pick` or `work`.
- Reply in at most five lines: what you built, its weakest point, and which default from
  craft.md it is closest to.
