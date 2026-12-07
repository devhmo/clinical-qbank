'use strict'

const additionalBanks = (() => {
  let connection
  function database() {
    if (!connection) connection = new Promise((resolve, reject) => {
      const request = indexedDB.open('casequire-additional-banks', 1)
      request.onupgradeneeded = () => {
        for (const name of ['banks', 'sessions']) request.result.createObjectStore(name, { keyPath: 'id' })
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    }).catch(error => { connection = null; throw error })
    return connection
  }

  async function read(store, id) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const records = db.transaction(store).objectStore(store)
      const request = id ? records.get(id) : records.getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }

  async function update(store, id, change) {
    const db = await database()
    return new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite')
      const records = tx.objectStore(store)
      const request = records.get(id)
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error || Error('Could not save changes.'))
      request.onsuccess = () => {
        try { records.put(change(request.result)) }
        catch (error) { reject(error); tx.abort() }
      }
    })
  }

  function questions(input) {
    if (!Array.isArray(input) || !input.length) throw Error('Include at least one question.')
    return input.map((q, i) => {
      if (!q || typeof q.stem !== 'string' || !q.stem.trim() ||
        !Array.isArray(q.choices) || q.choices.length < 2 ||
        !q.choices.every(c => typeof c === 'string' && c.trim()) ||
        !Number.isInteger(q.answer) || q.answer < 1 || q.answer > q.choices.length ||
        (q.explanation != null && typeof q.explanation !== 'string'))
        throw Error('Check question ' + (i + 1) + '. Include a stem, at least two choices and the correct answer number.')
      return { stem: q.stem.trim(), choices: q.choices.map(c => c.trim()), answer: q.answer, explanation: q.explanation?.trim() || '' }
    })
  }

  const back = (path, label) => `<a class="back" href="#${path}">${icon('left')}${esc(label)}</a>`
  const link = (path, label) => `<a class="btn" href="#${path}">${esc(label)}</a>`
  const errorBox = '<p class="bank-error" role="alert"></p>'
  const sample = [{ stem: 'Example question', choices: ['First choice', 'Second choice'], answer: 2, explanation: 'Optional explanation.' }]
  function page(title, body, parent = '') {
    recordPage(title, '<div class="extra-bank">' + body + '</div>', parent)
  }

  async function catalog() {
    const response = await fetch('banks/catalog.json')
    if (!response.ok) throw Error('Published banks could not be loaded.')
    return response.json()
  }
  async function loadBank(id) {
    if (!id.startsWith('published-')) return read('banks', id)
    const key = id.slice('published-'.length)
    if (!/^[a-z0-9_-]+$/.test(key)) return
    const entry = (await catalog()).find(item => item.id === key)
    if (!entry) return
    const classified = entry.taxonomy ? await loadTaxonomy(entry.taxonomy) : []
    return { ...entry, id, key, classified, published: true }
  }

  const taxonomies = new Map()
  function loadTaxonomy(file) {
    if (!taxonomies.has(file)) {
      const request = fetch('banks/' + file).then(response => {
        if (!response.ok) throw Error('The topic index could not be loaded.')
        return response.json()
      }).then(topics => topics.map(topic => ({ ...topic, count: topic.questions.length })))
        .catch(error => { taxonomies.delete(file); throw error })
      taxonomies.set(file, request)
    }
    return taxonomies.get(file)
  }

  async function publishedQuestions(bank) {
    const groups = await Promise.all(bank.topics.map(async entry => {
      const response = await fetch('banks/' + bank.key + '/' + entry.id + '.json')
      if (!response.ok) throw Error('Could not load ' + entry.title + '. Try again.')
      const rows = await response.json()
      if (!Array.isArray(rows) || rows.length !== entry.count)
        throw Error('Could not load the complete ' + entry.title + ' question set.')
      return rows.map(row => ({ ...row, sourceTopic: entry.id }))
    }))
    return groups.flat()
  }

  function bankTopics(bank, path) {
    if (bank.classified.length) return classifiedTopics(bank.classified, path)
    const groups = new Map()
    for (const topic of bank.topics) {
      if (!groups.has(topic.group)) groups.set(topic.group, [])
      groups.get(topic.group).push(topic)
    }
    return recordSection('Topics', '<div class="bank-topics">' + Array.from(groups, ([group, entries]) =>
      `<section><h3>${esc(group)}</h3>${entries.map(topic =>
        `<a href="#${path}/topics/${topic.id}"><span>${esc(topic.title)}</span><small>${fmt(topic.count)} questions</small></a>`).join('')}</section>`
    ).join('') + '</div>')
  }

  function classifiedTopics(topics, path) {
    const subjects = new Map()
    for (const topic of topics) {
      if (!subjects.has(topic.subject)) subjects.set(topic.subject, new Map())
      const groups = subjects.get(topic.subject)
      if (!groups.has(topic.group)) groups.set(topic.group, [])
      groups.get(topic.group).push(topic)
    }

    return recordSection('Topics', '<div class="classified-topics">' + Array.from(subjects, ([subject, groups]) =>
      `<section><h3>${esc(subject)}</h3>${Array.from(groups, ([group, entries]) => {
        const total = entries.reduce((sum, topic) => sum + topic.count, 0)
        return `<details class="classified-group">
          <summary><span>${esc(group)}</span><small>${fmt(total)} questions</small></summary>
          <ul>${entries.map(topic => `<li><a href="#${path}/topics/${topic.id}"><span>${esc(topic.title)}</span>
            <small>${fmt(topic.count)}</small></a></li>`).join('')}</ul></details>`
      }).join('')}</section>`
    ).join('') + '</div>')
  }

  function bindForm(handler) {
    const form = content.querySelector('.extra-bank form')
    form.onsubmit = async event => {
      event.preventDefault()
      const submit = event.submitter || form.querySelector('[type=submit]')
      if (submit.disabled) return
      submit.disabled = true
      const message = form.querySelector('[role=alert]')
      message.textContent = ''
      try { await handler(new FormData(form), form) }
      catch (error) { message.textContent = error.message || 'Could not save. Try again.' }
      finally { submit.disabled = false }
    }
  }

  function createPage() {
    page('Create a collection', `<form class="bank-form">
      <label>Collection name<input name="name" required maxlength="120"></label>
      <label>Subject or subjects<input name="subject" maxlength="180" placeholder="Optional"></label>
      <label>Source<input name="source" maxlength="240" placeholder="Optional"></label>
      <p class="hint">Collections you create are stored in this browser.</p>
      ${errorBox}<button type="submit" class="btn primary">Create collection</button></form>`, back('banks','Other collections'))
    bindForm(async (data, form) => {
      const id = crypto.randomUUID()
      const name = data.get('name').trim()
      if (!name) throw Error('Enter a collection name.')
      await update('banks', id, () => ({ id, name, subject: data.get('subject').trim(), source: data.get('source').trim(), questions: [] }))
      if (form.isConnected) go('banks/' + id)
    })
  }

  function questionForm(bank, bulk) {
    const path = 'banks/' + bank.id
    page(bulk ? 'Import questions' : 'Add a question', `<form class="bank-form">${bulk ? `
      <label>Question file (JSON)<input type="file" required name="file" accept=".json,application/json"></label>
      <details><summary>JSON format</summary><p>Number the correct answer from 1. Imported questions are added to this bank.</p><pre>${esc(JSON.stringify(sample,null,2))}</pre></details>` : `
      <label>Question<textarea required name="stem" rows="4"></textarea></label>
      <label>Answer choices · one per line<textarea required name="choices" rows="4"></textarea></label>
      <label>Correct answer number<input required type="number" min="1" step="1" name="answer"></label>
      <label>Explanation (optional)<textarea name="explanation" rows="3"></textarea></label>`}
      ${errorBox}<button class="btn primary" type="submit">${bulk ? 'Import questions' : 'Save question'}</button></form>`, back(path, bank.name))
    bindForm(async (data, form) => {
      let rows
      if (bulk) {
        let json
        try { json = JSON.parse(await data.get('file').text()) }
        catch { throw Error('Choose a valid JSON question file.') }
        rows = questions(Array.isArray(json) ? json : json?.questions)
      } else {
        rows = questions([{ stem:data.get('stem'), choices:data.get('choices').split(/\r?\n/).filter(c => c.trim()), answer:Number(data.get('answer')), explanation:data.get('explanation') }])
      }
      await update('banks', bank.id, existing => ({ ...existing, questions: existing.questions.concat(rows) }))
      cache.delete(refKey(bank.id))
      if (form.isConnected) { go(path); notice(rows.length === 1 ? 'Question added' : rows.length + ' questions added') }
    })
  }

  function bankHome(bank, session, topic, legacy) {
    const path = 'banks/' + bank.id
    const ongoing = (session || legacy) && !(session || legacy).finished
    const resumePath = session ? 'session/' + session.id : path + '/practice'
    const count = topic?.count ?? bank.count ?? bank.questions.length
    let practice = '<p class="record-empty">Add questions to start a practice session.</p>'
    if (ongoing) practice = recordRow('Current session', (session ? Object.keys(session.answers).length : legacy.answers.length) + ' of ' + (session?.refs.length ?? legacy.questions.length) + ' answered', link(resumePath,'Resume'))
    else if (count) practice = `<form class="bank-form">
      <label>Number of questions<input type="number" name="count" min="1" max="${count}" value="${Math.min(20,count)}" required></label>
      <fieldset><legend>Show explanations</legend>
        <label><input type="radio" name="feedback" value="immediate" ${session?.mode !== 'exam' ? 'checked' : ''}>After each answer</label>
        <label><input type="radio" name="feedback" value="end" ${session?.mode === 'exam' ? 'checked' : ''}>After the session</label></fieldset>
      ${errorBox}<button class="btn primary" type="submit">Start practice</button></form>`
    page(topic?.title || bank.name, `<p class="record-caption">${[...(topic ? [topic.subject, topic.group] : [bank.subject]), bank.source, fmt(count) + ' questions'].filter(Boolean).map(esc).join(' · ')}</p>` +
      recordSection(topic || !bank.published ? 'Practice' : 'Practice all topics', practice) +
      (bank.published && !topic ? bankTopics(bank, path) : '') +
      (session?.finished || !session && legacy?.finished ? recordSection('Latest result',
        recordRow('Completed session', session ? session.score.right + ' of ' + session.refs.length + ' correct' : '',
          link(session ? 'result/' + session.id : path + '/practice', 'Review answers'))) : '') +
      collectionBookmarks(bank, path) +
      (!bank.published ? recordSection('Bank tools', `<div class="bank-actions">${link(path+'/add','Add a question')}${link(path+'/import','Import JSON')}
        ${bank.questions.length ? '<button class="btn" data-export-bank>Export questions</button>' : ''}</div>`) : ''), topic ? back(path, bank.name) : back('banks','Other collections'))
    const exportButton = content.querySelector('[data-export-bank]')
    if (exportButton) exportButton.onclick = () => downloadFile(JSON.stringify({name:bank.name,subject:bank.subject,source:bank.source,questions:bank.questions},null,2), 'question-bank.json','application/json')
    if (!ongoing && count) bindForm(async (data, form) => {
      const limit = Number(data.get('count'))
      const key = refKey(bank.id)
      const reader = await loadTest(key)
      if (!form.isConnected) return
      const current = attemptFor(bank.id)
      if (current && !current.finished) return openAttempt(current)
      const included = topic?.questions ? new Set(topic.questions) : null
      const available = reader.questions.flatMap((question, n) => {
        if (included ? !included.has(question.sourceId) : topic && question.sourceTopic !== topic.id) return []
        return [{ t: key, n }]
      })
      if (available.length !== count) throw Error('The topic index does not match the available questions.')
      const attempt = newAttempt(bank, mix(available).slice(0, limit), data.get('feedback'), topic)
      addAttempt(attempt)
      openAttempt(attempt)
    })
  }

  function collectionBookmarks(bank, path) {
    if (route() !== path) return ''
    const bookmarked = db.collectionBookmarks.filter(ref => ref.t === refKey(bank.id))
    if (!bookmarked.length) return ''
    return recordSection('Bookmarked questions', bookmarked.map(ref =>
      recordRow(ref.title, '', link(questionPath(ref), 'Open question'))).join(''))
  }

  const refPrefix = 'collection:'
  const refKey = bankId => refPrefix + bankId
  const owns = key => typeof key === 'string' && key.startsWith(refPrefix)
  const validRef = ref => ref && /^collection:(?:published-[a-z0-9_-]+|[a-f0-9-]{36})$/.test(ref.t) &&
    Number.isSafeInteger(ref.n) && ref.n >= 0
  const validQuestionId = id => /^collection:(?:published-[a-z0-9_-]+|[a-f0-9-]{36}):\d+$/.test(id)
  const questionPath = ref => 'banks/' + ref.t.slice(refPrefix.length) + '/question/' + ref.n

  function readerData(bank, rows) {
    const key = refKey(bank.id)
    const classification = new Map((bank.classified || []).flatMap(topic =>
      topic.questions.map(id => [id, topic])))
    return { name: bank.name, questions: rows.map((row, index) => {
      const options = []
      const correct = []
      const groups = (row.parts || [row]).map((part, group) => {
        const choices = part.choices.map((text, choice) => {
          const letter = choice < 26 ? String.fromCharCode(65 + choice) : String(choice + 1)
          const label = row.parts ? (group + 1) + letter : letter
          if (choice + 1 === part.answer) correct.push(label)
          return { label, letter, text, group }
        })
        options.push(...choices)
        return { prompt: part.prompt, options: choices }
      })
      return {
        sourceTopic: row.sourceTopic,
        classifiedTopic: classification.get(row.id),
        id: key + ':' + index, sourceId: row.id, path: questionPath({ t: key, n: index }),
        text: row.stem, explanation: row.explanation ? '<p>' + esc(row.explanation).replace(/\n/g, '<br>') + '</p>' : '',
        options, groups: row.parts ? groups : null, _grade: { correct_labels: correct }, collectionQuestion: true,
      }
    }) }
  }

  async function loadQuestions(key) {
    const bank = await loadBank(key.slice(refPrefix.length))
    if (!bank) throw Error('This collection is unavailable in this browser.')
    const rows = bank.published ? await publishedQuestions(bank) : bank.questions
    return readerData(bank, rows)
  }

  function attemptFor(bankId) {
    return db.collectionAttempts.findLast(a => a.collection === bankId && !a.single)
  }

  function newAttempt(bank, refs, feedback, topic, single = false) {
    return {
      id: uid(), collection: bank.id, topic: topic?.id, single, refs,
      name: topic ? topic.title + ' · ' + bank.name : bank.name,
      at: 0, start: Date.now(), finished: 0, mode: feedback === 'end' ? 'exam' : 'study',
      deadline: null, flags: [], answers: {},
    }
  }

  function openAttempt(attempt, review = false) {
    go((attempt.finished ? review ? 'review/' : 'result/' : 'session/') + attempt.id)
  }

  function addAttempt(attempt) {
    const collectionAttempts = [...db.collectionAttempts, attempt]
    if (!save({ ...db, collectionAttempts })) throw Error('Could not save this session.')
    db.collectionAttempts = collectionAttempts
  }

  async function resumeLegacy(bank, legacy, version) {
    const rows = bank.published ? await publishedQuestions(bank) : bank.questions
    const key = refKey(bank.id)
    const data = cache.get(key) || readerData(bank, rows)
    const topic = bank.topics?.find(item => item.id === legacy.topic)
    const refs = legacy.questions.map(row => {
      const n = bank.published ? rows.findIndex(item => item.id === row.id)
        : rows.findIndex(item => JSON.stringify(item) === JSON.stringify(row))
      if (n === -1) throw Error('A question from your previous session is unavailable.')
      return { t: key, n }
    })
    if (version !== routeVersion) return
    cache.set(key, data)
    const existing = attemptFor(bank.id)
    if (existing) return openAttempt(existing, true)
    const attempt = newAttempt(bank, refs, legacy.feedback, topic)
    attempt.at = legacy.finished ? 0 : legacy.at
    legacy.answers.forEach((value, i) => {
      const q = data.questions[refs[i].n]
      const labels = (q.groups || [q]).map((group, n) =>
        group.options[(Array.isArray(value) ? value[n] : value) - 1]?.label)
      if (labels.every(Boolean)) {
        const correct = correctLabels(q)
        attempt.answers[i] = { label: labels.join(','), right: labels.every((label, n) => label === correct[n]), at: attempt.start }
      }
    })
    if (legacy.finished) {
      attempt.finished = attempt.start
      attempt.score = score(attempt)
    }
    addAttempt(attempt)
    openAttempt(attempt, true)
  }

  async function openSingleQuestion(bank, index, version) {
    const key = refKey(bank.id)
    const data = await loadTest(key)
    if (version !== routeVersion) return
    if (!data.questions[index]) return go('banks/' + bank.id)
    const ref = { t: key, n: index }
    const existing = db.collectionAttempts.findLast(attempt => attempt.collection === bank.id &&
      !attempt.finished && attempt.single && attempt.refs[0]?.n === index)
    if (existing) return openAttempt(existing)
    const attempt = newAttempt(bank, [ref], 'immediate', null, true)
    addAttempt(attempt)
    openAttempt(attempt)
  }

  function searchItems(attempt, term) {
    const rows = cache.get(refKey(attempt.collection))?.questions || []
    return rows.filter(q => (q.sourceId && String(q.sourceId).toLowerCase() === term) ||
      q.text.toLowerCase().includes(term)).slice(0, 24).map(q =>
        `<a class="collection-search-result" href="#${q.path}">${esc(questionExcerpt(q))}</a>`).join('')
  }

  async function renderBanks(id, view, topicId, version) {
    const current = () => version === routeVersion
    try {
      if (id === 'new') return createPage()
      if (!id) {
        const [personal, published] = await Promise.all([read('banks'), catalog()])
        if (!current()) return
        const rows = list => list.map(b => recordRow(b.name, [b.subject,b.source,b.count && fmt(b.count) + ' questions'].filter(Boolean).join(' · '), link('banks/' + b.id,'Open collection'))).join('')
        page('Other collections', (published.length ? recordSection('Published collections', rows(published.map(b => ({...b,id:'published-'+b.id})))) : '') +
          recordSection('My collections', `<div class="bank-create">${link('banks/new','Create a collection')}</div>` + (rows(personal) || '<p class="record-empty">Create a collection for a question source or subject, then add or import its questions.</p>')))
        return
      }
      const [bank, session] = await Promise.all([loadBank(id), read('sessions',id)])
      if (!current()) return
      if (!bank) return go('banks')
      const attempt = attemptFor(id)
      if (view === 'practice') {
        if (attempt) return openAttempt(attempt, true)
        if (!session) return go('banks/' + id)
        return await resumeLegacy(bank, session, version)
      }
      if (view === 'question' && /^\d+$/.test(topicId))
        return await openSingleQuestion(bank, Number(topicId), version)
      if (!bank.published && ['add','import'].includes(view)) return questionForm(bank, view === 'import')
      const topic = view === 'topics' && (bank.classified?.find(entry => entry.id === topicId) ||
        bank.topics?.find(entry => entry.id === topicId))
      if (view === 'topics' && !topic) return go('banks/' + id)
      bankHome(bank, attempt, topic, session)
    } catch {
      if (current()) page('Other collections','<p role="alert">Could not open bank storage or load the bank. Reload this page to try again.</p>',back('banks','Other collections'))
    }
  }
  return { render: renderBanks, loadQuestions, owns, validRef, validQuestionId, searchItems }
})()
