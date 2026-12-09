// Parses Claude Code `--output-format stream-json --verbose` traces into structured latency,
// token, tool-call, file-rewrite, skill/reference-load, and Phase 1 profiling metrics.
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const tsOf = obj => {
  const s = obj?.timestamp || obj?.written_at
  return s ? Date.parse(s) : null
}

// Classify a Bash command string into a profiling bucket.
function classifyBash(cmd = '') {
  const s = String(cmd)
  const m = s.match(/proto\.mjs["']?\s+([a-z-]+)(?:\s+(.*))?/)
  if (!m) return 'bash:other'
  const sub = m[1]
  const rest = m[2] || ''
  if (sub === 'shoot') {
    if (rest.includes('--sheet')) return 'proto:shoot-sheet'
    if (rest.includes('--ref')) return 'proto:shoot-ref'
    if (rest.includes('--pin')) return 'proto:shoot-pin'
    return 'proto:shoot-single'
  }
  return `proto:${sub}`
}

// Record selected guides printed by the CLI and Markdown files a tool reads. Exclude source
// metadata and guides that are only mentioned in CLI instructions or shown as resolved paths.
function referenceReads(files, skillDir, command, output = '') {
  const expanded = String(command).replace(/((?:vendor|references)\/[\w./-]*)\{([\w.,/-]+)\}(\.md)/g,
    (_all, dir, alternatives, extension) => alternatives.split(',').map(name => dir + name + extension).join(' '))
  const paths = [...expanded.matchAll(/(?:vendor|references)\/[\w./-]+\.md/g)].map(match => match[0])
  if (/\bskill\b.*--print\b/.test(command)) {
    for (const match of String(output).matchAll(/^skill [^:]+:[^:]+: (.+\.md)$/gm)) {
      if (match[1].startsWith(skillDir + '/')) paths.push(match[1].slice(skillDir.length + 1))
    }
  }
  for (const path of paths) {
    const full = join(skillDir, path)
    if (existsSync(full)) files.set(path, statSync(full).size)
  }
}

export function parseTrace(ndjson, { skillDir, projectDir, startMs, fsEvents = [], initialFiles = new Set() }) {
  const lines = String(ndjson || '').split('\n').filter(Boolean)
  const events = []
  for (const l of lines) {
    try { events.push(JSON.parse(l)) } catch { /* ignore non-JSON stderr noise */ }
  }

  let resultEvt = null
  let cumulativeResultWallMs = 0
  let cumulativeResultTurns = 0
  let firstTs = startMs
  let lastTs = startMs
  const toolStarts = new Map() // tool_use_id -> { name, input, ts, parent }
  const toolCounts = {}
  const toolDurations = {}
  const bashByCmd = {}

  let totalToolCalls = 0
  let filesCreated = 0
  let filesRewritten = 0
  let filesEdited = 0
  const seenWrittenFiles = new Set()

  // Skill & references loading
  const skillFile = join(skillDir, 'SKILL.md')
  const skillSize = existsSync(skillFile) ? statSync(skillFile).size : 0
  let skillBytesLoaded = 0
  const refFilesLoaded = new Map() // filename -> bytes

  // First visible / usable milestones
  let timeToLinkMs = null
  let timeToFirstVisibleMs = null
  let timeToUsablePreviewMs = null

  // API thinking vs tool execution
  let lastEndOfUserTurnTs = null
  let apiThinkingMs = 0

  for (const ev of events) {
    const t = tsOf(ev)
    if (t && (!firstTs || t < firstTs)) firstTs = t
    if (t && t > lastTs) lastTs = t

    if (ev.type === 'system' && ev.subtype === 'init') {
      if (t) {
        firstTs = startMs || t
        lastEndOfUserTurnTs = t
      }
      // Invoking /prototype:prototype expands SKILL.md directly into the initial prompt!
      if (skillBytesLoaded === 0) skillBytesLoaded = skillSize
    }

    if (ev.type === 'assistant' && ev.message?.content) {
      if (t && lastEndOfUserTurnTs && !ev.parent_tool_use_id) {
        const dt = t - lastEndOfUserTurnTs
        if (dt > 0 && dt < 600_000) apiThinkingMs += dt
        lastEndOfUserTurnTs = null
      }
      for (const blk of ev.message.content) {
        if (blk.type !== 'tool_use') continue
        totalToolCalls++
        const name = blk.name
        toolCounts[name] = (toolCounts[name] || 0) + 1
        toolStarts.set(blk.id, { name, input: blk.input || {}, ts: t, parent: ev.parent_tool_use_id || null })

        // Track file edits vs full rewrites
        if (name === 'Edit') {
          filesEdited++
          const fp = String(blk.input?.file_path || '')
          if (fp.includes('/src/protos/') && !fp.endsWith('meta.ts') && t && timeToFirstVisibleMs === null) {
            timeToFirstVisibleMs = Math.max(0, t - startMs)
          }
        } else if (name === 'Write') {
          const fp = String(blk.input?.file_path || '')
          const content = String(blk.input?.content || '')
          if (seenWrittenFiles.has(fp) || initialFiles.has(fp)) {
            filesRewritten++
          } else {
            filesCreated++
          }
          seenWrittenFiles.add(fp)
          if (/\/src\/protos\/[^/]+\/[A-Z]+\.(tsx|vue)$/.test(fp) && !content.includes('Building…') && t) {
            if (timeToFirstVisibleMs === null) timeToFirstVisibleMs = Math.max(0, t - startMs)
            if (timeToUsablePreviewMs === null) timeToUsablePreviewMs = Math.max(0, t - startMs)
          }
        } else if (name === 'Read') {
          const fp = String(blk.input?.file_path || '')
          if (fp.endsWith('/SKILL.md') || fp === 'SKILL.md') {
            skillBytesLoaded = Math.max(skillBytesLoaded, skillSize)
          } else {
            referenceReads(refFilesLoaded, skillDir, fp)
          }
        } else if (name === 'Skill') {
          if (String(blk.input?.skill || '').includes('prototype')) {
            skillBytesLoaded = Math.max(skillBytesLoaded, skillSize)
          }
        }
      }
    }

    if (ev.type === 'user' && ev.message?.content) {
      const blocks = Array.isArray(ev.message.content) ? ev.message.content : []
      for (const blk of blocks) {
        if (blk.type !== 'tool_result') continue
        const started = toolStarts.get(blk.tool_use_id)
        if (!started) continue
        const dt = t && started.ts ? Math.max(0, t - started.ts) : 0
        if (!started.parent) {
          toolDurations[started.name] = (toolDurations[started.name] || 0) + dt
          if (started.name === 'Bash') {
            const bucket = classifyBash(started.input?.command)
            bashByCmd[bucket] = (bashByCmd[bucket] || 0) + dt
            const out = typeof blk.content === 'string'
              ? blk.content
              : Array.isArray(blk.content)
                ? blk.content.map(c => c.text || '').join('\n')
                : ''
            // Detect when `proto add` prints a live link
            if (bucket === 'proto:add' && /https?:\/\/\S+/.test(out) && t && timeToLinkMs === null) {
              timeToLinkMs = Math.max(0, t - startMs)
            }
            referenceReads(refFilesLoaded, skillDir, started.input?.command || '', out)
          }
        }
      }
      if (t && !ev.parent_tool_use_id) lastEndOfUserTurnTs = t
    }

    if (ev.type === 'result') {
      resultEvt = ev
      cumulativeResultWallMs += ev.duration_ms || 0
      cumulativeResultTurns += ev.num_turns || 0
    }
  }

  // Refine milestones with filesystem observer events (more accurate than tool_use timestamps)
  for (const fse of fsEvents) {
    if (fse.kind === 'first_visible' && (timeToFirstVisibleMs === null || fse.ms < timeToFirstVisibleMs)) {
      timeToFirstVisibleMs = fse.ms
    }
    if (fse.kind === 'usable_preview' && (timeToUsablePreviewMs === null || fse.ms < timeToUsablePreviewMs)) {
      timeToUsablePreviewMs = fse.ms
    }
  }

  // Aggregate tokens across main + all subagent models
  let tokensInUncached = 0
  let tokensCacheCreate = 0
  let tokensCacheRead = 0
  let tokensOut = 0
  let thinkingTokens = 0
  const modelUsage = resultEvt?.modelUsage || {}
  for (const mu of Object.values(modelUsage)) {
    tokensInUncached += mu.inputTokens || 0
    tokensCacheCreate += mu.cacheCreationInputTokens || 0
    tokensCacheRead += mu.cacheReadInputTokens || 0
    tokensOut += mu.outputTokens || 0
    thinkingTokens += mu.thinkingTokens || 0
  }
  const tokensIn = tokensInUncached + tokensCacheCreate + tokensCacheRead
  const totalWallMs = cumulativeResultWallMs > 0 ? cumulativeResultWallMs : Math.max(0, lastTs - startMs)

  const refBytesLoaded = [...refFilesLoaded.values()].reduce((a, b) => a + b, 0)

  return {
    ok: resultEvt ? !resultEvt.is_error : false,
    num_turns: cumulativeResultTurns || (resultEvt?.num_turns ?? 0),
    total_wall_ms: Math.round(totalWallMs),
    duration_api_ms: Math.round(resultEvt?.duration_api_ms ?? apiThinkingMs),
    time_to_link_ms: timeToLinkMs,
    time_to_first_visible_ms: timeToFirstVisibleMs,
    time_to_usable_preview_ms: timeToUsablePreviewMs ?? timeToFirstVisibleMs,
    tokens_in: tokensIn,
    tokens_in_uncached: tokensInUncached + tokensCacheCreate,
    tokens_cache_read: tokensCacheRead,
    tokens_out: tokensOut,
    thinking_tokens: thinkingTokens,
    cost_usd: Number((resultEvt?.total_cost_usd || 0).toFixed(4)),
    tool_calls: totalToolCalls,
    tool_counts: toolCounts,
    files_created: filesCreated,
    files_rewritten: filesRewritten,
    files_edited: filesEdited,
    skill_bytes_loaded: skillBytesLoaded,
    ref_bytes_loaded: refBytesLoaded,
    ref_files_loaded: [...refFilesLoaded.keys()].sort(),
    subagents_spawned: resultEvt?.subagent_stats?.spawned ?? 0,
    profile: {
      api_thinking_ms: Math.round(apiThinkingMs),
      tool_durations_ms: toolDurations,
      bash_by_cmd_ms: bashByCmd,
    },
  }
}

export function parseCodexTrace(ndjson, { skillDir, startMs, endMs, fsEvents = [], initialFiles = new Set() }) {
  const lines = String(ndjson || '').split('\n').filter(Boolean)
  const events = []
  for (const l of lines) {
    try { events.push(JSON.parse(l)) } catch {}
  }

  const skillFile = join(skillDir, 'SKILL.md')
  const skillBytesLoaded = existsSync(skillFile) ? statSync(skillFile).size : 0
  const refFilesLoaded = new Map()
  const toolCounts = {}
  const bashByCmd = {}

  let totalToolCalls = 0
  let filesCreated = 0
  let filesRewritten = 0
  let filesEdited = 0
  const seenWritten = new Set()

  let tokensIn = 0
  let tokensCacheRead = 0
  let tokensOut = 0
  let thinkingTokens = 0
  let ok = false
  let turns = 0

  for (const ev of events) {
    if (ev.type === 'turn.completed') {
      turns++
      ok = true
      const u = ev.usage || {}
      tokensIn += u.input_tokens || 0
      tokensCacheRead += u.cached_input_tokens || 0
      tokensOut += u.output_tokens || 0
      thinkingTokens += u.reasoning_output_tokens || 0
    }
    if (ev.type === 'item.completed' && ev.item) {
      const it = ev.item
      if (it.type === 'command_execution') {
        totalToolCalls++
        toolCounts.Bash = (toolCounts.Bash || 0) + 1
        const cmd = String(it.command || '')
        const bucket = classifyBash(cmd)
        bashByCmd[bucket] = (bashByCmd[bucket] || 0) + 1
        referenceReads(refFilesLoaded, skillDir, cmd, it.aggregated_output)
        // Detect whole-file writes vs patch/sed edits inside shell commands
        for (const m of cmd.matchAll(/(?:cat\s*>\s*|tee\s+)["']?([^\s"'|;>]+\.(?:tsx|ts|vue|css))["']?/g)) {
          const fp = m[1]
          if (seenWritten.has(fp) || [...initialFiles].some(f => f.endsWith(fp))) filesRewritten++
          else filesCreated++
          seenWritten.add(fp)
        }
      } else if (it.type === 'file_change') {
        totalToolCalls++
        toolCounts.Patch = (toolCounts.Patch || 0) + 1
        for (const ch of it.changes || []) {
          if (ch.kind === 'add') filesCreated++
          else if (ch.kind === 'update') filesEdited++
        }
      } else if (it.type === 'mcp_tool_call') {
        totalToolCalls++
        toolCounts[it.tool || 'mcp'] = (toolCounts[it.tool || 'mcp'] || 0) + 1
      }
    }
  }

  let timeToFirstVisibleMs = null
  let timeToUsablePreviewMs = null
  for (const fse of fsEvents) {
    if (fse.kind === 'first_visible' && (timeToFirstVisibleMs === null || fse.ms < timeToFirstVisibleMs)) {
      timeToFirstVisibleMs = fse.ms
    }
    if (fse.kind === 'usable_preview' && (timeToUsablePreviewMs === null || fse.ms < timeToUsablePreviewMs)) {
      timeToUsablePreviewMs = fse.ms
    }
  }

  const totalWallMs = Math.max(0, (endMs || Date.now()) - startMs)
  const refBytesLoaded = [...refFilesLoaded.values()].reduce((a, b) => a + b, 0)
  return {
    ok,
    num_turns: turns,
    total_wall_ms: Math.round(totalWallMs),
    duration_api_ms: Math.round(totalWallMs),
    time_to_link_ms: null,
    time_to_first_visible_ms: timeToFirstVisibleMs,
    time_to_usable_preview_ms: timeToUsablePreviewMs ?? timeToFirstVisibleMs,
    tokens_in: tokensIn,
    tokens_in_uncached: Math.max(0, tokensIn - tokensCacheRead),
    tokens_cache_read: tokensCacheRead,
    tokens_out: tokensOut,
    thinking_tokens: thinkingTokens,
    cost_usd: 0,
    tool_calls: totalToolCalls,
    tool_counts: toolCounts,
    files_created: filesCreated,
    files_rewritten: filesRewritten,
    files_edited: filesEdited,
    skill_bytes_loaded: skillBytesLoaded,
    ref_bytes_loaded: refBytesLoaded,
    ref_files_loaded: [...refFilesLoaded.keys()].sort(),
    subagents_spawned: 0,
    profile: {
      api_thinking_ms: Math.round(totalWallMs),
      tool_durations_ms: {},
      bash_by_cmd_ms: bashByCmd,
    },
  }
}

export function median(values) {
  const nums = values.filter(v => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b)
  if (!nums.length) return null
  const mid = Math.floor(nums.length / 2)
  return nums.length % 2 ? nums[mid] : Math.round((nums[mid - 1] + nums[mid]) / 2)
}
