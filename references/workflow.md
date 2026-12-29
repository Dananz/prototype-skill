# Decisions, working variant, history, and lifecycle

## When the user chooses (`proto pick`)

- When the user picks in chat ("go with #3", "build #29"), run `proto pick <slug> <number>` first without asking (`--off` undoes). Picking also makes that variant the working variant.
- **Build-into parent (`--next`):** When a picked prototype was nested with `--next`, `proto pick` / the inbox line prints `build it into <parent>, then …`. Run `proto work <parent> --ask "…"`, update the parent to draw the chosen design (keep its name, update `about`), repeat up the chain until a parent explores a different question, check `proto rules <slug>/<number>` on the chosen child and carry its new applicable rules and Build only notes to each variant actually replaced (see [Rules](rules.md)), shoot what changed, and reply `--done`.
- **Favorites:** `proto fav` lists starred variants; `proto fav <slug>/12 <slug>/40` (`--off` unstars). Follow-ups on favorites start from that list.
- **Decision brief:** `proto brief <slug>` prints the summary (ask, pick, directions, changes, open comments) from `.proto/decisions/<slug>.md`.

## Working on one variant (`proto ask` / `proto work` / `proto history`)

- Before editing the working variant for a user request, run `proto ask "<user's words>"` (saves a History snapshot before the edit—never after).
- Moving to a different variant: `proto work <slug>/<letter> --ask "<what they asked>"`. Don't move it for passing typo edits or shared `parts.tsx`.
- `proto work` prints the current working variant (`--off` clears). `proto history <slug>/<letter>` lists snapshots (`--save "…"` takes a manual one).

## Lifecycle & cleanup

| Situation | Commands |
|---|---|
| User finishes or abandons session | Read `references/listener.md`: `proto inbox --close finished` (or `abandoned`), disable & verify host task, then `proto stop` |
| Winner shipped into real app & `-vs-built.png` matches | `proto inbox --finish <slug>`, disable host task only once all prototypes are finished |
| User resumes closed review | `proto up`, read `references/listener.md` → `proto inbox --reopen` (`--again` for opt-out) |
| Throw prototypes away | Close & disable host task, then `proto rm` (this conversation's) or `proto rm --all` (whole project app, only if asked) |
| Keep forever / list links / manual GC | `proto keep [--off]`, `proto ls [--mine]`, `proto gc` |

Servers auto-stop after 6h idle (90m once all prototypes are picked/archived unless kept). Design kits (`.prototypes/_kits/`) and the local design system (`.prototypes/_design/`) outlive sessions.
