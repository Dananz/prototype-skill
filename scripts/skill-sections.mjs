// Whole Markdown sections, identified by their exact, case-sensitive heading ancestry.
export function markdownBody(text) {
  return text.replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').replace(/\r\n/g, '\n').trim()
}

function scan(text) {
  const lines = text.split('\n'), sections = [], stack = [], prose = []
  let fence, comment = false, previousProse = -2
  for (const [line, value] of lines.entries()) {
    // An HTML comment block (CommonMark type 2) hides everything up to its closing --> from headings and links.
    if (comment) { comment = !value.includes('-->'); continue }
    if (!fence && /^ {0,3}<!--/.test(value)) { comment = !value.replace(/^ {0,3}<!--/, '').includes('-->'); continue }
    const ticks = value.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
    if (fence) {
      if (ticks?.[1][0] === fence[0] && ticks[1].length >= fence.length && !ticks[2].trim()) fence = undefined
      continue
    }
    if (ticks && (ticks[1][0] === '~' || !ticks[2].includes('`'))) { fence = ticks[1]; continue }
    prose.push(value)
    const atx = value.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/)
    const setext = !atx && previousProse === line - 1 && value.match(/^ {0,3}(=+|-+)\s*$/) && line && lines[line - 1].trim() && !/^\s*(?:[-#>]|\d+\.)/.test(lines[line - 1])
    previousProse = line
    if (!atx && !setext) continue
    const depth = atx ? atx[1].length : value.trim()[0] === '=' ? 1 : 2
    const start = atx ? line : line - 1
    const title = atx ? atx[2].replace(/[ \t]+#+[ \t]*$/, '').trim() : lines[start].trim()
    while (stack.length && stack.at(-1).depth >= depth) stack.pop().end = start
    const path = [...(stack.at(-1)?.path ?? []), title]
    const section = { start, end: lines.length, depth, title, path }
    stack.push(section)
    sections.push(section)
  }
  return { lines, sections, prose }
}

export function adaptMarkdown(text, edits, file, replacement) {
  const { lines, sections } = scan(markdownBody(text))
  const selected = edits.map(edit => {
    const matches = sections.filter(s => JSON.stringify(s.path) === JSON.stringify(edit.heading))
    const name = `${file} > ${edit.heading.join(' > ')}`
    if (matches.length !== 1) throw new Error(`${name}: ${matches.length ? 'ambiguous' : 'missing'} heading`)
    if ((edit.ignore === true) === (typeof edit.override === 'string')) throw new Error(`${name}: choose ignore or override`)
    if (edit.intro !== undefined && (edit.intro !== true || edit.ignore)) throw new Error(`${name}: intro takes an override only`)
    // intro: only the heading and the text before its first subsection, so the subsections keep their own edits.
    const child = edit.intro && sections.find(s => s.start > matches[0].start && s.start < matches[0].end)
    return { ...matches[0], ...(edit.intro ? { end: child?.start ?? matches[0].end } : {}), edit, name: edit.intro ? `${name} (intro)` : name }
  }).sort((a, b) => a.start - b.start)
  for (const [i, section] of selected.entries()) {
    if (i && section.start < selected[i - 1].end) throw new Error(`${section.name}: overlaps ${selected[i - 1].name}`)
  }
  for (const { start, end, edit } of selected.reverse()) {
    const body = edit.ignore ? [] : [markdownBody(replacement(edit.override)), '']
    lines.splice(start, end - start, ...body)
  }
  return lines.join('\n').trim() + '\n'
}

const slug = heading => heading.toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/ /g, '-')

export function markdownLinks(text) {
  const { prose } = scan(text)
  return prose.flatMap(line => [...line.matchAll(/\]\(<?([^\s)>]+)>?|^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/g)].map(m => m[1] ?? m[2]))
}

export function markdownAnchors(text) {
  const found = new Set()
  for (const { title } of scan(text).sections) {
    const base = slug(title)
    let id = base
    for (let n = 1; found.has(id); n++) id = `${base}-${n}`
    found.add(id)
  }
  return found
}
