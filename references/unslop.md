# Unslop: an optional pass on a copy of a variant

`vendor/unslop/` is [heydamir/unslop](https://github.com/heydamir/unslop) at `8091f22`, every file byte for byte. Its
`SKILL.md` is stored as `UNSLOP.md` so no agent picks it up as a skill of its own: unslop runs only when the user
chooses it. Below, "unslop" means `vendor/unslop/UNSLOP.md`, and "the skill folder" in it means `vendor/unslop/`.

## When it runs

Only on one of these two, and both go through the same steps below:

- A page request with `action: unslop` (the "Unslop into a new variant" button). It is always about a whole variant.
- The user names it in a Prototype conversation, like "unslop #2" or "run unslop on this one".

A general request to polish, clean up or redesign a screen is not a request for unslop. It follows Prototype's normal
flow (page comments and edits, or a new round of variants), and unslop is not read for it.

## Steps

1. **Copy the variant to a new letter in the same prototype.** `proto add <slug> --join --variants "<next>:<source
   name> unslopped"`. `--join` keeps the new letter in `<slug>` when another conversation owns the prototype;
   without it `proto add` starts a new prototype (`<slug>-2`) and the reply in step 2 fails.
   - Copy the source variant's file into the new letter, and copy under a new name every file it imports that a
     pass will change (shared parts, a dialog, a stylesheet). The source, and every file it shares with other
     variants, stays byte-identical.
   - **Styles stay scoped to the copy.** Variants are mounted in one document (the contact sheet, the gallery),
     so a renamed copy of a global stylesheet still restyles the source if its selectors are global. Prefer
     Tailwind classes on the copy's own elements. A copied stylesheet becomes a CSS module, or every selector in it
     is prefixed with a class on the copy's root (like `.unslop-<slug>-<letter> .card`). Never import the source's
     stylesheet from the copy and change it there.
2. **Reply at once** when it came from the page: `proto reply <batch>/<n> "<=10 words>" --until <slug>/<new>`.
3. **Run unslop's "Run it" on the new letter**, looking with `proto shoot <slug>/<new>`. At its step 4, post the
   audit and the five-line direction in chat and wait for the user, unless the note or the user's words say to
   just do it. The story video is made only when asked.
4. **Prototype's rules win where they differ from unslop's.** Keep these while applying the passes:
   - **Type:** title and display faces come from `proto fonts` (`references/fonts.json`) or the brief's
     `brandFonts`, loaded with `font()` from `../../fonts`. Unslop's family table suggests faces Prototype rules out
     (Inter, Space Grotesk, Fraunces and Instrument Serif as display faces, thin serifs). When the direction calls
     for one of those, pick the nearest face from `proto fonts` instead, and keep the source's own faces when they
     already come from there.
   - **Brand:** a referenced brand logo stays exactly as it is, never redrawn or recolored (`references/craft.md`
     section 1), even where unslop says to redraw a logo.
   - **Contrast:** every text role, muted meta and captions included, reaches WCAG AA on the surface it sits on:
     4.5 to 1 for text under 24 px (19 px bold), 3 to 1 for larger text and icons. Unslop's ramps put muted text
     "near" 4.5 to 1; check each pairing and darken or lighten it until it passes.
   - **Icons:** Phosphor is "the set the project already has" (`@phosphor-icons/react`, one weight). No lucide,
     emoji or Unicode glyphs as icons.
   - **Floor:** Tailwind classes, touch targets of 36 px or more, a visible focus ring, `prefers-reduced-motion`,
     and shell files untouched.
5. **Check the source.** After unslop's checklist, `proto shoot <slug> --sheet` (every variant mounted together)
   and compare the source's tile with a `proto shoot <slug>/<source>` taken before the run. Any difference is a
   leak from the copy: fix the copy, never the source.
6. **Finish.** `proto done <slug>/<new>` (it closes the page request), then report in chat as unslop's step 7 says.

unslop is by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), CC BY 4.0. Keep the credit in any copy.
