# The product's design system: DESIGN.md and the component catalog

Read this for any prototype in a project that already has UI, whatever the request calls it (a new
screen, a flow, a redesign). Follow the [creativity level](creativity.md) for each variant when reusing tokens and components.
Rebuilding a dropdown the product already has is the mistake this prevents. A project with no UI yet
has nothing to reuse: skip this.

One design system per app. In a monorepo, name the app with `--app <folder>` (`apps/web`); a shared
package's components (`packages/ui`) belong to the app that uses them.

## 1. Read it

```sh
proto system [--app <folder>]
```

It prints the documents to read for intent and rules, the tokens found in the code, where the two
differ, and the components already known with their import lines.

- **The code wins** for values and components. The document supplies what code can't show: intent,
  rules, what a token is for. Tell the user each difference in one line, and don't edit their document
  unless they ask.
- A DESIGN.md in another format is read as it is. Never reformat it.

## 2. Tokens

`proto add` puts the product's tokens in `src/theme.css` when the theme is still empty (`--app` in a
monorepo); `proto system theme [--sources <file.css>]` does it any time, and again when they change.
Use them by name (`bg-brand`, `rounded-control`), and put the class it prints (`app`) on a design's
root for the product's own font, text and element styles. Numeric spacing tokens such as
`--spacing-8` also apply there and to the design's popups. The surrounding controls keep
Tailwind's spacing scale. If a previously imported theme shrank those controls, rerun
`proto system theme` with the same app and sources to refresh the generated theme.

When the brief goes through `proto plan`, list the product's own title face under `"brandFonts"`.

Never `@import` the product's global stylesheet yourself: its `body`, `button` and Tailwind values
restyle the page around the designs. Tailwind 4 CSS, Tailwind 3 (`tailwind.config.*`), SCSS token
files and separate CSS token files are read into `src/theme.css`; native JS/TS themes are read for
token values but still copied into `@theme` by hand with their source in a comment.

## 3. Components: look, add, use

For each element a design needs, before writing any markup for it:

1. `proto system find <element>` (`dropdown`, `modal`, `date picker`). It looks in the catalog, then in
   the code for that element only. In the catalog: use the import line it prints. Done.
2. Found in the code: read the file that fits, then add it:
   ```sh
   proto system add Select --file src/ui/Select.tsx --use "one choice from a short list"
   ```
   It loads the component in the prototype app, adds packages the project declares but hasn't
   installed, and prints the import line. `--use` says when to pick it; `--props` replaces the props it read.
3. Use that import in the variant, with sample data, and check with `proto shoot <route> --click "<css>"`
   that it looks and opens right (`--click` also reaches a popup it opens on `<body>`; for a phone's open
   popup add `--size 390x844`). Style it only through its own props.
4. Nothing found: at levels 1 and 2 compose existing pieces. At level 3 mark any new component with `@new Name`. At levels 4 and 5 follow the chosen visual direction.

Add only what the design uses. Don't fill the catalog by scanning the project.

One agent does this before other variants are written, and passes the import lines to any
subagent with the brief.

### When a variant introduces a reusable component

Export the component from a file in the prototype folder. Declare it before showing the variant,
once per component and variant, using the named export or a file with a default export.

```sh
proto component orders/B OrderStatus --file parts.tsx --use "show an order's progress"
```

The file is relative to `src/protos/orders/`. Add `--app apps/web` in a monorepo. Repeat with a
new file to replace the declaration, or use `proto component orders/B OrderStatus --off` to remove it.

The local catalog reads declarations from the currently picked variants. Picks in the page and
`proto pick` work alike. Other prototypes can immediately import a planned component using
`proto system find OrderStatus`. An existing component with the same name or a known alias
(such as Select for Dropdown) takes precedence. When two picks declare the same name, the last
prototype in slug order supplies the import. Changing or clearing a pick removes its planned
entries. Archiving hides them until you restore the prototype. A [completed Build](build.md#finish-every-verified-build)
keeps its real entries even after an unpick or archive. Planned entries and source routes always stay local.

### When it can't be imported

React Native, SwiftUI, Next.js modules (`next/link`, `next/image`), code that needs a server or a
provider you can't give it. `add` says why and names a file under `.prototypes/_design/`. Build one
faithful copy there from the source (same look, states and props), then run the same command with
`--copied` (and `--why "…"` when the reason only showed up while it ran). Every later prototype
imports that copy. A component whose provider is simple (a theme, a locale) is better imported and
wrapped in the variant.

What doesn't come along: files the product serves from `public/` by a root path (`/logo.svg`), values
from its `.env`, and a monorepo package that isn't installed. For the last, run the project's own
install first.

## 4. Write down what the code can't show

The first component starts a local document, `.prototypes/_design/<app>/DESIGN.md`, git-ignored. It
follows the [DESIGN.md format](https://github.com/google-labs-code/design.md): `## Overview`, `## Colors`,
`## Typography`, `## Layout`, `## Shapes`, `## Components`, `## Do's and Don'ts`. Add a line where you learned
something the next session needs: what a color is reserved for, a rule the user stated, a value you had
to invent. Don't list token values: they are read from the code.

A component's entry, which `proto system add` writes:

```markdown
- **Select**: `@src/ui/Select.tsx`
  - Export: `Select`
  - Use: one choice from a short list
  - Props: `label`, `options`, `onChange`
  - Prototypes: imported
  - Status: existing
```

`@` paths are from the app's folder; a file outside it is a plain path from the project's root.
`Prototypes` is `imported` or `copied: <why>`. `Status` is `existing`, or `planned` for a prototype's own
component that isn't built yet. `proto system drop <Name>` takes one out.

A design kit's old `design-system.md` is carried into this document the first time it is read. Kits still
hold the theme, parts, saved Currents and references (`references/current-match.md`).

## 5. Sharing it with the team

`proto system share` shows what would go into the app's `DESIGN.md` in the repository. When a command says
it is worth offering, offer it once, with the reason it gives. Run it with `--yes` only after the user
says yes. It writes the file and never commits it. An existing document keeps every line and gains
the new entries.

After that, new components wait in the local file and are read together with the shared one. At the end
of a build (`references/build.md`), offer to add them.

## Live component previews

The components tab in the project tree opens the local catalog. The session server reads
the catalog and computes usage, tokens and weight. Inspect works on a component or a
prototype. Press I or Shift+D, select an element,
then hold Option (Alt on Windows) over another to measure the gap. As in Figma, Enter goes into
the selection, Shift+Enter or \ goes out to its parent, Tab and Shift+Tab move between siblings, and
a click on a value copies it. Esc clears the selection, then exits.

Only when the inbox requests a story, use the project-relative story path it prints,
under `.prototypes/_design/[app/]stories/`. Export a default React component with
sample data and local state. Additional named components such as `Empty` or `Loading`
appear in the state picker. Import the real component or its recorded copy with
`@project/`. Keep examples local and free of network writes. Verify at the catalog link
in the batch and reply normally. A pin on a component describes its preview and does
not authorize changes to production code.
