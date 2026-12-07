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
    return { ...entry, id, key, published: true }
  }

  async function publishedQuestions(bank, topic) {
    const topics = topic ? [topic] : bank.topics
    const groups = await Promise.all(topics.map(async entry => {
      const response = await fetch('banks/' + bank.key + '/' + entry.id + '.json')
      if (!response.ok) throw Error('Could not load ' + entry.title + '. Try again.')
      const rows = await response.json()
      if (!Array.isArray(rows) || rows.length !== entry.count)
        throw Error('Could not load the complete ' + entry.title + ' question set.')
      return rows
    }))
    return groups.flat()
  }

  function bankTopics(bank, path) {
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
      if (form.isConnected) { go(path); notice(rows.length === 1 ? 'Question added' : rows.length + ' questions added') }
    })
  }

  function bankHome(bank, session, topic) {
    const path = 'banks/' + bank.id
    const ongoing = session && !session.finished
    const count = topic?.count ?? bank.count ?? bank.questions.length
    let practice = '<p class="record-empty">Add questions to start a practice session.</p>'
    if (ongoing) practice = recordRow('Current session', session.answers.length + ' of ' + session.questions.length + ' answered', link(path + '/practice','Resume'))
    else if (count) practice = `<form class="bank-form">
      <label>Number of questions<input type="number" name="count" min="1" max="${count}" value="${Math.min(20,count)}" required></label>
      <fieldset><legend>Show explanations</legend>
        <label><input type="radio" name="feedback" value="immediate" ${session?.feedback !== 'end' ? 'checked' : ''}>After each answer</label>
        <label><input type="radio" name="feedback" value="end" ${session?.feedback === 'end' ? 'checked' : ''}>After the session</label></fieldset>
      ${errorBox}<button class="btn primary" type="submit">Start practice</button></form>`
    page(topic?.title || bank.name, `<p class="record-caption">${[topic ? topic.group : bank.subject, bank.source, fmt(count) + ' questions'].filter(Boolean).map(esc).join(' · ')}</p>` +
      recordSection(topic || !bank.published ? 'Practice' : 'Practice all topics', practice) +
      (bank.published && !topic ? bankTopics(bank, path) : '') +
      (session?.finished ? recordSection('Latest result', recordRow('Completed session', scoreText(session), link(path + '/practice','Review answers'))) : '') +
      (!bank.published ? recordSection('Bank tools', `<div class="bank-actions">${link(path+'/add','Add a question')}${link(path+'/import','Import JSON')}
        ${bank.questions.length ? '<button class="btn" data-export-bank>Export questions</button>' : ''}</div>`) : ''), topic ? back(path, bank.name) : back('banks','Other collections'))
    const exportButton = content.querySelector('[data-export-bank]')
    if (exportButton) exportButton.onclick = () => downloadFile(JSON.stringify({name:bank.name,subject:bank.subject,source:bank.source,questions:bank.questions},null,2), 'question-bank.json','application/json')
    if (!ongoing && count) bindForm(async (data, form) => {
      const limit = Number(data.get('count'))
      const available = bank.published ? await publishedQuestions(bank, topic) : bank.questions
      if (!form.isConnected) return
      const next = {
        id: bank.id, token: crypto.randomUUID(), questions: mix(available.slice()).slice(0, limit),
        answers: [], at: 0, finished: false, feedback: data.get('feedback'), topic: topic?.id,
      }
      await update('sessions', bank.id, existing => existing && !existing.finished ? existing : next)
      if (form.isConnected) go(path + '/practice')
    })
  }

  function partAnswer(answer, index) {
    return Array.isArray(answer) ? answer[index] : answer
  }
  function isCorrect(question, answer) {
    return (question.parts || [question]).every((part, i) => partAnswer(answer, i) === part.answer)
  }
  function scoreText(session) {
    const correct = session.answers.filter((answer,i) => isCorrect(session.questions[i], answer)).length
    return correct + ' of ' + session.questions.length + ' correct'
  }
  function feedback(question, answer) {
    const parts = question.parts || [question]
    return `<div class="bank-feedback"><strong>${isCorrect(question, answer) ? 'Correct' : 'Incorrect'}</strong>
      ${parts.map((part, index) => `<div class="bank-feedback-part">
        ${part.prompt ? '<p><strong>' + esc(part.prompt) + '</strong></p>' : ''}
        <p>Your answer · ${esc(part.choices[partAnswer(answer, index)-1])}</p>
        <p>Correct answer · ${esc(part.choices[part.answer-1])}</p>
      </div>`).join('')}
      ${question.explanation ? '<p>' + esc(question.explanation) + '</p>' : ''}</div>`
  }
  function practicePage(bank, session) {
    const path = 'banks/' + bank.id
    if (!session) return go(path)
    const topic = bank.topics?.find(entry => entry.id === session.topic)
    const parent = topic ? back(path + '/topics/' + topic.id, topic.title) : back(path, bank.name)
    if (session.finished) {
      page('Session result', '<p class="record-caption">' + scoreText(session) + '</p>' + session.questions.map((question,index) =>
        `<details class="bank-review"><summary>${index+1}. ${esc(question.stem)}</summary>${feedback(question, session.answers[index])}</details>`).join(''), parent)
      return
    }
    const q = session.questions[session.at]
    const answered = session.answers.length > session.at
    const answer = session.answers[session.at]
    const parts = q.parts || [q]
    const fields = parts.map((part, index) => `<fieldset class="bank-question"><legend>${esc(part.prompt || q.stem)}</legend>
      ${part.choices.map((choice, i) => `<label><input type="radio" name="choice-${index}" value="${i+1}" required
        ${answered ? 'disabled' : ''} ${partAnswer(answer, index) === i+1 ? 'checked' : ''}>${esc(choice)}</label>`).join('')}</fieldset>`).join('')
    page(bank.name, `<form class="bank-form"><p class="record-caption">${topic ? esc(topic.title) + ' · ' : ''}Question ${session.at+1} of ${session.questions.length}${q.id ? ' · Examy #' + esc(q.id) : ''}</p>
      ${q.parts ? '<p class="bank-prompt">' + esc(q.stem) + '</p>' : ''}${fields}
      ${answered ? feedback(q, answer) : ''}${errorBox}
      <button type="submit" class="btn primary">${answered ? (session.at + 1 === session.questions.length ? 'View result' : 'Next question') : 'Submit answer'}</button></form>`, parent)
    bindForm(async (data, form) => {
      await update('sessions', bank.id, current => {
        if (current.token !== session.token || current.finished || current.at !== session.at || current.answers.length !== session.answers.length) return current
        if (!answered) {
          const choices = parts.map((part, index) => Number(data.get('choice-' + index)))
          current.answers.push(q.parts ? choices : choices[0])
        }
        if (answered || current.feedback === 'end') {
          current.at++
          current.finished = current.at === current.questions.length
        }
        return current
      })
      if (form.isConnected) render()
    })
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
      if (view === 'practice') return practicePage(bank,session)
      if (!bank.published && ['add','import'].includes(view)) return questionForm(bank, view === 'import')
      const topic = view === 'topics' && bank.topics?.find(entry => entry.id === topicId)
      if (view === 'topics' && !topic) return go('banks/' + id)
      bankHome(bank, session, topic)
    } catch {
      if (current()) page('Other collections','<p role="alert">Could not open bank storage or load the bank. Reload this page to try again.</p>',back('banks','Other collections'))
    }
  }
  return { render: renderBanks }
})()
