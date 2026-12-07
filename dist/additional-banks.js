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
    const response = await fetch('banks/' + key + '.json')
    if (!response.ok) throw Error('This bank could not be loaded.')
    const data = await response.json()
    return { ...entry, id, questions: questions(data.questions), published: true }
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
    page('Create a bank', `<form class="bank-form">
      <label>Bank name<input name="name" required maxlength="120"></label>
      <label>Subject or subjects<input name="subject" maxlength="180" placeholder="Optional"></label>
      <label>Source<input name="source" maxlength="240" placeholder="Optional"></label>
      <p class="hint">Banks you create are stored in this browser.</p>
      ${errorBox}<button type="submit" class="btn primary">Create bank</button></form>`, back('banks','Additional banks'))
    bindForm(async (data, form) => {
      const id = crypto.randomUUID()
      const name = data.get('name').trim()
      if (!name) throw Error('Enter a bank name.')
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
      if (form.isConnected) { go(path); notice(rows.length === 1 ? 'Question added' : rows.length + ' questions added') }
    })
  }

  function bankHome(bank, session) {
    const path = 'banks/' + bank.id
    const ongoing = session && !session.finished
    let practice = '<p class="record-empty">Add questions to start a practice session.</p>'
    if (ongoing) practice = recordRow('Current session', session.answers.length + ' of ' + session.questions.length + ' answered', link(path + '/practice','Resume'))
    else if (bank.questions.length) practice = `<form class="bank-form">
      <label>Number of questions<input type="number" name="count" min="1" max="${bank.questions.length}" value="${Math.min(20,bank.questions.length)}" required></label>
      <fieldset><legend>Show explanations</legend>
        <label><input type="radio" name="feedback" value="immediate" ${session?.feedback !== 'end' ? 'checked' : ''}>After each answer</label>
        <label><input type="radio" name="feedback" value="end" ${session?.feedback === 'end' ? 'checked' : ''}>After the session</label></fieldset>
      ${errorBox}<button class="btn primary" type="submit">Start practice</button></form>`
    page(bank.name, `<p class="record-caption">${[bank.subject, bank.source, fmt(bank.questions.length) + ' questions'].filter(Boolean).map(esc).join(' · ')}</p>` +
      recordSection('Practice', practice) +
      (session?.finished ? recordSection('Latest result', recordRow('Completed session', scoreText(session), link(path + '/practice','Review answers'))) : '') +
      (!bank.published ? recordSection('Bank tools', `<div class="bank-actions">${link(path+'/add','Add a question')}${link(path+'/import','Import JSON')}
        ${bank.questions.length ? '<button class="btn" data-export-bank>Export questions</button>' : ''}</div>`) : ''), back('banks','Additional banks'))
    const exportButton = content.querySelector('[data-export-bank]')
    if (exportButton) exportButton.onclick = () => downloadFile(JSON.stringify({name:bank.name,subject:bank.subject,source:bank.source,questions:bank.questions},null,2), 'question-bank.json','application/json')
    if (!ongoing && bank.questions.length) bindForm(async (data, form) => {
      const limit = Number(data.get('count'))
      const next = { id: bank.id, token: crypto.randomUUID(), questions: mix(bank.questions.slice()).slice(0, limit), answers: [], at: 0, finished: false, feedback:data.get('feedback') }
      await update('sessions', bank.id, existing => existing && !existing.finished ? existing : next)
      if (form.isConnected) go(path + '/practice')
    })
  }

  function scoreText(s) {
    return s.answers.filter((answer,i) => answer === s.questions[i].answer).length + ' of ' + s.questions.length + ' correct'
  }
  function feedback(q, answer) {
    return `<div class="bank-feedback"><strong>${answer === q.answer ? 'Correct' : 'Correct answer · ' + esc(q.choices[q.answer-1])}</strong>
      ${q.explanation ? '<p>' + esc(q.explanation) + '</p>' : ''}</div>`
  }
  function practicePage(bank, session) {
    const path = 'banks/' + bank.id
    if (!session) return go(path)
    if (session.finished) {
      page('Session result', '<p class="record-caption">' + scoreText(session) + '</p>' + session.questions.map((q,i) =>
        `<details class="bank-review"><summary>${i+1}. ${esc(q.stem)}</summary><p>Your answer · ${esc(q.choices[session.answers[i]-1])}</p>${feedback(q, session.answers[i])}</details>`).join(''), back(path,bank.name))
      return
    }
    const q = session.questions[session.at]
    const answered = session.answers.length > session.at
    page(bank.name, `<form class="bank-form"><p class="record-caption">Question ${session.at+1} of ${session.questions.length}</p>
      <fieldset class="bank-question"><legend>${esc(q.stem)}</legend>${q.choices.map((choice,i) =>
        `<label><input type="radio" name="choice" value="${i+1}" required ${answered ? 'disabled' : ''} ${session.answers[session.at] === i+1 ? 'checked' : ''}>${esc(choice)}</label>`).join('')}</fieldset>
      ${answered ? feedback(q, session.answers[session.at]) : ''}${errorBox}
      <button type="submit" class="btn primary">${answered ? (session.at + 1 === session.questions.length ? 'View result' : 'Next question') : 'Submit answer'}</button></form>`, back(path,'Back to bank'))
    bindForm(async (data, form) => {
      await update('sessions', bank.id, current => {
        if (current.token !== session.token || current.finished || current.at !== session.at || current.answers.length !== session.answers.length) return current
        if (!answered) current.answers.push(Number(data.get('choice')))
        if (answered || current.feedback === 'end') {
          current.at++
          current.finished = current.at === current.questions.length
        }
        return current
      })
      if (form.isConnected) render()
    })
  }

  async function renderBanks(id, view, version) {
    const current = () => version === routeVersion
    try {
      if (id === 'new') return createPage()
      if (!id) {
        const [personal, published] = await Promise.all([read('banks'), catalog()])
        if (!current()) return
        const rows = list => list.map(b => recordRow(b.name, [b.subject,b.source].filter(Boolean).join(' · '), link('banks/' + b.id,'Open bank'))).join('')
        page('Additional banks', (published.length ? recordSection('Published banks', rows(published.map(b => ({...b,id:'published-'+b.id})))) : '') +
          recordSection('My banks', `<div class="bank-create">${link('banks/new','Create a bank')}</div>` + (rows(personal) || '<p class="record-empty">Create a bank for a question source or subject, then add or import its questions.</p>')))
        return
      }
      const [bank, session] = await Promise.all([loadBank(id), read('sessions',id)])
      if (!current()) return
      if (!bank) return go('banks')
      if (view === 'practice') return practicePage(bank,session)
      if (!bank.published && ['add','import'].includes(view)) return questionForm(bank, view === 'import')
      bankHome(bank,session)
    } catch {
      if (current()) page('Additional banks','<p role="alert">Could not open bank storage or load the bank. Reload this page to try again.</p>',back('banks','All banks'))
    }
  }
  return { render: renderBanks }
})()
