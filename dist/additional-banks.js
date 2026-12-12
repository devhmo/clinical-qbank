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

  const back = (path, label) => `<a class="back" href="#${path}">${icon('left')}${esc(label)}</a>`
  const link = (path, label) => `<a class="btn" href="#${path}">${esc(label)}</a>`
  function page(title, body, parent = '') {
    recordPage(title, '<div class="extra-bank">' + body + '</div>', parent)
  }

  let catalogRequest
  const publishedBanks = new Map()
  const practiceIndexes = new Map()

  async function fetchBankJson(path, error) {
    const response = await accountApi.studyFile('banks/' + path)
    if (!response.ok) throw Error(error)
    return response.json()
  }

  function catalog() {
    catalogRequest ??= fetchBankJson('catalog.json', 'Published banks could not be loaded.')
      .catch(error => { catalogRequest = null; throw error })
    return catalogRequest
  }

  function cachedRequest(requests, key, load) {
    if (!requests.has(key)) {
      const request = load().catch(error => { requests.delete(key); throw error })
      requests.set(key, request)
    }
    return requests.get(key)
  }

  function loadBank(id) {
    if (!id.startsWith('published-')) return accountApi.session() ? undefined : read('banks', id)
    return cachedRequest(publishedBanks, id, async () => {
      const key = id.slice('published-'.length)
      if (!/^[a-z0-9_-]+$/.test(key)) return
      const entry = (await catalog()).find(item => item.id === key)
      if (!entry) return
      const topics = entry.taxonomy ? await fetchBankJson(entry.taxonomy, 'The topic index could not be loaded.') : []
      const classified = topics.map(topic => ({ ...topic, count: topic.questions.length }))
      return { ...entry, id, key, classified, published: true }
    })
  }

  function classificationFor(bank) {
    return new Map((bank.classified || []).flatMap(topic => topic.questions.map(id => [id, topic])))
  }

  async function practiceQuestions(bank) {
    const key = refKey(bank.id)
    if (!bank.questionIndex || cache.has(key)) return (await loadTest(key)).questions
    return cachedRequest(practiceIndexes, bank.id, async () => {
      try {
        const byTopic = await fetchBankJson(bank.questionIndex, 'The question index could not be loaded.')
        const classification = classificationFor(bank)
        return bank.topics.flatMap(topic => {
          const ids = byTopic[topic.id]
          if (!Array.isArray(ids) || ids.length !== topic.count || ids.some(id => typeof id !== 'string' || !id))
            throw Error('The question index does not match this collection.')
          return ids.map(sourceId => ({ sourceId, sourceTopic: topic.id, classifiedTopic: classification.get(sourceId) }))
        })
      } catch {
        return (await loadTest(key)).questions
      }
    })
  }

  async function publishedQuestions(bank) {
    const groups = await Promise.all(bank.topics.map(async entry => {
      const response = await accountApi.studyFile('banks/' + bank.key + '/' + entry.id + '.json')
      if (!response.ok) throw Error('Could not load ' + entry.title + '. Try again.')
      const rows = await response.json()
      if (!Array.isArray(rows) || rows.length !== entry.count)
        throw Error('Could not load the complete ' + entry.title + ' question set.')
      return rows.map(row => ({ ...row, sourceTopic: entry.id }))
    }))
    return groups.flat()
  }

  const builders = new Map()

  function builderFor(bank) {
    if (!builders.has(bank.id)) builders.set(bank.id, {
      scope: 'all', collection: 'all', history: 'all', order: 'random', qid: '', name: '', duration: '',
      mode: 'study', count: 20, selected: new Set(), expanded: new Set(),
    })
    return builders.get(bank.id)
  }

  function topicTree(bank) {
    const subjects = new Map()
    for (const topic of bank.classified?.length ? bank.classified : bank.topics || []) {
      const subject = topic.subject || bank.subject || bank.name
      const chapter = topic.group || 'Topics'
      if (!subjects.has(subject)) subjects.set(subject, new Map())
      const chapters = subjects.get(subject)
      if (!chapters.has(chapter)) chapters.set(chapter, [])
      chapters.get(chapter).push(topic)
    }
    const makeFolder = (title, children, id) => ({
      id, title, children, count: children.reduce((sum, child) => sum + child.count, 0),
    })
    return Array.from(subjects, ([title, chapters], i) =>
      makeFolder(title, Array.from(chapters, ([chapter, entries], j) =>
        makeFolder(chapter, entries, 'folder-' + i + '-' + j)), 'folder-' + i))
  }

  function libraryMarkup(tree, state, action = '') {
    const row = entry => {
      const check = `<input class="bank-check" type="checkbox" data-bank-select="${esc(entry.id)}"
        aria-label="Select ${esc(entry.title)}">`
      const count = `<small title="${fmt(entry.count)} questions">${fmt(entry.count)}</small>`
      if (!entry.children) return `<label class="bank-tree-row bank-topic-row">${check}
        <span>${esc(entry.title)}</span>${count}</label>`
      return `<div class="bank-folder">
        <details data-bank-folder="${entry.id}"${state.expanded.has(entry.id) ? ' open' : ''}>
          <summary>${icon('right')}${icon('folder')}<strong>${esc(entry.title)}</strong>${count}</summary>
          <div class="bank-folder-content">${entry.children.map(row).join('')}</div>
        </details>
        <label class="bank-folder-check">${check}</label>
      </div>`
    }
    return `<div class="bank-library">
      <label class="searchbox">${icon('search')}<input type="search" data-bank-search placeholder="Search topics" aria-label="Search collection topics"></label>
      <div class="bank-tree" data-bank-tree>${tree.map(entry => row(entry)).join('')}</div>
      <div class="bank-tree" data-bank-search-results hidden></div>
      <div class="library-selection-bar bank-selection">
        <span data-bank-count role="status"></span>${action}
        <button type="button" class="btn" data-bank-select-matches hidden>Select search results</button>
        <button type="button" class="btn" data-bank-clear>Clear selection</button>
      </div></div>`
  }

  function bindLibrary(root, tree, state, onSelection) {
    if (!root) return
    const entries = new Map()
    const leaves = []
    function index(entry) {
      const ids = entry.children ? entry.children.flatMap(index) : [entry.id]
      entries.set(entry.id, ids)
      if (!entry.children) leaves.push(entry)
      return ids
    }
    tree.forEach(index)
    const counts = new Map(leaves.map(topic => [topic.id, topic.count]))
    const searchTree = root.querySelector('[data-bank-tree]')
    const searchResults = root.querySelector('[data-bank-search-results]')
    const clear = root.querySelector('[data-bank-clear]')
    const selectMatches = root.querySelector('[data-bank-select-matches]')
    let matches = []
    function sync() {
      root.querySelectorAll('[data-bank-select]').forEach(input => {
        const ids = entries.get(input.dataset.bankSelect)
        const selected = ids.filter(id => state.selected.has(id)).length
        input.checked = selected === ids.length
        input.indeterminate = selected > 0 && !input.checked
      })
      const total = [...state.selected].reduce((sum, id) => sum + (counts.get(id) || 0), 0)
      root.querySelector('[data-bank-count]').textContent = state.selected.size
        ? fmt(state.selected.size) + ' selected · ' + fmt(total) + ' questions'
        : 'Select folders or topics'
      clear.disabled = state.selected.size === 0
      selectMatches.disabled = matches.every(topic => state.selected.has(topic.id))
    }
    root.addEventListener('toggle', event => {
      const folder = event.target.dataset.bankFolder
      if (!folder) return
      if (event.target.open) state.expanded.add(folder)
      else state.expanded.delete(folder)
    }, true)
    root.addEventListener('change', event => {
      const list = entries.get(event.target.dataset.bankSelect)
      if (!list) return
      for (const id of list) {
        if (event.target.checked) state.selected.add(id)
        else state.selected.delete(id)
      }
      sync()
      onSelection()
    })
    clear.onclick = () => {
      state.selected.clear()
      sync()
      onSelection()
    }
    selectMatches.onclick = () => {
      matches.forEach(topic => state.selected.add(topic.id))
      sync()
      onSelection()
    }
    const search = root.querySelector('[data-bank-search]')
    search.onkeydown = event => { if (event.key === 'Enter') event.preventDefault() }
    search.oninput = event => {
      const term = event.target.value.trim().toLowerCase()
      searchResults.hidden = !term
      searchTree.hidden = Boolean(term)
      matches = term ? leaves.filter(topic => [topic.title, topic.group, topic.subject]
        .some(value => value?.toLowerCase().includes(term))) : []
      selectMatches.hidden = !matches.length
      searchResults.innerHTML = matches.map(topic =>
        `<label class="bank-tree-row bank-topic-row">
          <input class="bank-check" type="checkbox" data-bank-select="${esc(topic.id)}" aria-label="Select ${esc(topic.title)}">
          <span>${esc(topic.title)}<small>${esc(topic.group || '')}</small></span><small>${fmt(topic.count)}</small>
        </label>`).join('') || '<p class="record-empty">No matching topics.</p>'
      sync()
    }
    sync()
  }

  function collectionLinks(id) {
    const path = 'banks/' + id
    return [
      [path, 'Library', 'book', 'library'], [path + '/custom', 'Custom practice', 'sliders', 'custom'],
      [path + '/statistics', 'Statistics', 'chart', 'statistics'], [path + '/bookmarks', 'Bookmarks', 'bookmark', 'bookmarks'],
    ]
  }

  function readerLinks(id) {
    const items = [...collectionLinks(id), ['banks', 'Other collections', 'layers']]
    return items.map(([path, title, symbol]) =>
      `<a class="nav-btn" href="#${esc(path)}">${icon(symbol)}${esc(title)}</a>`).join('')
  }

  function collectionPage(bank, view, title, body) {
    page(title, `<p class="record-caption">${[view !== 'library' && bank.name, bank.subject, bank.source,
      fmt(bank.count ?? bank.questions.length) + ' questions'].filter(Boolean).map(esc).join(' · ')}</p>` +
      recordTabs('Collection navigation', collectionLinks(bank.id).map(([path, label, , tab]) => [path, label, view === tab])) +
      body, back('banks', 'Other collections'))
  }

  function libraryPage(bank, path) {
    const state = builderFor(bank)
    const tree = topicTree(bank)
    const action = '<button type="button" class="btn primary" data-bank-practice>Practice selected</button>'
    const topics = tree.length
      ? libraryMarkup(tree, state, action)
      : '<p class="record-empty">Topics are unavailable for this collection.</p>'
    const exportQuestions = !bank.published && bank.questions.length
      ? '<button type="button" class="btn" data-export-bank>Export questions</button>' : ''
    collectionPage(bank, 'library', bank.name, recordSection('Browse topics', topics) + exportQuestions)
    const start = content.querySelector('[data-bank-practice]')
    if (start) start.onclick = () => {
      state.scope = 'selected'
      go(path + '/custom')
    }
    const sync = () => { if (start) start.disabled = !state.selected.size }
    bindLibrary(content.querySelector('.bank-library'), tree, state, sync)
    sync()
    const exportButton = content.querySelector('[data-export-bank]')
    if (exportButton) exportButton.onclick = () => downloadFile(
      JSON.stringify({ name: bank.name, subject: bank.subject, source: bank.source, questions: bank.questions }, null, 2),
      'question-bank.json', 'application/json')
  }

  async function customPage(bank, topic, version) {
    const state = builderFor(bank)
    const tree = topicTree(bank)
    if (topic) {
      state.selected = new Set([topic.id])
      state.scope = 'selected'
      tree.forEach(subject => subject.children.forEach(chapter => {
        if (!chapter.children.includes(topic)) return
        state.expanded.add(subject.id)
        state.expanded.add(chapter.id)
      }))
    }
    const key = refKey(bank.id)
    const picker = tree.length ? libraryMarkup(tree, state) : '<p class="record-empty">No topics in this collection.</p>'
    collectionPage(bank, 'custom', 'Custom practice', practiceBuilder(state, state.mode, picker, 'bank-', 'Entire collection'))
    const form = content.querySelector('#bank-builder')
    const field = name => form.querySelector('#bank-' + name)
    const countField = field('num-q')
    const duration = field('exam-duration')
    const start = field('start-custom')
    let questions, ids, busy = false
    const attempts = db.collectionAttempts.filter(a => a.collection === bank.id)
    const bookmarks = db.collectionBookmarks.filter(ref => ref.t === key)
    const refGroups = new Map()
    const sourceId = (question, n) => String(question.sourceId ?? n + 1)
    const groups = tree.flatMap(subject => subject.children.flatMap(chapter => chapter.children.map(t => t.id)))
    const questionPool = () => filterPracticeRefs(
      groups.filter(group => state.scope === 'all' || state.selected.has(group))
        .flatMap(group => refGroups.get(group) || []),
      state, attempts, bookmarks, ref => key + ':' + ref.n,
      ref => sourceId(questions[ref.n], ref.n))
    function updateTime() {
      duration.placeholder = countField.value ? 'Automatic (' + (Number(countField.value) + 10) + ' min)' : 'Automatic'
    }
    function sync() {
      const count = questions ? questionPool().length : 0
      field('available').textContent = (state.scope === 'selected' ? fmt(state.selected.size) + (state.selected.size === 1 ? ' topic selected' : ' topics selected') : 'All topics') + ' · ' +
        (!questions ? 'Loading available questions…'
        : state.scope === 'selected' && !state.selected.size ? '0 questions available. Choose at least one topic.'
        : count ? fmt(count) + (count === 1 ? ' question available' : ' questions available') : 'No questions match these settings.')
      countField.max = Math.max(count, 1)
      countField.value = count ? Math.min(state.count, count) : ''
      countField.disabled = !count
      start.disabled = !count || busy
      const missing = ids ? [...specificQuestionIds(state.qid)].filter(id => !ids.has(id)) : []
      field('qid-status').textContent = missing.length ? 'Unknown IDs: ' + missing.join(', ') : ''
      updateTime()
    }
    const settingFields = {
      'collection-filter': 'collection', 'history-filter': 'history', 'mix-order': 'order',
      'session-name': 'name', 'exam-duration': 'duration', 'specific-qids': 'qid',
    }
    form.addEventListener('change', event => {
      const target = event.target
      if (target.name === 'bank-topic-scope') {
        state.scope = target.value
        field('topic-picker').hidden = state.scope !== 'selected'
        sync()
      }
      const setting = settingFields[target.id.slice('bank-'.length)]
      if (setting && target.type === 'hidden') {
        state[setting] = target.value
        sync()
      }
    })
    form.addEventListener('input', event => {
      const target = event.target
      if (target === countField) {
        if (target.validity.valid) state.count = Number(target.value)
        updateTime()
        return
      }
      const setting = settingFields[target.id.slice('bank-'.length)]
      if (!setting) return
      state[setting] = target.value
      if (setting === 'qid') sync()
    })
    form.addEventListener('click', event => {
      const modeOption = event.target.closest('[data-bank-mode]')
      if (!modeOption) return
      state.mode = modeOption.dataset.bankMode
      form.querySelectorAll('[data-bank-mode]').forEach(option => {
        option.classList.toggle('chosen', option === modeOption)
        option.setAttribute('aria-pressed', option === modeOption)
      })
      field('duration-field').hidden = duration.disabled = state.mode !== 'exam'
      if (!busy) start.textContent = startLabel(true, state.mode)
    })
    form.onsubmit = async event => {
      event.preventDefault()
      if (!questions || busy) return
      const refs = chooseRefs(questionPool(), Number(countField.value), state.order).map(({ t, n }) => ({ t, n }))
      if (!refs.length) return
      const selected = state.scope === 'selected' && state.selected.size === 1 ? [...state.selected][0] : null
      const name = state.name.trim() || (selected ? questions[refs[0].n].classifiedTopic?.title ||
        bank.topics?.find(t => t.id === selected)?.title : null) || 'Custom practice'
      const exam = state.mode === 'exam'
      const minutes = Number(state.duration) || refs.length + 10
      const message = form.querySelector('.bank-error')
      message.textContent = ''
      busy = start.disabled = true
      start.textContent = 'Loading questions…'
      try {
        const reader = await loadTest(key)
        if (version !== routeVersion || !form.isConnected) return
        if (refs.some(({ n }) => !reader.questions[n] ||
          sourceId(reader.questions[n], n) !== sourceId(questions[n], n))) {
          throw Error('The question index has changed. Reopen Custom practice and try again.')
        }
        const attempt = newAttempt(bank, refs, exam ? 'end' : 'immediate', selected ? { id: selected, title: name } : null)
        attempt.name = name
        if (exam) attempt.deadline = attempt.start + minutes * 60000
        addAttempt(attempt)
        openAttempt(attempt)
      } catch (error) {
        message.textContent = error.message
        busy = false
        start.textContent = startLabel(true, state.mode)
        sync()
      }
    }
    bindLibrary(form.querySelector('.bank-library'), tree, state, sync)
    sync()
    try {
      questions = await practiceQuestions(bank)
      if (version !== routeVersion || !form.isConnected) return
      ids = new Set(questions.map((q, n) => sourceId(q, n).toLowerCase()))
      questions.forEach((q, n) => {
        const group = q.classifiedTopic?.id || q.sourceTopic
        if (!refGroups.has(group)) refGroups.set(group, [])
        refGroups.get(group).push({ t: key, n, group })
      })
      if (!groups.length) groups.push(...refGroups.keys())
      sync()
    } catch {
      field('available').textContent = 'Available questions could not be loaded. Reopen Custom practice to retry.'
    }
  }

  function statisticsPage(bank, path) {
    const attempts = db.collectionAttempts.filter(a => a.collection === bank.id)
    const sessions = attempts.filter(a => !a.single)
    const ongoing = sessions.filter(a => !a.finished).reverse()
    const completed = sessions.filter(a => a.finished).sort((a, b) => b.finished - a.finished)
    const answered = new Set()
    let graded = 0, correct = 0
    for (const attempt of attempts) {
      if (!attempt.finished && attempt.mode === 'exam') continue
      for (const [index, answer] of Object.entries(attempt.answers)) {
        answered.add(attempt.refs[index].n)
        if (answer.right === null) continue
        graded++
        if (answer.right) correct++
      }
    }
    const history = ongoing.length ? recordSection('In progress', ongoing.map(sessionRow).join('')) : ''
    const previous = sessions.length || accountApi.session() ? '' : '<div data-bank-legacy-session></div>'
    collectionPage(bank, 'statistics', 'Statistics', recordSection('Performance', recordFigures([
      ['Questions attempted', fmt(answered.size)], ['Answer accuracy', graded ? Math.round(100 * correct / graded) + '%' : '—'],
      ['Completed tests', fmt(completed.length)],
    ])) + previous + history + recordSection('Test results', completed.map(resultRow).join('') ||
      recordEmpty('Finish a test in this collection to see your results.', path + '/custom', 'Create a test')))
    const legacySlot = content.querySelector('[data-bank-legacy-session]')
    if (legacySlot) read('sessions', bank.id).then(legacy => {
      if (!legacy || !legacySlot.isConnected) return
      legacySlot.innerHTML = recordSection('Previous session',
        recordRow(legacy.finished ? 'Completed session' : 'In progress', '', link(path + '/practice', legacy.finished ? 'Review' : 'Resume')))
    }).catch(() => {})

  }

  function bookmarksPage(bank) {
    const bookmarked = db.collectionBookmarks.filter(ref => ref.t === refKey(bank.id))
    const rows = bookmarked.map(ref => recordRow(ref.title, 'Question ' + fmt(ref.n + 1),
      `<div class="record-actions">${link(questionPath(ref), 'Open question')}
        <button type="button" class="icon-button" data-bank-remove="${ref.n}" aria-label="Remove bookmark for question ${ref.n + 1}">${icon('x')}</button></div>`)).join('')
    collectionPage(bank, 'bookmarks', 'Bookmarks', recordSection('Saved questions · ' + fmt(bookmarked.length), rows ||
      recordEmpty('Save a question during a session to revisit it here.', 'banks/' + bank.id, 'Browse collection')))
    content.querySelectorAll('[data-bank-remove]').forEach(control => {
      control.onclick = () => {
        if (!toggleQ(refKey(bank.id), Number(control.dataset.bankRemove))) bookmarksPage(bank)
      }
    })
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
    const classification = classificationFor(bank)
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
        text: row.stem, explanation: row.explanation || '',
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
      if (id === 'new') return go('banks')
      if (!id) {
        const [personal, published] = await Promise.all([accountApi.session() ? [] : read('banks').catch(() => []), catalog()])
        if (!current()) return
        const rows = list => list.map(b => recordRow(b.name, [b.subject,b.source,b.count && fmt(b.count) + ' questions'].filter(Boolean).join(' · '), link('banks/' + b.id,'Open collection'))).join('')
        page('Other collections', (published.length ? recordSection('Published collections', rows(published.map(b => ({...b,id:'published-'+b.id})))) : '') +
          (personal.length ? recordSection('My collections', rows(personal)) : ''))
        return
      }
      const bank = await loadBank(id)
      if (!current()) return
      if (!bank) return go('banks')
      if (view === 'practice') {
        const attempt = attemptFor(id)
        if (attempt) return openAttempt(attempt, true)
        const session = accountApi.session() ? null : await read('sessions', id)
        if (!current()) return
        if (!session) return go('banks/' + id)
        return await resumeLegacy(bank, session, version)
      }
      if (view === 'question' && /^\d+$/.test(topicId))
        return await openSingleQuestion(bank, Number(topicId), version)
      const path = 'banks/' + id
      if (view === 'statistics') return statisticsPage(bank, path)
      if (view === 'bookmarks') return bookmarksPage(bank)
      if (view === 'custom') return await customPage(bank, null, version)
      if (view === 'topics') {
        const topic = bank.classified?.find(entry => entry.id === topicId || entry.aliases?.includes(topicId)) ||
          (!bank.classified?.length && bank.topics?.find(entry => entry.id === topicId))
        return topic ? await customPage(bank, topic, version) : go(path)
      }
      libraryPage(bank, path)
    } catch {
      if (current()) page('Other collections','<p role="alert">Could not open bank storage or load the bank. Reload this page to try again.</p>',back('banks','Other collections'))
    }
  }
  async function accountIndexes() {
    return Promise.all((await catalog()).map(async entry => {
      const id = 'published-' + entry.id
      if (!entry.questionIndex) {
        const bank = await loadBank(id)
        return [refKey(id),(await publishedQuestions(bank)).map(row => String(row.id))]
      }
      const groups = await fetchBankJson(entry.questionIndex,'Could not load the collection index.')
      const ids = entry.topics.flatMap(topic => {
        const group = groups[topic.id]
        if (!Array.isArray(group) || group.length !== topic.count) throw Error('Incomplete collection index.')
        return group
      })
      return [refKey(id),ids]
    }))
  }
  return { accountIndexes, render: renderBanks, loadQuestions, owns, validRef, validQuestionId, searchItems, readerLinks }
})()
