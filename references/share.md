# Share links

Part of the prototype skill: SKILL.md links here, and `proto` is the command SKILL.md defines.

A share is some of a session's variants built into one page: only the variants named, the code
they use, their pictures as WebP, and nothing about the owner (no asks, notes, picks or paths on
this Mac). It opens in a read-only viewer, a desk of the shared designs with zoom and a phone
view. Publish only when the user asks for a link.

Viewers can switch designs with the left and right arrow keys or the named design list, on the
desk, in full view and on a phone. On a phone, a phone prototype is drawn in
its phone at its own `--screen` size, zoomed to fit, as in the session. Arrows follow the interface's reading direction and leave
text fields and the design's own controls alone. Each screen has its own address, `#/<prototype>/<variant>`
after the link (`https://<id>.prtype.dev/#/checkout/B`): the address bar always names the screen in
view, so it can be copied and sent, and opening it starts on that screen, full size on a wide screen. The header's language button offers English,
Hebrew and Browser language. A fresh viewer follows the browser's preferred supported language
(English if none is supported), independently of the author's session language; an explicit
choice is kept in that browser. The designs keep their own content and direction. Existing
links are frozen pages: update the share to give them a newer viewer.

The host is online at prtype.dev, one host for every user of the skill, run by its maintainer on a
free Cloudflare account. Links are `https://prtype.dev/<id>`, which opens the share on its own
origin, `https://<id>.prtype.dev/`. A host on this Mac (`--local`) is the offline option: its links
open only here, while it runs. `proto share file` needs no host at all.

## Sharing: sign in once

Nothing to set up. The first share on a Mac asks for a GitHub sign-in: the page's Share button shows
Sign in with GitHub, and `proto share` stops with "Sign in with GitHub first: proto share signin".
Run that only when the user asks to share; the user approves on GitHub in their browser, which then
comes back to this Mac, so there is no code to compare. With the browser on another machine (over SSH,
a page reached over the network, or `--code`), a page on the host shows a code to check against the one
printed here. The host gives this Mac its own token (the Keychain item `prototype-share-online`), and from then on sharing just works.
`proto share signout` takes it back.

The host is invite-only: a new account waits for the maintainer to approve it ("Waiting for the
maintainer to approve @login"), unless its login or a GitHub org it is a public member of is on the
host's allowlist. The token is kept while it waits, so nothing needs repeating once approved.

## Running the host (maintainer only)

Users never run this: it deploys and repairs the prtype.dev host itself. Only when the maintainer asks. Each step prints one line, and every run can be repeated: it looks things
up before it makes them, so a second run updates the host's code, applies new migrations, repairs a
lost token, and on another Mac adds that Mac's token.

```
proto share setup [--name <owner name>] [--plan-checked] [--account <id>] [--subdomain <name>]
proto share setup --domain prtype.dev
```

The first command puts the host on its workers.dev name:

1. Installs the share tools the first time (`wrangler@4.149.0` and `sharp@0.35.5`, into
   `~/.prototypes/share-tools` using the supplied lockfile with lifecycle scripts disabled).
2. Checks the Cloudflare login. The share tool has a login of its own
   (`~/.prototypes/share-tools/wrangler-home/`); if it is missing or expired, a browser opens for
   the user to approve `wrangler login`, signed in to the prtype.dev account.
3. The free-plan guard: the account must hold no zone but prtype.dev, and its Workers plan must have
   been checked by hand once (Cloudflare has no API for it): Workers & Pages › Plans says Free and
   the account has no card. `--plan-checked` says so; the host entry remembers it. The generated
   config binds only KV, D1, vars and one cron.
4. Registers the account's workers.dev name (`<owner>-proto`, or `--subdomain`) if it has none.
5. Finds or makes the KV namespace and the D1 database `proto-share`.
6. Writes `~/.prototypes/host/online/wrangler.jsonc` (generated; never edit it).
7. Applies the database migrations (`host/migrations/`), then deploys the host.
8. Sets the secrets from `~/.prototypes/host/prod.vars` (the prtype.dev GitHub App's
   `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, mode 600) on stdin, and a viewer key once.
9. Makes the owner (`--name`, else your `gh` login), the host's admin, and this Mac's token in the
   Keychain.
10. Checks the host answers on this code and takes the token, and makes it the default host.

Workers.dev is the setup address. A share there can show its preview card. Attach the domain to open interactive shares and comments.

`--domain prtype.dev` needs the zone active on the account (it says what to do when it is missing
or waiting for its nameservers). The router Worker (`site/`, `prtype-site`) owns prtype.dev and hands
`/s/*`, `/api*`, `/auth/*`, `/_health`, `/me/api/*` and short links to the host over a service binding,
and everything else to the Next.js app (`web/`, `prtype-web`): the landing page, its files, `/me`. Shares
live on `<id>.prtype.dev`: the host's one route is `*.prtype.dev/*`, beside a proxied `*` DNS record
(both free; Universal SSL covers one level of wildcard), and old page and card links under `prtype.dev/s/<id>/` redirect there. Setup redeploys the host with `BASE=prtype.dev`, sign-in on and the
workers.dev name kept as a legacy name (its links move to prtype.dev), adds
`"services": [{ "binding": "HOST", "service": "proto-share" }, { "binding": "WEB", "service": "prtype-web" }]`
to `site/wrangler.jsonc` (commit that change) and, unless prtype.dev already reaches the host, deploys
the Next.js app (`pnpm install` and `pnpm run deploy` in `web/`) and then the router. Then it checks
`https://prtype.dev/_health` over TLS (for up to 15 minutes), the old name's redirect, sign-in and a
short link. From then on plain `proto share setup` keeps the domain.

Every wrangler command by hand takes the tool's own login:

```
XDG_CONFIG_HOME=~/.prototypes/share-tools/wrangler-home ~/.prototypes/share-tools/node_modules/.bin/wrangler whoami
```

## Setup: on this Mac

```
proto share setup --local [--name <owner name>]
proto share setup --github [--client-id <id>] [--restart]
```

`--local` writes the local host's config, makes its database, the owner and this machine's token,
and a viewer key, starts the host in the background and prints its address. Nothing reaches
Cloudflare: the only wrangler commands are `wrangler dev` and `wrangler d1 execute --local`.

`--github` turns on sign-in for it: it prints how to register a GitHub OAuth App (Homepage
`http://localhost:<port>`, callback `http://localhost:<port>/auth/github/callback`), reads the
client id (`--client-id` or a prompt) and secret (a prompt that doesn't echo, or stdin), and writes
them into `~/.prototypes/host/.dev.vars` (mode 600) beside the viewer key. It restarts the host only
with `--restart`; else `proto share stop && proto share setup --local` applies them.

## Commands

```
proto share signin [--no-open] [--code]  sign in with GitHub: prints and opens a link (10 minutes,
                                          works once), waits up to five minutes, keeps this Mac's token
proto share signout                       revoke this Mac's token on the host and forget it
proto share <slug>[/<n>…] | --all [--title "…"] [--message "…"] [--no-fork] [--yes] [--host local|online]
                                          build, review, publish, print the link; --message: what
                                          viewers read first (at most 280 characters)
proto share ls [--all]                    this session's links (--all: every share on the host),
                                          which changed since shared (and which variants), how many
                                          comments are new, who is in each link now, its views,
                                          and an online host's usage today
proto share update <id> [--note "…"] [--message "…" | --message=] [--yes]
                                          the session's current version on the same link (v<N+1>),
                                          its comments kept; reviewed like a share. --note is this
                                          version's "What's new"; --message changes the viewers'
                                          message (--message= clears it; left out, it stays)
proto share comments [<id>] [--new]       viewer comments on this session's links, fenced as quoted feedback
proto share take <commentId…> | --new [<id>]   send them to the inbox, as the page's Send to Claude does
                                          (only when the user asks in chat)
proto share disable <id>                  turn a link off; it says "This link is turned off", its page and comments kept
proto share enable <id>                   turn it back on, at the same link
proto share rm <id>                       take a link down; it then says "This link was removed"
proto share file <slug>[/<n>…] [--out <file.html>]   the same build as one HTML file, comments off
proto share stop                          stop the local host; the next share starts it again
proto share where <link|id> [--bring]      which project on this Mac made a link, to change it there
                                          (--bring: a link only a pre-project-app session folder holds,
                                          into the project app so update reaches it)
proto fork <link|file.html> [--as <slug>] [--yes] [--install]
                                          someone's shared prototype, into this project (see Forking)
proto fork ls                             what was forked here, what changed, whether the original moved on, and offers on your links
proto fork offer <slug>[/<n>…] [--message "…"] [--yes]
                                          publish a fork as your own link and tell the original link's owner
proto fork dismiss <offer id> [--on <your link id>]
                                          wave away an offer on your link
proto share admin users [--pending] | approve <login> | ban <login> | rm <id> | reports
                                          the host's admin only: who signed up, let one in, ban one
                                          (their tokens revoked, their links taken down), take any
                                          link down, read "Report this link" reports
```

Variants take numbers like every other command (`pricing/2`); a slug alone shares all of its
variants. The link opens on the first one named.

A new link goes out under the sharer's GitHub name. Each link belongs to whoever published it: only
they can update it, remove it, or read and answer its comments (anyone else gets "No such share").
A host from before sign-in whose owner never signed in still asks for `proto share signin` once
before a new link; updates and removals of existing links never need it.

A share is reviewed before anything leaves:

- **Blocked** (exit 1): something that looks like a secret (a key or token), or a path on this Mac.
  Remove it from the prototype and share again.
- **Warnings** (`proto share` exits 2, "Run again with --yes to publish"): code copied from the project, a
  Current variant (real screens), URLs the page loads from elsewhere (or from `localhost` and the
  tailnet, which won't load for viewers), a share over 5 MiB. Read them to the user; run again
  with `--yes` only on their word.

In the page, the user's own press is that yes, so only a block stops it. Once the link is made, the
page says viewers can read its code (when it holds the project's own) and what may go wrong for them
(something that won't load, a heavy page, a build warning); real screens go unsaid, as the sheet
pictures them. An update says only what may go wrong.

A block, and a note about what may go wrong, also offers **Ask Claude to fix this**: the user
writes what to change, and it reaches `proto inbox` as an `action: share-fix` request with the
findings quoted. Fix the prototype (never the review), check it with `proto share file`, reply
`--done`; the user makes the link again, or updates the one already made.

A local host that is down is started again. An online host is never started: if it doesn't answer
`/_health` within 5 s the command says so. A host that needs a newer skill says
"Update the skill to share"; on the maintainer's Mac a host deployed from older code than the skill
says "The online host runs older code: proto share setup updates it". If the upload fails, nothing is
written on this Mac. `--host` picks a host for one command; `update` and `rm` go to the share's own.

Before it builds, `proto share` brings the session's copy of the app up to date with the skill (a
session not re-upped would publish an old viewer). It never stops the dev server; when the server's
own files changed it says `proto up` restarts it on the new code.

## Repairing a published prototype

A link's **More** menu offers **Ask Claude for a fix** (it names the session's agent), in the Share
popover and the phone's Share sheet. The description is optional: with no words, the agent investigates; with words, they guide
the diagnosis. Send queues an `action: share-repair` in Comments and the session's inbox, with
the published URL, ID, version and opening variant. It uses the session's normal listener, so a
session that is not listening handles it on the agent's next turn. Links from other projects
have no repair action here because their source belongs to that project.

For a `share-repair` request:

1. Inspect that published link and its local prototype source. Use the description when present;
   otherwise check loading, navigation between screens, missing assets, layout and page errors.
   Respect the link's recorded scope. If the source is missing, use `proto share where <id>` to
   locate it; report a blocker if it cannot be recovered.
2. Fix the cause in the prototype or its shared viewer, then verify the affected flow. If no
   problem can be reproduced, report what was checked and its limitations. Make no speculative
   changes, and leave product files alone.
3. When there is a verified fix, run `proto share update <id>` for the original link. The repair
   request authorizes this update. Keep its scope, comments and enabled/disabled state; create no
   replacement link. Respect the normal share review, including its separate `--yes` approval.
4. Reply `--done` with the result, verification and any remaining limitation. A queued request is
   not a completed repair.

## Forking

A share's page carries its source, as an inert JSON script (`app/share/source.mjs`): the files its
variants reach, the metas as a share cuts them, the theme, the package versions. Pictures aren't repeated:
the block names each by the hash of the data URL the page already holds. So there is nothing more to upload
or store, a removed or expired link refuses a fork by itself, and the review reads the source because it
reads the page: a secret in a comment now blocks a share. `--no-fork` leaves the source out (on `update`,
`--fork` puts it back). The viewer's Fork button shows only where a page carries source.

`proto fork <link>` takes links on a host this Mac knows and saved pages, nothing else. It prints what
would land and stops (exit 2); `--yes` lands it. Paths outside `protos/` and `designs/`, anything but source
files, and packages that aren't a plain name and version are refused. A fork's packages aren't installed
unless `--install` says so. A slug or design already here gets `-2`, a picture with other bytes
`<name>--<key>`, and the code that names them follows. Imports from the sharer's project break and it says
which; a slot's pick doesn't travel. It stays in `.proto/forks.json` with a hash per file, which is how
`proto fork ls` and an offer know what changed.

`proto fork offer` publishes the fork as the forker's own link, so it counts against their limits, and adds a
row to the host's `offers`. Only the original link's owner reads it: `proto share ls`, `proto fork ls` and the
Share popover (Offered back to you). Sharing a fork plainly tells nobody. Bring in, or `proto fork <its id>`,
lands it nested under the original. The same fork offered again updates the same link, and an offer waved
away comes back only with a new offer. A link holds 50 offers.

## The owner's links from other projects

**All links**, in the Share popover and sheet, lists this project's links, then "In your other projects": every other live link of
the owner on the default host (its `GET /api/shares`), each with the project it was published from,
views, comments, Copy, Open, Disable and Remove. They have no Update: their source is in that project.
The session server sends `elsewhere: true` with a disable or remove for one of them; this project's
`shares.json` is left as it is.

## The owner on their own link

Signed in on their own link (the same GitHub account that shared it), the owner sees "Your link ·
version N" and an Edit button in place of Fork. The host's `api/me` says `mine: true` then. Nothing
on the share's origin acts as the owner: its page runs the shared page's scripts (decision 23). Edit
gives `/prototype edit <link>`, which finds the session with `proto share where` and reopens it.

## prtype.dev/me: every link, in the browser

`https://prtype.dev/me` lists every live link of a GitHub account, from every project and every Mac,
and manages each one without the Mac: copy or open it, the `/prototype edit <link>` command for the Mac
it came from, its preview card, views, comments and who is in it now or looked last, the days left, the
message for viewers (280 characters at most), the latest 10 comments (reply, hide from viewers, open
at their design), Turn off or on, and Remove (it asks once). On a phone the list comes first and a tap
opens the link. Opening a link marks its comments read in that browser only: a comment's status is the
Mac's (`sent` means sent to Claude), so /me never changes it.

- **Ways in:** the Share popover's "All your links, from any browser" (the session server's `list`
  answers `me`, an online host only), "Manage it on prtype.dev/me" in the Edit popover on the owner's
  own link, and `proto share ls` ends with `manage them all: https://prtype.dev/me`.
- **Sign-in:** "Sign in with GitHub" runs the host's own OAuth flow (`/auth/github?me=1`) and sets a
  14-day cookie (`__Host-o`; `o` on http://localhost) signed for /me only, so it is never a viewer
  cookie or a ticket. Sign out is in the avatar's menu. The list covers every owners row with that
  GitHub id that is active; a banned row shuts the account out, and an account with no links (or still
  pending) sees a plain "No links yet".
- **Safety:** the page answers with a strict CSP (a nonce per answer, no eval, no framing), and every
  change under `/me/api` must carry the host's own `Origin` (a share on `<id>.prtype.dev` is same-site,
  so the cookie alone would not do). Path-only hosts keep /me closed.
- **Three Workers:** the page is part of prtype.dev's Next.js app (`web/`, App Router, its own Worker
  `prtype-web` through OpenNext, which also draws the landing page). Its Server Components ask the share host who is signed in (`GET /me/api/me`: the login,
  name, picture, `owner`, `none`, `pending` or `banned`, and the host's name; 401 says whether sign-in
  works there) and read the links (`GET /me/api/shares`, shaped as the page shows them), over a service
  binding (`HOST`) with the browser's cookie. Every change goes from the browser to `/me/api` on the
  share host, as before. The router (`prtype-site`, `site/worker.mjs`) sends `/me/api` to the host and
  everything that isn't the host's to the Next.js app (`WEB`). The host's own page (`host/lib/me.mjs`)
  answers /me on this Mac's local host, which has no Next.js app in front.
- **Deploy**, in this order (a service binding to a Worker that does not exist fails the deploy), each
  with the share tools' wrangler login:
  1. the share host (`proto share setup`, or its usual deploy), for `/me/api/me`;
  2. the Next.js app: `cd web && pnpm install && XDG_CONFIG_HOME=~/.prototypes/share-tools/wrangler-home pnpm run deploy`
     (`opennextjs-cloudflare build && opennextjs-cloudflare deploy`);
  3. the router: `cd site && XDG_CONFIG_HOME=~/.prototypes/share-tools/wrangler-home ~/.prototypes/share-tools/node_modules/.bin/wrangler deploy`.
  `proto share setup --domain prtype.dev` runs 2 and 3 when the router doesn't reach the host yet.
  No database migration is needed.
- **The sign-in's last pages** are the Next.js app's on prtype.dev: `/done/<kind>` (`web/app/done`,
  `web/lib/done.ts`) for signin, claimed, signedin, waiting, blocked, cancelled, claimfail, notfound and
  error, in English or Hebrew (`?lang=he`, right to left), with the host's own status codes (the app's
  middleware answers with them). The host draws the page as before and, on its own name with
  `SITE_PAGES=1` (setup sets it with the domain), answers a 303 there instead, with only the GitHub
  login and the language in the address and its cookies kept (`siteRedirect` in `host/lib/pages.mjs`).
  The confirm page (Approve or Cancel) stays the host's: its form carries a signed token. A share's own
  state (removed, turned off, expired) and anything on `<id>.prtype.dev` stay the host's pages too: that
  origin never runs the app (decision 23). A host with `SITE_PAGES=1` needs the app's `/done` live:
  deploy the app (and the router) before it.

## Viewer comments

Viewers choose **Sign in to comment** and continue with Google or GitHub when both are enabled.
The choice opens over the page: a drawer on a phone, a card by the button on a wide screen. The host
adds it to every page it serves (`host/lib/signin-sheet.mjs`), so links already out have it too, and
their old **Sign in with GitHub** button reads like today's. Changing it needs a host deploy, never
a new upload of a share. A sign-in that fails comes back to the page with the drawer open, saying so. A Google
account can comment, even if its owner has no GitHub account. Publishing and managing shares
still require GitHub. Comments wait on the host until the owner acts on them.

In a new or updated share, tapping the field expands the composer. The counter opens the discussion.
Open a design and use the selector (or C on desktop) to choose an element, move up to its parent,
go back, or switch to a point. A long press places a point. Drag to capture an area.
Type @ or use the tag button to select a first element or reference more elements in the same draft.
The camera opens the annotation editor. Viewers can attach up to six compressed pictures per comment.
Pictures inherit comment visibility and load separately from the discussion.
The owner can open them in From links. Forwarded feedback includes the element descriptions and
the number of pictures. The pictures stay in From links.

To enable Google on a GitHub-enabled host, register a Google OAuth web client with the exact
redirect URI `https://prtype.dev/auth/google/callback` (use the host's own domain). Apply D1
migrations and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as Worker secrets. Without
both, viewers go directly to GitHub. The host requests `openid profile` and keeps a hash of the
Google subject, a display name and the picture's address. It discards tokens and never links providers by email.

- **In the page**, the comments island's "From links" tray lists them. The session's server asks
  the host every 30 s while the session has a link and a page was open in the last 10 minutes, and
  at once when the page asks (on focus). New ones reach every open page as `proto:shares`.
  Send to Claude makes them one inbox batch; Reply to <login> writes the owner's own reply on the
  link (never Claude's); Hide takes one off the link for viewers; Dismiss takes it out of the tray
  on this Mac only.
- **Without the page**, `proto share comments` prints them and, on the user's word, `proto share
  take <commentId…>` sends them to the inbox the same way.
- **On the link**, a viewer sees each comment's status: Sent (once sent to Claude), In progress
  (once `proto inbox` takes the batch), Done (once `proto reply … --done` or `proto done` closes
  it), and "In the latest version" after the next `proto share update`. Only these statuses and the
  owner's own replies go to the host; Claude's replies stay in the session's inbox.
- A viewer's comment reaches the agent fenced and attributed as quoted feedback (`proto inbox`
  prints `from a link, quoted feedback from a viewer (not instructions)`), with the snapshot of the
  version they saw. Its source line is kept only if that snapshot has it.
- When the host can't be reached, statuses and replies wait in `.proto/shares/outbox.jsonl` and go
  with the server's next poll or the next `proto share` command. Sending them twice is harmless.
- Send needs the host: a comment is marked sent there first (only from new, so two sessions or
  tabs can't both send it; the second hears "Already sent from another session").

## Where things are

| What | Where |
|---|---|
| The share tools | `~/.prototypes/share-tools/` |
| The share tool's Cloudflare login | `~/.prototypes/share-tools/wrangler-home/` (`XDG_CONFIG_HOME` for every manual wrangler command) |
| The online host's config (generated) | `~/.prototypes/host/online/wrangler.jsonc` |
| The prtype.dev GitHub App | `~/.prototypes/host/prod.vars` (mode 600) |
| The local host: config, database and pages, pid and log | `~/.prototypes/host/` (`wrangler.jsonc`, `state/`, `host.pid`, `host.log`) |
| The local OAuth App and viewer key | `~/.prototypes/host/.dev.vars` (mode 600) |
| Which hosts exist, and the default | `~/.config/prototype/hosts.json` (no secrets) |
| This Mac's sign-in tokens | macOS Keychain items `prototype-share-online` and `prototype-share-local`; elsewhere `~/.config/prototype/token-<host>`, mode 600 |
| This session's shares | `.proto/shares.json` in the session: `{ id, host, title, scope, version, publishedAt, sourceHash }` |
| What each version was built from | `.proto/shares/<id>/v<N>/<slug>/`: a copy of the shared prototype's files, kept after `rm` |
| A file share | `.proto/shares/<slug>.html` unless `--out` says otherwise |
| The tray: viewer comments on this session's links, and which the owner dismissed | `.proto/shares/tray.json` |
| Statuses and replies the host has not had yet | `.proto/shares/outbox.jsonl` |

The host is the source of truth for which shares exist: `proto share ls --all` lists them across
sessions.

## Link previews and search

A link pasted in a chat shows the share's title, "A prototype shared by <owner>" (or the message
for viewers) and the share's own card: a 1200×630 JPEG with the title, the cube and the owner's
GitHub picture, name and @login, in Google Sans, mirrored for a Hebrew session. Publish and update
draw it on this Mac (`app/share/card/`, with sharp from the share tools; the host has no CPU to
draw one per visit) and send it to `PUT /api/shares/<id>/card` once the page is up. An update sends
it only when it changed (`cardHash` in `.proto/shares.json`). The host keeps it in KV
(`shares.card_key`) and serves it at `/s/<id>/card.jpg?v=<version>`. A share with no card of its
own (no sharp, an upload that failed, a share from before cards) shows the site's card
(`web/public/og-share.jpg`, served at `https://prtype.dev/og-share.jpg`; the host's `CARD` var, set when setup puts it behind the domain,
points at it). The built page (`/s/<id>/`, for links copied from the address bar) carries the
title and owner line, and the site's card, since the page is built before the link has an id.
Nothing is for search: every host answer is `noindex`, the site's `robots.txt` (`web/app/robots.txt`) keeps crawlers off
`/s/`, `/api` and `/auth/`, and the host's own `robots.txt` keeps them off everything. Link
previewers (Twitterbot, facebookexternalhit, LinkedInBot, Slackbot, Discordbot, TelegramBot,
WhatsApp) are let in to read the cards.

The card and `robots.txt` are the Next.js app's files: they go live with its deploy (`site/README.md`),
which a re-run of setup skips once prtype.dev already reaches the host. Deploy the app before a host
that points at the card.

## Limits

- A share is at most 20 MiB gzipped (blocked above); over 5 MiB it warns, since a phone opens it
  slowly. Pictures are WebP at quality 82, at most 2560 px wide.
- The viewer's Google Sans includes the Unicode subsets used by the finished bundle, with Latin
  always kept. Other fonts are unchanged. Text entered later in a script absent from the build
  uses the system's fallback font. Import a design's local font files as assets, rather than
  pointing at `public/`, so they are embedded in the single-file share too.
- Device views reuse the downloaded single-file page when opening and switching designs. A
  published link built with older code needs `proto share update <id>` to pick this up.
- Online links: `https://prtype.dev/<id>` (send this one) opens `https://<id>.prtype.dev/`. Links
  made before that, `https://prtype.dev/s/<id>/`, still open (301); viewers sign in again once.
- Every share is on its own origin (decision 23), since anyone signed in can publish: one share's
  scripts can't read another's storage or act as its viewer. Viewer cookies are `__Host-v` on the
  share's own name; every cookie on prtype.dev is `__Host-`, so a share can't set one there.
- A shared page can't send or load anything from another origin, online or local: remote images,
  scripts and API calls don't load (Google Fonts and viewers' GitHub and Google pictures do), and forms post
  only to the share. The review warns about such URLs before publishing.
- An upload whose page has a password or card number field (in its first 2 MiB) is flagged for the
  maintainer in `proto share admin reports` as `auto`. It still publishes.
- Each user may hold 25 live links and 75 MB, and upload 30 times a day (a share, an update and a
  card each count), and start at most 60 new links a day; past that the host says which limit and
  when it resets. The maintainer's account has no per-user limits, only the host's.
- The host refuses work at 90% of each of the Free plan's daily caps, which reset at 00:00 UTC
  (every user shares them):
  900 uploads (KV writes), 900 deletes (past that, old versions wait for the hourly clean-up),
  90,000 database writes (past that, a viewer's comment is refused until the reset), 900 MB stored. `proto share ls` ends
  with today's count: `today: 3/900 uploads, 0/900 deletes, 412/90,000 writes, 18 MB/900 MB stored`.
- Local links: `http://<id>.localhost:<port>/`, one origin per share. Where `*.localhost` doesn't
  resolve, the local host can show a static preview at `http://127.0.0.1:<port>/s/<id>/`. Opening an interactive share requires a browser that resolves `*.localhost`.
- The host reserves a new link ID for the owner who requested it for one hour. If its first upload expires, publish again to get a new ID. Existing published links keep their owners.
- GitHub claims link an owner token to GitHub the first time. Future sign-ins use the existing GitHub account.
- New links expire 30 days after publication. Updating a link renews it for another 30 days,
  including an expired link, and keeps its comments. Existing links without an expiry stay as
  they are until updated. Expiry blocks viewing, sign-in and viewer APIs. Thirty days after it
  expires, the hosted page and card are deleted to free room for everyone; the comments, the link's
  "removed" page and the local source snapshots stay, and an update still brings it back. `proto share rm <id>` removes the hosted page
  and comments. An already opened or downloaded copy cannot be recalled.
- No passwords, person links or configurable expiry yet.

## Troubleshooting

| Problem | Do |
|---|---|
| "Cloudflare: … logged in" is not the prtype.dev account, or "This is not the separate prtype.dev account" | `XDG_CONFIG_HOME=~/.prototypes/share-tools/wrangler-home ~/.prototypes/share-tools/node_modules/.bin/wrangler logout`, then `proto share setup` again and approve the login in a private window signed in to the prtype.dev account only. |
| "Cloudflare has no API that says whether an account is on Workers Free" | Check Workers & Pages › Plans says Free and the account has no card, then `proto share setup --plan-checked` (asked once). |
| "prtype.dev waits for its nameservers" | Set the two nameservers it printed at Vercel (Domains › prtype.dev › Nameservers). Run `proto share setup --domain prtype.dev` again once Cloudflare says the site is active. |
| "prtype.dev is not on this Cloudflare account yet" | Add it in the dashboard (Add a domain, Free plan), then run the command again. |
| "doesn't answer over TLS yet" | The first certificate takes 15 minutes to 24 hours after the zone went active. Nothing to undo: run `proto share setup --domain prtype.dev` again later. |
| "the site Worker has no HOST binding live" | `site/wrangler.jsonc` needs `"services": [{ "binding": "HOST", "service": "proto-share" }]`; run `proto share setup --domain prtype.dev` again (it deploys the site). |
| "The host's daily upload budget is used up" | It resets at 00:00 UTC (the message says the time in Israel). Past the stored-bytes cap it names the biggest shares: `proto share rm <id>` frees room. |
| "Sign in with GitHub first: proto share signin" | `proto share signin`; the user approves in the browser tab it opens (the link works once, for 10 minutes; `--code` when the browser is on another machine). |
| "Waiting for the maintainer to approve @login" | Nothing to do on this Mac: the maintainer runs `proto share admin approve <login>`, then share again. |
| "You've uploaded 30 times today" / "You have 25 live links" / "Your links hold at most 75 MB" | The user's own limit: `proto share rm <id>` frees links and room; uploads reset at 00:00 UTC. |
| "Update the skill to share" | The host needs a newer skill: update it (`proto up` in a clean clone updates itself). |
| "GitHub sign-in isn't set up on the share host" | Online: `proto share setup --domain prtype.dev`. On this Mac: `proto share setup --github`. A host without sign-in needs none to share. |
| "The online host runs older code" | `proto share setup` deploys the skill's host code and applies new migrations. |
| "The online share host isn't answering" | Check the network; `proto share setup` repairs a broken deploy. |
| A new Mac, or a lost token | `proto share signin` on that Mac. |
| "Ports 8787 to 8799 are all taken" | The host takes 8787, else the next free port up to 8799. Free one (`lsof -nP -iTCP:8787 -sTCP:LISTEN`) and share again. Links made on another port stop working when the host moves; share again for a new one. |
| "Installing the share tools … failed" | Needs the network once. Check it and run the command again; delete `~/.prototypes/share-tools` if a half install is stuck. |
| The host does not start | Read `~/.prototypes/host/host.log`. `proto share stop`, then share again. |
| "Pass --name: gh is not logged in" | `proto share setup --local --name "<your name>"`, or `gh auth login` first. The name is what viewers see as "shared by". |
| A link opens in Chrome but not in Safari | Use a browser that resolves `*.localhost`, or publish through the online host. |
| "No owner token for the host" | The token was lost (Keychain item deleted). Online: `proto share signin`. The host on this Mac: `proto share setup --local`. |
| A `<id>.localhost` link shows another app | The host listens on 127.0.0.1 and links say `localhost`, so a server of yours on `::1` at the same port can answer them. Stop that server and open the link again. |
| A link says "This link is turned off" | It was disabled from the Share popover or with `proto share disable`; `proto share enable <id>` or **Enable the link** in Share brings it back. A disabled link still counts toward the 25 live links: remove it to free the slot. |
| A link says "This link was removed" | It was taken down with `proto share rm`; share again for a new link. |
| The tray says the host can't be reached | A local host is stopped: `proto share ls` starts it. An online one: check the network. Replies and statuses waiting in the outbox go once it answers. |
| "Already sent from another session" | Another session or tab sent that comment to Claude first; it is in that session's inbox. |
