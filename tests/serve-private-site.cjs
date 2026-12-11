// Use the production build and handler. Only the outbound membership decision is simulated.
'use strict'
const http = require('node:http')
const fs = require('node:fs/promises')
const path = require('node:path')
const handler = require('../api/study-file')
const root = path.resolve('site-output')
const types = {'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.ttf':'font/ttf'}
global.fetch = async (url,opts) => {
  if (new URL(url).pathname !== '/rest/v1/rpc/casequire_member') throw Error('Unexpected outbound request')
  return Response.json(opts.headers.Authorization === 'Bearer fixture')
}
http.createServer(async (req,res) => {
  const url = new URL(req.url,'http://localhost')
  if (url.pathname === '/api/study-file') {
    req.query = Object.fromEntries(url.searchParams)
    res.status = code => { res.statusCode = code; return res }
    res.send = bytes => res.end(bytes)
    return handler(req,res)
  }
  const file = path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/') ? 'index.html' : ''))
  if (!file.startsWith(root+path.sep)) { res.writeHead(404).end(); return }
  try {
    const bytes = await fs.readFile(file)
    res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream'}).end(bytes)
  } catch { res.writeHead(404).end() }
}).listen(4173,'127.0.0.1')
