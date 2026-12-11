// Run with Playwright installed and the static site served on port 4173.
// Two separate browser profiles share a test transport. Auth, IndexedDB, rendering
// and the offline journal run through the same browser code as the deployed app.
const assert = require('node:assert/strict')
const {chromium} = require('playwright')

async function run() {
  const browser = await chromium.launch()
  const owner = 'e10424f4-9354-4f12-bf8e-bf934700968c'
  let revision = 0, reachable = true
  const records = new Map(), receipts = new Set(), images = new Map(), errors = []
  async function device(viewport) {
    const context = await browser.newContext({viewport})
    await context.route('https://*.supabase.co/**', async route => {
      const req = route.request(), path = new URL(req.url()).pathname
      const headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'}
      const json = data => route.fulfill({headers,contentType:'application/json',body:JSON.stringify(data)})
      if (req.method() === 'OPTIONS') return route.fulfill({headers,status:204})
      if (!reachable) return route.abort()
      if (path === '/auth/v1/token') return json({user:{id:owner,email:'student@example.invalid'},access_token:'fixture',
        refresh_token:'test-refresh',expires_in:3600})
      assert.equal(req.headers().authorization,'Bearer fixture')
      if (path.startsWith('/storage/v1/object/casequire-notes/'+owner+'/')) {
        if (req.method() === 'POST') { images.set(path,req.postDataBuffer()); return json({}) }
        return route.fulfill({headers,contentType:'image/jpeg',body:images.get(path)})
      }
      const data = req.postDataJSON()
      if (path.endsWith('/casequire_apply')) {
        if (!receipts.has(data.operation_id)) {
          receipts.add(data.operation_id)
          for (const c of data.changes) records.set(c.key,{record_key:c.key,value:c.value,revision:++revision})
        }
        return json(null)
      }
      assert.ok(path.endsWith('/casequire_changes'))
      return json([...records.values()].filter(r => r.revision > data.after_revision).sort((a,b) => a.revision-b.revision).slice(0,100))
    })
    const page = await context.newPage()
    page.on('pageerror',e => errors.push(e.message))
    await page.goto('http://127.0.0.1:4173/dist/#data')
    await page.getByText('Private question bank',{exact:true}).waitFor()
    assert.equal((await page.request.get('http://127.0.0.1:4173/dist/catalog.json')).status(),404)
    assert.equal((await page.request.get('http://127.0.0.1:4173/api/study-file?file=catalog.json')).status(),401)
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
    await page.getByLabel('Email',{exact:true}).fill('student@example.invalid')
    await page.getByLabel('Password',{exact:true}).fill('fixture-password')
    await page.locator('#account-form button[type=submit]').click()
    await page.waitForSelector('#account-sync-status')
    return page
  }
  try {
    const phone = await device({width:390,height:844})
    await phone.evaluate(() => makeSession('Device test',null,[topics[0].refs[0],topics[0].refs[1]],0,'study'))
    await phone.waitForSelector('button[data-option]')
    const id = await phone.evaluate(() => currentA().id)
    await phone.locator('button[data-option]').first().click()
    await phone.evaluate(() => { action('qmark'); jump(1) })
    await phone.waitForSelector('button[data-option]')
    assert.equal(await phone.evaluate(() => accountSync.sync()),true)
    const tablet = await device({width:820,height:1180})
    const check = () => ({index:db.attempts[0].at,count:Object.keys(db.attempts[0].answers).length,marks:db.questions.length})
    assert.deepEqual(await tablet.evaluate(check),{index:1,count:1,marks:1})
    await tablet.evaluate(id => go('session/'+id),id)
    await tablet.waitForSelector('button[data-option]')
    reachable = false
    await tablet.locator('button[data-option]').first().click()
    assert.equal(await tablet.evaluate(() => accountSync.sync()),false)
    reachable = true
    assert.equal(await tablet.evaluate(() => accountSync.sync()),true)
    assert.equal(await phone.evaluate(() => accountSync.sync()),true)
    assert.equal((await phone.evaluate(check)).count,2)
    await phone.evaluate(() => go('banks/published-obs-and-gyne-khaled-abdelmalek/question/315'))
    await phone.waitForFunction(() => !!currentA()?.collection && !!qData(currentA()))
    await phone.evaluate(() => {
      action('qmark')
      const q = qData(currentA()).id
      const notes = [{q,text:'A note',html:'<strong>A note</strong>',images:['data:image/jpeg;base64,/9j/2Q==']}]
      if (!save({...db,notes})) throw Error('Save failed')
      db.notes = notes
    })
    assert.equal(await phone.evaluate(() => accountSync.sync()),true)
    assert.equal(await tablet.evaluate(() => accountSync.sync()),true)
    const detail = await tablet.evaluate(() => [db.collectionBookmarks.length,db.notes[0].html,db.notes[0].images[0]])
    assert.deepEqual(detail,[1,'<strong>A note</strong>','data:image/jpeg;base64,/9j/2Q=='])
    assert.deepEqual(errors,[])
  } finally { await browser.close() }
}
run().catch(e => { console.error(e); process.exitCode = 1 })
