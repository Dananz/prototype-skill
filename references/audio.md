# Comparing sound files

Use this flow when each variant is a sound. For a screen that happens to play a sound, use the ordinary UI flow. Work with the local files the user provided or authorized. Keep the order, including the current sound first when identified. Do not replace real audio with generated tones or decorative waveforms.

The command takes a slug and one or more paths. Use absolute paths or paths relative to the command's working directory. WAV, MP3, M4A, OGG, Opus, FLAC and WebM audio require a codec the browser can decode. Prefer short clips. A file with a valid container but unsupported audio shows an error in its player. Names default to the filename without its extension. Optional `--names` takes a JSON array of labels in file order.

## Live gallery

Run the usual setup and listener steps in SKILL.md. Use the normal project and session arguments on every command.

```sh
proto up --name "Notifications" --lang en &&
proto audio alerts /path/drop.wav /path/bell.mp3 --title "Notification sounds" --ask "Which is easier to hear?" --names '["Drop","Bell"]'
```

Send the direct link immediately, as for `proto add` (SKILL.md, Setup step 5: once per turn). The files are copied into the project app and the variants are already built. Skip screen planning, extra directions, `proto done` and the visual design critic. Check the gallery with `proto shoot alerts` and an actual play button with `proto shoot alerts --click '[data-sound-card="alerts/A"] [data-audio-play]'`. Check the phone layout too. A screenshot alone cannot confirm audible output.

Use `proto audio alerts /path/another.wav` to append another option. The existing choices keep their numbers. Use the usual `proto pick`, comments, recommendations and follow-ups. The gallery's play button and waveform stay on the page, the name opens the detail player, and the circle sends the pick. Use the original file for a requested implementation. Keep files local unless sharing is requested.

## Inline in chat

For an explicit inline request on a host with interactive HTML, use the same files and names. No server, package install or app session is required. Pick a fresh HTML path outside the served app.

```sh
proto audio alerts /path/drop.wav /path/bell.mp3 --names '["Drop","Bell"]' --ask "Which is easier to hear?" --lang en --inline /tmp/alerts-review.html
```

Use `--lang he` for Hebrew. If showing an existing live gallery inline, pass its unchanged direct URL including the conversation query as `--link "…"`. The optional link opens the gallery. The inline selection is local and never sends a pick or a comment. If the user confirms a choice in chat, apply it to the live prototype when appropriate.

The generated HTML contains the audio itself. Pass the returned absolute path to the host's HTML preview and render tools. Follow sections 1 and 5 of [inline.md](inline.md) for capability and visual checks. On T3 Code check light, dark and phone widths, then render the same file with the preview's content height. Playback starts on a user gesture. If the host cannot render it or the attachment is too large, explain the limit and use the live gallery with the same files.
