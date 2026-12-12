'use strict'

const accountSync = (() => {
  let owner, refs, database, rendered, timer, running, lastSync = 0
  let message = '', conflicts = [], journalTime = 0
  const prefix = () => 'casequire-pending:'+owner+':'
  const status = () => message || (lastSync ? 'Synced at '+new Date(lastSync).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : 'Preparing sync…')
  const lastSyncKey = () => 'casequire-last-sync:' + owner
  const lastSyncLabel = () => lastSync ? new Date(lastSync).toLocaleString() : 'No successful sync recorded'
  function notify() {
    const last = $('account-last-sync')
    if (last) last.textContent = lastSyncLabel()
    const el = $('account-sync-status')
    if (el) el.textContent = status()
  }
  async function cache(store,key,value) {
    if (!database) database = new Promise((resolve,reject) => {
      const r = indexedDB.open('casequire-progress-v1',1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('accounts')
        r.result.createObjectStore('media')
      }
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
    const db = await database
    return new Promise((resolve,reject) => {
      const tx = db.transaction(store,value === undefined ? 'readonly' : 'readwrite')
      const data = tx.objectStore(store)
      const r = value === undefined ? data.get(key) : data.put(value,key)
      tx.oncomplete = () => resolve(r.result)
      tx.onabort = tx.onerror = () => reject(tx.error || Error('Device storage unavailable.'))
    })
  }
  const base = async () => await cache('accounts',owner) || {rows:new Map(),revision:0}
  function queue() {
    const keys = Object.keys(localStorage).filter(k => k.startsWith(prefix())).sort()
    return keys.flatMap(key => {
      const raw = localStorage.getItem(key)
      return raw ? [{key,...JSON.parse(raw)}] : []
    })
  }
  function checkOwner() {
    if (!owner || accountApi.session()?.id !== owner) throw Error('Sign in again to continue.')
  }
  function schedule(ms) {
    clearTimeout(timer)
    if (owner) timer = setTimeout(sync,ms)
  }
  function save(state) {
    checkOwner()
    if (!rendered) throw Error('Please wait while your account opens.')
    const next = progressRecords(state,refs)
    const changes = progressChanges(rendered,next)
    if (!changes.length) return
    const id = crypto.randomUUID()
    journalTime = Math.max(Date.now(),journalTime+1)
    localStorage.setItem(prefix()+journalTime+':'+id,JSON.stringify({id,changes}))
    rendered = next
    message = 'Saved on this device · sync pending'
    notify()
    schedule(150)
  }
  const apply = (rows,key,value) => value === null ? rows.delete(key) : rows.set(key,JSON.stringify(value))
  function present(snapshot,initial) {
    checkOwner()
    if (!initial && (dialog.open || $('question-notes')?.querySelector('form'))) return
    const rows = new Map(snapshot.rows)
    for (const item of queue()) for (const change of item.changes) apply(rows,change.key,change.value)
    const state = progressWorkspace(rows,refs,blank,score)
    const next = progressRecords(state,refs)
    const oldCount = conflicts.length
    conflicts = [...rows].filter(([key]) => JSON.parse(key)[0] === 'noteConflict')
    if (initial || progressChanges(rendered,next).length) {
      rendered = next
      applyAccountView(state,!initial)
    } else if (oldCount !== conflicts.length && route() === 'data') dataPage()
  }
  async function imageHash(data) {
    if (!validNoteImage(data)) throw Error('Invalid note image.')
    const bytes = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0))
    const digest = await crypto.subtle.digest('SHA-256',bytes)
    return {bytes,hash:Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')}
  }
  const path = hash => '/storage/v1/object/casequire-notes/'+owner+'/'+hash+'.jpg'
  async function encodeNote(note,upload) {
    if (!note?.images?.length) return note
    const images = []
    for (const data of note.images) {
      const {bytes,hash} = await imageHash(data), key = owner+':'+hash
      if (upload && !await cache('media',key)) {
        try { await accountApi.signed(owner,path(hash),{method:'POST',headers:{'Content-Type':'image/jpeg'},body:bytes}) }
        catch (e) { if (e.status !== 409 && !/already exists|duplicate/i.test(e.message)) throw e }
        await cache('media',key,data)
      }
      images.push(hash)
    }
    return {...note,images}
  }
  async function decodeNote(note) {
    if (!note?.images?.length) return note
    const images = []
    for (const hash of note.images) {
      if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('Invalid attachment.')
      const key = owner+':'+hash
      let data = await cache('media',key)
      if (!data) {
        const res = await accountApi.signed(owner,path(hash),{})
        const blob = await res.blob()
        data = await new Promise((resolve,reject) => {
          const r = new FileReader()
          r.onload = () => resolve(r.result)
          r.onerror = () => reject(r.error)
          r.readAsDataURL(blob)
        })
        if ((await imageHash(data)).hash !== hash) throw Error('Attachment could not be verified.')
        await cache('media',key,data)
      }
      images.push(data)
    }
    return {...note,images}
  }
  async function exchange() {
    checkOwner()
    const snapshot = await base()
    const sent = []
    for (const item of queue()) {
      const changes = []
      for (const c of item.changes) {
        if (JSON.parse(c.key)[0] === 'note') changes.push({...c,value:await encodeNote(c.value,true),before:await encodeNote(c.before,false)})
        else changes.push(c)
      }
      await accountApi.rpc(owner,'casequire_apply',{operation_id:item.id,changes})
      sent.push(item.key)
    }
    const start = snapshot.revision
    let count
    do {
      const batch = await accountApi.rpc(owner,'casequire_changes',{after_revision:snapshot.revision})
      for (const row of batch) {
        const key = JSON.parse(row.record_key)
        const value = ['note','noteConflict'].includes(key[0]) ? await decodeNote(row.value) : row.value
        apply(snapshot.rows,JSON.stringify(key),value)
        snapshot.revision = Number(row.revision)
      }
      count = batch.length
    } while (count === 100)
    checkOwner()
    if (snapshot.revision !== start) await cache('accounts',owner,snapshot)
    sent.forEach(key => localStorage.removeItem(key))
    lastSync = Date.now()
    try { localStorage.setItem(lastSyncKey(), String(lastSync)) } catch {}
    message = queue().length ? 'Saved on this device · sync pending' : ''
    present(snapshot,false)
  }
  function sync() {
    if (!owner || !rendered) return
    if (running) return running
    running = navigator.locks.request('casequire-sync:'+owner,exchange).then(() => true).catch(e => {
      message = [400,401,403].includes(e.status) && /token|credentials|sign in/i.test(e.message)
        ? 'Sign in again to sync your saved changes.' : 'Could not sync · changes are kept on this device'
      return false
    }).finally(() => {
      running = null
      notify()
      schedule(queue().length ? 4000 : 25000)
    })
    return running
  }
  async function init(topics,getCollections) {
    owner = accountApi.session()?.id
    if (!owner) return
    lastSync = Number(localStorage.getItem(lastSyncKey())) || 0
    refs = accountReferences(topics,await getCollections())
    const snapshot = await base()
    present(snapshot,true)
    if (snapshot.revision || queue().length) schedule(0)
    else await sync()
  }
  async function signOut() {
    await sync()
    if (queue().length) throw Error('Sync pending changes before signing out.')
    clearTimeout(timer)
    await accountApi.signOut(owner)
    localStorage.removeItem(lastSyncKey())
    try {
      const db = await database
      if (db) await new Promise((resolve,reject) => {
        const tx = db.transaction(['accounts','media'],'readwrite')
        tx.objectStore('accounts').delete(owner)
        tx.objectStore('media').delete(IDBKeyRange.bound(owner+':',owner+':\uffff'))
        tx.oncomplete = resolve
        tx.onabort = tx.onerror = () => reject(tx.error)
      })
    } finally { location.reload() }
  }
  function exportVersions() {
    const versions = conflicts.map(([key,raw]) => ({q:refs.noteId(JSON.parse(key)[2]),...JSON.parse(raw)}))
    downloadFile(JSON.stringify(versions,null,2),'casequire-note-versions.json','application/json')
  }
  addEventListener('online',() => schedule(0))
  document.addEventListener('visibilitychange',() => { if (!document.hidden) schedule(0) })
  addEventListener('storage',e => {
    if (e.key === accountApi.authKey && JSON.parse(e.oldValue || 'null')?.id !== accountApi.session()?.id) location.reload()
    else if (owner && e.key?.startsWith(prefix()) && e.newValue) schedule(80)
  })
  return {init,save,sync,signOut,status,lastSyncLabel,exportVersions,get active(){return !!owner},get conflictCount(){return conflicts.length}}
})()
