// Просмотр сайта на этом компьютере: http://localhost:8080
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
const dir = path.join(import.meta.dirname, 'dist')
const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', mp3: 'audio/mpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json', txt: 'text/plain; charset=utf-8', xml: 'text/xml' }
const csp = fs.readFileSync(path.join(dir, '_headers'), 'utf8').match(/Content-Security-Policy: (.*)/)[1]
http.createServer((q, r) => {
  let u
  try { u = decodeURIComponent(q.url.split('?')[0]) } catch { r.writeHead(400).end(); return }
  if(u.includes('\0')) {r.writeHead(400).end();return}
  let f = path.join(dir, path.normalize(u)), code = 200
  if (!f.startsWith(dir)) { r.writeHead(403).end(); return }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
    if (!u.endsWith('/')) { r.writeHead(308, { Location: q.url.split('?')[0] + '/' + q.url.slice(q.url.split('?')[0].length) }).end(); return }
    f = path.join(f, 'index.html')
  }
  if (!fs.existsSync(f)) { f = path.join(dir, '404.html'); code = 404 }
  const b = fs.readFileSync(f), h = { 'Content-Type': types[f.split('.').pop()] ?? 'application/octet-stream', 'Content-Security-Policy': csp, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' }
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '')
  if (m && code === 200) {
    const s = +m[1], e = Math.min(m[2] ? +m[2] : b.length - 1, b.length - 1)
    r.writeHead(206, { ...h, 'Content-Range': `bytes ${s}-${e}/${b.length}`, 'Content-Length': e - s + 1 }).end(b.subarray(s, e + 1))
  } else r.writeHead(code, { ...h, 'Content-Length': b.length }).end(b)
}).listen(process.env.PORT ?? 8080, '127.0.0.1', () => console.log('Откройте http://localhost:' + (process.env.PORT ?? 8080)))
