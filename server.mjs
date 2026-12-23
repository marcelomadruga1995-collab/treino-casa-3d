import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('./dist', import.meta.url))
const PORT = Number(process.env.PORT || 8080)
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bin': 'application/octet-stream',
}

const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0]
  const safePath = normalize(decodeURIComponent(urlPath)).replace(/^(\.\.(\/|\\|$))+/, '')
  let filePath = join(ROOT, safePath === '/' ? 'index.html' : safePath)

  if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(ROOT, 'index.html')
  }

  const stat = statSync(filePath)
  const ext = extname(filePath).toLowerCase()
  const mime = MIME[ext] || 'application/octet-stream'
  const cacheControl = ext === '.bin' || ext === '.jpg' ? 'public, max-age=31536000, immutable' : 'no-cache'

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(stat.size),
    'Cache-Control': cacheControl,
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(filePath).pipe(res)
})

server.listen(PORT, HOST, () => {
  console.log(`CasaFit 3D disponível em http://localhost:${PORT}`)
})
