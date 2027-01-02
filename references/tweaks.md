# Tweaks

A variant declares its useful quick controls. The shell shows them in the desktop review
panel’s Tweaks tab and directly in the mobile dock. The mobile button opens a drawer above
the dock; View preview, Escape and a downward swipe dismiss it. Values stay in the design’s
own state while it is mounted. Changing variants shows only that variant’s controls.

Use one `useTweaks` call per variant, with unique stable IDs. Controls appear in the order
you declare them. `defaultValue` is the explicit starting value, used by Reset. A control
uses its latest setter, including in device views. Do not register controls that the design
cannot apply, or use a theme control to change the shell’s own appearance.

## Screen state or design choice?

If several values can occur in the finished product, let the reviewer try them with
`previewOnly: true`. Examples include the number of guests, whether music is playing,
and an empty or failed request. Omit the control's `data-tweak` marker, including when
updating an existing prototype. Use the same state as the design's own interactions.
Preview controls stay in Tweaks and support Reset and comment replay. They never add
canvas dots, change counts, review steps or choices to send, even with a leftover marker.

If the reviewer is picking a value to ship, set `previewOnly: false`. Pair the control
with `data-tweak` wherever there is a stable region. For example, let them preview
three guests and choose the appearance of the sync button. Only the button style
is a decision. Use `settled` for a choice the user already made. It still allows
sending a different choice later.

Keep the control registered when the screen changes. For example, if the reviewer
can choose between a separate button and a clickable title, mark their shared region.
Try each alternative from Tweaks, then switch to a state that hides the region.
The changed choice should still appear once in Send. Reset should clear it.
The shell remembers marked choices while mounted. Explicit `previewOnly: false`
also covers a region that has never appeared. Choosing how a title enters is a
design decision even if the title only exists during playback. A switch that just
replays the animation is a preview.

Send under a changed field in Tweaks asks the agent to make that value the default.
It sends only that field. This works even for an older control with no marker or
`previewOnly` flag. These ambiguous controls stay out of the automatic review and
batch. Explicit previews never offer Send.

```tsx
import { useState } from 'react'
import { useTweaks } from '../../tweaks'

export default function Variant() {
  const [accent, setAccent] = useState('#4f46e5')
  const [state, setState] = useState('Full')
  const [longText, setLongText] = useState(false)
  useTweaks([
    { id: 'accent', previewOnly: false, kind: 'color', label: 'Accent color', value: accent,
      defaultValue: '#4f46e5', presets: [{ name: 'Indigo', value: '#4f46e5' }, { name: 'Forest', value: '#047857' }],
      set: setAccent },
    { id: 'state', previewOnly: true, kind: 'select', label: 'Content state', value: state,
      defaultValue: 'Full', options: ['Full', 'Empty', 'Loading', 'Error'], set: setState },
    { id: 'long-text', previewOnly: true, kind: 'toggle', label: 'Long text', value: longText,
      defaultValue: false, note: 'Check wrapping and overflow', set: setLongText },
  ])
  // Use accent, state and longText in the design’s existing rendering and behavior.
  return <section data-tweak="accent" style={{ color: accent }}>
    {state === 'Full' ? (
      <h2>
        {longText ? 'A much longer project name to check wrapping' : 'Your project'}
      </h2>
    ) : <p>{state === 'Empty' ? 'Nothing here yet' : state === 'Loading' ? 'Loading…' : 'Could not load the project'}</p>}
  </section>
}
```

A color is a six-digit hex string. Declare at least two named `presets`, including the default, so the canvas has choices. Tweaks also offers a custom color picker.
A select has string `options`. Short sets with compact labels fit in one row. Longer labels or
larger sets show one choice at a time, with previous and next arrows, a counter, and a dropdown
for jumping to a choice. The arrow keys step the select used last, or the first with arrows,
while Tweaks is open. The Tweaks button shows a dot whenever
the design has tweaks, and the number of changed design choices once any are. A
toggle has a boolean value and renders as an on/off switch. A dot beside its label in
Tweaks means the value differs from its default, even for a preview. Switch it back to
reset it, or use Reset all tweaks. Any control may include a short `note`.

Useful cases: content state, light/dark design appearance, compact/comfortable density,
editor/viewer access, long copy, or a feature being enabled. Implement the meaningful
behavior first, then expose its values. Essential flows still work without opening Tweaks.

Choose controls that answer a review question within the current design. Different layouts
or interaction approaches belong in separate variants. Do not add a control just because
its type is available, or add theme controls when appearance is not being evaluated.

| Prototype | Useful controls, when those behaviors are implemented |
| --- | --- |
| Project list | Full / Empty / Loading / Error, long names, editor / viewer |
| Checkout | Valid / invalid form, discount applied, payment failure |
| Static composition study | Often none |

Before finishing, use `proto shoot <route> --options` to inspect the canvas dots on desktop and
mobile. Check that each design choice opens there and stays in sync with Tweaks. Try a
preview state from Tweaks and through the design itself. The preview should change
without prompting a decision. Then change a design choice and verify only that choice queues.

In Vue, use refs and a function so declarations update reactively:

```ts
const accent = ref('#4f46e5')
useTweaks(() => [
  { id: 'accent', previewOnly: false, kind: 'color', label: 'Accent color', value: accent.value,
    defaultValue: '#4f46e5', presets: [{ name: 'Indigo', value: '#4f46e5' }, { name: 'Forest', value: '#047857' }],
    set: value => { accent.value = value } },
])
```

Put `data-tweak="accent"` on the Vue element that uses the accent.

Unregistering happens automatically when the variant unmounts. Tweaks does not save design
edits to source files or persist arbitrary values across reloads. A comment written on the
variant carries the tweaks changed from their defaults at that moment: `proto inbox` prints them
as its `tweaks:` line and `proto shoot --pin` sets them before the shot. They describe what the
user saw; a value becomes the variant's default only when a comment asks for that.

## Options on the design

When a design choice has a stable target, anchor `data-tweak="<id>"` to the smallest
region that shows the full change and stays mounted across the choices. For example, attach goal
style and today-marker style to the chart region with `data-tweak="goal-style today-style"`,
including any readout that a choice moves below the chart. Both surfaces use the same choices,
current value, setter, and default. Adding more choices extends that existing control.

The page marks the region with a small dot at its top
corner; hovering the element outlines and names it, and a click on the dot opens a panel beside it
with a picture of the element for each option (drawn from the design itself), the current one marked
Now. Pointing at a picture shows it on the design, a click keeps it, and the panel stays open to
compare; a click on the element itself does the same when it is no link, button or field of its
own. Shift-click on the dot steps to the next option without opening anything. Hold Original
(or `\`) to see the design as it was. What changed waits in the comments island and goes to the
agent in one Send, one `option` comment per value (`copy` for words). For a tweak, make the
chosen value the initial state and `defaultValue`. Keep its setter, alternatives and
`data-tweak` ID, and set `settled: true`. When asked for new alternatives, clear `settled`.

For words, keep the same `useCopy` line and `data-copy` ID. Put the chosen text first and
set `settled: true` on the line. Clear it for new alternatives. Lines with alternatives
appear in Tweaks even on a design with no `useTweaks` controls.

Choosing a tile puts that area's dot and click target away by default. On a phone, Keep or returning to
the preview closes the sheet and leaves the choice in effect. Opening a panel to look around
leaves an unreviewed dot available. The shell remembers reviewed areas per variant in this tab.
New properties or alternatives bring a dot back for review. Use the eye next to a control’s name in Tweaks to show or hide its marker. Controls on the same region share a marker. The visibility
setting applies to that region's current alternatives and leaves the chosen value in place.

A `select` and a `color` with two or more `presets` (today's value counts as one) qualify, and a
`toggle` reads as Shown and Hidden. A line of copy (`useCopy`, `data-copy`) on the same element
adds Words as a property. List multiple tweak ids space-separated for controls on one element.
The options panel shows previous and next buttons only when the element has more than one property. Several elements carrying the same id are one spot and change together (a label in every
row; each row on its own needs a control per row). Dots never show in a share, a shot (unless
`proto shoot --options`), a tool, or side by side.

Three or more such elements the user has not opened yet make a round of decisions: a row on the
comments island offers to walk them one by one (a step per control, its label as the question:
"Which row icon?"), ending in a summary with Send. `data-round` on any element of the variant
offers it whatever the count, `data-round="off"` never; it never shows in a shot, even with
`--options`.

```tsx
<span data-tweak="row-icon">{icons[icon]}</span>
<h1 data-copy="headline" data-tweak="headline-size" className={SIZES[size]}>{copy.headline}</h1>
```
