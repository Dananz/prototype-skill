// Local owner feedback only. Browsing, a viewer's notes, and decisions like Pick aren't edits.
// A comparison in one send is deliberately ambiguous, even if one option has more comments.
const edits = new Set(['copy', 'option', 'more-options', 'copy-options', 'sketch', 'unslop', 'try-it'])
export function feedbackTargets(comments) {
  const targets = new Map()
  for (const c of comments) {
    if (c.withdrawn || c.from || c.catalog || (c.action && !edits.has(c.action))) continue
    const match = /^([a-z0-9][a-z0-9-]*)\/([A-Z]{1,2})(?:\/[\w-]+)?$/.exec(c.route)
    if (!match) continue
    const [, slug, id] = match
    targets.set(slug, targets.has(slug) && targets.get(slug) !== id ? '' : id)
  }
  return targets
}
