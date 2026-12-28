// Right-click menus: a prototype's row (Open, N more variants, Copy link) and More variants itself
// (a count from the prototype's own, a note, one batch for Claude), a comment's row (delete takes it
// back), the artboard's frame (Comment on this element, on the parent), and what must stay the
// browser's: Shift + right-click, a field, selected text.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commentsKey } from './comments-key.mjs'

export async function contextMenuChecks({ proto, app, local, openPage, fail }) {
  // Four directions at the start: the menu asks for four more.
  proto(['add', 'ctxfx', '--title', 'Context menus', '--variants', 'A:Plain,B:Other,C:Third,D:Fourth'])
  for (const v of ['A', 'B', 'C', 'D']) writeFileSync(join(app, 'src', 'protos', 'ctxfx', `${v}.tsx`), `export default function Page() {
    return <main style={{ padding: 24 }}><section data-shoot="card"><h1 data-shoot="title">Variant ${v}</h1><input data-shoot="field" defaultValue="typed" /></section></main>
  }
`)
  const page = await openPage(`${local}ctxfx/A?theme=light`)
  const helpers = `
    const until = async f => { for (const end = Date.now() + 6000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) if (f()) return true; return false }
    // A right-click as the page hears it; false when something took it (preventDefault).
    const rc = (el, opts = {}) => { const r = el.getBoundingClientRect(); return el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, composed: true, button: 2, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, ...opts })) }
    const menu = () => document.querySelector('[data-context-menu]')
    const labels = () => [...(menu()?.querySelectorAll('[role=menuitem], [role=menuitemradio]') ?? [])].map(x => x.textContent.trim())
    const frame = () => document.querySelector('[data-view] iframe')?.contentDocument
    const saved = () => JSON.parse(localStorage.getItem('${commentsKey(app)}') || '{}').items ?? []
    const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  `
  try {
    const row = await page.run(`(async () => {
      ${helpers}
      if (!await until(() => document.querySelector('[data-act="mp:ctxfx"]'))) return 'the prototype row never drew'
      const row = document.querySelector('[data-act="mp:ctxfx"]')
      if (!rc(row, { shiftKey: true })) return 'Shift + right-click on a prototype row was taken'
      if (menu()) return 'Shift + right-click opened our menu'
      if (rc(row)) return 'right-click on a prototype row was left to the browser'
      if (!await until(menu)) return 'right-click on a prototype row opened no menu'
      const got = labels()
      if (!got.includes('Open') || !got.includes('Copy link')) return 'the prototype menu has ' + got.join(', ')
      if (!got.some(l => /^4 more variants/.test(l))) return 'More variants does not offer the 4 it was made with: ' + got.join(', ')
      if (!/Shift \\+ right-click/.test(menu().textContent)) return 'the menu does not say how to reach the browser menu'
      esc()
      if (!await until(() => !menu())) return 'Esc did not close the menu'
      return 'ok'
    })()`)
    if (row !== 'ok') fail(`context menu: ${row}`)

    // Opens at once, leaves with a 200ms fade: the menu is gone on the spot, an inert copy fades.
    const fade = await page.run(`(async () => {
      ${helpers}
      rc(document.querySelector('[data-act="mp:ctxfx"]'))
      if (!await until(menu)) return 'no menu'
      if (getComputedStyle(menu()).opacity !== '1' || menu().getAnimations().length) return 'the menu should open at once'
      esc()
      if (!await until(() => !menu())) return 'Esc did not close the menu'
      const copy = document.querySelector('[data-leaving]')
      if (!copy?.inert) return 'nothing fades as the menu leaves'
      const motion = copy.getAnimations()[0]?.effect.getTiming()
      if (motion?.duration !== 200) return 'the fade should take 200ms, got ' + motion?.duration
      if (getComputedStyle(copy).pointerEvents !== 'none') return 'the fading copy takes clicks'
      if (!await until(() => !document.querySelector('[data-leaving]'))) return 'the fading copy stayed'
      // The bar's popovers, drawn from the shell's HTML, go the same way.
      for (const act of ['more', 'switch', 'device', 'share']) {
        const btn = document.querySelector('[data-act="open:' + act + '"]')
        if (!btn) return 'no button for ' + act
        btn.click()
        const open = () => document.querySelector('[data-pop-for="' + act + '"]:not([hidden])')
        if (!await until(open)) return act + ' did not open'
        if (open().getAnimations().length) return act + ' should open at once'
        const r = open().getBoundingClientRect()
        esc()
        if (!await until(() => !open() && document.querySelector('[data-leaving]'))) return act + ' left no fade'
        const g = document.querySelector('[data-leaving]'), b = g.getBoundingClientRect()
        if (Math.abs(b.left - r.left) > 1 || Math.abs(b.top - r.top) > 1 || Math.abs(b.width - r.width) > 1) return act + ' fades somewhere else'
        if (document.querySelector('[data-leaving] [data-act]')) return act + ' fades with live buttons'
        if (!await until(() => !document.querySelector('[data-leaving]'))) return act + ' left its copy'
      }
      // Reopened mid-fade, the old copy goes at once.
      const more = document.querySelector('[data-act="open:more"]')
      more.click(); await until(() => document.querySelector('[data-pop-for="more"]'))
      esc(); await until(() => document.querySelector('[data-leaving]'))
      document.querySelector('[data-act="open:more"]').click()
      if (!await until(() => document.querySelector('[data-pop-for="more"]'))) return 'more did not reopen'
      if (document.querySelector('[data-leaving]')) return 'the old copy stayed under the reopened menu'
      esc()
      await until(() => !document.querySelector('[data-leaving]'))
      return 'ok'
    })()`)
    if (fade !== 'ok') fail(`context menu fade: ${fade}`)

    const more = await page.run(`(async () => {
      ${helpers}
      rc(document.querySelector('[data-act="mp:ctxfx"]'))
      if (!await until(menu)) return 'no menu'
      menu().querySelector('[data-shoot="ctx-more-variants"]').click()
      if (!await until(() => menu()?.querySelector('[contenteditable=true]'))) return 'More variants opened no note'
      const out = () => menu().querySelector('[data-shoot="ctx-count"] output')?.textContent
      if (out() !== '4') return 'the count starts at ' + out() + ', not the prototype\\'s 4'
      menu().querySelector('[aria-label="One more"]').click()
      if (!await until(() => out() === '5')) return 'one more did not make it 5'
      menu().querySelector('[contenteditable=true]').textContent = 'Calmer, with more air'
      menu().querySelector('[contenteditable=true]').dispatchEvent(new Event('input', { bubbles: true }))
      menu().querySelector('[data-shoot="ctx-send"]').click()
      if (!await until(() => /5 more variants/.test(menu()?.textContent ?? ''))) return 'sending said nothing: ' + (menu()?.textContent ?? 'menu gone')
      if (!await until(() => saved().some(i => i.action === 'more-variants' && i.count === 5 && i.variant === ''))) return 'no more-variants item was kept'
      return 'ok'
    })()`)
    if (more !== 'ok') fail(`context menu: ${more}`)
    let heard = ''
    for (let i = 0; i < 40 && !/more-variants/.test(heard); i++) { heard += proto(['inbox'], { stdout: true }); if (!/more-variants/.test(heard)) await new Promise(r => setTimeout(r, 250)) }
    if (!/\n\d+\. ctxfx\n/.test(heard) || !/count: 5 new variants/.test(heard) || !/Calmer, with more air/.test(heard)) fail(`context menu: the inbox did not read the request as 5 more variants of ctxfx:\n${heard}`)

    const art = await page.run(`(async () => {
      ${helpers}
      esc()
      if (!await until(() => !menu())) return 'the menu stayed after Esc'
      if (!await until(() => frame()?.querySelector('[data-shoot=title]'))) return 'the design never reached the frame'
      const d = frame()
      const h = d.querySelector('[data-shoot=title]'), f = d.querySelector('[data-shoot=field]')
      // The frame is scaled, so the point is the element's, in the frame's own px.
      const at = el => { const r = el.getBoundingClientRect(); return { clientX: r.left + 4, clientY: r.top + 4 } }
      if (!h.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, shiftKey: true, ...at(h) }))) return 'Shift + right-click in the frame was taken'
      if (menu()) return 'Shift + right-click in the frame opened a menu'
      if (!f.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at(f) }))) return 'right-click in a field was taken'
      if (h.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, ...at(h) }))) return 'right-click on the design was left to the browser'
      if (!await until(menu)) return 'right-click on the design opened no menu'
      const got = labels()
      for (const want of ['Comment on this element', 'Comment on the whole variant']) if (!got.some(l => l.startsWith(want))) return 'the artboard menu has no ' + want + ': ' + got.join(', ')
      if (!got.includes('Pick #1') || !menu().querySelector('[contenteditable=true][aria-label="Note for Pick #1"]')) return 'the artboard menu has no Pick for the variant: ' + got.join(', ')
      menu().querySelector('[data-shoot="ctx-comment-el"]').click()
      if (!await until(() => document.querySelector('[data-composer]'))) return 'Comment on this element opened no composer'
      return 'ok'
    })()`)
    if (art !== 'ok') fail(`context menu: ${art}`)

    const note = await page.run(`(async () => {
      ${helpers}
      esc()
      const row = await (async () => { for (const end = Date.now() + 6000; Date.now() < end; await new Promise(r => setTimeout(r, 50))) { const r = [...document.querySelectorAll('[data-comment]')].find(x => /more variants/.test(x.textContent)); if (r) return r } return null })()
      if (!row) return 'the request is not in the list'
      if (rc(row)) return 'right-click on a comment was left to the browser'
      if (!await until(menu)) return 'a comment has no menu'
      const got = labels()
      if (!got.includes('Delete')) return 'the comment menu has ' + got.join(', ')
      menu().querySelector('[data-shoot="ctx-delete"]').click()
      if (!await until(() => !saved().some(i => i.action === 'more-variants'))) return 'Delete did not remove the request'
      return 'ok'
    })()`)
    if (note !== 'ok') fail(`context menu: ${note}`)
  } finally { page.close() }

  // A full variant menu on a short laptop and the same tree on a narrow phone.
  // Include the optional state tools and history so an empty menu cannot pass the fit check.
  const meta = join(app, 'src/protos/ctxfx/meta.ts')
  const spec = JSON.parse(readFileSync(meta, 'utf8').split('export default')[1])
  spec.states = [{ id: 'second', name: 'Second state', click: [] }]
  spec.levels = { A: 2 }
  writeFileSync(meta, 'export default ' + JSON.stringify(spec, null, 2) + '\n')
  proto(['done', 'ctxfx'])
  proto(['ask', '--to', 'ctxfx/A', 'Review the heading'])
  for (const lang of ['en', 'he']) {
    const url = `${local}ctxfx/A?tree=1&lang=${lang}`
    const desktop = await openPage(url, { width: 1152, height: 620, init: "localStorage.setItem('proto-enter-sends', '1')" })
    try {
      const fit = await desktop.run(`(async () => {
        ${helpers}
        const row = () => document.querySelector('[data-tree-row="opt:ctxfx/A"]')
        if (!await until(row)) return 'no tree row'
        rc(row())
        if (!await until(() => menu()?.querySelector('[data-group=view]'))) return 'no view group'
        const m = menu()
        if (m.scrollHeight > m.clientHeight || m.scrollWidth > m.clientWidth) return 'variant menu needs scrolling'
        const visible = id => {
          const b = m.querySelector('[data-shoot="' + id + '"]')
          return b?.getClientRects().length && b.textContent.trim()
        }
        if (!['ctx-fav', 'vm-comment', 'ctx-link'].every(visible)) return 'missing quick command'
        const initial = m.getBoundingClientRect()
        const ask = m.querySelector('[data-group=ask]')
        if (!ask || m.querySelector('[data-submenu]')) return 'expected closed request menu'
        ask.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
        if (!await until(() => m.querySelector('[data-submenu=ask]'))) return 'hover did not open requests'
        const closer = m.querySelector('[data-step=closer]'), bolder = m.querySelector('[data-step=bolder]')
        if (!closer || !bolder || closer.getBoundingClientRect().bottom > bolder.getBoundingClientRect().top) return 'expected two stacked level actions'
        const pick = m.querySelector('[data-send]').getBoundingClientRect()
        const builds = m.querySelectorAll('[data-request-extra=build]')
        if (builds.length !== 1) return 'expected one build button'
        const build = builds[0].getBoundingClientRect()
        if (pick.top !== build.top || pick.width !== build.width || pick.height !== build.height ||
            ('${lang}' === 'he' ? build.right > pick.left : pick.right > build.left)) return 'expected equal pick and build buttons in reading order'
        if (m.querySelector('[data-request-extra=more]').getBoundingClientRect().top < pick.bottom) return 'expected more below pick'
        for (const [id, actions] of [['tree', ['ctx-select', 'ctx-aside']], ['share', ['ctx-share-link', 'ctx-share']]]) {
          const button = m.querySelector('[data-group=' + id + ']')
          if (!button) return 'missing group ' + id
          button.click()
          if (!await until(() => actions.every(visible))) return 'missing command in ' + id
          if (m.querySelectorAll('[data-group][aria-expanded=true]').length !== 1) return 'more than one group open'
          const r = m.querySelector('[data-submenu=' + id + ']').getBoundingClientRect()
          if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return 'clipped submenu ' + id
          if (m.getBoundingClientRect().height !== initial.height || ('${lang}' === 'he' ? r.right > initial.left : r.left < initial.right)) return 'submenu moved or covered the parent'
        }
        m.querySelector('[data-group=view]').focus()
        return 'ok'
      })()`)
      if (fit !== 'ok') fail(`variant menu (${lang}): ${fit}`)
      await desktop.key(lang === 'he' ? 'ArrowLeft' : 'ArrowRight')
      const view = await desktop.run(`(async () => {
        ${helpers}
        return await until(() => ['play', 'all', 'history'].every(id => menu()?.querySelector('[data-shoot=ctx-tool-' + id + ']')?.getClientRects().length))
      })()`)
      if (!view || !await desktop.run(`!!document.activeElement.closest('[data-submenu=view]') && !!document.querySelector('[data-submenu=view] [data-brief-open]')`)) fail(`variant menu (${lang}): missing view tools, focus or brief`)
      await desktop.key('ArrowDown')
      await desktop.key('Escape')
      if (!await desktop.run(`document.activeElement?.dataset.group === 'view' && document.activeElement.ariaExpanded === 'false'`)) {
        fail(`variant menu (${lang}): Escape should close just the group and return focus`)
      }
      const stable = await desktop.run(`(() => {
        const note = document.querySelector('[data-context-menu] [data-pick-note]')
        const more = document.querySelector('[data-context-menu] [data-request-extra=more]')
        note.focus()
        note.textContent = 'Keep the chart'
        note.dispatchEvent(new Event('input', { bubbles: true }))
        const y = more.getBoundingClientRect().top
        more.focus()
        return more.getBoundingClientRect().top === y
      })()`)
      if (!stable) fail(`variant menu (${lang}): moving focus out of the note shifted the request`)
      await desktop.enter()
      if (!await desktop.run(`document.querySelector('[data-context-menu] [contenteditable=true]') === document.activeElement && !document.activeElement.textContent && !document.querySelector('[data-context-menu] [data-send]')`)) {
        fail(`variant menu (${lang}): Enter should open More like this without sending a pick`)
      }
      await desktop.key('Escape')
      if (!await desktop.run(`document.querySelector('[data-context-menu] [data-pick-note]')?.textContent === 'Keep the chart' && document.activeElement.dataset.requestExtra === 'more'`)) {
        fail(`variant menu (${lang}): going back lost the draft or keyboard focus`)
      }
      await desktop.run(`document.querySelector('[data-context-menu] [data-send]').focus()`)
      await desktop.key(lang === 'he' ? 'ArrowLeft' : 'ArrowRight')
      if (!await desktop.run(`document.activeElement.dataset.requestExtra === 'build'`)) fail(`variant menu (${lang}): arrow did not reach Build`)
      await desktop.enter()
      if (!await desktop.run(`document.activeElement.isContentEditable && !document.activeElement.textContent && !document.querySelector('[data-context-menu] [data-send]')`)) fail(`variant menu (${lang}): Build did not open a fresh note`)
      await desktop.key('Escape')
      if (!await desktop.run(`document.querySelector('[data-context-menu] [data-pick-note]')?.textContent === 'Keep the chart' && document.activeElement.dataset.requestExtra === 'build'`)) fail(`variant menu (${lang}): Build lost the pick draft or focus`)
    } finally { desktop.close() }

    // At the phone breakpoint the docked tree can leave less than a menu's width on the stage.
    const tablet = await openPage(url, { width: 640, height: 360, phone: true })
    try {
      const inside = await tablet.run(`(async () => {
        ${helpers}
        const trigger = () => document.querySelector('[data-strip] [data-decide-btn]')
        if (!await until(trigger)) return false
        trigger().click()
        const last = () => document.querySelector('[data-pop-for=decide] [data-brief-open]')
        if (!await until(last)) return false
        last().focus()
        const r = last().getBoundingClientRect()
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.top >= 0
      })()`)
      if (!inside) fail(`variant menu (${lang}): Decision brief is unreachable on the short tablet`)
    } finally { tablet.close() }

    const phone = await openPage(url, { width: 320, height: 568, phone: true })
    try {
      const result = await phone.run(`(async () => {
        ${helpers}
        const tap = async sel => { if (!await until(() => document.querySelector(sel))) return false; document.querySelector(sel).click(); return true }
        if (!await tap('[data-shoot=bar-title]') || !await tap('[data-shoot=tree-sheet] [data-act="vm:ctxfx:B"]')) return 'no tree action'
        const sheet = () => document.querySelector('[data-decide-tiles]')
        if (!await until(sheet)) return 'no decision sheet'
        const box = sheet().parentElement
        if (box.scrollHeight > box.clientHeight || box.scrollWidth > box.clientWidth) return 'sheet needs scrolling'
        if ([...sheet().querySelectorAll('button')].some(b => b.offsetHeight < 44 || b.offsetWidth < 44)) return 'small touch target'
        const pick = sheet().querySelector('[data-tile=pick]').getBoundingClientRect()
        const builds = sheet().querySelectorAll('[data-tile=build]')
        if (builds.length !== 1) return 'expected one build button'
        const build = builds[0].getBoundingClientRect()
        if (pick.top !== build.top || pick.width !== build.width || pick.height !== build.height ||
            (getComputedStyle(sheet()).direction === 'rtl' ? build.right > pick.left : pick.right > build.left)) return 'expected equal pick and build buttons in reading order'
        if (!await tap('[data-group=ask]') || !await until(() => sheet().querySelector('[data-submenu=ask]'))) return 'no request page'
        if (sheet().querySelector('[data-tile=pick]') || !sheet().querySelector('[data-tile=try-it]')) return 'request page did not replace the actions'
        if (!await tap('[data-submenu-back]') || !await until(() => document.activeElement?.dataset.group === 'ask')) return 'did not return to the Ask button'
        if (!await tap('[data-tile=comment]')) return 'no comment action'
        if (!await until(() => location.pathname === '/ctxfx/B' && document.activeElement?.dataset.shoot === 'whole-input')) return 'did not focus a comment on B'
        return 'ok'
      })()`)
      if (result !== 'ok') fail(`phone variant menu (${lang}): ${result}`)
    } finally { phone.close() }
  }
  proto(['archive', 'ctxfx'])
  console.log('\nOK: right-click menus open on rows, comments and the artboard, More variants sends its count and note, and the browser keeps Shift, fields and selections')
}
