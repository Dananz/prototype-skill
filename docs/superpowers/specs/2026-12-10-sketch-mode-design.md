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
6. **Desktop first.** v1 edits on the desktop canvas (the device views included). The menu row is
   not offered on a phone-sized page.

## What the user does (v1)

1. On a variant, open the variant's menu (**Decide**) and choose **Sketch a new layout**, beside
   the optional Unslop row (`app/shell/comments/decide.tsx`).
2. The canvas enters sketch mode: a toolbar appears over the canvas and hovering outlines the
   element under the pointer, the same element the comment layer would pick. **Parent** (in the
   toolbar) climbs from a knob to the group around it. An element's box is what it draws: its own
   box when it paints one (a fill, border, shadow or outline, or a control or image), otherwise the
   box around what its children and text draw. A row that only lays out two panels is as wide as
   the two panels, not the page. A click goes to the picture that draws at that spot: the empty
   corner of one picture does not hide the picture under it.
3. Edit the selected element:
   - **Move:** drag it, or use the arrow keys (1 px, Shift for 10 px).
   - **Resize:** corner handles scale the element, so a knob stays round and its drawing stays
     sharp; the aspect ratio is kept unless Shift is held. The handle in the middle of an edge
     changes that side only (width or height). On a selection under 24 px in a direction, the
     edge handles of that direction are left out, so they do not cover what they would resize. A
     part resized inside its moved group stays in it.
   - **Duplicate:** Ctrl+D or the toolbar. The copy lands 16 px down and right of the original.
   - **Hide:** Delete or the toolbar. The toolbar counts hidden parts and shows the last one again.
   - **Order:** `[` and `]`, or the toolbar, send backward or bring forward.
   - **Recolor:** the toolbar shows every color the selected element visibly uses (up to 24, in a
     row that scrolls): gradient stops and shadows, a slider's or checkbox's own color, the thumb
     and track of a styled slider, ::before and ::after, and the main colors a 2D canvas draws (text
     color only where there is text, fill and stroke only on SVG shapes); clicking one opens the
     system color picker.
   - **Parts of a moved group:** a moved group is one thing; a click selects and drags all of it.
     A double-click (or Ctrl+click) goes in and selects the part under the pointer, which can then
     be dragged out, resized, hidden or recolored on its own; its spot in the group is left empty.
     The group shows a dashed outline while you are in it, and Esc or Parent goes back out to it.
     Dragged back onto its group (the group lights up: "Put back in this group"), a part is in the
     group again where it was dropped: it moves and scales with the group, and a click on it
     selects the group. Dropped anywhere else, it is on its own. Its parts go with the group:
     hiding the group hides them (showing it shows them again), and a copy of the group comes
     with copies of them in the same places, carried by the copy.
     A name chip on the selection says what it is (the component, and its text). Each further
     double-click goes one level deeper, also in a moved drawing or a moved part of one (the chart,
     then a label group in it, then one label), and in a part already put back in its group once
     that part is selected.
   - **Several at once:** drag a box on the page around the design (or Shift+drag from
     anywhere, even on a selected element) to select what is wholly inside it, in place of
     what was selected: the outermost elements and pictures in the box,
     never an element together with one of its own parts. A row that only lays out components
     (it draws nothing and holds other components) is not picked itself: its components are, so a
     box around three knobs selects the three knobs. A box inside a drawing picks the parts of it
     the box holds (dots, labels), and a box over part of a moved group picks the parts of it the
     box holds, where its picture shows them (they stay in the group). Shift+click adds or takes
     out one part.
     The chip says how many are selected. Dragging any of them moves them all, as one undo step;
     the arrow keys, Ctrl+D and Delete act on all of them. A part put back in a group that is also
     selected moves once, with the group. Each stays its own item in the request. The selection
     lasts until the next click elsewhere, unless it is saved as a group.
   - **Saved groups:** Ctrl+G (or the Group button) saves several selected as one group: a click on
     any of them selects all of them again (the chip says "Group of n"), and a drag moves them all.
     Ctrl+click picks one alone; Ctrl+Shift+G (Ungroup) breaks the group up. A copy of a group is a
     group of its own. Hiding all but one leaves no group. Each item carries the group's `set` id in
     the request, so the agent keeps them together in one container, even when the group was not
     moved.
   - Undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y); one drag is one step.
   - The canvas still moves as it does outside Sketch: the middle button drags it, Ctrl + wheel
     zooms at the pointer, and the wheel scrolls it.
4. Every change is kept as a draft in the browser's `localStorage`, per session and variant
   (`proto-sketch:<session>:<route>`), so a reload or a closed tab does not lose it. **Done**
   stops editing and leaves the sketch drawn on the variant, with a small "Your sketch" bar:
   **Edit** opens it again, **Show original** takes it off the page (the draft stays, and the
   variant's Decide menu then says "Continue sketch"). Commenting, the copy picker or another
   variant take it off the page the same way. Nothing is sent until **Build from sketch**; **Reset** clears it as one undoable step; **Cancel** discards
   it and leaves. The variant is untouched
   either way. When the variant changed in between, parts whose element no longer matches (by tag
   and text) are dropped and the toolbar says how many. Pictures stand still while editing and
   after Done: following the running design cost every frame.
   - **Several sketches of one variant**, to compare layouts: **+** in the toolbar makes a
     **New blank sketch** or **Duplicate this sketch** (a copy of the one on screen). Once there
     are two, numbered buttons flip between them, while editing and in the bar Done leaves (with
     Show original, the variant as it is). Each is its own draft (sketch 1 at the key above,
     sketch 2 and on at `<key>#<n>`); one left empty is not kept, and Cancel discards only the
     one on screen. Edit and Continue sketch open the one last open.
5. **Build from sketch** (enabled once something changed) asks for an optional note, then sends the
   sketch on screen as its own request (a sketch after the first says which: `slot` in the
   request, "my sketch 2 of #1" in its text). Each sketch waits one at a time, so another sketch
   of the variant can be sent while the first waits; the agent builds each into its own new
   variant. The row in the variant's menu shows **Requested** until the agent answers, and still
   opens Sketch (with a new sketch, when the last one sent waits).

Out of v1: rotation, a stretch resize that reflows contents, editing text, drawing new shapes,
adding components that are not on the page, snapping guides while dragging. See "Later".

## How it works in the page (`app/shell/sketch/`)

`model.ts` holds the edits as plain data (pure functions, with undo history); `stage.ts` draws them;
`index.tsx` is the toolbar, the pointer and key handling, and sending.

### Drawing an edit without fighting the design's renderer

The design is a React (or Vue) tree, and its elements are often inside a panel with
`overflow: hidden`, so moving the element itself (with `translate`) would clip it at the panel's
edge. Instead each edited element is **lifted**:

- The original gets `data-sketch-hidden` (`visibility: hidden`), so its space stays (decision 2)
  and the design's own render is never fought.
- A picture of it is drawn in a sketch layer (`data-sketch-layer`) that the shell appends to the
  mount, above the design: a deep clone with each node's computed style written inline (layout
  position, margins, transforms and visibility left out), canvas contents copied over, and made
  inert. It is placed at the item's box, and resized with `transform: scale()` from its top left.
- A duplicate is another picture of the same element. Pictures are pictures, not working
  controls; the handoff says a copy is "another" instance of its original.
- Recolor rewrites the chosen color wherever it appears in the picture's inline styles, gradients
  and shadows included. A native control's color is its `accent-color`. Pseudo-element parts
  (::before, ::after, slider thumbs and tracks) are recolored by a rule scoped to the picture. A
  2D canvas is tinted: pixels near the chosen color move toward the new one, more the nearer they
  are. A WebGL or cross-origin canvas keeps its pixels. The handoff records the user's intent
  (from and to colors), not which property showed it.
- Order is the picture's `z-index` in the layer.

Pictures are cached per item and redrawn only when the element or its colors change.

### Coordinates

All positions are CSS px from the variant root's top left, with a device frame's scale and a
phone frame's zoom taken out, as comment rects are measured (`dom.ts`: `zoomOf`). The payload
records the stage size (the variant root's size) it was drawn at.

### Pictures for the agent

`before.png` and `after.png` are taken in the page with `modern-screenshot` (the library the
comment camera uses), of the whole mount, so the sketch layer is included: before with the layer
paused (the variant as it is), after with it shown.

## The handoff

**Build from sketch** posts a new page action, `sketch`, on `<slug>/<variant>`, like `unslop`
(`app/server.mjs`, `ACTIONS`). It is a whole-variant action (no target, point or region), deduped
like the other optional actions while one is pending, and listed in status. The server keeps only
known fields (`sketchOf`): up to 200 items, ids `s1`, `s2`..., boxes with positive sizes, hex
colors, a copy that names an item of the same sketch, and a part (`in`) that names a moved item
of the same sketch as its group. The comment carries:

```json
{
  "action": "sketch",
  "text": "Build a new variant from my sketch of #1: optional note",
  "sketch": {
    "stage": { "w": 1024, "h": 758 },
    "items": [
      { "id": "s1", "kind": "move", "z": 1,
        "el": { "selector": ":scope > div > section:nth-child(2) > div > div:nth-child(1)",
                "src": "synth/A.tsx:7", "component": "Knob", "tag": "div", "text": "PITCH",
                "rect": { "x": 52, "y": 143, "w": 56, "h": 76 } },
        "to": { "x": 120, "y": 180, "w": 84, "h": 114 },
        "colors": [{ "from": "#e8b04a", "to": "#4ac1e8" }] },
      { "id": "s2", "kind": "copy", "of": "s1", "z": 2, "el": { "...": "as s1" },
        "to": { "x": 220, "y": 180, "w": 84, "h": 114 } },
      { "id": "s3", "kind": "hide", "z": 3, "el": { "...": "the meter" } }
    ]
  },
  "images": ["before.png", "after.png"]
}
```

`el.rect` is where the element was; `to` is where the user put it. A lifted element that was never
moved, resized or recolored is left out, unless a copy refers to it.

On the agent side a new CLI command takes the request:

```
proto sketch <slug>/<variant> --request <batch>/<n>
proto sketch <slug>/<copy> --discard
```

It makes the copy with the same code `proto polish` uses (one derived-copy helper for both: owner,
Building mark, reuse on retry and ownership handoff, `--discard` only while the copy is untouched).
The copy is labelled `<label> · Sketch`. It writes `sketch.json`, `before.png` and `after.png` to
`.proto/sketches/<batch>-<n>/` and prints a readable list: each item's component, text and source
line, how far it moved, its size change, and any copy, hide or recolor.

## What the agent does (`references/sketch.md`)

1. **Read the intent.** Group the items the user arranged together. Items whose edges or centers
   are within about 6 px of each other were meant to line up. Gaps within about 15 % of each
   other in one row or column were meant to be equal. A copy of a control is another control of
   the same kind, with its own label and value, not a decoration.
2. **Make it exact.** Snap positions to the design's spacing scale and sizes to the sizes the
   design already uses. Build the result with real layout (grid or flex, the design's own
   components), not absolute positions, so the variant still works at other sizes.
3. **Keep the rest.** Elements the user did not touch stay as they are, apart from moving out of
   the way of the new arrangement. Hidden elements are removed from the copy. Colors map to the
   nearest existing token, or a new token when none is close; contrast rules still apply.
4. **Check against the sketch.** `proto compare <copy> --ref <after.png>`, then shoot desktop and
   phone sizes.
5. **Report the differences.** Reply with each place the result differs from the sketch by more
   than a couple of pixels, what was changed and why. Then `proto done`.

## Tests

- `.github/sketch-checks.mjs` (CI): the model's steps, undo and redo, the payload and draft
  restore; the server keeping a valid sketch whole and refusing malformed ones, a sketch on a
  part of a variant, or a sketch on another action, and deduping; `proto sketch` copying, listing,
  writing its files, taking over on retry from another conversation, and discarding only an
  untouched copy.
- `.github/sketch-smoke.mjs` (browser, `node .github/smoke.mjs --sketch-only`): open from the menu,
  drag a knob out of a clipping panel, resize it, copy it, hide the meter, recolor, reload and get
  the draft back, Cancel leaves the variant exactly as it was, a box dragged around the title and a
  panel selects both and one drag moves both (one undo), Shift+click adds and takes out, and Send files a request with the
  sketch and both pictures that `proto sketch` reads; the menu then shows Requested.

## Later

- **v2:** smart guides and spacing hints while dragging (edges, centers, equal gaps, as in Figma;
  done: `app/shell/sketch/guides.ts`, Alt turns them off), double-click into a drawing's parts (done: `svgPart` in `stage.ts`), a stretch resize for containers, editing
  text in place.
- **v3:** adding parts that are not on the page from the variant's own components (an extra knob
  with a new label), and phone editing.

## Open questions for the maintainer

1. Sketch lives in the variant's menu beside Unslop. Would a canvas mode in the viewer header be
   easier to find?
2. Drafts are per browser (`localStorage`). Should they follow the user across browsers, on the
   server?
