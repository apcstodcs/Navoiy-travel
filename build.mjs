// Сборка сайта: content/ + media/ + src/ → dist/. Запуск: npm run build
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const sharp=require('sharp')
const qrcode=require('./src/qrcode.cjs')

const ROOT = import.meta.dirname
const OUT = path.join(ROOT, 'dist')
const LANGS = ['uz', 'kk', 'ru']
const read = f => fs.readFileSync(path.join(ROOT, f))
const json = f => {
  try { return JSON.parse(read(f)) } catch (e) { fail(`Файл ${f} повреждён: ${e.message}`); return null }
}
const errors = [], notes = []
const fail = m => errors.push(m)

// ---------- 1. Чтение и проверка ----------
const ui = json('src/ui.json')
const site = json('content/sayt.json')
const domain = (process.env.SITE_DOMAIN ?? json('domain.json')?.domain ?? '').trim()
  .replace(/^https?:\/\//, '').replace(/\/+$/, '')
if (domain && !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)) fail(`domain.json: «${domain}» не похоже на адрес сайта`)

const mediaFile = p => p ? path.join(ROOT, p.replace(/^\/+/, '')) : ''
const hasFile = p => p && path.resolve(mediaFile(p)).startsWith(path.join(ROOT, 'media') + path.sep) && fs.existsSync(mediaFile(p))
const isLink = u => !u || /^https?:\/\/\S+$/.test(u)

const places = fs.readdirSync(path.join(ROOT, 'content/mesta')).filter(f => f.endsWith('.json')).map(f => {
  const p = json('content/mesta/' + f)
  if (!p) return null
  const at = `Место ${p.number ?? f}`
  if (!Number.isInteger(p.number) || p.number < 1 || p.number > 99) fail(`${f}: номер должен быть целым числом от 1 до 99`)
  if (String(p.number) !== f.replace('.json', '')) fail(`${f}: внутри указан номер ${p.number}. Номер места менять нельзя, он напечатан на табличке`)
  if (!p.published) return null
  for (const l of LANGS) {
    for (const [k, label] of [['name', 'название'], ['short', 'краткое описание'], ['text', 'текст']])
      if (!p[k]?.[l]?.trim()) fail(`${at}: не заполнено поле «${label}» (${ui.langs[l]})`)
    const a = p.audio?.[l]
    if (!a) notes.push(`${at}: нет записи (${ui.langs[l]})`)
    else if (!hasFile(a)) fail(`${at}: не найден файл записи ${a}`)
    else {
      const b = fs.readFileSync(mediaFile(a))
      if (!(b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0))) fail(`${at}: ${a} — это не MP3`)
    }
  }
  if (!hasFile(p.photo?.file)) fail(`${at}: не найдена фотография ${p.photo?.file ?? ''}`)
  if (!['foto', 'risunok', 'ii'].includes(p.photo?.kind)) fail(`${at}: не указано, что на изображении (фото, рисунок, ИИ)`)
  if (p.photo?.kind === 'foto' && !p.photo.author?.trim()) fail(`${at}: укажите автора фотографии`)
  if (!isLink(p.photo?.link) || !isLink(p.source)) fail(`${at}: ссылка должна начинаться с https://`)
  if(!p.audio)p.audio={}
  if(p.bridge&&!Object.values(p.bridge).some(Boolean))delete p.bridge
  p.chapters ??= []; p.chapterSources ??= []
  if (p.chapters.length) {
    for (const l of LANGS) if (Object.values(p.bridge||{}).some(Boolean) && !p.bridge[l]?.trim()) fail(`${at}: не заполнен переход к продолжению (${ui.langs[l]})`)
    if (!p.source && !p.chapterSources.length) fail(`${at}: укажите хотя бы один источник для продолжения`)
  }
  for (const u of p.chapterSources) if (!u || !isLink(u)) fail(`${at}: источник должен начинаться с https://`)
  p.chapters.forEach((c, i) => {
    const n = `${at}, глава ${i + 1}`, g = c.photo?.file ? c.photo : (c.photo = null)
    for (const l of LANGS) if (!c.title?.[l]?.trim() || !c.text?.[l]?.trim()) fail(`${n}: заполните заголовок и текст (${ui.langs[l]})`)
    if (!g) return
    if (!hasFile(g.file)) fail(`${n}: не найден файл ${g.file}`)
    if (!['foto', 'risunok', 'ii'].includes(g.kind)) fail(`${n}: не указано, что на изображении (фото, рисунок, ИИ)`)
    if (g.kind === 'foto' && !g.author?.trim()) fail(`${n}: укажите автора фотографии`)
    if (!isLink(g.link)) fail(`${n}: ссылка должна начинаться с https://`)
    for (const l of LANGS) if (!g.caption?.[l]?.trim()) fail(`${n}: нет подписи к фото (${ui.langs[l]})`)
  })
  if(p.area&&!Object.values(p.area).some(Boolean))delete p.area
  for(const c of p.chapters){if(c.stop&&!LANGS.every(l=>c.stop[l]?.trim()))delete c.stop}
  if(p.area)for(const l of LANGS)if(!p.area[l]?.trim())fail(at+' · area '+l)
  const { lat, lng } = p.map ?? {}
  if(p.map?.query && (Number(lat)||Number(lng))) fail(at+' · Выберите либо поиск по названию, либо точку')
  // Границы с запасом вокруг Навоийской области ловят перепутанные широту и долготу
  if (!p.map?.query?.trim() && !(lat > 38.5 && lat < 44 && lng > 61 && lng < 68.5)) fail(`${at}: точка ${lat}, ${lng} не попадает в Навоийскую область. Проверьте широту и долготу`)
  return p
}).filter(Boolean).sort((a, b) => a.number - b.number)

const byNumber = new Map(places.map(p => [p.number, p]))
if (!places.length) fail('Нет ни одного опубликованного места')
for (const k of ['title', 'lead', 'about']) for (const l of LANGS) if (!site?.[k]?.[l]?.trim()) fail(`Настройки сайта: не заполнено «${k}» (${ui.langs[l]})`)
if (!hasFile(site?.cover)) fail('Настройки сайта: не найдена обложка')
const routes = (site?.routes ?? []).map(r => {
  for (const l of LANGS) if (!r.name?.[l]?.trim() || !r.text?.[l]?.trim()) fail(`Маршрут «${r.name?.ru ?? ''}»: заполните название и описание (${ui.langs[l]})`)
  const stops = (r.stops ?? []).map(Number)
  const missing = stops.filter(n => !byNumber.has(n))
  if (missing.length) notes.push(`Маршрут «${r.name?.ru}»: не показаны места ${missing.join(', ')} (не опубликованы)`)
  return { ...r, stops: stops.filter(n => byNumber.has(n)) }
}).filter(r => r.stops.length > 1)

if (errors.length) {
  console.error('\nСайт НЕ собран. Исправьте:\n' + errors.map(e => ' • ' + e).join('\n') + '\n')
  process.exit(1)
}

// ---------- 2. Файлы ----------
// Clean only the generated output folder. Never follow a redirected dist folder.
if (fs.existsSync(OUT)) {
  if (fs.lstatSync(OUT).isSymbolicLink() || fs.realpathSync(OUT) !== path.join(fs.realpathSync(ROOT),'dist')) throw Error('Unexpected output directory')
  fs.rmSync(OUT,{recursive:true,force:true})
}
const write = (f, data) => { const p = path.join(OUT, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data) }
const hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 10)
const sizes = {}
// Имя с отпечатком содержимого: заменили файл — сменился адрес, старая копия не застрянет у туриста
const put = (dir, name, ext, buf) => { const f = `${dir}/${name}.${hash(buf)}.${ext}`; write(f, buf); sizes[f] = buf.length; return f }
const image = async (file, name, w, h, quality = 80) => {
  const { data, info } = await sharp(mediaFile(file)).rotate()
    .resize(w, h, { fit: h ? 'cover' : 'inside', withoutEnlargement: !h }).webp({ quality }).toBuffer({ resolveWithObject: true })
  return { src: put('img', name, 'webp', data), w: info.width, h: info.height }
}
// Два размера: телефону и офлайн-гиду хватает 1200 точек, большому экрану нужен полный снимок
const photo = async (file, name) => {
  const big = await image(file, name, 2000)
  return { ...big, small: big.w > 1200 ? await image(file, name + 'm', 1200, undefined, 75) : big }
}
for (const p of places) {
  p.id = String(p.number).padStart(2, '0')
  p.big = await photo(p.photo.file, p.id)
  p.thumb = await image(p.photo.file, p.id + 's', 480, 360)
  // Глава с фотографией начинает новый разворот, главы без фотографии продолжают предыдущий
  p.spreads = []
  for (const c of p.chapters) {
    if (c.photo) c.photo.img = await photo(c.photo.file, `${p.id}-${p.spreads.length + 2}`)
    if (!p.chapters.some(x => x.photo) || p.chapters.length<=2 || c.photo || !p.spreads.length) p.spreads.push({ photo: c.photo, items: [] })
    p.spreads.at(-1).items.push(c)
  }
  p.mp3 = {}
  for (const l of LANGS) if (p.audio[l]) p.mp3[l] = put('audio', `${p.id}-${l}`, 'mp3', fs.readFileSync(mediaFile(p.audio[l])))
}
const cover = await image(site.cover, 'cover', 720, 900)
const fonts = fs.readdirSync(path.join(ROOT, 'src/fonts')).filter(f => f.endsWith('.woff2'))
for (const f of fs.readdirSync(path.join(ROOT, 'src/fonts'))) write('fonts/' + f, read('src/fonts/' + f))
const css = put('assets', 'site', 'css', Buffer.from(read('src/site.css').toString().replaceAll('url(fonts/', 'url(../fonts/')))
const langJs = put('assets', 'lang', 'js', read('src/lang.js'))
const text = { mb: ui.mb, hint: ui.saveHint, saving: ui.saving, saved: ui.saved, fail: ui.saveFail }
const appJs = put('assets', 'app', 'js', Buffer.from(`const TEXT = ${JSON.stringify(text)}\n${read('src/app.js')}`))
const icon = read('src/icon.svg')
write('icon.svg', icon)
for (const s of [180, 192, 512]) write(`icon-${s}.png`, await sharp(icon, { density: 400 }).resize(s, s).png().toBuffer())

// ---------- 3. Страницы ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const tidy = s => esc(String(s).trim().replace(/[ʻʼ`]/g, '‘').replace(/(?<=^|[\s«(])([а-яё]{1,2}) /giu, '$1\u00a0'))
// Текст на всех языках сразу; нужный показывает CSS. Без JavaScript видны все три.
const tri = (o, tag = 'span', attr = '') => LANGS.map(l => `<${tag} lang="${l}" data-t${attr}>${tidy(typeof o === 'function' ? o(l) : o[l])}</${tag}>`).join('')
const days = n => l => l === 'uz' ? `${n} kun` : l === 'kk' ? `${n} күн`
  : `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'день' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? 'дня' : 'дней'}`

function page({ depth = 0, title, desc, body, cls = '', robots = '', canonical = '', og = '' }) {
  const up = '../'.repeat(depth), full = LANGS.map(l => ` data-${l}="${tidy(title[l])}"`).join('')
  return `<!doctype html>
<html lang="uz" data-root="${up || './'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title${full}>${tidy(title.uz)}</title>
<meta name="description" content="${tidy(desc.uz)}">
<meta name="theme-color" content="#075c58">${robots ? '\n<meta name="robots" content="noindex">' : ''}${domain && !robots ? `
<link rel="canonical" href="https://${domain}/${canonical}">
<meta property="og:title" content="${tidy(title.uz)}">
<meta property="og:description" content="${tidy(desc.uz)}">
<meta property="og:image" content="https://${domain}/${og}">` : ''}
<link rel="icon" href="${up}icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}icon-180.png">
<link rel="manifest" href="${up}manifest.webmanifest">
<link rel="stylesheet" href="${up}${css}">
<script src="${up}${langJs}"></script>
<script src="${up}${appJs}" defer></script>
</head>
<body class="${cls}">
<header class="top"><a class="brand" href="${up || './'}"><img src="${up}icon.svg" width="34" height="34" alt=""><b>Navoiy Travel</b></a>${cls === 'place' ? `
<a class="back" href="${up}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 3 2 11.6l1.4 1.5L5 11.7V21h5.5v-6h3v6H19v-9.3l1.6 1.4 1.4-1.5z"/></svg>${tri(ui.home)}</a>` : ''}
<div class="langs" role="group" aria-label="Til / Тіл / Язык">${LANGS.map(l => `<button type="button" lang="${l}" data-lang="${l}" aria-pressed="false" aria-label="${ui.langs[l]}">${{ uz: 'O‘z', kk: 'Қаз', ru: 'Рус' }[l]}</button>`).join('')}</div></header>
${body}
</body>
</html>
`
}
const credit = ph => {
  const lic = { 'CC BY-SA 4.0': 'https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 2.0': 'https://creativecommons.org/licenses/by-sa/2.0/', 'CC BY 2.0': 'https://creativecommons.org/licenses/by/2.0/', 'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/', 'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/', 'CC BY-SA 3.0': 'https://creativecommons.org/licenses/by-sa/3.0/', CC0: 'https://creativecommons.org/publicdomain/zero/1.0/' }[ph.license]
  const who = ph.link ? `<a href="${esc(ph.link)}">${esc(ph.author)}</a>` : esc(ph.author)
  return `${tri(ui[ph.kind])}${who ? ': ' + who : ''}${ph.license ? `, ${lic ? `<a href="${lic}">${esc(ph.license)}</a>` : esc(ph.license)}` : ''}${ph.edited ? ', ' + tri(ui.edited) : ''}`
}

const img = (i, more = '') => `<img${more} ${i.small.src === i.src ? '' : `srcset="../${i.small.src} 1200w, ../${i.src} ${i.w}w" sizes="(min-width: 1160px) 580px, (min-width: 760px) 52vw, 100vw" `}src="../${i.src}" width="${i.w}" height="${i.h}" alt="">`

const host = u => esc(new URL(u).hostname.replace(/^(www|en)\./, ''))

const paraList = t => tidy(t).split(/\n+/).map(x => `<p>${x}</p>`).join('\n')
const paras = o => LANGS.map(l => `<div lang="${l}" data-t>${paraList(o[l])}</div>`).join('\n')

const labels = (ru,uz,kk) => ({ru,uz,kk})
const cats={all:labels('Все','Barchasi','Барлығы'),arch:labels('Архитектура','Me’morchilik','Сәулет'),history:labels('История','Tarix','Тарих'),nature:labels('Природа','Tabiat','Табиғат'),culture:labels('Культура','Madaniyat','Мәдениет')}
const mark = path => `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`
const arrow=mark('<path d="M9 6l6 6-6 6"/>')
const pin=mark('<path d="M12 22C9 18 4 14 4 10a8 8 0 1 1 16 0c0 4-5 8-8 12Z"/><circle cx="12" cy="10" r="2.6"/>')
const targets=labels('Поиск по названию или номеру','Nom yoki raqam bilan qidirish','Атауы не нөмірі бойынша іздеу')
const tools=`<div class="catalog-top"><div><h2>${tri(ui.places)} <span id="amount" aria-live="polite">${places.length}</span></h2></div>
<label class="lookup">${mark('<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>')}<input type="search" id="find" autocomplete="off" ${LANGS.map(l=>'data-'+l+'="'+tidy(targets[l])+'"').join(' ')} aria-label="${tidy(targets.uz)}"></label></div>
<div class="categories">${Object.entries(cats).map(([v,t])=>`<button type="button" data-kind="${v}" aria-pressed="${v==='all'}">${tri(t)}</button>`).join('')}</div>
<p hidden id="empty">${tri(labels('Мест не найдено. Попробуйте другое название.','Joy topilmadi. Boshqa nomni kiriting.','Орын табылмады. Басқа атауды енгізіңіз.'))}</p>`
const fig=(ph,i,more='')=>`<figure><button type="button" class="zoom" data-src="../${i.src}">${img(i,more)}<span class="enlarge">${mark('<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>')}</span><span class="sr">${tri(labels('Увеличить','Kattalashtirish','Үлкейту'))}</span></button><figcaption>${ph.caption?tri(ph.caption)+' · ':''}${credit(ph)}</figcaption></figure>`
const pages = {}
pages['index.html'] = page({
  title: Object.fromEntries(LANGS.map(l => [l, `${site.title[l]} | Navoiy Travel`])), desc: site.lead, cls: 'home', og: cover.src,
  body: `<main>
<svg width="0" height="0" class="defs" aria-hidden="true"><clipPath id="arch" clipPathUnits="objectBoundingBox"><path d="M0 1V.44C0 .22 .24 .13 .5 0C.76 .13 1 .22 1 .44V1Z"/></clipPath></svg>
<section class="hero"><div class="gate"><img src="${cover.src}" width="${cover.w}" height="${cover.h}" alt=""></div>
<div class="intro"><div class="eyebrow">${places.length} ${tri(labels('мест','maskan','орын'))} <i></i> ${tri(labels('3 языка','3 til','3 тіл'))}</div>
<h1>${tri(site.title)}</h1><p>${tri(site.lead)}</p>
<div class="actions"><a class="btn" href="#mesta">${tri(labels('Выбрать место','Joy tanlash','Орын таңдау'))} ${arrow}</a>${routes.length?`<a class="route-link" href="#routes">${tri(ui.routes)}</a>`:''}</div>
<div class="offline" id="offline" hidden><button id="save" type="button">${mark('<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>')}${tri(ui.save)} <span id="size"></span></button><p id="state" role="status">${tri(ui.saveHint)}</p></div>
</div></section>
<section class="wrap" id="mesta">${tools}
<ol class="places">${places.map(p=>`<li data-number="${p.number}" data-category="${p.category||'history'}"><a href="${p.id}/"><img src="${p.thumb.src}" width="480" height="360" alt="" loading="lazy"><b class="num">${p.id}</b><div><small>${tri(p.area||cats[p.category]||ui.places)}</small><h3>${tri(p.name)}</h3><p>${tri(p.short)}</p></div></a></li>`).join('\n')}</ol></section>
${routes.length?`<section class="band" id="routes"><div class="wrap"><h2>${tri(ui.routes)}</h2><div class="routes">${routes.map((r,i)=>`<article id="r${i+1}"><p class="days">${tri(days(r.days))}</p><h3>${tri(r.name)}</h3>
<ol>${r.stops.map(n=>{const p=byNumber.get(n);return `<li><a href="${p.id}/?route=${i+1}"><b class="num">${p.id}</b>${tri(p.name)}${arrow}</a></li>`}).join('')}</ol><p>${tri(r.text)}</p></article>`).join('')}</div><p class="note">${tri(ui.routeNote)}</p></div></section>`:''}</main>
<footer class="wrap"><h2>${tri(ui.about)}</h2><p>${tri(site.about)}</p></footer>`
})
function pathNav(p,prev,next,r=0,it=null){
 const item=(obj,left)=>`<a href="../${obj.id}/${r?'?route='+r:''}"><small>${tri(left?labels('Назад','Avvalgi','Алдыңғы'):ui.next)}</small><span><b class="num">${obj.id}</b>${tri(obj.name)}</span></a>`
 return `<div data-route="${r}" ${r?'hidden':''}>
 ${it?`<div class="itinerary"><a href="../#r${r}">${tri(it.name)}</a> · ${it.stops.indexOf(p.number)+1} / ${it.stops.length}</div>`:''}
 <nav class="walk">${prev?item(prev,true):`<a href="../#${it?'r'+r:'mesta'}">← ${tri(it?ui.routes:ui.all)}</a>`}
 ${next?item(next,false):`<a href="../#${it?'r'+r:'mesta'}">${tri(it?labels('Завершить маршрут','Yo‘nalishni yakunlash','Бағытты аяқтау'):ui.all)} →</a>`}</nav></div>`
}
places.forEach((p,i)=>{
 const mapUrl='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(p.map.query||[p.map.lat,p.map.lng].join(','))
 const links=[...new Set([p.source,...p.chapterSources].filter(Boolean))]
 const more=[...new Set(p.related||[])].filter(v=>Number(v)!==p.number).map(n=>byNumber.get(Number(n))).filter(Boolean)
 const stopLabel=p.number===5&&p.spreads.length===4?labels('Четыре остановки','To‘rtta bekat','Төрт аялдама'):labels('Что посмотреть','Nimalarni ko‘rish mumkin','Нені көруге болады')
 const close=`<button class="dismiss" type="button"><span aria-hidden="true">×</span><span class="sr">${tri(labels('Закрыть','Yopish','Жабу'))}</span></button>`
 const audio=LANGS.map(l=>`<div lang="${l}" data-t class="sound">${p.mp3[l]?`<audio preload="none" controls src="../${p.mp3[l]}" aria-label="${tidy(p.name[l])}"></audio>
 <div class="controls" hidden><button type="button" class="play" aria-label="${tidy(ui.listen[l])}" data-play="${tidy(ui.listen[l])}" data-pause="${tidy(ui.pause[l])}">${mark('<path d="M6 4v16l14-8Z" fill="currentColor"/>')}${mark('<path stroke-width="4" d="M8 5v14M16 5v14"/>')}</button>
 <div class="track"><div><b>${tidy(l==='uz'&&[10,25,28].includes(p.number)?'Qisqa audio':ui.intro[l])}</b><small>0:00</small></div><input type="range" min="0" max="1" step=".05" value="0" aria-label="${tidy(ui.position[l])}"></div></div><p hidden class="noaudio">${tidy(ui.audioOffline[l])}</p>`:`<p class="noaudio">${tidy(ui.noAudio[l])}</p>`}</div>`).join('')
 pages[p.id+'/index.html']=page({
  depth:1,title:Object.fromEntries(LANGS.map(l=>[l,p.name[l]+' | Navoiy Travel'])),desc:p.short,cls:'place',canonical:p.id+'/',og:p.big.src,
  body:`<main class="detail">
   <section class="feature">
   ${fig(p.photo,p.big)}
   <div class="headline"><div class="place-row"><div><b class="num">${p.id}</b>${tri(p.area||ui.places)}</div><a href="${mapUrl}" rel="noopener" target="_blank">${pin}${tri(p.map.query?labels('Найти на карте','Xaritadan izlash','Картадан іздеу'):labels('На карте','Xaritada','Картада'))}</a></div>
   <h1>${tri(p.name)}</h1></div>
   <div class="info"><p class="lead">${tri(p.short)}</p>${audio}
   <details><summary>${tri(labels('Текст вступления','Kirish matni','Кіріспе мәтіні'))}</summary>${paras(p.text)}${p.bridge?paras(p.bridge):''}</details>
   ${p.map.approx&&!p.map.query?`<p class="mini">${tri(labels('Точка на карте примерная','Xaritada taxminiy joy','Картадағы орны шамамен берілген'))}</p>`:''}
   ${p.unesco?`<p class="heritage">${tri(ui.unesco)}</p>`:''}</div></section>
   <section class="stories"><h2>${tri(stopLabel)}</h2><div class="steps">
   ${p.spreads.map((s,j)=>{const c=s.items[0];return `<button class="step" type="button" aria-haspopup="dialog" data-dialog="part${j}">${s.photo?`<img src="../${s.photo.img.small.src}" alt="" loading="lazy">`:`<span class="chapter-art art${j}">0${j+1}</span>`}
    <span class="stepbody">${tri(c.stop||c.title)}<small>${tri(c.stop?c.title:(s.items[1]?.title||ui.more))}</small></span>${arrow}</button>
    <dialog id="part${j}" aria-labelledby="sub${j}">${close}${s.photo?fig(s.photo,s.photo.img,' loading="lazy"'):''}<article>${s.items.map((c,k)=>`<h2 ${k?'':'id="sub'+j+'"'}>${tri(c.title)}</h2>${paras(c.text)}`).join('')}${j+1<p.spreads.length?`<button type="button" class="readnext" data-dialog="part${j+1}">${tri(p.spreads[j+1].items[0].title)} ${arrow}</button>`:''}</article></dialog>`}).join('')}
   ${more.length?`<h3 class="also">${tri(labels('Другие места','Boshqa maskanlar','Басқа орындар'))}</h3>${more.map(q=>`<a class="step" href="../${q.id}/"><img alt="" loading="lazy" src="../${q.thumb.src}"><span class="stepbody">${tri(q.name)}<small>${q.id} · ${tri(q.area||ui.places)}</small></span>${arrow}</a>`).join('')}`:''}
   </div></section>
   <div class="footpath"><a href="../#mesta">← ${tri(ui.all)}</a><a href="../#routes">${tri(ui.routes)}</a></div>
   ${pathNav(p,places[i-1],places[i+1])}${routes.map((r,j)=>{const ix=r.stops.indexOf(p.number);return ix<0?'':pathNav(p,byNumber.get(r.stops[ix-1]),byNumber.get(r.stops[ix+1]),j+1,r)}).join('')}
   <details class="refs"><summary>${tri(ui.sources)}</summary>${links.map(u=>`<a href="${esc(u)}" rel="noopener" target="_blank">${host(u)} ${u.includes('/en/')?'· EN':u.includes('/uz/')?'· UZ':u.includes('/ru/')?'· RU':''} ↗</a>`).join('')}</details>
   <dialog id="lightbox">${close}<img alt=""><figcaption></figcaption></dialog>
   </main>`
 })
})

pages['404.html'] = page({ title: ui.notFound, desc: ui.notFound, robots: 1, body: `<main class="wrap lost"><h1>${tri(ui.notFound)}</h1><p><a class="btn" href="/">${tri(ui.all)}</a></p></main>` })
  .replace(/(href|src)="(?!https?:|\/|#)(\.\/)?/g, '$1="/').replace('data-root="./"', 'data-root="/"')

// Страница редактора: инструкция, готовность, таблички для печати
const qr = n => {
  const q = qrcode(0, 'Q'); q.addData(`https://${domain}/${n}`); q.make()
  const c = q.getModuleCount(); let d = ''
  for (let y = 0; y < c; y++) for (let x = 0; x < c; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`
  return `<svg class="qr" viewBox="0 0 ${c + 8} ${c + 8}" role="img" aria-label="QR ${n}"><path fill="#fff" d="M0 0h${c + 8}v${c + 8}H0z"/><path d="${d}"/></svg>`
}
const ok = (v, yes = 'есть', no = 'нет') => `<td class="${v ? 'y' : 'n'}">${v ? yes : no}</td>`
const askPhotos = places.flatMap(p => [p.photo, ...p.chapters.map(c => c.photo)].filter(x => x?.permission === false)
  .map(x => `${p.number}. ${tidy(p.name.ru)}: ${tidy(x.caption.ru)} <a href="${esc(x.link)}">${esc(x.author)}</a>`))
const signs = places.map(p => `<section class="sign"><header><b>${p.number}</b><div><h2 lang="uz">${tidy(p.name.uz)}</h2><p lang="kk">${tidy(p.name.kk)}</p><p lang="ru">${tidy(p.name.ru)}</p></div></header>
${domain ? qr(p.id) : '<div class="qr none">QR-код появится после подключения домена</div>'}
<ul><li lang="uz">${tidy(ui.scan.uz)}</li><li lang="kk">${tidy(ui.scan.kk)}</li><li lang="ru">${tidy(ui.scan.ru)}</li></ul><footer>${domain ? `${domain}/${p.id}` : 'Navoiy Travel'}</footer></section>`).join('\n')
pages['redaktor/index.html'] = page({
  depth: 1, robots: 1, cls: 'editor', title: { uz: 'Редактору', kk: 'Редактору', ru: 'Редактору' }, desc: { uz: 'Служебная страница' },
  body: `<main class="wrap noprint" lang="ru">${read('src/redaktor.html')}
<h2>Готовность мест</h2><div class="scroll"><table><thead><tr><th>Место</th><th colspan="3">Запись</th><th colspan="3">Текст вычитан</th><th>Точка проверена</th><th>Изображение</th></tr>
<tr><th></th>${['Ўз/O‘z', 'Қаз', 'Рус', 'Ўз/O‘z', 'Қаз', 'Рус'].map(x => `<th>${x.replace('Ўз/', '')}</th>`).join('')}<th></th><th></th></tr></thead><tbody>
${places.map(p => `<tr><th>${p.number}. ${tidy(p.name.ru)}</th>${LANGS.map(l => ok(p.mp3[l])).join('')}${LANGS.map(l => ok(p.checked?.[l], 'да')).join('')}${ok(p.checked?.map, 'да')}${ok(p.photo.kind === 'foto', 'фото', { risunok: 'рисунок', ii: 'ИИ' }[p.photo.kind])}</tr>`).join('\n')}
</tbody></table></div>
${askPhotos.length ? `<h2>Фото, на которые нужно разрешение</h2><p>Эти снимки взяты из официальных каналов, свободной лицензии у них нет. Получите согласие канала до публикации, затем удалите в файле места строку "permission": false.</p><ul>${askPhotos.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
<h2>Таблички для печати</h2><p>${domain ? 'Нажмите Ctrl+P. Печатаются только таблички, по одной на лист A5. Перед тиражом распечатайте одну и отсканируйте её телефоном.' : 'Домен ещё не подключён, поэтому QR-кодов нет. Печатать таблички рано.'}</p></main>
<div class="signs">${signs}</div>`
})
for (const [f, h] of Object.entries(pages)) write(f, h)

// ---------- 4. Офлайн, служебные файлы ----------
const photos = places.flatMap(p => [p.big, ...p.spreads.filter(s => s.photo).map(s => s.photo.img)])
const media = { all: [...new Set(photos.map(i => i.small.src))], ...Object.fromEntries(LANGS.map(l => [l, places.map(p => p.mp3[l]).filter(Boolean)])) }
const bytes = Object.fromEntries(LANGS.map(l => [l, [...media.all, ...media[l]].reduce((s, f) => s + sizes[f], 0)]))
write('media.json', JSON.stringify({ files: media, bytes }))
const shell = ['./','icon-192.png','icon-180.png','icon-512.png', ...places.map(p => p.id + '/'), 'media.json', 'manifest.webmanifest', 'icon.svg', css, langJs, appJs, cover.src, ...places.map(p => p.thumb.src), ...fonts.map(f => 'fonts/' + f)]
const keep = [...media.all, ...LANGS.flatMap(l => media[l])]
const swBody = read('src/sw.js').toString().replace('/*SHELL*/[]', JSON.stringify(shell)).replace('/*KEEP*/[]', JSON.stringify(keep))
  .replace('/*SMALL*/{}', JSON.stringify(Object.fromEntries(photos.filter(i => i.small.src !== i.src).map(i => [i.src, i.small.src]))))
write('sw.js', swBody.replace('/*VERSION*/', hash(Buffer.from(swBody + Object.values(pages).join('')))))
write('manifest.webmanifest', JSON.stringify({ name: 'Navoiy Travel', short_name: 'Navoiy', start_url: './', scope: './', display: 'standalone', background_color: '#ffffff', theme_color: '#075c58', icons: [192, 512].map(s => ({ src: `icon-${s}.png`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any maskable' })) }))
write('robots.txt', `User-agent: *\nAllow: /\n${domain ? `Sitemap: https://${domain}/sitemap.xml\n` : ''}`)
if (domain) write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', ...places.map(p => p.id + '/')].map(u => `<url><loc>https://${domain}/${u}</loc></url>`).join('')}</urlset>\n`)
const forever = '\n  Cache-Control: public, max-age=31536000, immutable'
write('_headers', `/*
  Content-Security-Policy: default-src 'self'; img-src 'self' data:; base-uri 'self'; form-action 'none'; frame-ancestors 'self'; object-src 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
/sw.js
  Cache-Control: no-cache
/audio/*${forever}
/img/*${forever}
/assets/*${forever}
`)

if (notes.length) console.log('Обратите внимание:\n' + notes.map(n => ' • ' + n).join('\n'))
console.log(`Готово: ${places.length} мест, ${routes.length} маршрута(ов). Гид для скачивания: ${LANGS.map(l => `${l} ${(bytes[l] / 1048576).toFixed(1)} МБ`).join(', ')}. ${domain ? 'Домен: ' + domain : 'Домен не задан, QR-коды не созданы.'}`)
