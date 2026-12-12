# Interaction details

Adapted from Emil Kowalski's `emil-design-eng` skill, MIT.

- Start with the feedback the user needs. Keep frequent actions immediate. Give buttons a subtle pressed state with roughly 100–160 ms of motion when it helps signal activation. Gate hover effects with `(hover: hover) and (pointer: fine)`.
- Reuse the design system's easing and duration tokens. Use decelerating entries for popovers and menus. As a starting point, allow 125–200 ms for small popovers and tooltips, and 150–250 ms for menus. Animate only the properties that change, usually opacity and transform.
- Anchor a popover's animation to its trigger. Use the existing component's origin token, such as Base UI's `--transform-origin`. Start near the final size. Keep centered dialogs centered. Give the first tooltip a short hover delay, then show adjacent tooltips immediately while moving between them.
- Use state-driven transitions for effects that can reverse. With Prototype's `useMotion`, keep them in CSS or `element.animate()` so the dock can capture them. With reduced motion enabled, remove movement and preserve immediate feedback and state changes.
