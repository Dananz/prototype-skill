// The owner reads local and shared feedback together. Stub only the transport in this
// isolated session so these layout and pointer checks never need a live share account.
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { commentsKey } from './comments-key.mjs'

export async function conversationActionsChecks({ proto, app, local, openPage, fail }) {
  const evidence = process.env.PROTO_IMAGE_EVIDENCE
  const phase = process.env.PROTO_IMAGE_EVIDENCE_PHASE || 'after'
  proto(['add', 'feedback', '--title', 'Feedback', '--variants', 'A:Comments'])
  writeFileSync(join(app, 'src/protos/feedback/A.tsx'), 'export default function Page(){return <main/>}')
  const pause = ms => new Promise(r => setTimeout(r, ms))
  const send = async text => {
    const response = await fetch(local + '__proto/comments', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ comments: [{ route: 'feedback/A', text }] }),
    })
    if (!response.ok) fail('Could not seed comments: ' + response.status)
    return (await response.json()).sent
  }
  const texts = ['Keep only the icon. Show it only on hover.\n\nAnd animate it in.', 'Can I reply while the comment is in progress?', 'Put this on the left side.']
  const batches = [await send(texts[0]), null, await send(texts[2])]
  proto(['inbox'])
  proto(['reply',batches[2]+'/1','Grouped Send and status icons on the left.','--done','--as','codex'])
  batches[1] = await send(texts[1])
  for (const [lang, theme, width, height] of [['he','dark',1550,970], ['en','light',390,844], ['he','dark',320,740]]) {
    const phone = width < 640
    const prefix = phase + '-' + width
    const at = new Date().setHours(17,32,0,0)
    const items = texts.map((text, i) => ({
      id: 'local' + i, proto: 'feedback', variant: 'A', n: i+1, target: {whole:true}, at:at-i*60000,
      body:[text], tags:[], sent:{batch:batches[i],i:1}
    }))
    const comments = ['אפשר להוסיף את המחיר הכולל ליד המחיר לאורח?', 'Can we sort the vendors by price?', 'https://example.test/' + 'a'.repeat(110)].map((body, i)=>({
      id:'shared'+i, share:{id:'demo'}, author:{login:'reviewer',name:i===2?'ExtremelyLongName'.repeat(10):i?'Sam Green':'Noa Levi',provider:'google'},
      body,created_at:Date.now()-3600000,variant:'feedback/A',version:2,status:i===2?'done':'new',changed:i===2,
      target:null, owner_reply:i?'':'כן, הוספתי את שניהם לטבלה.'
    }))
    const init = `localStorage.setItem('${commentsKey(app)}',JSON.stringify({items:${JSON.stringify(items)}}))
      localStorage.setItem('proto-island', JSON.stringify({listW:440,listH:710}))
      const realFetch=window.fetch
      window.fetch=async (url,...args)=>{
        if(url==='/__proto/share/comments')return Response.json({comments:${JSON.stringify(comments)},new:2,dismissed:0})
        return realFetch(url,...args)
      }`
    const p = await openPage(local+'feedback/A?theme='+theme+'&lang='+lang,{width,height,phone,init,errors:true})
    const check = (ok,why) => { if(!ok)fail(prefix+' '+why+' '+p.errors().join('\n')) }
    const find = sel => p.run(`document.querySelector('${sel}')?.getBoundingClientRect().toJSON()`)
    const click = sel => p.run(`document.querySelector('${sel}')?.click()`)
    const capture = async name => {
      if(!evidence)return
      const bounds = await find('[data-island][data-open]')
      const clip = !phone && bounds ? { x:Math.floor(bounds.x-8),y:Math.floor(bounds.y-8),width:456,height:Math.ceil(bounds.height+16) } : undefined
      await p.screenshot(join(evidence,prefix+'-'+name+'.png'),clip)
    }
    try {
      await click('[data-shoot=island-open][aria-expanded=false]')
      await pause(700)
      if(phone){await click('[data-comment-drawer-handle]');await pause(450)}
      check(await find('[data-link-body]'),'no shared feedback')
      check(await find('[data-comment=local0]'),'no local feedback')
      check(await find('[data-comment=local2] [data-shoot=comment-reply]'),'no response')
      const scroll = selector => p.run(`(() => {
        const el=document.querySelector('${selector}'), area=el.closest('.pt-scroll')
        area.scrollTop += el.getBoundingClientRect().y-area.getBoundingClientRect().y-38
      })()`)
      await scroll('[data-comment=local0]')
      await pause(250)
      await capture('list')
      if (phase!=='before') {
        check(await p.run("getComputedStyle(document.querySelector('[data-link-send]')).pointerEvents==='none'"), 'idle Send is clickable')
        if(!phone) {
          await p.run("document.querySelector('[data-link-hide]').focus()")
          await pause(150)
          check(await p.run("getComputedStyle(document.activeElement.parentElement).opacity==='1'"),'keyboard did not reveal toolbar')
          await p.run("document.activeElement.blur()")
          await pause(150)
        }
      }
      await scroll('[data-link-card=shared0]')
      await pause(250)
      const card = await find('[data-link-card=shared0]')
      if(phone){await p.touch('touchStart',[[card.x+60,card.y+44]]);await p.touch('touchEnd',[])}
      else await p.hover(card.x+60,card.y+44)
      await pause(250)
      await capture('hover')
      if (phase!=='before') check(await p.run("getComputedStyle(document.querySelector('[data-link-hide]').parentElement).opacity==='1'"),'hidden toolbar')
      await click('[data-link-reply]')
      await pause(220)
      await capture('reply')
      if (phase==='before') continue
      check(await p.run("document.activeElement.matches('[data-link-reply-box]')"), 'public reply did not get focus')
      await p.key('Escape')
      await pause(150)

      check(!await find('[data-link-editor]'), 'Escape did not close public reply')
      const top = (await find('[data-link-card=shared1]')).y
      await click('[data-link-select]')
      await pause(100)
      check((await find('[data-link-card=shared1]')).y===top,'selection moved the next bubble')
      check(await find('[data-link-send-many]'),'no selection action')
      await click('[data-link-select]')
      await click('[data-link-toggle]')
      check(!await p.run("!!document.querySelector('[data-link-card]')?.getClientRects().length"),'collapse left cards visible')
      await click('[data-link-toggle]')
      await pause(220)
      check(await p.run("[...document.querySelectorAll('.pt-scroll')].every(el=>el.scrollWidth<=el.clientWidth+1)"),'horizontal overflow')
      await scroll('[data-comment=local0]')
      await pause(200)
      const mine = await find('[data-comment=local0] .pt-bubble')
      if(phone){await p.touch('touchStart',[[mine.x+20,mine.y+34]]);await p.touch('touchEnd',[])}
      else await p.hover(mine.x+20,mine.y+34)
      await pause(200)
      await capture('working')
      const exposed = await p.run(`[...document.querySelectorAll('.pt-toolbar')].filter(el => getComputedStyle(el).pointerEvents==='auto').map(el => el.closest('.pt-conversation').outerHTML.slice(0,130))`)
      check(exposed.length===1, 'expected only one active toolbar: '+JSON.stringify(exposed))
      check(await p.run("getComputedStyle(document.querySelector('[data-comment=local0] [data-shoot=comment-answer]')).pointerEvents==='auto'"), 'no reply on working comment')
      await click('[data-comment=local0] [data-shoot=comment-answer]')
      await pause(200)
      check(await find('[data-shoot=focus-thread] [contenteditable=true]'),'missing in-progress reply editor')
      if(width===320){
        await p.run(`(() => {
          const field = document.querySelector('[data-shoot=focus-thread] [contenteditable=true]')
          field.focus()
          field.textContent = 'Also check the header'
          field.dispatchEvent(new Event('input', {bubbles:true}))
        })()`)
        await pause(100)
        await click('[data-shoot=comment-answer-send]')
        await pause(500)
        check(await p.run(`JSON.parse(localStorage.getItem('${commentsKey(app)}')).items.some(i=>i.re?.batch==='${batches[0]}' && i.sent)`),'follow-up did not join the working thread')
      }
    } finally {p.close()}
  }
  console.log('OK: hover, tap, keyboard, public reply, bulk selection and follow-up during work')
}
