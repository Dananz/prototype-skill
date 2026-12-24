# How far to depart from the product

Use the scale for an existing product. Read [the design system](design-system.md) first. For a new
product with nothing to follow, skip the scale. If a starter project looks like an existing app,
pass `--new-product` to `proto add`. For an existing app known only from references, pass
`--existing`. An explicit `--level` or `--spread` also enables the scale even if the app was
not detected. Name the app in a monorepo with `--app apps/web` to check its tokens and controls.

| Level | What to design |
| --- | --- |
| 1 Exact | Keep the existing components, tokens and layout. Change only what the user asked for. |
| 2 Rearranged | Reuse the components and tokens. Explore a different layout or flow. |
| 3 Extended | Keep the tokens. Only when no component fits, add one and mark it with a source comment like `// @new Stepper`. Name it in the direction's description too. |
| 4 Restyled | Keep brand colors, fonts and behavior. Components can look different. |
| 5 Free | Keep the logo and content. Explore a new visual language. |

## Choosing levels

1. Honor the user's request now. Use `proto add list --variants "A:By team,B:By date" --level 2`
   for a fixed request. For a request about a single existing variant, set `proto level list/2 2`.
   A reference named Current or As built stays at 1.
2. Otherwise use the prototype's saved level, then the project's. `proto level list` shows both
   and the level of each variant. You may save a prototype default with `proto level list 3`.
   **Only the user sets a project default.** You may suggest one. Only after explicit agreement,
   run `proto level --project-default 3 --yes`. Use `off` in place of the number to clear a default,
   with the same permission. Defaults affect future alternatives only.
3. With neither default, judge the spread from the request. Pass `--spread 1,2,3` for three
   layout alternatives or `--spread 3,4,5` for a bold rethink, in variant order excluding Current.
   Repeating a level is fine. Without a spread the CLI suggests one from the ask and the count.
   Use the levels printed by `add` in the brief and give each worker its own constraints. These
   take priority over generic advice to vary palettes, type or layout.

The prototype's `meta.ts` keeps `levels` by variant ID and an optional `defaultLevel`.
The project preference lives locally in `.prototypes/creativity.json`. Shares and forks carry
only the selected variants' levels. A prototype from before the scale can adopt it one variant
at a time with `proto level <slug>/<number> <level>`.

## Closer to existing and Bolder

For a `closer` or `bolder` action in the inbox, run
`proto level <slug>/<number> --request <batch>/<n>` after taking the batch. It makes one copy,
one level down or up, and prints its file and level. A retry returns that copy. Change **only
the copy** to meet the new level. Compare it with the product, check the interaction, and shoot
the result. Reply with the new number and `--until <slug>/<copy>`, then run `proto done <slug>/<copy>`.
If the user cancels before you edit the copy, remove it with `proto level <slug>/<copy> --discard`.

`proto done` warns about likely drift in the variant file, including literal colors and fonts
outside the tokens, locally rebuilt controls and unmarked additions. Check warnings against the
real app. Dynamic styles, external helpers, layout and behavior need visual and interaction review.
Warnings never block completion. Level 5 skips the check.
