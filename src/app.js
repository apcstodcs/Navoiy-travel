const root = document.documentElement, base = new URL(root.dataset.root, location.href)
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)]
const now = () => root.dataset.l

let offline

// ---------- Язык ----------
function setLang(l) {
  // Тексты на разных языках разной длины: держим на месте раздел, который человек читает
  const mark = $$('main h2, main figure').filter(e => e.getBoundingClientRect().top < 120).at(-1)
  const was = mark?.getBoundingClientRect().top
  root.dataset.l = root.lang = l
  try { localStorage.setItem('lang', l) } catch {}
  $$('audio').forEach(a => a.pause())
  paint()
  if (mark) scrollBy(0, mark.getBoundingClientRect().top - was)
}
function paint() {
  $$('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === now()))
  // Длительность показываем сразу, но грузим сведения только для выбранного языка
  $$('audio').forEach(a => { if (a.parentElement.lang === now()) a.preload = 'metadata' })
  document.title = $('title').dataset[now()] ?? document.title
  offline?.()
}
$$('[data-lang]').forEach(b => b.addEventListener('click', () => setLang(b.dataset.lang)))

// ---------- Запись не открылась: объяснить, а не молчать ----------
$$('audio').forEach(a => a.addEventListener('error', () => { a.nextElementSibling.hidden = false }))

// ---------- Скачать гид ----------
if ('serviceWorker' in navigator && window.isSecureContext) {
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
    state.textContent = left.length ? ui.hint[l] : ui.saved[l]
    box.classList.toggle('done', !left.length)
    box.hidden = false
  }
  btn.addEventListener('click', async () => {
    if (busy) return
    busy = true
    btn.disabled = true
    const l = now(), all = wanted(l).length
    try {
      await navigator.serviceWorker.ready
      navigator.storage?.persist?.()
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
    btn.disabled = false
  })
  offline()
}
paint()
