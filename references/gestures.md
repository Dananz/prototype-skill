# Drag, swipe and sheets

Adapted from Emil Kowalski's `gestures` skill, MIT.

- Use the project's existing gesture primitive, such as the drawer component. Keep its keyboard dismissal, focus handling and explicit controls available.
- Track the pointer directly while held, with mild resistance beyond the bounds. Drive the moving element's transform without re-rendering on each pointer move. Derive backdrop opacity and other effects from the same progress.
- At release, consider both distance and velocity so a short, deliberate flick works. Return quickly when the gesture falls short. Let the user catch or reverse the sheet mid-flight. Use the component's transition or a velocity-aware spring for custom gesture release. For takes reviewed with `useMotion`, use CSS or Web Animations for the recorded sequence.
- Preserve native scrolling on the perpendicular axis and let nested controls keep their own taps. Check a slow drag, a fast flick, a reversal and a canceled pointer. Preserve direct manipulation with reduced motion and remove optional bounce or overshoot.
