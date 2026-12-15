// Typing a whole-variant comment on a phone: the box takes the bar's width. The select button,
// Send and the count fold out of the row, Select and Send open in the box's foot and the count
// over it; leaving with a draft folds the box to one line, with Send back in the row.
// shots: a folder for rest, typing and draft pictures.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function phoneComposerChecks({ proto, app, local, openPage, fail, shots }) {
  proto(['add', 'composerfx', '--title', 'Phone composer', '--variants', 'A:Plain'])
  writeFileSync(join(app, 'src', 'protos', 'composerfx', 'A.tsx'), `export default function Page() {
    return <main style={{ padding: 24, minHeight: '100%', background: '#f4f4f6' }}><h1 style={{ fontSize: 24 }}>Workout</h1><button data-shoot="start" style={{ width: 300, height: 56, borderRadius: 28 }}>Start the workout</button></main>
  }
`)
  const page = await openPage(`${local}composerfx/A?theme=light&lang=he`, { width: 402, height: 874, phone: true })
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const measure = () => page.run(`(() => {
    const q = s => document.querySelector('[data-island] ' + s)
    const w = el => el ? Math.round(el.getBoundingClientRect().width) : -1
    const field = q('[data-shoot=whole-input]'), box = field?.parentElement
    const shown = el => !!el && el.getBoundingClientRect().height > 4 && getComputedStyle(el).visibility !== 'hidden' && el.closest('[inert]') === null
    return {
      bar: w(q('[data-shoot=whole-input]')?.closest('.flex.items-end')), box: w(box), field: field ? Math.round(field.getBoundingClientRect().height) : -1,
      select: w(q('[data-shoot=comment]')?.parentElement), count: w(q('[data-shoot=island-open]')),
      add: w(q('[data-shoot=whole-add]')?.parentElement), footAdd: shown(q('[data-shoot=whole-add-foot]')),
      footSelect: shown(q('[data-shoot=comment-foot]')), topCount: shown(q('[data-shoot=island-open-top]')),
    }
  })()`)
  try {
    await page.run(`new Promise(r => { const f = () => document.querySelector('[data-island] [data-shoot=whole-input]') ? r() : setTimeout(f, 50); f() })`)
    await wait(400)
    await page.screenshot(join(shots, 'phone-composer-rest.png'))
    const rest = await measure()
    const footButton = '[data-island] [data-shoot=whole-add-foot]'
    const edit = (command, value = '') => page.run(`document.execCommand(${JSON.stringify(command)}, false, ${JSON.stringify(value)})`)
    await page.run(`document.querySelector('[data-island] [data-shoot=whole-input]').focus()`)
    await wait(700)
    const disabledButton = await page.run(`(() => {
      const button = document.querySelector('${footButton}')
      if (!button?.disabled || button.closest('[inert]') || button.getBoundingClientRect().height < 30) return false
      window.composerSendButton = button
      return true
    })()`)
    if (!disabledButton) fail('focusing an empty composer should show a disabled Send button')
    await edit('insertText', 'א')
    const enabledButton = await page.run(`(() => {
      const button = document.querySelector('${footButton}')
      if (button !== window.composerSendButton || button.disabled) return false
      getComputedStyle(button).backgroundColor
      return button.getAnimations().some(animation => animation.transitionProperty === 'background-color')
    })()`)
    if (!enabledButton) fail('typing should enable and animate the same Send button')
    await edit('delete')
    if (!await page.run(`document.querySelector('${footButton}')?.disabled === true`)) fail('clearing text should disable Send again')
    await page.run(`(() => { const f = document.querySelector('[data-island] [data-shoot=whole-input]'); f.focus(); document.execCommand('insertText', false, 'כותב פה הרבה טקסט לנסות משהו. הכרטיס של התחלת האימון צריך להיות בולט יותר, והכותרת גדולה יותר. גם המספר של התרגילים קטן מדי וקשה לקרוא אותו בשמש. אולי לשים את כפתור ההפעלה בצד השני, איפה שהאגודל נמצא, ולבדוק איך זה נראה במצב כהה.') })()`)
    await wait(700)
    await page.screenshot(join(shots, 'phone-composer-typing.png'))
    const typing = await measure()
    await page.run(`document.activeElement?.blur()`)
    await wait(700)
    await page.screenshot(join(shots, 'phone-composer-draft.png'))
    const draft = await measure()
    if (typing.select !== 0 || typing.count !== 0 || typing.add !== 0) fail(`typing on a phone, the row's select button, Send and count should fold to nothing: ${JSON.stringify(typing)}`)
    if (typing.box < typing.bar - 20) fail(`typing on a phone, the box should take the bar's width: box ${typing.box} of ${typing.bar}`)
    if (typing.box <= rest.box + 80) fail(`typing should widen the box: ${rest.box} at rest, ${typing.box} typing`)
    if (!typing.footAdd || !typing.footSelect || !typing.topCount) fail(`typing on a phone, Select and Send should be in the box's foot and the count over it: ${JSON.stringify(typing)}`)
    if (typing.field <= 116) fail(`typing a long comment, the box should grow past 116 px: ${typing.field}`)
    if (draft.field > 40) fail(`a draft left at rest should fold to one line: ${draft.field} px`)
    if (draft.add < 36 || draft.select < 36 || draft.count < 36) fail(`a draft at rest has its select button, Send and count back in the row: ${JSON.stringify(draft)}`)
    if (draft.footAdd) fail('at rest, Send should leave the box\'s foot')
    // A real finger on the foot's add button: the box keeps its focus, so the foot stays and the draft is added.
    await page.run(`document.querySelector('[data-island] [data-shoot=whole-input]').focus()`)
    await wait(700)
    const at = await page.run(`(() => { const r = document.querySelector('[data-island] [data-shoot=whole-add-foot]')?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2] })()`)
    if (!at) fail('the foot has no add button after focusing a draft')
    await page.touch('touchStart', [at]); await page.touch('touchEnd', [])
    await wait(600)
    const after = await page.run(`(() => { const f = document.querySelector('[data-island] [data-shoot=whole-input]'); return { empty: !f.textContent.trim(), focused: document.activeElement === f } })()`)
    if (!after.empty) fail('a tap on the foot\'s add button did not add the draft')
    if (!after.focused) fail('a tap on the foot\'s add button took the focus from the box')
    // Emptied with a draft waiting, the foot's button is Send 1 (not only once the box is left).
    const footSend = await page.run(`(() => { const b = document.querySelector('${footButton}'); return b && { disabled: b.disabled, text: b.textContent.trim() } })()`)
    if (!footSend || footSend.disabled || !/1/.test(footSend.text)) fail(`with a draft waiting, the focused composer's foot should offer Send 1: ${JSON.stringify(footSend)}`)
    await page.screenshot(join(shots, 'phone-composer-foot-send.png'))
    const countAt = await page.run(`(() => { const r = document.querySelector('[data-shoot=island-open-top]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    await page.touch('touchStart', [countAt]); await page.touch('touchEnd', [])
    await wait(600)
    if (!await page.run(`document.querySelector('[data-shoot=island-open]')?.getAttribute('aria-expanded') === 'true'`)) fail('tapping the count while typing should open the comments list')
  } finally { page.close() }
}
