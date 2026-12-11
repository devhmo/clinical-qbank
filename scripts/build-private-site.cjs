'use strict'

const fs = require('node:fs')
const path = require('node:path')
const source = path.join(__dirname,'../dist')
const target = path.join(__dirname,'../site-output/dist')
// Only ship the application shell. Question files are traced into the server function.
fs.rmSync(path.dirname(target),{recursive:true,force:true})
fs.mkdirSync(target,{recursive:true})
for (const name of fs.readdirSync(source)) {
  if (name === 'index.html' || /\.(js|css)$/.test(name) || ['vendor','assets'].includes(name))
    fs.cpSync(path.join(source,name),path.join(target,name),{recursive:true})
}
