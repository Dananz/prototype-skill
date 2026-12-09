# Unslop: the slop audit for the critic and defect rounds

Read in Turn 4, with the first contact sheet, and when a comment asks to "unslop", "polish" or "clean up" a design. It adds what craft.md doesn't cover: the small tells that make a built screen read as generated, each paired with its fix. craft.md still wins wherever the two meet: title faces come from `proto fonts`, icons are Phosphor, each direction keeps its one real risk, and the anti-defaults in craft.md section 3 stand. This list never makes a direction quieter than its plan; it removes noise around the risk, not the risk.

## How to run it

`proto done` already refuses the signs it can read from code (`scripts/slop.mjs`: `transition-all`, looping pulse/ping/bounce, hover scale, animated layout properties, gradient text, hue gradients, colored glows, tracked uppercase labels, odd-px spacing, and `!`, emoji, hype words, greetings and fake data in shown text) and lists each with file:line and its fix; keep one on purpose only with a `slop-ok: <why>` comment on its line or the line above. Everything else on this list is for your eyes on the sheet.

1. With the sheet open, go through every group below for each direction and note each sign you find with where it lives (`B: stat row`, `D: nav labels`), one line each. Grep the variant files for the code-level signs: `transition-all`, `animate-pulse`, `animate-ping`, `hover:scale`, `-[13px]`-style arbitrary values, `tracking-widest`/`uppercase`, `font-extrabold`/`font-black`, `bg-clip-text`, `!` in visible strings.
2. Fold the findings into the critic's top 3 fixes per direction (craft.md section 10). A sign that recurs in every direction is a shared habit: fix it in all of them in the same pass.
3. Before the Round 2 sheet, run the template check: swap the product's name for a competitor's. If a direction still fits, push its signature, copy and visual harder, not its chrome.

For a comment asking to unslop one design, fix only what the audit finds and keep its palette, type, layout and signature. Name bigger ideas in the reply instead of applying them.

## Surfaces and color

- Hue gradients (violet to blue, violet to pink) on backgrounds, cards, buttons or the active nav item → one surface, the accent only where it means something
- Gradient text in headings, numbers or the logo → solid text
- Colored glows (`shadow-[0_0_20px_rgba(139,92,246,0.5)]`), `drop-shadow` on icons, glowing pills → remove; depth from surface steps and hairlines
- Radial color washes or blurred blobs behind content → remove
- Neon or high-contrast colored borders → hairline, text color at 6–10% opacity
- Many near-identical tints of one hue for text → three text roles: primary, secondary, muted
- Everything highlighted, so nothing leads → the accent on the primary action, the selection and the one figure that matters
- Glass cards with a white inner highlight and a colored shadow → plain raised surface with a hairline
- A gradient is fine only as a small tone shift within one color, or as the direction's planned signature

## Type

- Too many sizes and weights on one screen → a few sizes from one scale; hierarchy from size and color before weight
- Heavy weights spread across labels, buttons and body text → keep weight for the display face and the one figure that matters
- Numbers in mixed formats (`$48,210` beside `$124,860.40`, or `07`) → one format, `tabular-nums`
- Negative letter spacing on text under 16 px → zero or slightly positive; tight tracking only for display sizes (−0.02em from 40 px, −0.03em from 56 px)
- Italic for emphasis → color or weight

## Icons

- Icons in several sizes, strokes or colors → one size (16 or 18 px), one Phosphor weight, the color of their text role
- Icons nudged off the column → a fixed icon box and a fixed gap (8 or 10 px) so labels line up
- Decorative icons on every label or card → remove; a category that needs color gets a small dot
- A sparkle for anything AI → remove, or a plain icon only where it explains something

## Spacing

- Arbitrary values (`mt-[13px]`, `ml-[7px]`, `h-[31px]`) → steps on the 4 px scale: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128 (2 px nudges inside small controls are fine)
- Rows in one list with different heights or gaps → one height (32 compact, 36 default, 40–44 touch), one gap
- Groups that sit closer to their neighbors than to their own items → smaller gaps inside groups (2–8), larger between them (12–24), sections 32–64
- Uneven padding in sibling cards → one padding (compact panels ~16, cards 20–24, page edges 24–32)
- Icons, labels and right-aligned numbers drifting → each in one aligned column
- A big gap above a section and cramped space below it → balanced rhythm; no dead band on the first screen

## Copy

- Greeting headlines (`Welcome back, Sam! 👋`) → the page or period as the title
- Exclamation marks and `!!` → plain statements
- Changes without a reference (`+12%!!`) → `+12% vs last month`
- Wordy placeholders (`Search anything...`) → `Search`
- Hype words (supercharge, seamless, unlock, magic, revolutionize, game-changing, AI-powered) → what the thing does
- Trailing periods on headlines, labels, buttons and captions → none; multi-sentence paragraphs keep theirs
- Unverifiable claims (`Trusted by 10,000+ teams`, `10x faster`, five stars with no source) → only what the brief's facts support; otherwise remove
- Fake-looking data (`$123,456`, `[X]`, `Lorem`) → plausible figures from `data.ts`
- `PRO`, `New ✨`, `Beta 🚀` badges everywhere → remove, or one quiet text badge where the product needs it

## Components and charts

- Glowing pills for counts, plans, shortcuts or status → quiet muted text, mono welcome for figures; shortcuts as small keycaps
- Every element a full pill → radius by size: tags 4–6, controls 8–10, cards 12–16, panels 14–20; inner = outer minus padding, never below 4
- Rainbow, glowing or pill-shaped bars, uppercase day labels → one or two series, muted grid and labels, the accent on the one thing that matters
- Two same-size charts side by side → one main chart clearly biggest; other data smaller and different in kind (ranked list, thin bars, short table)
- Chart type that doesn't fit the data → trend: line; comparison: bars; share: stacked bar or list; one goal: progress bar
- Sparklines or mini bars added to every stat card → label, figure, change with its comparison
- A row of equal cards with the same layout → vary widths and rhythm
- Active nav state as gradient plus glow → a small surface step with a hairline
- Logo as a gradient tile with a sparkle, a gradient wordmark or a glossy orb → the product name as text plus a flat one-color mark

## Heroes

- A pill badge above the headline (`✨ Introducing X 2.0`) → remove, or a quiet text link if it is real news
- A headline that could fit any product → what the product does for whom, from the brief's facts
- Three or more buttons, or chips and avatars stacked under them → one primary, at most one secondary
- Floating blobs, orbs, glowing grids, robots, brains or holograms → the subject's own artifact (craft.md section 2)
- Feature cards with an emoji, a bold title and a vague line → specific content from the subject, varied in form
- Long headlines centered → left-aligned; centered only for one or two short lines

## Motion

- `animate-pulse`, `animate-ping`, shimmer or breathing glows on things that aren't live → remove
- `transition-all` → name the properties (`transition-colors`, `transition-[transform,opacity]`)
- `hover:scale` on cards, bouncy springs, anything moving more than a few px on hover → a quick color or surface change; press scales to 0.97–0.98
- Animating width, height, top, left, margins or large blurs → transform and opacity only
- Many easings and durations → one curve, e.g. `cubic-bezier(0.22, 1, 0.36, 1)`: 120–180 ms for hover and press, 160–220 ms for menus, 300–500 ms for entrances; stagger 40–60 ms, at most six items
- Everything flying in from different directions on load, parallax on every section → at most one entrance: a short fade and 6–12 px rise (a planned `useMotion` or parallax signature is exempt)

---

Adapted from [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), `skills/unslop/references/signs.md` and `tokens.md` at commit `8091f22`, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Changes: condensed, merged the fixes and values into one list, and dropped the parts that conflict with craft.md (type families, icon set, neutral ramps, headline weights, RTL, hero image generation and the story video). Keep this credit in copies and adaptations.
