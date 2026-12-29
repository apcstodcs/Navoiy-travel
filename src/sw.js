// Работа без интернета. Страницы: сначала сеть, при плохой связи — сохранённая копия. Аудио и фото: сначала копия.
const VERSION = 'shell-/*VERSION*/', SHELL = /*SHELL*/[], KEEP = /*KEEP*/[], SMALL = /*SMALL*/{}
const abs = f => new URL(f, registration.scope).href

addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(VERSION)
  await c.addAll(SHELL.map(f => new Request(abs(f), { cache: 'reload' })))
  await skipWaiting()
})()))

addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== VERSION) await caches.delete(k)
  const keep = new Set(KEEP.map(abs)), media = await caches.open('media')
  for (const r of await media.keys()) if (!keep.has(r.url)) await media.delete(r)
  await clients.claim()
})()))

addEventListener('fetch', e => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || !u.href.startsWith(registration.scope)) return
  e.respondWith(e.request.mode === 'navigate' ? openPage(e.request, u) : file(e.request, u))
})

async function openPage(req, u) {
  // Табличка ведёт на /04, сохранена страница /04/
  const key = u.origin + u.pathname.replace(/index\.html$/, '').replace(/\/?$/, '/')
  const copy = await (await caches.open(VERSION)).match(key)
  if (!copy) return fetch(req)
  const net = fetch(req).then(r => r.status < 500 ? r : copy.clone())
  return Promise.race([net.catch(() => copy.clone()), new Promise(ok => setTimeout(() => ok(copy.clone()), 3000))])
}

async function file(req, u) {
  const hit = await caches.match(u.origin + u.pathname)
  if (!hit) {
    const r = await fetch(req).catch(async err => {
      // Большому экрану без интернета показываем сохранённый снимок поменьше
      const small = Object.keys(SMALL).find(f => abs(f) === u.href), copy = small && await caches.match(abs(SMALL[small]))
      if (copy) return copy
      throw err
    })
    if (r.status === 200 && u.pathname.includes('/img/') && KEEP.some(f => abs(f) === u.href)) (await caches.open('media')).put(u.href, r.clone())
    return r
  }
  // Safari просит аудио по частям и без ответа 206 его не играет
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') ?? '')
  if (!m) return hit
  const b = await hit.blob()
  const start = m[1] ? +m[1] : Math.max(0, b.size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], b.size - 1) : b.size - 1
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${b.size}` } })
  return new Response(b.slice(start, end + 1), { status: 206, headers: { 'Content-Type': hit.headers.get('Content-Type') ?? 'audio/mpeg', 'Content-Range': `bytes ${start}-${end}/${b.size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' } })
}
