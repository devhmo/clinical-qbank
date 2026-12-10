'use strict'

function accountReferences(topics, collections) {
  const data = new Map([...topics.map(t => [t.id,t.ids]), ...collections])
  const indexes = new Map(), canonical = new Map()
  for (const [bank,ids] of data) {
    indexes.set(bank,new Map(ids.map((q,n) => [q,n])))
    if (!bank.startsWith('collection:')) ids.forEach((q,n) => {
      if (!canonical.has(q)) canonical.set(q,{t:bank,n})
    })
  }
  function encode(ref) {
    const q = data.get(ref.t)?.[ref.n]
    if (q == null) throw Error('A question is missing its source ID.')
    return {t:ref.t,q}
  }
  function decode(ref) {
    const n = indexes.get(ref.t)?.get(ref.q)
    if (n !== undefined) return {t:ref.t,n}
    if (!ref.t.startsWith('collection:') && canonical.has(ref.q)) return canonical.get(ref.q)
    throw Error('This question is missing from the current edition.')
  }
  function noteKey(id) {
    if (!id.startsWith('collection:')) return id
    const cut = id.lastIndexOf(':')
    return JSON.stringify(encode({t:id.slice(0,cut),n:Number(id.slice(cut+1))}))
  }
  function noteId(id) {
    if (!id.startsWith('{')) return id
    const ref = decode(JSON.parse(id))
    return ref.t + ':' + ref.n
  }
  return {encode,decode,noteKey,noteId}
}

const progressFields = ['at','finished','studyMs','pausedAt']
const progressItems = ['answers','studyReview','drafts','eliminated','questionPreviews']
const preferences = ['theme','readerScale','scale','layout']

function progressRecords(state, refs) {
  const rows = new Map()
  const put = (path,value) => rows.set(JSON.stringify(path),JSON.stringify(value))
  for (const a of [...state.attempts,...state.collectionAttempts]) {
    const head = {id:a.id,name:a.name,mode:a.mode,start:a.start,deadline:a.deadline,refs:a.refs.map(refs.encode)}
    for (const key of ['collection','single','topic']) if (a[key] !== undefined) head[key] = a[key]
    put(['session',a.id],head)
    for (const k of progressFields) if (a[k] !== undefined) put(['field',a.id,k],a[k])
    for (const k of progressItems) for (const [i,v] of Object.entries(a[k] || {})) put(['item',a.id,k,i],v)
    for (const i of a.flags) put(['flag',a.id,i],true)
  }
  for (const r of [...state.questions,...state.collectionBookmarks]) {
    const id = refs.encode(r)
    put(['bookmark',r.t.startsWith('collection:') ? r.t : 'main',id.q],{...id,title:r.title})
  }
  for (const topic of state.saved) put(['topic',topic],true)
  for (const {q,...note} of state.notes) put(['note',refs.noteKey(q)],note)
  for (const {q,...f} of state.feedback) put(['feedback',refs.noteKey(q),f.at,f.section],f)
  for (const key of preferences) put(['setting',key],state[key])
  return rows
}

function progressChanges(before,after) {
  const result = []
  for (const key of new Set([...before.keys(),...after.keys()])) {
    if (before.get(key) === after.get(key)) continue
    const [kind,id,field] = JSON.parse(key)
    const change = {key,value:after.has(key) ? JSON.parse(after.get(key)) : null}
    if (kind === 'note') change.before = before.has(key) ? JSON.parse(before.get(key)) : null
    if (kind === 'item' && field === 'answers' && change.value && !before.has(key)) {
      const head = after.get(JSON.stringify(['session',id]))
      if (head && JSON.parse(head).mode === 'study') change.first = true
    }
    result.push(change)
  }
  return result
}

function progressWorkspace(rows, refs, blank, grade) {
  const state = blank(), sessions = new Map()
  for (const [key,raw] of rows) {
    const [kind,id] = JSON.parse(key)
    if (kind !== 'session') continue
    const a = JSON.parse(raw)
    a.refs = a.refs.map(refs.decode)
    Object.assign(a,{at:0,finished:0,answers:{},flags:[]})
    sessions.set(id,a)
    state[a.collection ? 'collectionAttempts' : 'attempts'].push(a)
  }
  for (const [key,raw] of rows) {
    const [kind,id,field,i] = JSON.parse(key), value = JSON.parse(raw), a = sessions.get(id)
    if (kind === 'field' && a && progressFields.includes(field)) a[field] = value
    if (kind === 'item' && a && progressItems.includes(field) && /^\d+$/.test(i)) (a[field] ??= {})[i] = value
    if (kind === 'flag' && a) a.flags.push(Number(field))
    if (kind === 'topic') state.saved.push(id)
    if (kind === 'setting' && preferences.includes(id)) state[id] = value
    if (kind === 'note') state.notes.push({...value,q:refs.noteId(id)})
    if (kind === 'feedback') state.feedback.push({...value,q:refs.noteId(id)})
    if (kind === 'bookmark') {
      const r = refs.decode(value)
      if (id === 'main') state.questions.push({...r,q:value.q})
      else state.collectionBookmarks.push({...r,title:value.title})
    }
  }
  for (const list of [state.attempts,state.collectionAttempts]) {
    list.sort((a,b) => a.start-b.start || a.id.localeCompare(b.id))
    for (const a of list) if (a.finished) a.score = grade(a)
  }
  return state
}
