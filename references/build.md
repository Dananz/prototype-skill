# Building the winner, and sharing snapshots

Part of the prototype skill: SKILL.md links here, and `proto` is the command SKILL.md defines.

## 7. Only if asked: build it

When implementing the winner from chat or the page's Build action, read
[`break-ui.md`](break-ui.md) and run its stress checks on the picked variant. Then run

```
proto handoff <slug>/<letter>
```

Start with **Standing rules** and **Build only** on that route's checklist, including any
plugged-in variants. Apply each note to its named target. For example, build a native iOS
picker when requested even if the prototype used a web menu. Verify the intended behavior and
explain intentional platform differences in the comparison. Leave notes for other platforms
saved and identify them as deferred. The current user request and explicit platform choices
take precedence over copying a web implementation detail.

The checklist gives file and line references for the variant's files, states, marked
elements, motion, materials, interactions, assets, copy, copy options (the build ships each line's
first option as plain copy, without the options or the picker) and where its Try it list and
`useMotion` call are. A build loses what nobody listed (a drag's tilt, the shade behind a sheet, a
glass material), so put every line on your task list and tick it as the build gets it, or say why
it doesn't apply. `useMotion` is the page's own and the build drops it; the motion it reviewed, its
durations, delays and easings, is what ships.

Build it in the real codebase with the project's own components and patterns; the variant file is
a starting point, not a paste. Check the import paths. An import under `@project/.prototypes/_project/`
is a planned component to implement in the product. A copy under `.prototypes/_design/` stands for the
real file named by `proto system`. Reuse other `@project/` components directly.

Screenshot the built screen the way Current's references were
taken (step 2), at the variant's size, into the app's `.proto/ref/<slug>/built-<letter>.png` (each
state as `built-<letter>-<state>.png`), and run

```
proto shoot <slug>/<letter> --ref .proto/ref/<slug>/built-<letter>.png --as built
```

It writes `<slug>-<letter>-vs-built.png`: the variant, the build and the two laid over each other.
Read it and fix the build until the overlay shows no double edges.

### Finish every verified Build

Run this last, before replying, for the exact route you implemented. A page Build request picks
the variant. Only this command marks it Built. For a design, finish each implemented route.

```sh
proto built orders/B OrderStatus=src/ui/OrderStatus.tsx PriceTag=src/ui/PriceTag.tsx
```

Pass one `Name=path` per new component, including any added during implementation. Paths start at
the project root. In a monorepo use `--app apps/web`. Reused components need no mapping. If the
screen only reused existing components, run `proto built orders/B`. For a declared component
intentionally left out, remove its declaration first with `proto component orders/B PriceTag --off`
and explain the omission. Correct any rejected paths and rerun the command.

The command registers the real files in the local catalog with the source route. The next
prototype gets their imports from `proto system find`. If it suggests a DESIGN.md sync, offer it
once, as described in [Sharing it with the team](design-system.md#5-sharing-it-with-the-team).
Wait for agreement before writing to the repository. Never commit DESIGN.md.

Reply with the comparison sheet, screenshots of the real feature and any unticked handoff items.

## Only if asked: share snapshots

When the user asks for a doc or artifact to share, use an available document tool to attach
`proto shoot` images with captions. Ordinary document tools cannot execute JSX snapshots.
If the host has a Claude Docs connector that supports JSX widgets, use this path instead:

1. `proto snap <slug> …` (or `<slug>/<letter>`) renders each variant and writes it as a static
   HTML module to the app's `.proto/snaps/<slug>-<letter>.jsx`, plus `index.json` with a caption
   per variant. Web variants are captured at 672 px (the doc's column), phone variants in a
   frame. They are snapshots: light theme, no interaction.
2. Build the doc by the connector's own rules: one section per prototype, and per variant one
   widget whose `code` is that file's content exactly as written (read it, paste it whole),
   embedded with its caption.
3. Look at every widget with the connector's screenshot read before you hand the link over.
4. To refresh it later, run `proto snap` again and replace each widget's code with a `draft`
   (it publishes at once). Keep the doc link and the widget ids in `.proto/snaps/doc.json` so
   the next refresh updates the same doc instead of making a new one.

Each module is roughly 4 to 30 KB and goes through your tool calls, so snap only what was asked.
