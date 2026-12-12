# Mobile web interaction

Adapted from Emil Kowalski's `mobile-native` skill, MIT.

- Use the variant's available height. Use dynamic viewport units for a full-bleed page that owns the viewport. Keep bottom actions and focused fields visible when the keyboard opens. Apply safe-area insets to viewport-pinned surfaces that need them, inside the variant's mount.
- Use at least 16 px for text inputs on iOS to avoid focus zoom and preserve pinch zoom. Gate hover styles with `(hover: hover) and (pointer: fine)`. Keep a clear touch press state and visible keyboard focus.
- Preserve natural scrolling and pinch gestures. For custom swipes, reserve only the gesture axis. Check that controls inside scrollable surfaces still tap and scroll correctly.
- Verify the phone layout with `proto shoot`. When a physical browser is available, check the affected keyboard, browser chrome, safe-area and touch behavior there. Report the environment used for the check.
