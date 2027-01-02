<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/icon-light.png">
  <img src="docs/images/icon-dark.png" alt="Prototype" width="144" height="144">
</picture>

# Prototype

**Several live, clickable versions of any UI, built while you watch.**

[![Agents](https://img.shields.io/badge/Claude%20Code%20%C2%B7%20Codex%20%C2%B7%20OpenCode-skill-4f46e5)](#requirements)
[![License](https://img.shields.io/github/license/Dananz/prototype-skill?color=4f46e5)](LICENSE)
[![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-1a1a1a)](#requirements)

[Claude Code](#claude-code) &middot; [Codex](#codex) &middot; [Other agents](#other-agents) &middot; [Features](#features)

</div>

Ask your agent for a few versions of a UI. Prototype opens one live app, builds clickable
variants while you watch, and checks them against your real product. Review them, leave
comments on the design, and choose which one to build into your codebase.

## Requirements

- Node **22.12+** (or a newer supported LTS) and pnpm or npm.
- Chrome, Chromium or Edge for screenshots; terminal, file editing and image viewing in your agent.
- macOS, Linux or Windows. Optional [Tailscale](https://tailscale.com) makes the link reachable on your phone; otherwise use the local URL.

Subagents and image generation are optional. Sandboxed agents need package installation,
access to the preview server, and write access to `<project>/.prototypes/` and `~/.prototypes/`.
A remote container cannot reach a laptop's `localhost` directly.

Chrome profiles created by Prototype are removed when the browser stops. Each start also
sweeps the skill's own profiles older than 24 hours, skipping active browsers and links.
On Windows, `PROTO_CHROME_SWEEP_ALL=1` opts into deleting other programs' stale Chrome
profiles, Chrome/Playwright temp folders, and CRX downloads from the temp directory.
Leave it unset to keep cleanup limited to Prototype's own files.

## Choose your agent

<a name="claude-code"></a>
<details>
<summary><strong>Claude Code</strong></summary>

Install from the plugin marketplace:

```text
/plugin marketplace add Dananz/prototype-skill
/plugin install prototype@prototype-skill
```

Then ask for a prototype:

```text
/prototype the checkout page
/prototype 3 empty states for the inbox
```

Turn on auto-update under `/plugin` → Marketplaces → `prototype-skill`. Without it, `proto up`
notices when a newer version is out and asks the agent to run `claude plugin update`.

<details>
<summary>Install without the plugin system</summary>

```sh
git clone https://github.com/Dananz/prototype-skill ~/.claude/skills/prototype
```

`proto up` keeps the clone current on its own when it can reach GitHub (a clean checkout of
`main`, checked every six hours). To update by hand, run `git -C ~/.claude/skills/prototype pull --ff-only`. On Windows, use
`"$HOME\.claude\skills\prototype"` as the clone destination in PowerShell.
</details>

</details>

<a name="codex"></a>
<details>
<summary><strong>Codex</strong></summary>

Clone the complete repository into the [user skill directory](https://learn.chatgpt.com/docs/build-skills):

```sh
git clone https://github.com/Dananz/prototype-skill ~/.agents/skills/prototype
```

Then invoke the skill, or select it in the skill picker:

```text
$prototype 3 alternatives for the checkout page
```

`proto up` keeps the clone current on its own when it can reach GitHub and write to the skill
folder (a sandbox may block either). To update by hand, run
`git -C ~/.agents/skills/prototype pull --ff-only`. Restart Codex if the skill
does not appear. For a project-only install, use `<project>/.agents/skills/prototype`.

<details>
<summary>Windows or an existing Claude installation</summary>

In PowerShell:

```powershell
git clone https://github.com/Dananz/prototype-skill "$HOME\.agents\skills\prototype"
```

On macOS or Linux, reuse an existing Claude checkout with a symlink:

```sh
mkdir -p ~/.agents/skills
ln -s ~/.claude/skills/prototype ~/.agents/skills/prototype
```

Use a clone or a symlink at that destination, not both.
</details>

</details>

<a name="other-agents"></a>
<details>
<summary><strong>Other agents</strong></summary>

[OpenCode](https://opencode.ai/docs/skills/) also discovers the shared skill directory:

```sh
git clone https://github.com/Dananz/prototype-skill ~/.agents/skills/prototype
```

Ask it to use the skill:

```text
Use prototype to build a few versions of the settings drawer.
```

For another agent, install the complete repository in its documented skill directory,
or ask it to read `<checkout>/SKILL.md` and follow it. The agent needs local command execution,
file editing and image viewing. Slash commands and automatic discovery depend on the host.
Copy the whole repository, not just `SKILL.md`.

</details>

## Comparing sounds

Ask Prototype to compare local audio files. Each file gets a numbered variant.
Play, pause or jump along the waveform from the gallery, or play directly from
the project tree. Select the circle to pick a sound. Open its name to download it.

For a quick comparison in a chat that supports interactive HTML, ask for
an inline prototype. The sounds travel with the HTML and its selection stays
local. See the [audio guide](references/audio.md) for commands and formats.

## When a question needs an example

Simple questions stay in words. When the difference is hard to understand
without an example, Prototype can show how each choice affects the same data
in an interactive chat. Reply with a number to choose. Design reviews open
in the localhost app unless you ask for a sketch in chat.

## Comments and follow-ups

Keep talking in the same conversation and everything lands in the same app:

| You say | You get |
| --- | --- |
| "two more" | 4 and 5 next to 1, 2 and 3 |
| "2, but with a map" | new variants built from 2 |
| "try other headlines" | copy options you can pick on the design |
| "go with 1" | 1 marked as the pick |
| "star 12 and 40" | those two starred; Favorites only shows just your stars, side by side |
| "build it" | the real feature in your codebase |

You can also send comments and requests from the prototype itself. **In T3 Code with T3
Connect on, Codex and Claude connect one persistent webhook listener so page comments wake
the same conversation.** Without T3 Connect, and in Claude Code anywhere else, Claude listens
with a background wait instead. The skill tells the agent to connect this when starting the app. Other hosts need background wakeups. Otherwise comments stay
saved until the next turn; send the agent "check the prototype comments" to pick them up.

## Rules that stay with the design

Tell your agent once in chat or in a comment on your local prototype. The agent saves
clear ongoing instructions and confirms what it saved. One-off changes stay in the history.

| You say | What happens |
| --- | --- |
| “Animate every element that enters or leaves this prototype.” | **Always** applies to every variant, including new ones. The agent checks the next feature against it. |
| “When we build #2 on iOS, use a native sheet.” | **Build only** goes on #2’s implementation checklist. The web preview stays as it is. |

Open **Decide**, then **Rules** (on a phone, **Pick**, then **Rules**). Add, edit, move or
delete instructions for the whole project, one prototype or just the current variant.
Saving here updates future work. Send a comment to request a change to the screen now.

[Rules](references/rules.md) live in local Markdown files under
`.prototypes/_project/.proto/rules/`. They survive new conversations in this checkout.
Share links and standalone exports leave the rule files out. A decision brief includes
the rules for the pick, so review it before sharing the brief itself.

## Features

- **Live variants:** one app per project, with links to each prototype and placeholders that fill in as the agent writes. Changes appear without a reload.
- **Your product first:** variant A, "Current", matches today's screen using its real assets, tokens and sizes. Other variants start from it. Supports React and Vue, including Hebrew and Arabic layouts.
- **Your real components:** a prototype in an existing product imports its actual dropdown, button or dialog, with its tokens, and remembers it in a DESIGN.md. The file stays on your machine until you agree to share it with your team.
- **Design kits** save matched screens, tokens and shared chrome for later sessions. Prototype also finds saved screens in linked Git worktrees on the same machine. It checks the tracked source files in the destination before copying a screen and its reference for visual verification.
- **Resume work:** In the gallery, the last variant you gave feedback on appears first in green. Its number stays the same. With no clear target, the agent’s recommendation keeps its full card. A follow-up link for one variant opens it directly.
- **Review tools:** side-by-side views, focus mode, desktop/tablet/phone layouts, state lists, autoplay and comparison. The agent checks screenshots on desktop and phone, then recommends a direction.
- **Screenshot exports:** Share in a variant’s context menu opens a board for one or all variants. Edit captions, choose design-only, named or framed PNGs, and render phone/tablet/desktop layouts. Download selected shots one by one.
- **Tweaks:** change a design’s declared colors, content states and switches immediately. A desktop inspector keeps controls beside the design, and a long list steps with previous, next or the arrow keys; a button in the mobile dock opens a drawer. Reset one control or all of them.
- **Comments, copy and motion:** pin comments and tag elements, try wording options, or scrub animations and comment on a moment or range. To quote a message, swipe it left or right on a phone or click its reply arrow on desktop. A Try it panel can explain inputs and scenarios.

Decide → More like this and a prototype's More variants menu request more directions.
Needs explanation and Generate copy options request review content through the comments
inbox; highlighting text offers copy options and comments for those words. On phones,
these tools live in the variant sheet and pill menu. Right-click opens menus throughout
the app; Shift + right-click keeps the browser menu. Delete a pending request to cancel it.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/variant-dark.png">
  <img src="docs/images/variant-light.png" alt="A variant of a home energy dashboard, with the session's prototypes and variants in the sidebar and the Comments panel docked on the right">
</picture>
<br><sub>A variant, with every prototype and variant of the session in the sidebar, and comments docked on the right.</sub>
</p>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/comments-dark.png">
  <img src="docs/images/comments-light.png" alt="A comment being written on the grid in the design, with three finished comments in the Comments panel">
</picture>
<br><sub>Comments on the design go to your agent, who makes the change and replies.</sub>
</p>

## Design guides and optional skills

Prototype uses **frontend-design** for new directions and offers **Unslop** as an explicit polish action. Choose an installed or bundled skill by name for one task, or set project preferences independently. [Configure or maintain external skills](docs/external-skills.md).

## How it works

Conversations share one git-ignored app in `<project>/.prototypes/_project/`. The server
stops after 6 hours with nothing open and restarts on the same link. The project app and
its rules stay on disk until removed.

<details>
<summary>CLI, session identity and agent recovery</summary>

`proto` in the skill means `node "<installed-skill-dir>/scripts/proto.mjs"`.
From your product folder:

```sh
node ~/.agents/skills/prototype/scripts/proto.mjs up --session checkout-demo --name "Checkout"
node ~/.agents/skills/prototype/scripts/proto.mjs inbox --session checkout-demo
```

The CLI chooses a session from `--session`, `PROTO_SESSION_ID`, `CODEX_THREAD_ID`,
`CLAUDE_CODE_SESSION_ID`, or `CLAUDE_SESSION_ID`, in that order. Without a host ID, the agent
generates a unique ID once and reuses it on every call. Separate conversations use different
IDs. Workers pass the parent's ID and `--project <root>` explicitly. `proto ls` lists sessions
to resume.

New UUID sessions keep the full ID, preventing collisions between time-based Codex IDs.
Existing shortened UUID sessions resume only when the stored full ID matches.

Replies detect Codex or Claude when their identity variables exist; other agents get a
neutral mark. Set `PROTO_AGENT` to `codex`, `claude` or `agent`, or pass `reply --as <agent>`,
to override it. The session labels also detect Codex or Claude from their session variables
and show that host (for example, **Send to Codex** and **With Codex**). `PROTO_AGENT`
overrides those labels; `reply --as` changes only that reply. Unrecognized hosts show
**Agent**, and ordinary terminal commands keep the last detected host. `PROTO_AGENT_PID`
can identify a long-lived agent process for interrupted-comment recovery; never use a short-lived command's PID.

`proto up` reports whether comments are connected. In T3 Code with T3 Connect on, the agent registers one
`schedule_task` webhook with `proto inbox --listen <private-config.json>` and keeps it across
turns and server restarts. `proto inbox --status` checks the registration without taking comments.
Codex shell sessions alone do not wake an idle conversation. Without T3 Connect, and on other
hosts with explicit background completion wakeups (Claude Code's background Bash), the agent
uses `proto inbox --wait`, rearming after each completion.
Without a wakeup mechanism, the agent reads `proto inbox` on active turns.
</details>

## Contributing

`SKILL.md` is the workflow, `references/` contains conditional guidance, `scripts/proto.mjs`
runs sessions, and `app/` is the template. Repository instructions live in `AGENTS.md`,
which `CLAUDE.md` imports.

Fast checks, also run in CI:

```sh
node --test .github/agent-checks.mjs
node scripts/proto.mjs stack --project .
```

Full browser regression suite (requires the screenshot dependencies above):

```sh
node .github/smoke.mjs
```

The suite creates temporary apps and cleans up its servers. Syntax and CLI checks alone
cannot verify browser behavior. Issues and pull requests are welcome.

## License

[MIT](LICENSE) © Tomer Danan
