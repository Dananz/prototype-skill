# Sketch a layout by hand, then hand it to the agent

Date: 2026-12-10
Status: draft for review (owner asked for it; not yet discussed with the maintainer)

## Problem

Variants come only from the agent. When none of them is the layout the user has in mind, the
user today screenshots a variant, opens it in Paint, crops the knobs, faders and titles, and
moves and resizes the crops until the layout looks right. Then they paste the picture into a
comment and describe it.

That works as a thinking tool, but the handoff is lossy. The agent receives pixels: it has to
guess which crop is which component, how far each one moved, and whether two crops that ended up
roughly in line were meant to align. The rebuilt variant is then an interpretation of a blurry
picture, and the user corrects it over several rounds.

The user wants that Paint step inside the page: move, resize, duplicate, hide and recolor the
variant's real elements, then hand the result to the agent, which turns the rough arrangement
into a clean, aligned, pixel-exact variant.

## Decisions

1. **Sketch the real elements, not a picture.** A sketch starts from a live variant. Every piece
   the user moves is a real element of that variant, so the handoff can name its selector, source
   file and line, and component, the same facts a comment target already carries
   (`app/shell/comments/types.ts`, `Target`).
2. **Freeze, do not reflow.** Moving an element leaves its old space as it was, as in Paint. The
   sketch is a picture made of live parts, not a layout edit. The agent decides the real layout.
3. **The source variant is never changed.** The sketch is drawn in the page only. The handoff
   makes a new variant copy, as the Unslop action does (`proto polish` in `references/polish.md`):
   the copy is the only thing the agent edits.
4. **The agent cleans up, and says where.** The agent turns rough placement into exact placement
   (alignment, equal gaps, the design's spacing and size scales) and reports every place it moved
   something away from where the user put it, and why. The user's arrangement is the intent; the
   agent's job is precision, not redesign.
5. **Explicit only.** The mode starts from a button. Nothing sketches or rebuilds unasked, in line
   with the AGENTS.md rule for optional actions.
6. **Desktop first.** v1 edits on the desktop canvas. Phone views show a sketch but do not edit it.

## What the user does (v1)

1. On a variant, open **Sketch** (among the variant's page actions, next to Unslop in
   `app/shell/comments/actions.ts`).
2. The canvas enters sketch mode: a thin toolbar appears (Undo, Redo, Reset, Done, Cancel), the
   comment layer is off, and hovering outlines the element under the pointer, the same picker the
   comment layer uses (`app/shell/comments/inspect.tsx`), including its Parent step to climb
   from a knob to the group around it and back down.
3. Edit the selected element:
   - **Move:** drag it, or use the arrow keys (1 px, Shift for 10 px).
   - **Resize:** corner handles. Controls (knobs, faders, buttons, icons, anything drawn in SVG or
     canvas) **scale**, so a knob stays round and its drawing stays sharp. Containers **stretch**
     (their width and height change, and their contents reflow inside them). The toolbar shows
     which one applies and lets the user switch for the selected element.
   - **Duplicate:** Alt+drag, or Ctrl+D. The copy is placed where it is dropped.
   - **Hide:** Delete. Hidden elements are listed in the toolbar and can be shown again.
   - **Order:** bring forward or send back.
   - **Recolor:** a color well in the toolbar with the variant's own colors first (read from its
     computed styles and its color tweaks, if any) and a custom picker after.
4. Every change is kept as a draft while the user works, so a reload or a closed tab does not lose
   it. Cancel discards the draft; the variant is untouched either way.
5. **Build from sketch** (in the toolbar, enabled once something changed) sends the request. The
   page shows the same Building state as Unslop until the agent finishes.

Out of v1: rotation, editing text, drawing new shapes, adding components that are not on the page,
snapping guides while dragging, multi-select. See "Later".

## How it works in the page

### Applying an edit without fighting the design's renderer

The design is a React (or Vue) tree. Changing its DOM structure would be undone on the next
render, so the sketch never moves nodes. Each edited element gets a `data-sketch="<id>"`
attribute, and one stylesheet in the mount holds the edits:

- Move uses the CSS `translate` property and scale uses the `scale` property. Both are separate
  from `transform`, so they compose with any transform the design sets itself and are not
  overwritten when the design re-renders its `style`.
- Stretch sets `width` and `height` with `!important` in that sheet.
- Hide uses `visibility: hidden`, so the element's space stays (decision 2).
- Order uses `position: relative` and `z-index`.
- Recolor overrides `color`, `background-color`, `border-color`, `fill` and `stroke` on that
  element only. The handoff records the user's intent (the element and the new color), not
  which property happened to show it.

Duplicates are the one exception: they are deep clones placed in a sketch layer above the
design, absolutely positioned, with their canvas contents copied over. They are pictures of the
original, not working controls, and the handoff says so ("another instance of X here").

If the design re-renders an element so that it loses its `data-sketch` attribute, the sketch finds
it again by its selector, the way comment targets are found again after a hot reload
(`app/shell/comments/dom.ts`), and marks it again.

### Coordinates

All positions are CSS px from the variant root's top left, with a phone frame's zoom taken out,
exactly as comment rects are measured today (`dom.ts`: `originOf`, `zoomOf`). The draft records
the stage size it was drawn at.

### The draft

The draft is saved to the server as the user works and kept per variant, in
`.proto/sketches/<slug>-<variant>.json`. One draft per variant: opening Sketch again resumes it.

## The handoff

**Build from sketch** posts a new page action, `sketch`, on `<slug>/<variant>`, like `unslop`
(`app/server.mjs`, `ACTIONS`). It is a whole-variant action and is deduped the same way as other
optional actions. It carries:

```json
{
  "stage": { "w": 1280, "h": 720 },
  "items": [
    {
      "id": "s1",
      "selector": "[data-mount] > div > .knobs > :nth-child(2)",
      "src": "eq/B.tsx:88", "component": "Knob", "tag": "div", "text": "Low",
      "from": { "x": 412, "y": 300, "w": 72, "h": 72 },
      "to":   { "x": 120, "y": 180, "w": 96, "h": 96 },
      "resize": "scale"
    },
    { "id": "s2", "duplicateOf": "s1", "to": { "x": 236, "y": 180, "w": 96, "h": 96 } },
    { "id": "s3", "selector": "…", "src": "eq/B.tsx:40", "hidden": true },
    { "id": "s4", "selector": "…", "color": "#c8a24a" }
  ],
  "before": "before.png",
  "after": "after.png"
}
```

`before.png` and `after.png` are taken in the page with the capture the comment camera uses
(`app/shell/comments/shot.tsx`), so the agent sees the arrangement exactly as the user saw it.

On the agent side a new CLI command takes the request:

```
proto sketch <slug>/<variant> --request <batch>/<n>
proto sketch <slug>/<copy> --discard
```

It makes the copy with the same machinery `proto polish` uses (owner, Building mark, reuse on
retry, `--discard` only while the copy is untouched), writes the sketch and both pictures next to
the copy, and prints a readable list: each item's component and source line, how far it moved, its
size change, and any duplicate, hidden or recolor.

## What the agent does (`references/sketch.md`)

1. **Read the intent.** Group the items the user arranged together. Items whose edges or centers
   are within a few pixels of each other were meant to line up. Gaps within about 15 % of each
   other in one row or column were meant to be equal. A duplicate of a control is another control
   of the same kind, with its own label and value, not a decoration.
2. **Make it exact.** Snap positions to the design's spacing scale and sizes to the sizes the
   design already uses (read from its tokens and existing components). Build the result with real
   layout (grid or flex, the design's own components), not absolute positions, so the variant
   still works at other sizes.
3. **Keep the rest.** Elements the user did not touch stay as they are, apart from moving out of
   the way of the new arrangement. Hidden elements are removed from the copy. Colors map to the
   nearest existing token, or a new token when none is close; contrast rules still apply.
4. **Check against the sketch.** Compare the copy with `after.png` (`proto compare <copy> --ref
   after.png` already exists) and shoot desktop and phone sizes.
5. **Report the differences.** Reply with a short table: each place the result differs from the
   sketch by more than a couple of pixels, what was changed and why ("aligned the three knobs on
   one baseline; you had them 3 px apart"). Then `proto done`.

## Tests

- Server: the `sketch` action is accepted only on a whole variant with a valid payload (known item
  fields, boxes inside sane bounds, a duplicate that names an item), is deduped like other
  optional actions, and is listed in status.
- CLI: `proto sketch --request` makes a copy, reuses it on retry, moves ownership on a retry from
  another conversation, and `--discard` refuses an edited copy, as the polish tests do.
- Page (browser smoke): select a knob, drag it, resize it, duplicate it, hide another element,
  recolor one, reload and see the draft restored, Cancel restores the variant exactly
  (screenshot equal), and Build from sketch sends the expected payload.
- Re-render: a design that re-renders an edited element keeps the edit (the attribute is found
  again by selector).

## Later

- **v2:** smart guides and spacing hints while dragging (edges, centers, equal gaps, as in Figma),
  multi-select and group move, editing text in place.
- **v3:** adding parts that are not on the page from the variant's own components (an extra knob
  with a new label), and phone editing.

## Open questions for the maintainer

1. Is Sketch a variant action (beside Unslop) or a canvas mode in the viewer header?
2. Should drafts live in `.proto/sketches/`, or in the variant's `meta.ts` like `polishFrom`?
3. Should the copy step be shared with `proto polish` (one "derived copy" helper for both), or
   kept separate until a third action needs it?
4. Scale for controls and stretch for containers is a guess at the right default. Is there a better
   signal in the design than "drawn in SVG or canvas"?
