const root=document.documentElement,base=new URL(root.dataset.root,location.href)
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)]
const now=()=>root.dataset.l,local=location.protocol==='file:'
const route=new URL(location.href).searchParams.get('route')
const nav=$$('[data-route]'),selected=nav.find(node=>node.dataset.route===route)||nav[0]
for (const n of nav) n.hidden=n!==selected
let offline
function setLang(l){
 const anchor=$$('.places li:not([hidden]),main h2,main figure').filter(el=>el.getBoundingClientRect().top<95).at(-1)
 const was=anchor?.getBoundingClientRect().top
 for(const a of $$('audio'))a.pause()
 root.dataset.l=root.lang=l
 const u=new URL(location.href)
 u.searchParams.set('lang',l)
 try{localStorage.setItem('lang',l)}catch{}
 try{history.replaceState(null,'',u.href)}catch{}
 paint()
 if(anchor)scrollBy(0,anchor.getBoundingClientRect().top-was)
}
function paint(){
 for(const b of $$('[data-lang]'))b.setAttribute('aria-pressed',b.dataset.lang===now())
 for(const a of $$('audio')) if(a.parentElement.lang===now())a.preload='metadata'
 document.title=$('title').dataset[now()]||document.title
 for(const a of $$('a[href]')){
   const u=new URL(a.href)
   if(a.getAttribute('href').startsWith('#')||!u.href.startsWith(base.href))continue
   if(local&&u.pathname.endsWith('/'))u.pathname+='index.html'
   u.searchParams.set('lang',now())
   a.href=u.href
 }
 if($('#find')) {
   const input=$('#find')
   input.placeholder=input.dataset[now()]
   input.setAttribute('aria-label',input.placeholder)
 }
 offline?.()
}
for (const b of $$('[data-lang]')) b.onclick=()=>setLang(b.dataset.lang)
const time=x=>Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0')
for(const a of $$('audio')){
 const el=a.parentElement,controls=el.querySelector('.controls'),button=el.querySelector('.play'),bar=el.querySelector('input'),clock=el.querySelector('small'),msg=el.querySelector('.noaudio')
 const paintTime=()=>{
   if(!Number.isFinite(a.duration))return
   bar.max=a.duration;bar.value=a.currentTime
   clock.textContent=time(a.currentTime)+' / '+time(a.duration)
 }
 const state=()=>{
   button.classList.toggle('playing',!a.paused)
   button.setAttribute('aria-label',a.paused?button.dataset.play:button.dataset.pause)
 }
 a.onerror=()=>msg.hidden=false
 a.onplaying=()=>msg.hidden=true
 a.controls=false;a.hidden=true;controls.hidden=false
 button.onclick=async()=>{
   if(!a.paused){a.pause();return}
   if(a.error)a.load()
   try{await a.play()}catch(err){if(err.name!=='AbortError')msg.hidden=false}
 }
 bar.oninput=()=>{if(a.readyState)a.currentTime=Number(bar.value)}
 a.onloadedmetadata=a.ontimeupdate=a.ondurationchange=paintTime
 a.onpause=a.onplay=a.onended=state
 paintTime()
}
const box=$('#lightbox')
for(const dialog of $$('dialog')){
 dialog.querySelector('button.dismiss').onclick=()=>dialog.close()
 dialog.onclick=e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close()}
}
for(const b of $$('[data-dialog]')){
 b.onclick=()=>{
   const target=document.getElementById(b.dataset.dialog)
   b.closest('dialog')?.close()
   target.showModal();target.scrollTop=0
 }
}
for(const b of $$('.zoom')){
 b.onclick=()=>{
   const image=box.querySelector('img')
   image.onerror=()=>{image.onerror=null;image.src=b.querySelector('img').currentSrc}
   image.src=b.dataset.src
   box.querySelector('figcaption').replaceChildren(...[...b.nextElementSibling.childNodes].map(n=>n.cloneNode(true)))
   box.showModal()
 }
}
if($('#find')){
 const q=$('#find'),list=$$('.places li'),categories=$$('[data-kind]')
 const norm=t=>t.toLocaleLowerCase().replace(/[‘’'ʻʼ`]/g,'').replaceAll('ё','е').replaceAll(' ',' ').trim()
 const texts=list.map(li=>norm([...li.querySelectorAll('[data-t]')].map(el=>el.textContent).join(' ')))
 const u=new URL(location.href)
 let filter=categories.find(b=>b.dataset.kind===u.searchParams.get('cat'))?.dataset.kind||'all'
 q.value=u.searchParams.get('q')||''
 const apply=(save=true)=>{
   let count=0
   const v=norm(q.value)
   list.forEach((li,i)=>{
     const match=/^0*\d+$/.test(v)?Number(li.dataset.number)===Number(v):texts[i].includes(v)
     li.hidden=!match||filter!=='all'&&li.dataset.category!==filter
     if(!li.hidden)count++
   })
   categories.forEach(b=>b.setAttribute('aria-pressed',b.dataset.kind===filter))
   $('#amount').textContent=count
   $('#empty').hidden=count!==0
   if(save){
     const u=new URL(location.href)
     if(filter==='all')u.searchParams.delete('cat');else u.searchParams.set('cat',filter)
     if(q.value)u.searchParams.set('q',q.value);else u.searchParams.delete('q')
     try{history.replaceState(null,'',u.href)}catch{}
   }
 }
 for(const b of categories)b.onclick=()=>{filter=b.dataset.kind;apply()}
 q.oninput=()=>apply()
 q.onkeydown=e=>{if(e.key==='Enter'&&$('.places li:not([hidden])'))$('.places li:not([hidden]) a').click()}
 apply(false)
}

// ---------- Скачать гид ----------
if (!local && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(new URL('sw.js', base)).then(() => $('#save') && setup()).catch(() => {})
}
async function setup() {
  const btn = $('#save'), state = $('#state'), box = $('#offline')
  const ui = TEXT // подставляет build.mjs из ui.json
  const list = await fetch(new URL('media.json', base)).then(r => r.json()).catch(() => null)
  if (!list) return
  let busy = false
  const wanted = l => [...list.files.all, ...list.files[l]].map(f => new URL(f, base).href)
  const missing = async l => {
    const c = await caches.open('media'), have = new Set((await c.keys()).map(r => r.url))
    return wanted(l).filter(u => !have.has(u))
  }
  offline = async () => {
    if (busy) return
    const l = now(), left = await missing(l)
    if (l !== now() || busy) return
    $('#size').textContent = `(${(list.bytes[l] / 1048576).toLocaleString('ru', { maximumFractionDigits: 1 })} ${ui.mb[l]})`
    btn.hidden = !left.length
    box.dataset.language = l
    state.textContent = left.length ? ui.hint[l] : ui.saved[l]
    box.classList.toggle('done', !left.length)
    box.hidden = false
  }
  btn.addEventListener('click', async () => {
    if (busy) return
    busy = true
    document.querySelectorAll("[data-lang]").forEach(el=>el.disabled=true)
    btn.disabled = true
    state.setAttribute("aria-busy","true")
    const l = now(), all = wanted(l).length
    try {
      await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(reject,20000))])
      navigator.storage?.persist?.().catch(()=>{})
      const c = await caches.open('media'), left = await missing(l)
      let done = all - left.length
      const step = () => { state.textContent = `${ui.saving[l]}: ${done} / ${all}` }
      step()
      const next = async () => { for (let u; (u = left.shift());) { await c.add(u); done++; step() } }
      await Promise.all([next(), next(), next()])
      busy = false
      await offline()
    } catch {
      busy = false
      state.textContent = ui.fail[l]
    }
    state.removeAttribute("aria-busy")
    btn.disabled = false
    document.querySelectorAll("[data-lang]").forEach(el=>el.disabled=false)
  })
  offline()
}
paint()

