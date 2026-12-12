# External skills in Prototype

Run `proto skill --list` for Prototype's bundled skills. Ask for a skill by name to use it once. For example, “Prototype this dashboard using the host's apple-design skill” selects `host:apple-design` for the new direction. “Polish prototype home #1 using host:impeccable” selects that skill for the copy. Both examples require those skills to be installed. “Run Unslop on home #1” explicitly chooses `prototype:unslop`. Generic requests such as “polish this” stay on the normal edit path.

Prototype finds named skills in local or home `.agents/skills`, `.claude/skills`, `.codex/skills`, `.gemini/skills` and `.openclaw/skills` directories. Link a named installed entry from another host catalog through the project's `skills` map. The setting can point at a Markdown entry, including a host's approved installed `SKILL.md`, through a project-relative or absolute path. Paths are read only when that skill is selected. Use trusted installed instructions. The resolver never installs skills or runs a script from one.

Set preferences independently in `<project>/.prototypes/skills.json`. For example:

```json
{
  "designSkill": "host:apple-design",
  "polishSkill": "host:impeccable",
  "skills": {
    "impeccable": "/path/to/host/skills/impeccable/SKILL.md"
  }
}
```

A bare ID resolves if unique. For the five Emil Kowalski guides, it prefers the installed copy when there is one. Use `prototype:<id>` for the bundled copy or `host:<id>` for the installed copy. Two distinct installed copies with the same ID need a `skills` path. An unresolved explicit choice stops with the reason. An invalid preference shows the reason and uses the built-in default. Remove a preference to use the default directly. The dedicated polish action names the selected skill and queues it for a copy of the original, with audit and confirmation. A different skill for one task leaves the preference in place. Current matching and edits inside the existing kit keep their existing flow.

## Register and refresh

Add an ID to [vendor/skills.json](../vendor/skills.json) with its label, source repository, full commit SHA, upstream folder (`.` if the skill is at the repository root), license path relative to that folder, effective entry path and the extra files to import. The entry source is upstream `SKILL.md`. Locally it is stored as `upstream/entry.md` to avoid duplicate discovery. Supplemental Markdown resolves alongside the effective entry. Keep upstream credits, licenses, release pin and copyright notices. Keep runnable assets only when the effective workflow needs them.

Set `preferInstalled: true` to preserve use of a single installed copy under a bare ID when bundling a new guide with that ID.

Add `edits` with the input file and exact heading ancestry. Each uses `ignore: true` or `override: "replacement.md"`, relative to `vendor/overrides/<id>/`. An override replaces the whole section, including its heading and children. Add `intro: true` to an override to replace only the heading and the text before its first subsection, such as a guide's preamble; the subsections keep their own edits. Headings inside fenced code or HTML comment blocks are not sections. Use `required` strings for mandatory effective instructions. The build rejects missing or ambiguous paths, overlapping sections and local links to removed material. A separate checklist or an inline instruction is its own section's content. Review it when ignoring instructions it repeats, and add exact strings to `forbidden` to guard against reintroducing them anywhere in the effective Markdown. Add workflow defaults only when deliberately opting a workflow into automatic selection. Every other registered skill can use the same explicit `proto skill <id>` path.

- Refreshes that write (`--build`, `--update`) take `vendor/.skills-refresh.lock` for the checkout, so overlapping runs wait for each other instead of reverting each other's pins.
- Generate from the checked-in sources with `node scripts/refresh-skills.mjs --build`. Verify locally and in CI with `--check`. Both are offline.
- Preview updates with `--upstream [id [full-sha]]`. Stage local source, pin and effective changes with `--update [id [full-sha]]`. Without a SHA the command checks the upstream default branch. It prints the upstream diff, including edits inside ignored or overridden sections, and then any effective diff. Missing or ambiguous headings keep that skill on its previous source, revision and effective instructions. Other skills can advance. Use the report to update selectors deliberately.
- For a new registration, supply its exact pin to `--update <id> <full-sha>` to obtain the inputs, then run `--build`. Commit the registry, upstream and effective files together. To roll back, revert that refresh commit and rerun `--check`.
- The Monday GitHub job runs the same update on a disposable checkout and uploads its report and binary patch. Review the artifact, then optionally dispatch the workflow from the default branch with **publish** enabled. To have the Monday run open the draft itself, set the repository variable `SKILL_UPDATE_PUBLISH` to `true`; without it the scheduled run only reports. Publication requires a repository secret named `SKILL_UPDATE_TOKEN` with contents and pull-request write access. Configure it only when authorizing the bot to own `automation/external-skill-refresh`. The job opens or updates a draft for review. A conflicting refresh reports the conflict and retains a patch for any other successful skills.

The bundled frontend-design is adapted from Anthropic's [frontend-design at 41bbe19](https://github.com/anthropics/skills/tree/41bbe19d1a1a7eaab5e7bb9050a417e5c6cffc8f/skills/frontend-design), Apache 2.0. Unslop is adapted from Damir Sokolovsky's [Unslop at 8091f22](https://github.com/heydamir/unslop/tree/8091f22aaf303843caf45528541f746b4767e3de/skills/unslop), CC BY 4.0.

Prototype reads the bundled `emil-design-eng`, `gestures`, `mobile-native`, `interrupt-ui` and `break-ui` guides when a task matches the interaction triggers in [SKILL.md](../SKILL.md#interaction-guides-read-only-when-the-task-matches). These guides are adapted from [Emil Kowalski's skills at 8191efe](https://github.com/emilkowalski/skills/tree/8191efe18fc813cc77854c0b7dc10960d18130fa/skills) under the MIT license. Each bundled guide also resolves by its `prototype:<id>` name for explicit use.
