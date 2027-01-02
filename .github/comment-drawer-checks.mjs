// Real touch gestures catch a drawer that only looks draggable, or steals list scrolling.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { commentsKey } from './comments-key.mjs'

export async function commentDrawerChecks({ proto, app, local, openPage, fail }) {
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const assert = (ok, why) => { if (!ok) fail(`comment drawer: ${why}`) }
  proto(['add', 'drawerfx', '--title', 'Comment drawer', '--variants', 'A:Plain'])
  writeFileSync(join(app, 'src/protos/drawerfx/A.tsx'), 'export default function V() { return <main style={{position:"relative",height:"100%",padding:24}}><h1>Review this screen</h1><button data-shoot="reply-target">Preview target</button><button data-preview-footer style={{position:"absolute",bottom:8}}>Bottom control</button></main> }\n')
  await replyChecks({ proto, app, local, openPage, assert, wait })
  await bubbleChecks({ app, local, openPage, assert, wait })
  for (const [lang, tree] of [['en', '0'], ['he', '1']]) {
    const page = await openPage(`${local}drawerfx/A?lang=${lang}&tree=${tree}&theme=dark`, { width: 390, height: 844, phone: true })
    try {
      await page.run(`(async () => {
        const until = async f => { for (let n=0;n<200;n++) { if(f()) return; await new Promise(r=>setTimeout(r,50)) } throw Error('drawer fixture timed out') }
        await until(()=>document.querySelector('[data-shoot=whole-input]'))
        for(let n=0;n<16;n++) {
          const box=document.querySelector('[data-shoot=whole-input]'); box.textContent='Feedback '+(n+1)+': please adjust the spacing on this screen.'; box.dispatchEvent(new Event('input',{bubbles:true}));
          await until(()=>document.querySelector('[data-shoot=whole-add]')); document.querySelector('[data-shoot=whole-add]').click();
          await until(()=>!document.querySelector('[data-shoot=whole-add]'));
        }
        document.querySelector('[data-shoot=whole-input]').blur(); document.querySelector('[data-shoot=island-open]').click();
      })()`)
      await wait(650)
      const rect = async selector => JSON.parse(await page.run(`JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`))
      const drag = async (selector, dy, cancel = false, released) => {
        const r = await rect(selector), x = r.left + r.width / 2, y = r.top + r.height / 2
        await page.touch('touchStart', [[x, y]])
        for (let n=1;n<=12;n++) { await page.touch('touchMove', [[x, y + dy*n/12]]); await wait(16) }
        await page.touch(cancel ? 'touchCancel' : 'touchEnd', [])
        if (released) { await wait(32); await released() }
        await wait(550)
      }
      const comments = '[data-shoot=comments]'
      const before = await rect(comments)
      await page.screenshot(join(tmpdir(), 'comment-drawer', `${lang}-initial.png`))
      const g = await rect('[data-comment-drawer-handle]'), x = g.left + g.width / 2, y = g.top + g.height / 2
      await page.touch('touchStart', [[x, y]])
      await page.touch('touchMove', [[x, y-70]]); await wait(50)
      const midway = (await rect(comments)).height
      assert(Math.abs(midway-before.height-70)<4, `the drawer must follow the finger before release (before ${before.height}, midway ${midway})`)
      await page.touch('touchMove', [[x, y-35]]); await wait(50)
      assert(Math.abs((await rect(comments)).height-before.height-35)<4, 'reversing direction must move the drawer back with the finger')
      await page.touch('touchCancel', []); await wait(550)
      await drag('[data-island-grip]', -230)
      const full = await rect(comments)
      assert(full.height > before.height + 100, `an upward touch drag must expand the list (${lang}, was ${before.height}, now ${full.height})`)
      assert((await rect('[data-island]')).top >= 0, 'the full drawer must fit below the header')
      await page.screenshot(join(tmpdir(), 'comment-drawer', `${lang}-full.png`))
      const scroll = '[data-shoot=comments] .overflow-y-auto'
      await drag(scroll, -120)
      assert(await page.run(`document.querySelector('${scroll}').scrollTop > 20`), 'touching the list must scroll its comments')
      assert(Math.abs((await rect(comments)).height-full.height)<3, 'scrolling must not resize the drawer')
      await drag('[data-island-grip]', 230)
      assert((await rect(comments)).height < full.height-100, 'dragging down must settle at the smaller height')
      await page.screenshot(join(tmpdir(), 'comment-drawer', `${lang}-half.png`))
      await drag('[data-island-grip]', -100, true)
      assert(Math.abs((await rect(comments)).height-before.height)<3, 'a cancelled gesture must restore the resting height')
      await drag('[data-island-grip]', 350, false, async () => {
        assert((await rect('[data-island-list]')).height < 50, 'swipe dismissal must not bounce the list open again')
      })
      assert(await page.run(`!document.querySelector('[data-island]').hasAttribute('data-open')`), 'dragging down past the bottom must collapse the comments')
      await page.run(`document.querySelector('[data-shoot=island-open]').click()`)
      await wait(550)
      assert((await rect(comments)).height > 100, 'the count must reopen after swipe dismissal')
      await page.run(`document.querySelector('[data-comment-drawer-handle]').focus()`)
      await page.enter(); await wait(550)
      assert((await rect(comments)).height > before.height+100, 'Enter on the handle must work after dragging and reopening')
      await page.key('ArrowDown'); await wait(550)
      assert(Math.abs((await rect(comments)).height-before.height)<3, 'ArrowDown must restore the smaller height')
      await page.key('ArrowUp'); await wait(550)
      assert((await rect(comments)).height > before.height+100, 'the handle must expand with the keyboard')
      await page.key('Escape'); await wait(550)
      assert(await page.run(`!document.querySelector('[data-island]').hasAttribute('data-open')`), 'Escape on the handle must collapse')
    } finally { page.close() }
  }
  proto(['archive', 'drawerfx'])
  console.log('OK: mobile comments expand, scroll, snap, cancel, collapse, reopen and make room for replies')
}

async function replyChecks({ proto, app, local, openPage, assert, wait }) {
  const shots = process.env.PROTO_DRAWER_SHOTS
  const page = await openPage(`${local}drawerfx/A?lang=he&tree=1&theme=light`, { width: 390, height: 844, phone: true })
  try {
    const until = `const until = async f => {
      for (let n=0;n<200;n++) {
        const found = f(); if (found) return found;
        await new Promise(r=>setTimeout(r,50))
      }
    }`
    const initialHeight = await page.run(`document.querySelector('[data-layers] [data-mount]').offsetHeight`)
    const batch = await page.run(`(async () => {
      ${until}
      const box = await until(() => document.querySelector('[data-shoot=whole-input]'))
      box.textContent = 'אפשר לפתוח קצת יותר רווח בין האפשרויות במסך הזה?';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      (await until(() => document.querySelector('[data-shoot=whole-add]'))).click();
      (await until(() => document.querySelector('[data-shoot=send]'))).click();
      return until(() => JSON.parse(localStorage.getItem('${commentsKey(app)}') ?? '{}').items?.[0]?.sent?.batch)
    })()`)
    assert(batch, 'the fixture comment must reach the agent')
    assert(proto(['inbox'], { stdout: true }).includes(`batch ${batch} `), 'the agent must take the fixture comment')
    proto(['reply', `${batch}/1`, 'הגדלתי את הרווח בין האפשרויות כדי שיהיה קל יותר לקרוא אותן. אפשר לבדוק את הגרסה המעודכנת ולהגיד לי אם גם הכותרת צריכה מרווח נוסף.', '--done', '--as', 'codex'])
    const preview = await page.run(`(async () => {
      ${until}
      const news = await until(() => document.querySelector('[data-news=reply]'))
      if (!news) return null
      const mount = document.querySelector('[data-layers] [data-mount]')
      const scroll = mount.parentElement
      const island = news.closest('[data-island]')
      return until(() => {
        const edge = island.getBoundingClientRect().top
        const r = scroll.getBoundingClientRect()
        if (Math.abs(r.bottom - edge) > 1 || scroll.scrollHeight <= scroll.clientHeight) return null
        return { height: mount.offsetHeight, x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
    })()`)
    assert(preview && Math.abs(preview.height - initialHeight) <= 1, 'the reply banner must shorten the scroll viewport and preserve the web artboard height')
    await page.touch('touchStart', [[preview.x, preview.y]])
    for (const dy of [20, 40, 60, 80, 100, 120]) {
      await page.touch('touchMove', [[preview.x, preview.y - dy]])
      await wait(30)
    }
    await page.touch('touchEnd', [])
    assert(await page.run(`(async () => {
      ${until}
      return !!(await until(() => {
        const news = document.querySelector('[data-news=reply]')
        const footer = document.querySelector('[data-layers] [data-preview-footer]')
        return news && footer && footer.getBoundingClientRect().bottom < news.closest('[data-island]').getBoundingClientRect().top
      }))
    })()`), 'swiping the preview must reveal its bottom control above the reply banner')
    const ready = await page.run(`(async () => {
      ${until}
      document.querySelector('[data-news=reply]').click();
      return !!(await until(() => document.querySelector('[data-shoot=comment-answer]')))
    })()`)
    assert(ready, 'the finished thread must offer Reply')
    await wait(450)
    const rect = selector => page.run(`document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect().toJSON()`)
    const comments = '[data-shoot=comments]'
    const half = await rect(comments)
    await page.run(`{const list = document.querySelector('[data-shoot=comments] .overflow-y-auto'); list.scrollTop = list.scrollHeight}`)
    await wait(100)
    if (shots) await page.screenshot(join(shots, 'thread.png'))
    const editor = '[data-shoot=comment-answer-box] [contenteditable=true]'
    const tap = async selector => {
      const box = await rect(selector)
      assert(box, `missing touch target ${selector}`)
      await page.touch('touchStart', [[box.left + box.width / 2, box.top + box.height / 2]])
      await page.touch('touchEnd', [])
    }
    // The shell shields comment events from page listeners. Observe the
    // drawer itself and require focus before the original tap finishes.
    await page.run(`document.querySelector('[data-island]').addEventListener('click', event => {
      if (!event.target.closest('[data-shoot=comment-answer]')) return
      event.currentTarget.addEventListener('focusin', e => {
        if (e.target.matches('${editor}')) document.documentElement.dataset.replyFocusInClick = String(event.eventPhase !== Event.NONE)
      }, { capture: true, once: true })
    }, { capture: true, once: true })`)
    await tap('[data-shoot=comment-answer]')
    assert(await page.run(`document.documentElement.dataset.replyFocusInClick === 'true'`), 'Reply must focus within the tap so Safari opens its keyboard')
    assert(await page.run(`(async () => { ${until}; return !!(await until(() => document.activeElement?.matches('${editor}'))) })()`), 'tapping Reply must focus its editor')
    assert(await page.run(`getComputedStyle(document.activeElement).direction === 'rtl'`), 'the empty Hebrew editor and its placeholder must start on the right')
    await wait(450)
    if (shots) await page.screenshot(join(shots, 'reply.png'))
    const full = await rect(comments)
    assert(full.height > half.height + 100, `Reply must expand the list (was ${half.height}, now ${full.height})`)
    const editorVisible = async () => {
      const box = await rect('[data-shoot=comment-answer-box]')
      const list = await rect(`${comments} .overflow-y-auto`)
      return box.top >= list.top - 1 && box.bottom <= list.bottom - 4
    }
    assert(await editorVisible(), 'the editor and its actions must fit in the expanded list')
    // Chrome's mobile emulation has no on-screen keyboard. Shrink only the visual viewport,
    // as iOS does when its keyboard covers the foot of the page.
    await page.run(`Object.defineProperties(visualViewport, {
      height: { configurable: true, value: innerHeight - 310 },
      pageTop: { configurable: true, value: 180 }
    }); visualViewport.dispatchEvent(new Event('resize'))`)
    await wait(450)
    const drawer = await rect('[data-island]')
    assert(drawer.bottom <= 715 && drawer.top >= 180, `the expanded drawer must fit in the visible viewport after the keyboard pans it (${drawer.top} to ${drawer.bottom}, scroll ${await page.run('scrollY')})`)
    assert(await editorVisible(), 'the keyboard must leave the reply editor and actions visible')
    await page.key('Escape')
    await page.run(`delete visualViewport.height; delete visualViewport.pageTop; visualViewport.dispatchEvent(new Event('resize'))`)
    await wait(450)
    assert(!await rect(editor), 'Escape must close the reply editor')
    assert(Math.abs((await rect('[data-island]')).bottom - 844) < 2, 'the drawer must return to the foot after closing the editor')

    await tap('[data-shoot=comment-answer]')
    await page.run(`document.execCommand('insertText', false, 'Please adjust this ')`)
    assert(await page.run(`getComputedStyle(document.activeElement).direction === 'ltr'`), 'English entered in the Hebrew editor must keep its direction')
    const pick = '[data-shoot=comment-answer-tag]'
    const untilPage = expr => page.run(`(async () => { ${until}; return !!(await until(() => ${expr})) })()`)
    await tap(pick)
    assert(await untilPage(`document.querySelector('[data-shoot=comment-answer-tag-cancel]') && !document.querySelector('[data-island][data-open]')`), 'tagging must uncover the design in pick mode')
    await tap('[data-shoot=comment-answer-tag-cancel]')
    assert(await untilPage(`document.activeElement?.matches('${editor}') && document.activeElement.textContent === 'Please adjust this '`), 'cancelling the picker must restore the draft and focus')
    await wait(350)
    await tap(pick)
    await wait(350)
    await tap('[data-shoot=reply-target]')
    await tap('[data-shoot=reply-target]')
    assert(await untilPage(`document.activeElement?.matches('${editor}') && document.activeElement.querySelector('[data-tag]')?.textContent === '@Preview target'`), 'the chosen element must appear as a tag in the same focused draft')
    if (shots) await page.screenshot(join(shots, 'reply-tagged.png'))
    await wait(350)
    const swipe = async (selector, dx, cancel = false) => {
      const r = await rect(selector)
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      await page.touch('touchStart', [[x, y]])
      for (let i = 1; i <= 6; ++i) await page.touch('touchMove', [[x + dx * i / 6, y]])
      await page.touch(cancel ? 'touchCancel' : 'touchEnd', [])
      await wait(250)
    }
    const noArrows = scope => page.run(`(() => {
      const buttons = document.querySelectorAll(${JSON.stringify(scope)} + ' [data-shoot=quote-message]')
      return buttons.length >= 2 && [...buttons].every(b => b.offsetWidth <= 1 && getComputedStyle(b).position === 'absolute')
    })()`)
    assert(await noArrows('.pt-thread'), 'touch threads must not reserve space for quote arrows')
    await swipe('.pt-thread .pt-agent .pt-bubble', -80)
    assert(await untilPage(`document.querySelector('[data-shoot=comment-answer-box] blockquote')?.textContent.includes('הגדלתי את הרווח')`), 'quoting the agent must keep its words beside the tagged draft')
    await wait(350)
    const twoLines = selector => page.run(`(() => {
      const text = document.querySelector('${selector} .pt-quote-text')
      return text && text.scrollHeight > text.clientHeight && Math.abs(text.clientHeight - 2 * parseFloat(getComputedStyle(text).lineHeight)) <= 1
    })()`)
    assert(await twoLines('.pt-composer'), 'long quote preview should show two lines below the author')
    await tap('[data-shoot=comment-answer-send]')
    assert(await untilPage(`JSON.parse(localStorage.getItem('${commentsKey(app)}') ?? '{}').items?.some(item => item.re && item.tags?.length === 1)`), 'the follow-up must save the element tag')
    assert(!await rect('[data-shoot=comment-answer-box] blockquote'), 'a sent quote must not carry over to the next reply')
    assert(await untilPage("document.querySelector('.pt-thread .pt-mine blockquote:dir(rtl)')"), 'the sent Hebrew quote must stay on the right')
    assert(await twoLines('.pt-thread .pt-mine'), 'long sent quote should also show two lines')
    const inbox = proto(['inbox'], { stdout: true })
    assert(/^\s*> הגדלתי את הרווח.*הכותרת צריכה מרווח נוסף\.$/m.test(inbox), 'the end of the quoted message must reach the agent')
    assert(inbox.includes('Please adjust this') && inbox.includes('Preview target') && inbox.includes('> Codex'), 'the follow-up and its tag must reach the agent')
    await tap('[data-shoot=thread-back]')
    await wait(450)
    // Both sides of the same conversation, first from the list, then inside
    // a thread with an unsent draft. Touching a link or picture stays native.
    const mine = '.pt-thread .pt-mine .pt-bubble'
    const agent = '.pt-feed .pt-agent .pt-bubble'
    assert(await noArrows('.pt-feed'), 'the touch list must not reserve space for quote arrows')
    await swipe(agent, 25)
    await swipe(agent, -80, true)
    assert(!await rect(editor), 'short and cancelled swipes must not open a thread')
    await swipe(agent, 80)
    assert(await untilPage(`document.activeElement?.matches('${editor}') && document.querySelector('.pt-composer blockquote')?.textContent.includes('הגדלתי את הרווח')`), 'swiping right must focus a quote of the agent')
    await page.run("document.execCommand('insertText', false, 'Keep my draft')")
    await swipe(mine, -80)
    assert(await untilPage(`document.activeElement?.textContent === 'Keep my draft' && document.querySelector('.pt-composer blockquote')?.textContent.includes('אפשר לפתוח')`), 'swiping left must quote my message and preserve the draft')
    await tap('.pt-composer blockquote button')
    assert(await untilPage(`document.activeElement?.matches('${editor}') && document.activeElement.textContent === 'Keep my draft' && !document.querySelector('.pt-composer blockquote')`), 'removing the quote by touch must keep the focused draft')
  } finally { page.close() }
}

// A saved, completed comment with a long tag, a link and a scrollable strip.
// Sample the composited colors so translucent chips count against the bubble.
async function bubbleChecks({ app, local, openPage, assert, wait }) {
  const shots = Array.from({ length: 6 }, (_, i) => ({ name: 'Overview ' + i + '.png', pasted: true, src: 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=' }))
  const item = {
    id: 'rich', proto: 'drawerfx', variant: 'A', n: 1, at: Date.now(), sent: { batch: 'old', i: 1 },
    body: ['ראו ', { tag: 0 }, ' ', { img: 0 }, ' (https://example.org/page?a=1).'], shots,
    target: { whole: true, view: { size: 'desktop', w: 1440, h: 900 } },
    tags: [{ protoRef: { proto: 'drawerfx', title: 'A long prototype name that must fit on a narrow phone', count: 1 } }],
  }
  const init = `localStorage.setItem('${commentsKey(app)}', ${JSON.stringify(JSON.stringify({ items: [item] }))})`
  const page = await openPage(`${local}drawerfx/A?theme=light&lang=he`, { width: 320, height: 740, phone: true, init })
  try {
    await page.run("document.querySelector('[data-shoot=island-open][aria-expanded=false]')?.click()")
    await wait(500)
    await page.run("document.querySelector('[data-comment-drawer-handle]').click()")
    await wait(500)
    for (const theme of ['light', 'dark']) {
      const result = await page.run(`(() => {
        document.documentElement.classList.toggle('dark', '${theme}' === 'dark')
        const bubble = document.querySelector('[data-comment=rich] .pt-bubble')
        if (!bubble || bubble.scrollWidth > bubble.clientWidth + 1) return 'missing or overflowing bubble'
        if (bubble.querySelector('a')?.href !== 'https://example.org/page?a=1') return 'incorrect URL'
        const ctx = document.createElement('canvas').getContext('2d')
        const luminance = color => {
          ctx.fillStyle = color
          ctx.fillRect(0, 0, 1, 1)
          const [r,g,b] = [...ctx.getImageData(0,0,1,1).data].map(n => n / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
          return .05 + .2126 * r + .7152 * g + .0722 * b
        }
        const bg = getComputedStyle(bubble).backgroundColor
        if (luminance(bg) !== luminance(getComputedStyle(bubble).getPropertyValue('--proto-primary'))) return 'wrong primary'
        for (const selector of ['[data-view-chip]', '[data-comment-tag]', '[data-img]', 'a']) {
          const el = bubble.querySelector(selector)
          if (!el || el.scrollWidth > el.clientWidth + 1) return selector + ' missing or clipped'
          const style = getComputedStyle(el)
          luminance(bg)
          const a = luminance(style.backgroundColor), b = luminance(style.color)
          if (Math.max(a/b, b/a) < 4.5) return selector + ' has poor contrast'
        }
        return 'ok'
      })()`)
      assert(result === 'ok', theme + ' bubble: ' + result)
    }
    const strip = '[data-comment=rich] [data-shoot=comment-pictures]'
    const box = await page.run(`document.querySelector('${strip}').getBoundingClientRect().toJSON()`)
    const x = box.right - 12, y = box.bottom - 9
    await page.touch('touchStart', [[x, y]])
    for (let i = 1; i <= 8; ++i) await page.touch('touchMove', [[x - i * 14, y]])
    await page.touch('touchEnd', [])
    await wait(250)
    assert(await page.run(`document.querySelector('${strip}').scrollLeft > 20 && !document.querySelector('.pt-thread')`), 'pictures must scroll without quoting')
  } finally { page.close() }
}
