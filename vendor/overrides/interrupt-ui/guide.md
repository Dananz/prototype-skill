# Reversing transitions

Adapted from Emil Kowalski's `interrupt-ui` skill, MIT.

- Reverse the changed interaction early and late in its transition. Toggle rapidly and confirm the final user input wins. Include Escape and focus return for dismissible overlays, and re-grabbing for draggable sheets.
- Check position and opacity for jumps, and check click targets as the component closes. Fix jumps by transitioning between states from the current value. Keep the element mounted while it can reverse. Cancel pending cleanup if the user reopens it.
- Repeat at normal speed and with reduced motion. Use `proto shoot` for settled states and `proto shoot --frames` with `useMotion` for the trajectory. A trajectory from rest covers the normal transition. Verify reversal with repeated input when live interaction is available.
