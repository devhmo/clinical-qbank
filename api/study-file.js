'use strict'

const {readFile} = require('node:fs/promises')
const {join} = require('node:path')
const membershipUrl = 'https://ehgohuvjokpaetjvmjpk.supabase.co/rest/v1/rpc/casequire_member'
const publishableKey = "sb_publishable_aBJcT_UwMCrqdBEWlDlXQw_CDgi5OSe"
const indexes = new Set(['catalog.json','taxonomy.json','subjects.json','categories.json','library.json'])

module.exports = async function studyFile(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  res.setHeader('Vercel-CDN-Cache-Control','no-store')
  res.setHeader('Vary','Authorization')
  res.setHeader('X-Content-Type-Options','nosniff')
  if (req.method !== 'GET') {
    res.setHeader('Allow','GET')
    return res.status(405).end()
  }
  const token = req.headers.authorization
  if (typeof token !== 'string' || !/^Bearer [^\s]+$/.test(token)) return res.status(401).end()
  const file = req.query.file
  if (typeof file !== 'string' || file.length > 240 || !(
    indexes.has(file) || /^tests\/[\w-]+\.json\.gz$/.test(file) ||
    /^banks\/(?:[\w-]+\/)?[\w-]+\.json$/.test(file)
  )) return res.status(404).end()
  try {
    const check = await fetch(membershipUrl,{method:'POST',redirect:'error',
      headers:{apikey:publishableKey,Authorization:token,'Content-Type':'application/json'},
      body:'{}',cache:'no-store',signal:AbortSignal.timeout(8000)})
    if (!check.ok) return res.status([401,403].includes(check.status) ? check.status : 503).end()
    if (await check.json() !== true) return res.status(403).end()
    const data = await readFile(join(process.cwd(),'dist',file))
    res.setHeader('Content-Type',file.endsWith('.gz') ? 'application/gzip' : 'application/json; charset=utf-8')
    return res.status(200).send(data)
  } catch (error) {
    return res.status(error.code === 'ENOENT' ? 404 : 503).end()
  }
}
