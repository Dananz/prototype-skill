// Live controls exercise the same React/Vue host registry used by the desktop and phone shell.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export async function tweaksChecks({ proto, app, local, openPage, fail, shots = process.env.PROTO_TWEAKS_SHOTS || '' }) {
  proto(['add', 'tweaks-check', '--title', 'Tweaks checks', '--variants', 'A:Editor,B:Other variant,C:No controls'])
  for (const id of ['A', 'B']) writeFileSync(join(app, 'src/protos/tweaks-check', `${id}.tsx`), `
import { useState } from 'react'
import { useTweaks } from '../../tweaks'
import { useHints } from '../../hints'
export default function Variant() {
  const [accent, setAccent] = useState('${id === 'A' ? '#4f46e5' : '#047857'}')
  const [state, setState] = useState('Full')
  const [long, setLong] = useState(false)
  const [region, setRegion] = useState('North')
  const [city, setCity] = useState('City 1')
  useHints([{kind:'try',text:'Check the project controls'}])
  useTweaks([
    {id:'accent',label:'Accent color ${id}',kind:'color',value:accent,defaultValue:'${id === 'A' ? '#4f46e5' : '#047857'}',set:setAccent},
    {id:'state',previewOnly:true,label:'Content state ${id}',kind:'select',value:state,defaultValue:'Full',options:['Full','Empty','Loading','Error'],set:setState},
    {id:'long',previewOnly:true,label:'Long text ${id}',kind:'toggle',value:long,defaultValue:false,set:setLong},
    {id:'region',label:'Region ${id}',kind:'select',value:region,defaultValue:'North',options:['North','South','East','International workspace with a long label'],set:setRegion},
    {id:'city',label:'City ${id}',kind:'select',value:city,defaultValue:'City 1',options:Array.from({length:40},(_,n)=>'City '+(n+1)),set:setCity},
  ])
  return <main className="flex h-full flex-col items-start p-8" data-tweak-demo="${id}" data-state={state} data-accent={accent} data-long={long} data-region={region} data-city={city} style={{color:accent}}>
    <h1 data-tweak="state">{state === 'Empty' ? 'No projects yet' : state === 'Loading' ? 'Loading projects' : state === 'Error' ? 'Projects could not load' : long ? 'A very long project title that wraps across several lines' : 'Your projects'}</h1>
    <button type="button" data-tweak="long" data-preview-footer className="mt-auto" onClick={() => setLong(!long)}>Preview footer</button>
  </main>
}`)
  writeFileSync(join(app, 'src/protos/tweaks-check', 'C.tsx'), `export default function Plain(){return <main className="h-full p-8" data-no-tweaks>No quick controls</main>}`)
  const assert = (ok, why) => { if (!ok) fail(`tweaks: ${why}`) }
  const wait = ms => new Promise(r => setTimeout(r, ms))
  const until = async (page, expression, why) => {
    for (const end = Date.now() + 6000; Date.now() < end; await wait(50)) if (await page.run(expression)) return
    fail(`tweaks: ${why}`)
  }
  const click = (page, selector) => page.run(`document.querySelector(${JSON.stringify(selector)})?.click()`)
  const design = key => `window.__protoDesign()?.querySelector('[data-tweak-demo]')?.getAttribute('data-${key}')`
  const checkToggle = async (page, panel) => {
    const row = `document.querySelector('${panel} [data-tweak=long]')`
    const input = `${row}.querySelector('[role=switch]')`
    const position = `((r) => [r.x, r.y].join(','))(${input}.getBoundingClientRect())`
    const start = await page.run(position)
    for (const on of [true, false]) {
      await click(page, `${panel} [data-tweak-input=long]`)
      await until(page, `${design('long')} === '${on}' && ${input}.checked === ${on}`, 'toggle did not update the design')
      await until(page, `!!${row}.querySelector('[aria-label="Changed"]') === ${on}`, 'toggle dot did not track the default')
      assert(await page.run(position) === start, 'toggle moved when its value changed')
      assert(await page.run(`!${row}.querySelector('[data-tweak-reset]')`), 'toggle has a redundant reset button')
    }
  }
  const drawer = 'document.querySelector("[data-tweaks-drawer]")'
  const stage = 'document.querySelector("[data-layers]")'
  const drawerFits = `${drawer}?.offsetHeight > 100 && Math.abs(${drawer}.offsetHeight - parseFloat(${drawer}.style.height)) <= 1 && Math.abs(${stage}.getBoundingClientRect().bottom - ${drawer}.getBoundingClientRect().top) <= 1`
  const touchAt = async (page, x, y) => {
    await page.touch('touchStart', [[x, y]])
    await wait(60)
    await page.touch('touchEnd', [])
  }
  const page = await openPage(`${local}tweaks-check/A`)
  try {
    await until(page, `!!document.querySelector('[data-bar] [data-act="open:tweaks"]')`, 'desktop bar has no Tweaks button for declared controls')
    assert(await page.run(`!!document.querySelector('[data-bar] [data-act="open:tweaks"] [data-tweaks-dot]')`), 'the Tweaks button does not say the design has tweaks')
    if (shots) { await page.appearance('dark'); await wait(300); await page.screenshot(join(shots, 'button-rest-dark.png'), { x: 1080, y: 0, width: 360, height: 70 }); await page.appearance('light') }
    assert(await page.run(`!document.querySelector('[data-hint="tab:tweaks"]')`), 'Tweaks is still a side panel tab on desktop')
    await click(page, '[data-bar] [data-act="open:tweaks"]')
    await until(page, `(()=>{const p=document.querySelector('[data-tweaks-pop]');if(!p||p.hidden||!p.querySelector('[data-tweak=state]'))return false;const r=p.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0})()`, 'desktop Tweaks popover did not open under its button')
    assert(await page.run(`(async()=>{const {tweaks}=await import('/shell/tweaks.ts');const {hints}=await import('/shell/hints.ts');const host=window.__protoDesign();if(!host || host.ownerDocument===document)return false;window.__pendingTweaks={host,fields:tweaks.of(host),hints:hints.of(host)};tweaks.drop(host);hints.drop(host);return true})()`), 'delayed registry check needs an active device frame')
    await until(page, `!document.querySelector('[data-bar] [data-act="open:tweaks"]') && !document.querySelector('[data-tweak-body] [data-tweak]')`, 'pending frame registration exposes stage controls that cannot receive writes')
    await page.run(`(async()=>{const {tweaks}=await import('/shell/tweaks.ts');const {hints}=await import('/shell/hints.ts');const p=window.__pendingTweaks;hints.set(p.host,p.hints);tweaks.set(p.host,p.fields);delete window.__pendingTweaks})()`)
    await until(page, `!!document.querySelector('[data-tweak-body] [data-tweak=state]')`, 'controls did not return when the device frame registered')
    await checkToggle(page, '[data-tweak-body]')
    await click(page, '[data-tweak-body] [data-tweak=state] [data-tweak-option=Empty]')
    await until(page, `${design('state')} === 'Empty'`, 'state did not update the active design in its device frame')
    await until(page, `!!document.querySelector('[data-tweak-reset=state]') && !document.querySelector('[data-tweak-reset=all]').disabled`, 'preview state cannot be reset')
    assert(await page.run(`!!document.querySelector('[data-bar] [data-act="open:tweaks"] [data-tweaks-dot]') && !document.querySelector('[data-tweak-marker], [data-options-send], [data-option-dot]')`), 'preview state was counted as a design choice')
    await click(page, '[data-tweak-body] [data-tweak=accent] [data-tweak-option="#be123c"]')
    await until(page, `${design('accent')} === '#be123c'`, 'color preset did not update the design')
    await click(page, '[data-tweak-body] [data-tweak-input=long]')
    await until(page, `${design('long')} === 'true'`, 'toggle did not update the design')
    await until(page, `document.querySelector('[data-bar] [data-act="open:tweaks"]').textContent.trim().endsWith('1')`, 'only the accent should count as changed')
    await click(page, '[data-tweak-body] [data-tweak-reset=state]')
    await until(page, `${design('state')} === 'Full'`, 'per-control reset failed')
    assert(await page.run(`${design('accent')} === '#be123c' && ${design('long')} === 'true'`), 'single reset changed unrelated controls')
    // Even four choices use the stepper when their labels would stack as an open list.
    assert(await page.run(`!!document.querySelector('[data-tweak-body] [data-tweak=region] [data-tweak-step=next]')`), 'four choices with a long label should use the stepper')
    await click(page, '[data-tweak-body] [data-tweak=region] [data-tweak-step=prev]')
    await until(page, `${design('region')} === 'International workspace with a long label'`, 'previous did not wrap to the last option')
    await until(page, `document.querySelector('[data-tweak-body] [data-tweak-count=region]')?.textContent === '4/4'`, 'the counter did not follow the step')
    await click(page, '[data-tweak-body] [data-tweak=region] [data-tweak-step=next]')
    await until(page, `${design('region')} === 'North'`, 'next did not wrap to the first option')
    if (await page.run(`document.querySelector('[data-tweaks-pop]').hidden`)) await click(page, '[data-bar] [data-act="open:tweaks"]')
    await until(page, `!document.querySelector('[data-tweaks-pop]').hidden`, 'Tweaks did not open for the arrow keys')
    await page.run(`dispatchEvent(new KeyboardEvent('keydown',{key:document.dir==='rtl'?'ArrowLeft':'ArrowRight',bubbles:true,cancelable:true}))`)
    await until(page, `${design('region')} === 'South' && location.pathname === '/tweaks-check/A'`, 'the arrow key did not step the select while Tweaks was open')
    await page.run(`(()=>{const b=document.querySelector('[data-tweak-body] [data-tweak-input=region]');const r=b.getBoundingClientRect(),o={bubbles:true,cancelable:true,composed:true,button:0,buttons:1,clientX:r.x+r.width/2,clientY:r.y+r.height/2,pointerType:'mouse',isPrimary:true};b.dispatchEvent(new PointerEvent('pointerdown',o));b.dispatchEvent(new MouseEvent('mousedown',o));b.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('mouseup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('click',{...o,buttons:0}))})()`)
    await until(page, `!!document.querySelector('[data-tweak-list=region] [data-tweak-option="International workspace with a long label"]')`, 'the list did not open')
    await click(page, '[data-tweak-list=region] [data-tweak-option="International workspace with a long label"]')
    await until(page, `${design('region')} === 'International workspace with a long label'`, 'choosing in the list did not update')
    // A long list scrolls inside its popup and stays on the screen.
    await page.run(`(()=>{const b=document.querySelector('[data-tweak-body] [data-tweak-input=city]');const r=b.getBoundingClientRect(),o={bubbles:true,cancelable:true,composed:true,button:0,buttons:1,clientX:r.x+r.width/2,clientY:r.y+r.height/2,pointerType:'mouse',isPrimary:true};b.dispatchEvent(new PointerEvent('pointerdown',o));b.dispatchEvent(new MouseEvent('mousedown',o));b.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('mouseup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('click',{...o,buttons:0}))})()`)
    await until(page, `!!document.querySelector('[data-tweak-list=city] [data-tweak-option="City 40"]')`, 'the long list did not open')
    await wait(300)
    const scroll = await page.run(`(()=>{const p=document.querySelector('[data-tweak-list=city]'),l=p.querySelector('[data-tweak-scroll]'),r=p.getBoundingClientRect();const before=l.scrollTop;l.scrollTop=9999;return JSON.stringify({overflow:l.scrollHeight>l.clientHeight+20,moved:l.scrollTop>before,inside:r.top>=0&&r.bottom<=innerHeight,h:Math.round(r.height)})})()`)
    if (shots) await page.screenshot(join(shots, 'tweaks-long-list.png'))
    assert(/"overflow":true,"moved":true,"inside":true/.test(scroll), `a long list does not scroll inside the screen: ${scroll}`)
    await page.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`)
    await until(page, `!document.querySelector('[data-tweak-list=city]:not([data-closed])') && !document.querySelector('[data-tweaks-pop]').hidden`, 'Escape did not close only the long list')
    if (shots) {
      await page.appearance('dark'); await wait(300)
      await page.run(`(()=>{const b=document.querySelector('[data-tweak-body] [data-tweak-input=region]');const r=b.getBoundingClientRect(),o={bubbles:true,cancelable:true,composed:true,button:0,buttons:1,clientX:r.x+r.width/2,clientY:r.y+r.height/2,pointerType:'mouse',isPrimary:true};b.dispatchEvent(new PointerEvent('pointerdown',o));b.dispatchEvent(new MouseEvent('mousedown',o));b.dispatchEvent(new PointerEvent('pointerup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('mouseup',{...o,buttons:0}));b.dispatchEvent(new MouseEvent('click',{...o,buttons:0}))})()`)
      await wait(400); await page.screenshot(join(shots, 'tweaks-list-dark.png'))
      await page.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`); await wait(300)
      await page.screenshot(join(shots, 'tweaks-open-dark.png'))
      await page.appearance('light'); await wait(300); await page.screenshot(join(shots, 'tweaks-open-light.png'))
    }
    await click(page, '[data-tweak-body] [data-tweak-reset=all]')
    await until(page, `${design('accent')} === '#4f46e5' && ${design('long')} === 'false' && ${design('region')} === 'North'`, 'reset all did not restore declared defaults')
    await click(page, '[data-tweak-body] [data-tweak=state] [data-tweak-option=Empty]')
    await until(page, `${design('state')} === 'Empty'`, 'A did not change before switching variants')
    await page.run(`location.hash='/tweaks-check/B'`)
    await until(page, `${design('accent')} === '#047857' && document.querySelector('[data-tweak-body]').textContent.includes('Content state B')`, 'variant controls or defaults leaked')
    await click(page, '[data-tweak-body] [data-tweak=state] [data-tweak-option=Error]')
    await until(page, `${design('state')} === 'Error'`, 'B did not receive its own write')
    await page.run(`location.hash='/tweaks-check/C'`)
    await until(page, `!!window.__protoDesign()?.querySelector('[data-no-tweaks]') && !document.querySelector('[data-bar] [data-act="open:tweaks"]')`, 'undeclared desktop variant exposes Tweaks')
    await page.run(`location.hash='/tweaks-check'`)
    await until(page, `!document.querySelector('[data-bar] [data-act="open:tweaks"]')`, 'overview still exposes one variant’s controls')
  } finally { page.close() }
  const phone = await openPage(`${local}tweaks-check/A`, { width: 360, height: 800, phone: true })
  try {
    await until(phone, '!!document.querySelector("[data-pill-bar] [data-act=tweaks]")', 'mobile dock has no Tweaks button')
    assert(await phone.run('document.querySelector("[data-pill-bar]").getBoundingClientRect().right <= innerWidth'), 'dock overflows a 360px phone')
    await click(phone, '[data-pill-bar] [data-act=tweaks]')
    await until(phone, '!!document.querySelector("[data-tweaks-drawer]") && document.querySelector("[data-tweaks-drawer]").getBoundingClientRect().bottom <= document.querySelector("[data-pill-bar]").getBoundingClientRect().top', 'mobile drawer does not end above the dock')
    await until(phone, drawerFits, 'mobile preview still extends behind the drawer')
    await checkToggle(phone, '[data-tweaks-drawer]')
    await click(phone, '[data-tweaks-drawer] [data-tweak=state] [data-tweak-option=Empty]')
    await until(phone, `${design('state')} === 'Empty'`, 'phone control did not update the design')
    await until(phone, `!!document.querySelector('[data-tweaks-drawer] [data-tweak-reset=state]') && !!document.querySelector('[data-pill-bar] [data-act=tweaks] [data-tweaks-dot]') && document.querySelector('[data-tweaks-head]').textContent.includes('Change this preview')`, 'the phone counted a preview as a change')
    // A long list opens over the drawer by touch, scrolls, and a tap on an option keeps the drawer.
    const tap = async sel => {
      const [x, y] = JSON.parse(await phone.run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()`))
      await touchAt(phone, x, y)
    }
    await tap('[data-tweaks-drawer] [data-tweak-input=city]')
    await until(phone, `!!document.querySelector('[data-tweak-list=city]:not([data-closed]) [data-tweak-option="City 40"]')`, 'the long list did not open by touch on a phone')
    await wait(300)
    const fit = await phone.run(`(()=>{const p=document.querySelector('[data-tweak-list=city]'),r=p.getBoundingClientRect(),l=p.querySelector('[data-tweak-scroll]');return JSON.stringify({inside:r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth,overflow:l.scrollHeight>l.clientHeight})})()`)
    if (shots) await phone.screenshot(join(shots, 'tweaks-phone-list.png'))
    assert(fit === '{"inside":true,"overflow":true}', `the phone list does not fit and scroll: ${fit}`)
    await tap('[data-tweak-list=city] [data-tweak-option="City 7"]')
    await until(phone, `${design('city')} === 'City 7' && !!document.querySelector('[data-tweaks-drawer]')`, 'choosing in the phone list did not update or closed the drawer')
    if (shots) { await wait(400); await phone.screenshot(join(shots, 'tweaks-phone-drawer.png')) }
    const direct = '[data-tweaks-drawer] [data-tweak-send=city]'
    await until(phone, `!!document.querySelector('${direct}:enabled') && !document.querySelector('[data-tweak-send=state]')`, 'phone Send did not distinguish a choice from a preview')
    await until(phone, `(() => {
      const b = document.querySelector('${direct}'), r = b.getBoundingClientRect()
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })()`, 'the changed field left its Send below the phone drawer')
    await tap(direct)
    await until(phone, `document.querySelector('${direct}:disabled')?.textContent.includes('Sent')`, 'phone did not acknowledge the choice')
    await click(phone, '[data-tweaks-close]')
    await until(phone, '!document.querySelector("[data-tweaks-drawer]") && document.activeElement === document.querySelector("[data-pill-bar] [data-act=tweaks]")', 'View preview did not close or restore focus')
    await click(phone, '[data-pill-bar] [data-act=tweaks]')
    await until(phone, '!!document.querySelector("[data-tweaks-drawer]")', 'drawer did not reopen')
    assert(await phone.run(`${design('state')} === 'Empty'`), 'closing the drawer lost values')
    await phone.run(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`)
    await until(phone, '!document.querySelector("[data-tweaks-drawer]")', 'Escape did not dismiss')
    assert(await phone.run(`location.pathname === '/tweaks-check/A'`), 'Escape navigated away')
    await click(phone, '[data-pill-bar] [data-act=tweaks]')
    await until(phone, '!!document.querySelector("[data-tweaks-drawer]")', 'drawer did not reopen before navigation')
    await phone.run(`location.hash='/tweaks-check/B'`)
    await until(phone, '!document.querySelector("[data-tweaks-drawer]") && '+design('accent')+` === '#047857'`, 'navigation left the previous drawer active')
    await phone.run(`location.hash='/tweaks-check/C'`)
    await until(phone, `!!window.__protoDesign()?.querySelector('[data-no-tweaks]') && !document.querySelector('[data-pill-bar] [data-act=tweaks]')`, 'undeclared phone variant exposes Tweaks')
  } finally { phone.close() }
  proto(['add', 'tweaks-phone-check', '--title', 'Phone Tweaks checks', '--kind', 'phone', '--variants', 'A:Editor,B:Other variant'])
  for (const id of ['A', 'B']) writeFileSync(join(app, 'src/protos/tweaks-phone-check', `${id}.tsx`), readFileSync(join(app, 'src/protos/tweaks-check', `${id}.tsx`)))
  const phoneKind = await openPage(`${local}tweaks-phone-check/A`)
  try {
    await until(phoneKind, `!!document.querySelector('[data-bar] [data-act="open:tweaks"]')`, 'phone-kind desktop bar has no Tweaks button')
    await click(phoneKind, '[data-bar] [data-act="open:tweaks"]')
    await until(phoneKind, `!document.querySelector('[data-tweaks-pop]').hidden`, 'phone-kind desktop Tweaks popover did not open')
    await phoneKind.run(`location.hash='/tweaks-phone-check/B'`)
    await until(phoneKind, `window.__protoDesign()?.querySelector('[data-tweak-demo]')?.getAttribute('data-tweak-demo') === 'B' && document.querySelector('[data-tweak-body]').textContent.includes('Content state B')`, 'phone-kind navigation did not finish registering controls')
  } finally { phoneKind.close() }
  const mobileFrame = await openPage(`${local}tweaks-phone-check/A`, { width: 390, height: 844, phone: true })
  try {
    const frame = 'document.querySelector("[data-layers] [data-phone]")'
    const frameWidth = `${frame}.getBoundingClientRect().width`
    const previewHeight = `${stage}.clientHeight`
    const footer = 'document.querySelector("[data-layers] [data-preview-footer]")'
    await until(mobileFrame, `!!${footer} && !!document.querySelector('[data-pill-bar] [data-act=tweaks]')`, 'phone preview did not mount')
    const [width, height] = JSON.parse(await mobileFrame.run(`JSON.stringify([${frameWidth}, ${previewHeight}])`))
    await click(mobileFrame, '[data-pill-bar] [data-act=tweaks]')
    await until(mobileFrame, drawerFits, 'phone preview still extends behind the drawer')
    assert(await mobileFrame.run(`Math.abs(${frameWidth} - ${width}) <= 1`), 'the phone preview zoom changed when the drawer opened')
    const halfHeight = await mobileFrame.run(previewHeight)
    await click(mobileFrame, '[data-tweaks-handle]')
    await until(mobileFrame, `(${drawerFits}) && ${previewHeight} < ${halfHeight} - 60`, 'expanding the drawer did not resize the preview')
    await click(mobileFrame, '[data-tweaks-handle]')
    await until(mobileFrame, `(${drawerFits}) && Math.abs(${previewHeight} - ${halfHeight}) <= 2`, 'collapsing the drawer did not restore preview space')
    const y = await mobileFrame.run(`Math.floor(${stage}.getBoundingClientRect().bottom - 30)`)
    // The gutter scrolls the shell's preview independently of a phone design's own scrollers.
    await mobileFrame.touch('touchStart', [[16, y]])
    for (let d = 20; d <= 240; d += 20) {
      await mobileFrame.touch('touchMove', [[16, y - d]])
      await wait(15)
    }
    await mobileFrame.touch('touchEnd', [])
    if (shots) { await wait(450); await mobileFrame.screenshot(join(shots, 'tweaks-phone-scroll.png')) }
    await until(mobileFrame, `${footer}.getBoundingClientRect().bottom <= ${drawer}?.getBoundingClientRect().top`, 'a swipe did not bring the phone preview footer above the drawer')
    const [x, fy] = JSON.parse(await mobileFrame.run(`(()=>{const b=${footer}.getBoundingClientRect();return JSON.stringify([b.x+b.width/2,b.y+b.height/2])})()`))
    await touchAt(mobileFrame, x, fy)
    await until(mobileFrame, `${design('long')} === 'true' && !!${drawer}`, 'tapping the phone preview did not reach the design or dismissed Tweaks')
    const focused = `${drawer}.querySelector('[data-tweaks-close]')`
    await mobileFrame.run(`${focused}.focus({preventScroll:true})`)
    assert(await mobileFrame.run(`document.activeElement === ${focused}`), 'the drawer did not receive focus before the mouse press')
    const [mx, my] = JSON.parse(await mobileFrame.run(`(()=>{const b=${footer}.getBoundingClientRect();return JSON.stringify([b.x+b.width/2,b.y+b.height/2])})()`))
    assert(await mobileFrame.run(`document.elementFromPoint(${mx}, ${my}) === ${footer}`), 'the mouse press did not target the visible preview footer')
    await mobileFrame.press(mx, my)
    await until(mobileFrame, `${design('long')} === 'false'`, 'the mouse press did not reach the phone preview footer')
    assert(await mobileFrame.run(`document.activeElement === ${footer}`), 'the mouse press did not move focus into the preview')
    await until(mobileFrame, drawerFits, 'moving focus from Tweaks into the phone preview dismissed the drawer')
    // A swipe starting in the shell header is outside the preview, but is still a scroll gesture.
    const headerY = await mobileFrame.run(`document.querySelector('[data-bar]').getBoundingClientRect().bottom - 8`)
    await mobileFrame.touch('touchStart', [[195, headerY]])
    await mobileFrame.touch('touchMove', [[195, headerY - 15]])
    await mobileFrame.touch('touchMove', [[195, headerY - 30]])
    await mobileFrame.touch('touchEnd', [])
    assert(await mobileFrame.run(`document.querySelector('[data-pill-bar] [data-act=tweaks]').getAttribute('aria-expanded') === 'true'`), 'swiping outside the preview dismissed Tweaks')
    if (shots) await mobileFrame.screenshot(join(shots, 'tweaks-phone-preview-footer.png'))
    await click(mobileFrame, '[data-tweaks-close]')
    await until(mobileFrame, `!${drawer} && ${previewHeight} === ${height}`, 'closing the drawer did not restore the full preview')
  } finally { mobileFrame.close() }
  console.log('\nOK: Tweaks inspector and mobile dock drawer update, reset and scope controls')
}
