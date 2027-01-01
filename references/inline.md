# Inline Prototypes (Quick Sketches)

Part of the prototype skill: `SKILL.md` links here. Use section 3 for clarifications. Use this fast path for explicitly requested low-to-mid-fidelity interactive sketches rendered directly in chat as numbered options (`#1`, `#2`, `#3`) when spinning up the full localhost Vite app would be overkill.

The localhost app remains the default. Inline mode is an explicit fast-path exception for small sketches and isolated micro-components.

## 1. Host capability gate (check first)

Only enter inline mode when the current host exposes an inline HTML rendering tool (for example `html_preview` and `html_render` in T3 Code, or an interactive HTML widget/artifact renderer).

If the host has no inline HTML renderer (plain terminal CLI, Codex CLI, or text-only chat), ask clarifications normally and use the normal localhost flow for prototypes (`proto up`). Never dump raw HTML into chat as a code block.

## Sound files

For an inline sound comparison, follow [audio.md](audio.md) and use the generated HTML directly. Keep one option per supplied file in the same order, even for more than four files. An explicit request for inline alongside a live gallery uses that gallery's link. Skip the sketch count, card copy and promotion footer below.

## 2. When to use inline vs. localhost

For sketches, require an explicit request to see the sketch in chat. Use this fast path when all of these hold:

- **Small, isolated scope:** Quick layout/wireframe sketches, interaction-pattern comparisons, or a single compact UI element (confirmation control, badge, toast, filter bar, empty state, toggle, popover, mini card).
- **2 to 4 numbered options** (`#1`..`#4`) with lightweight HTML, CSS, and vanilla JS interactivity.
- **No localhost-only needs:** Does not require `proto kit`, `A:Current` matching (`proto compare`), project Tailwind/Base UI/Phosphor packages, multi-screen navigation, device frames, `useTweaks`, pinned comments, multi-round visual Critic passes, or share links.
- **No active `proto up` session for this topic:** If related variants are already live in the localhost app in this conversation, stay in the localhost app instead of splitting review across two places.

**Default to the localhost app** for full screens, multi-step flows, redesigns of an existing screen (`Current`), high-craft branded visual design, or whenever the scope is ambiguous. If the user explicitly asks for an inline sketch ("inline", "quick sketch in chat"), honor it when the host supports it. If they explicitly ask for the localhost app, always use the localhost app.

## 3. Clarify with the smallest useful example

Ask normally if a short question explains the difference. For example, “Does the team choose the dashboard or does each member arrange their own?” is clear as written. A different screen for each answer is insufficient reason to render.

If words leave the outcome unclear, show it without waiting for a request. For example, let the user switch between nested folders and overlapping tags on the same three files. For access rules, switch roles to show who can edit which items. Check the implementation before illustrating existing behavior. Label proposals clearly.

- Keep the example focused on the consequence. Use familiar terms and representative data. Skip the sketch footer and promotion flow.
- For a decision, put the alternatives in one interactive example with numbered options. End with a recommendation and invite a number. For a factual explanation, omit the vote.
- To compare layouts, placement or interaction designs, use the localhost gallery. Keep an existing review there. Apply straightforward edits directly.

## 4. Sketch craft and host-safe theme rules

Keep inline sketches clean, neutral, wireframe-first, and self-contained (one HTML document, inline `<style>` and `<script>`, inline SVG icons, sans-serif fonts only, no external scripts/CDNs, no emoji or dingbats):

- **Frame contract:** Leave `html`, `body`, and the outer wrapper with no background color, outer card, border, banner title, or side padding. Never set `vh` or `height: 100%` on `html` or `body`; let content set height cleanly.
- **Responsive grid:** Place options in a fluid grid (`repeat(N, minmax(0, 1fr))` on desktop, single column below `640px`) so it reads cleanly on both desktop (~728px) and phone (~360px).
- **Numbered cards:** Label options `#1`, `#2`, `#3` (matching `SKILL.md`'s `#numbers` convention). Each card gets a short direction title, an interactive stage with a clean reset control when stateful, a clickable selection state, and one concise trade-off line (under 12 words).
- **RTL:** For Hebrew, Arabic, Persian, or Urdu, set `dir="rtl"` and `lang` on `<html>`, use logical layout flow, and wrap LTR islands (`#1`, code, IDs) in `dir="ltr"`.
- **Host-safe color tokens (avoid broken contrast):**
  - Use neutral host CSS variables for outer chrome when available: `--card` (card surface), `--accent-surface` or `--secondary` (inner stage, because `--card`, `--background`, and `--secondary` are nearly identical in light themes), `--border`, `--foreground`, `--muted-foreground`, `--radius`, `--font-sans`, `--font-mono`.
  - **Never pair a host `*-foreground` token with a solid colored fill.** On hosts such as T3 Code, `--destructive-foreground` is tinted-surface ink (`#c10007` light, `#ff6467` dark) paired with `--destructive-surface`, not white text on solid `--destructive`.
  - Solid colored buttons (primary, destructive, success) must always pair their background with explicit white ink (`var(--primary-foreground, #ffffff)` or `#ffffff`) or a self-contained high-contrast color pair (>= 4.5:1 WCAG AA).
  - Tinted surfaces (ghost danger buttons, status pills) pair `--destructive-surface` with `--destructive-foreground` (or explicit high-contrast tints).
- **Localhost handoff footer:** Include a compact footer bar below the cards showing the selected option (`#2 ...`) and an "Open in localhost" button (localized to the user's language). On click, call `window.sendPrompt(text)` if the host exposes it; otherwise copy the short promotion prompt (for example `Move #2 to localhost`) to the clipboard and reveal it inline so the user can paste and send in one tap.

## 5. Fast verification (one pass)

Skip `proto up`, `proto shoot`, subagents, and multi-round Critic loops.

When the host provides a preview tool (such as `html_preview`), inspect the rendered sketch in **both `light` and `dark`** (and ~390px phone width when layout is tight) before calling `html_render`:

- Confirm contrast on both initial idle states and interactive/confirmed states (solid buttons, active pills, badges, disabled states).
- Confirm zero horizontal overflow, clipped text, awkward truncation, or reversed RTL punctuation.

After rendering, keep the chat reply brief: recommend one `#number` in plain language with a short reason, without restating every card already visible above.

## 6. Escalation (promote to localhost)

- **Offer proactively** when inline feedback reaches 2 or more rounds or starts growing past a quick sketch ("This is getting richer than a quick sketch; want me to move `#2` into the localhost app for full craft, Tweaks, mobile views, and comments?").
- **Auto-promote immediately** (start `proto up` and `proto add`) when the user asks to place a chosen sketch into a full screen, match `Current` or the project's design kit, test on mobile/Tailscale, add `useTweaks` or pinned comments, or share a link. Port the chosen inline option cleanly into `A.tsx` (or `.vue`) with the project's stack, Tailwind, and Phosphor icons, then build follow-up directions as `B`, `C`, and so on.
