# Build a variant from the user's sketch

Use this workflow for a `sketch` page request: the user rearranged a variant's real elements in
the page's Sketch mode (moved, resized, duplicated, hid or recolored them) and asked for a new
variant built from that arrangement. The sketch is the user's intent. Your job is precision, not
a new design.

The user can keep several sketches of one variant to compare layouts and send each one ("my
sketch 2 of #1"). Each is its own request: build each into its own new variant, with its own
`proto sketch --request`, and never merge two sketches into one variant.

1. **Take the request and copy.** Run `proto inbox --ask` and `proto sketch <route> --request
   <batch>/<n>` with the actual IDs. The CLI makes the copy (or reuses it on a retry), prints its
   link, and writes `sketch.json`, `before.png` and `after.png` beside it under
   `.proto/sketches/`. It prints each item: component and source line, how far it moved, its size
   change, and any duplicate, hidden or recolored item. Reply `proto reply <batch>/<n> "Building
   from your sketch on #…" --until <slug>/<new>` so the request stays open while you work. Look at
   `after.png` before reading code: it is what the user wants to see.
2. **Isolate the copy.** Only edit the new variant, as `references/polish.md` step 2 describes:
   copy any shared component or CSS you need to change under new names, scope edited selectors to
   the copy's mount, and leave the source variant and shared files untouched.
3. **Read the intent, then make it exact.**
   - For an item with `flex`, preserve its place in the responsive layout. Read `order` relative
     to siblings in the same container and use any supplied `width` or `height` as a sizing
     target. Preserve the existing flex or grid rules where possible. Prefer reordering the
     source when reading and keyboard order should follow the new arrangement. Check the
     measured `to` box against the screenshot at the sketch viewport and test wrapping at a
     second width. A sibling can have an order entry simply because another item moved.
   - Items whose edges or centers are within about 6 px of each other were meant to line up: align
     them exactly.
   - Gaps that differ by less than about 15 % in one row or column were meant to be equal: make
     them equal.
   - Snap positions to the design's spacing scale and sizes to sizes the design already uses (its
     tokens, its components' size options). A scaled control becomes the nearest real size of that
     control, not a CSS `scale`.
   - A duplicated control is another working control of the same kind, with its own label, value
     and state, not a picture. Pick labels that fit the product (another band, another send) and
     say which you chose.
   - Hidden items are removed from the copy.
   - A group and a part of it can both be items: the user moved the group, then took a part out of
     it. Every `to` is on the stage, not relative to the group. The part leaves the group (its spot
     in the group is empty in `after.png`); the rest of the group moves as the group's item says.
     A part with `in` was put back in that group at its new spot: build it inside the group, in
     the order and place its `to` shows. A copy can have parts too: a copied group comes with
     copies of the parts put back in it, each with `in` naming the copied group. A copy's
     `holes` are parts the user took out of that copy: build the copy without them. Each part
     taken out is its own copy item (with `in` while it still sits on the copy), or is gone if
     the user deleted it.
   - An item can be a part of a drawing: its `tag` is an SVG element (`g`, `circle`, `text`) inside
     an `<svg>`. Move it inside its drawing, in the drawing's own coordinates, to where its `to`
     shows it (a handle dragged to a new level, a label moved off its line). If it moved outside
     the drawing, make the drawing big enough or draw that part apart, whichever the design reads
     as.
   - Items with the same `set` were saved as one group by the user (Ctrl+G): they belong
     together. Keep them in one container (a row, a card, a panel section) that moves as a unit,
     in the arrangement their `to` boxes show. A group saved without moving it still asks for
     that: its parts become one unit where they are.
   - A recolor maps to the nearest existing token or role. Add a new token only when none is
     close. Text and controls still meet WCAG AA. A `from` color is the color as the browser
     drew it, so it may not be written in the source: an `oklch()` or theme color shows as its
     hex, a native slider's or checkbox's own color is the browser's default accent (set
     `accent-color`), and a canvas color is sampled from its pixels (change the colors the canvas
     code draws with; a gradient's stops move together).
   - Untouched items stay as they are, apart from moving out of the way of the new arrangement.
   - Build with real layout (grid or flex and the design's own components), never absolute
     positions copied from the sketch, so the variant still works at other sizes. Where the
     sketch needs space the layout does not have (items overlapping, a control pushed outside its
     panel), choose the nearest arrangement that works and report it.
4. **Check against the sketch.** Run `proto compare <slug>/<new> --ref <after.png path>` at the
   sketch's stage size, then shoot desktop and phone sizes. Inspect the source with both variants
   mounted together, as in `references/polish.md` step 4.
5. **Report the differences.** Reply with a short list of each place the result differs from the
   sketch by more than a couple of pixels: what you changed and why ("aligned the three knobs on
   one baseline; you had them 3 px apart"). Then run `proto done <slug>/<new>`, which closes the
   request.

If the sketch cannot be built as asked (for example it hides the only way to reach a screen), say
so before building and ask. If the user cancels, run `proto sketch <slug>/<new> --discard`, which
removes the copy only while it is untouched, and close the request with `proto reply <batch>/<n>
"<why>" --done`.
