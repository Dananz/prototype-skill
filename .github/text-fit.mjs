// Text stays in its box. textFit(selector) is an expression for a page (openPage's run): it lists every
// piece of text that shows outside the card it belongs to, or outside a pill or panel drawn inside that
// card, and every name (data-fit-name) squeezed until it can't be read. An empty list is a pass.
//
// It measures the words themselves (a Range per text node), cut by what clips them on the way up. So a
// name with an ellipsis passes, a label that ran out of its card fails in either direction, and neither
// needs the check to know how the row is laid out: a badge added to a card later is measured too.
export const textFit = selector => `(() => {
  const PX = 1.5, NAME = 40, out = [], line = s => s.trim().replace(/\\s+/g, ' ').slice(0, 40)
  const cut = (r, b) => ({ left: Math.max(r.left, b.left), right: Math.min(r.right, b.right), top: Math.max(r.top, b.top), bottom: Math.min(r.bottom, b.bottom) })
  const past = (r, b) => Math.max(b.left - r.left, r.right - b.right, b.top - r.top, r.bottom - b.bottom)
  const painted = cs => cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.boxShadow !== 'none' || parseFloat(cs.borderInlineStartWidth) > 0
  const cards = [...document.querySelectorAll(${JSON.stringify(selector)})].filter(c => c.getClientRects().length)
  if (!cards.length) return ['no card matches ' + ${JSON.stringify(selector)}]
  for (const card of cards) {
    const walk = document.createTreeWalker(card, NodeFilter.SHOW_TEXT)
    for (let node; (node = walk.nextNode());) {
      // The designs are not ours to measure.
      if (!node.data.trim() || node.parentElement.closest('[data-mount], [aria-hidden=true], style')) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (let r of range.getClientRects()) {
        for (let el = node.parentElement; r.right - r.left > 0; el = el.parentElement) {
          const cs = getComputedStyle(el), b = el.getBoundingClientRect(), clips = cs.overflowX !== 'visible' && cs.display !== 'inline'
          if (clips) r = cut(r, b)
          if (r.right - r.left <= 0 || r.bottom - r.top <= 0) break
          if ((el === card || painted(cs)) && past(r, b) > PX) { out.push('"' + line(node.data) + '" is ' + Math.round(past(r, b)) + 'px outside ' + (el === card ? 'its card' : 'its ' + (el.dataset.level ? 'badge' : 'box'))); break }
          if (el === card) break
        }
      }
    }
    for (const name of card.querySelectorAll('[data-fit-name]')) {
      const b = name.getBoundingClientRect()
      if (b.width < Math.min(NAME, name.scrollWidth) - PX) out.push('the name "' + line(name.textContent) + '" has ' + Math.round(b.width) + 'px of ' + name.scrollWidth)
    }
  }
  return [...new Set(out)]
})()`
