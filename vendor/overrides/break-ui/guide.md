# Stress-test the selected UI

Adapted from Emil Kowalski's `break-ui` skill, MIT.

- Exercise the selected variant with plausible edge cases for its data. Try long labels and unbroken text, empty and crowded collections, and loading or error states where applicable. Check mixed-direction text in RTL when the product supports it.
- At the relevant phone and desktop widths, use `proto shoot` to inspect clipping, overflow, wrapping, keyboard focus and whether the primary action remains usable. Inspect the affected panel, overlay or scroller in its open state.
- Use a reversible fixture or an existing state selector for each case. Keep the user's data and the variant's normal default intact. Fix verified issues within the requested scope and carry any unresolved cases into the handoff.
