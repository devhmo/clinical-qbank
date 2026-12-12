'use strict'
const $ = (id) => document.getElementById(id)
const content = $('content'),
  dialog = $('dialog')
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const clean = (value) =>
  String(value ?? '').replace(/[\u200b-\u200d\ufeff]/g, '')
const fmt = (n) => Number(n).toLocaleString('en-US')
const uid = () => crypto.randomUUID()
const key = 'clinical-qbank-workspace-v1'
const blank = () => ({
  saved: [],
  questions: [],
  attempts: [],
  collectionAttempts: [],
  collectionBookmarks: [],
  notes: [],
  feedback: [],
  theme: 'light',
  scale: 100,
  readerScale: 100,
  layout: 'grid',
})
if (/^#(?:access_token|error|error_code)=/.test(location.hash)) history.replaceState(null,'',location.pathname+'#data')
let accountBoot = true
let db = blank()
function save(state = db) {
  try {
    if (accountBoot || !accountSync.active) return false
    accountSync.save(state)
    return true
  } catch (error) {
    notice(error.name === 'QuotaExceededError' ? 'Device storage is full. Export a backup from My data.' : 'Could not save this change. '+error.message)
    return false
  }
}
let topics = [],
  subjects = new Map(),
  systems = new Map(),
  categories = new Map(),
  questionTopics = new Map(),
  byID = new Map(),
  qindex = new Map(),
  cache = new Map(),
  pending = new Map()
let routeVersion = 0,
  browseSubject = '',
  browseSystem = '',
  filter = '',
  testStatus = 'all',
  page = 1,
  mode = 'study',
  selectedTopics = new Set(),
  customCount = 20,
  quizKeys = null
let viewedQuestion = '', questionOpenedAt = 0
const quizView = {
  tip: null,
  hideStats: false,
  hideTimer: false,
  reviewExpanded: null,
  navigatorFilter: "all",
}
let selectionBusy = false,
  toastTime
const builderSettings = {
  subject: '',
  system: '',
  category: '',
  libraryPath: '',
  scope: 'all',
  collection: 'all',
  history: 'all',
  order: 'random',
  name: '',
  duration: '',
  qid: '',
}
function specificQuestionIds(value = builderSettings.qid) {
  return new Set(value.toLowerCase().split(/[\s,;]+/).filter(Boolean))
}
function matchingRefs() {
  function* pool() {
    for (const topic of topics) {
      if (builderSettings.scope === 'selected' && !selectedTopics.has(topic.id)) continue
      for (const ref of topic.refs) yield { ...ref, group: topic.id }
    }
  }
  return filterPracticeRefs(pool(), builderSettings, db.attempts, db.questions, questionId)
}
function filterPracticeRefs(pool, settings, attempts, bookmarks, idFor, exactIdFor = idFor) {
  const latest = new Map(),
    everWrong = new Set(),
    flagged = new Set(),
    skipped = new Set()
  for (const a of attempts) {
    if (settings.history === 'skipped' && a.finished)
      a.refs.forEach((ref, i) => { if (!a.answers[i]) skipped.add(idFor(ref)) })
    a.flags.forEach((i) => flagged.add(idFor(a.refs[i])))
    if (!a.finished && a.mode === 'exam') continue
    for (const [k, v] of Object.entries(a.answers)) {
      const id = idFor(a.refs[k])
      if (!latest.has(id) || latest.get(id).at <= (v.at || a.start))
        latest.set(id, { at: v.at || a.start, right: v.right })
      if (v.right === false) everWrong.add(id)
    }
  }
  const saved = new Set(bookmarks.map((r) => idFor(r)))
  const noted = new Set(db.notes.map(note => note.q))
  const collections = { saved, flagged, notes: noted }
  const collection = collections[settings.collection]
  const specific = specificQuestionIds(settings.qid)
  const included = new Set(),
    refs = []
  const filters = {
    all: () => true,
    unseen: (id) => !latest.has(id),
    answered: (id) => latest.has(id),
    wrong: (id) => latest.get(id)?.right === false,
    everWrong: (id) => everWrong.has(id),
    right: (id) => latest.get(id)?.right === true,
    skipped: (id) => skipped.has(id),
  }
  for (const ref of pool) {
    const id = idFor(ref)
    if (
      included.has(id) ||
      (collection && !collection.has(id)) ||
      (specific.size && !specific.has(String(exactIdFor(ref)).toLowerCase())) ||
      !filters[settings.history](id)
    ) continue
    included.add(id)
    refs.push(ref)
  }
  return refs
}
function chooseRefs(pool, limit, order = builderSettings.order) {
  if (order === 'random') return mix(pool).slice(0, limit)
  if (order === 'ordered') return pool.slice(0, limit)
  const groups = new Map()
  for (const ref of pool) {
    if (!groups.has(ref.group)) groups.set(ref.group, [])
    groups.get(ref.group).push(ref)
  }
  const queues = mix([...groups.values()].map(mix)),
    result = []
  while (queues.length && result.length < limit) {
    const group = queues.shift()
    result.push(group.pop())
    if (group.length) queues.push(group)
  }
  return result
}

const pageSize = 24
function route() {
  try { return decodeURIComponent(location.hash.slice(1)) || 'dashboard' }
  catch { return 'dashboard' }
}
function go(path) {
  if (route() === path) {
    render()
  } else location.hash = encodeURI(path)
}
function notice(s) {
  $('toast').textContent = s
  clearTimeout(toastTime)
  toastTime = setTimeout(() => ($('toast').textContent = ''), 3200)
}
function button(text, action, kind = '', symbol = '') {
  return (
    '<button type="button" class="btn ' +
    kind +
    '" data-act="' +
    action +
    '">' +
    (symbol ? icon(symbol) : '') +
    esc(text) +
    '</button>'
  )
}
function tag(text, symbol) {
  return '<span class="pill">' + icon(symbol) + esc(text) + '</span>'
}
const tile = (color, name) =>
  '<span class="tile ' + color + '">' + icon(name) + '</span>'
function theme() {
  document.documentElement.dataset.theme = db.theme
  document.querySelector('meta[name="theme-color"]').content =
    getComputedStyle(document.documentElement).getPropertyValue('--ground').trim()
  document.documentElement.style.fontSize =
    Math.min(130, Math.max(85, db.scale)) * 0.16 + 'px'
  $('theme').innerHTML = icon(db.theme === 'dark' ? 'sun' : 'moon')
  $('theme').setAttribute(
    'aria-label',
    'Switch to ' + (db.theme === 'dark' ? 'light' : 'dark') + ' theme',
  )
}
const navigationGroups = [
  ['Workspace', [
    ['dashboard', 'Dashboard', 'dashboard'],
    ['custom', 'Custom practice', 'sliders'],
    ['statistics', 'Statistics', 'chart'],
  ]],
  ['Library', [
    ['library', 'Library', 'book'],
    ['bookmarks', 'Bookmarks', 'bookmark'],
    ['data', 'My data', 'database'],
    ['banks', 'Collections', 'layers'],
  ]],
]
function navigationLinks(current = '') {
  return navigationGroups.map(([group, links]) =>
    '<div class="nav-group" role="group" aria-label="' + group + '"><p class="nav-label">' + group + '</p>' +
    links.map(([path, label, symbol]) => '<a class="nav-btn' + (current === path ? ' sel' : '') +
      '" href="#' + path + '" title="' + label + '" aria-label="' + label + '"' + (current === path ? ' aria-current="page"' : '') + '>' +
      icon(symbol) + '<span>' + label + '</span></a>').join('') + '</div>'
  ).join('')
}
function nav() {
  $('workspace-nav').innerHTML = navigationLinks(route().startsWith('result/') ? 'statistics' : route().split('/')[0])
}
function updateSidebarAccount() {
  const chip = $('sidebar-account')
  const email = accountApi.session()?.email || ''
  const status = email ? accountSync.status() : 'Signed out'
  const description = (email || 'Account') + ' · ' + status
  if (chip.title === description) return
  chip.title = description
  chip.querySelector('.sync-initial').textContent = email ? Array.from(email)[0].toUpperCase() : '–'
  chip.querySelector('strong').textContent = email || 'Account'
  chip.querySelector('small').textContent = status
}
function setPage(s) {
  $('crumb').textContent = s === 'Other collections' ? 'Collections' : s
  document.title = s + ' · Casequire'
  nav()
  theme()
}
const compactNav = window.matchMedia('(max-width: 850px)')
const sidebarKey = 'casequire-sidebar-collapsed'
let sidebarCollapsed = false
try { sidebarCollapsed = localStorage.getItem(sidebarKey) === 'true' } catch {}
function syncSidebar() {
  const collapsed = !compactNav.matches && sidebarCollapsed
  document.body.classList.toggle('sidebar-collapsed', collapsed)
  $('sidebar').inert = compactNav.matches && !document.body.classList.contains('nav-open')
  const toggle = $('sidebar-toggle')
  toggle.setAttribute('aria-expanded', String(!collapsed))
  toggle.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar'
  toggle.setAttribute('aria-label', toggle.title)
}
$('sidebar-toggle').addEventListener('click', () => {
  sidebarCollapsed = !sidebarCollapsed
  syncSidebar()
  try { localStorage.setItem(sidebarKey, String(sidebarCollapsed)) } catch {}
})
syncSidebar()
function closeMenu(restoreFocus = false) {
  const wasOpen = document.body.classList.contains('nav-open')
  $('sidebar').removeAttribute('aria-modal')
  $('sidebar').removeAttribute('role')
  document.body.classList.remove('nav-open')
  $('scrim').hidden = true
  syncSidebar()
  $('workspace').inert = false
  $('menu').setAttribute('aria-expanded', 'false')
  if (wasOpen && restoreFocus && compactNav.matches) $('menu').focus()
}
compactNav.addEventListener('change', () => closeMenu(true))
function modal(title, body) {
  dialog.classList.remove('session-drawer', 'study-pause')
  $('modal').innerHTML =
    '<div class="modal-head"><h2>' +
    esc(title) +
    '</h2><button aria-label="Close dialog" class="icon-button" data-act="close">' +
    icon('x') +
    '</button></div><div class="modal-body">' +
    body +
    '</div>'
  dialog.setAttribute('aria-label', title)
  if (!dialog.open) dialog.showModal()
}
function heading(title, sub = '') {
  return (
    '<div class="page-head"><h1 class="page-title">' +
    esc(title) +
    '</h1>' +
    (sub ? '<p class="dim">' + esc(sub) + '</p>' : '') +
    '</div>'
  )
}
function empty(title, sub, ico = 'book') {
  return (
    '<section class="empty">' +
    tile('teal', ico) +
    '<h3>' +
    esc(title) +
    '</h3><p>' +
    esc(sub) +
    '</p></section>'
  )
}
const done = () => db.attempts.filter((a) => a.finished)
const active = () => db.attempts.filter((a) => !a.finished)
const activeFor = (t) =>
  db.attempts.some((a) => !a.finished && a.topic === t.id)
const doneFor = (t) => db.attempts.some((a) => a.finished && a.topic === t.id)
function recordPage(title,body,back='') {
  setPage(title)
  content.innerHTML = `<div class="record-page">${back}<header class="desk-head record-head"><h1>${esc(title)}</h1></header>${body}</div>`
}
function recordTabs(label,items) {
  return `<nav class="record-tabs" aria-label="${esc(label)}">${items.map(([path,title,current]) =>
    `<a href="#${path}"${current ? ' aria-current="page"' : ''}>${esc(title)}</a>`
  ).join('')}</nav>`
}
function recordSection(title,content) {
  return `<section class="record-section"><h2>${esc(title)}</h2>${content}</section>`
}
function recordRow(title,detail,action) {
  return `<div class="record-row"><div><strong>${esc(title)}</strong><p>${esc(detail)}</p></div>${action}</div>`
}
function recordFigures(figures) {
  return `<dl class="record-figures">${figures.map(([label,value,percent]) =>
    `<div><dt>${esc(label)}</dt><dd>${esc(value)}${Number.isFinite(percent)
      ? `<progress aria-hidden="true" max="100" value="${percent}"></progress>` : ''}</dd></div>`
  ).join('')}</dl>`
}
function recordEmpty(message, path, label) {
  return `<div class="record-empty-state"><p>${esc(message)}</p><a class="btn" href="#${esc(path)}">${esc(label)}</a></div>`
}
function topicCard(t) {
  const saved = db.saved.includes(t.id)
  const status = activeFor(t) ? 'In progress' : doneFor(t) ? 'Completed' : ''
  const badge = status ? `<span class="topic-status ${status === 'Completed' ? 'complete' : 'ongoing'}">${status}</span>` : ''
  const label = (saved ? 'Remove bookmark for ' : 'Bookmark ') + t.title
  return `<article class="test">
    <button class="test-open" data-topic="${esc(t.id)}">
      <h3>${esc(t.title)}</h3>
      <span class="test-meta">${fmt(t.refs.length)} ${t.refs.length === 1 ? 'question' : 'questions'}</span>
      ${badge}
    </button>
    <button class="mark" aria-label="${esc(label)}" title="${esc(label)}"
      aria-pressed="${saved}" data-save="${esc(t.id)}">${icon('bookmark')}</button>
  </article>`
}
function sessionRow(a) {
  const n = Object.keys(a.answers).length
  return (
    '<div class="active-session"><div><strong>' +
    esc(a.name) +
    '</strong><p>' +
    esc(a.mode === 'exam' ? a.deadline ? 'Timed exam' : 'Exam' : 'Study session') +
    ' · ' +
    n +
    ' of ' +
    a.refs.length +
    ' answered</p></div><button class="btn" data-session="' +
    a.id +
    '">Resume</button></div>'
  )
}
function dashboard() {
  setPage('Dashboard')
  const collections = db.collectionAttempts.filter(attempt => !attempt.single)
  const recent = active().concat(collections.filter(a => !a.finished)).sort((a, b) => b.start - a.start)[0]
  const finished = done().concat(collections.filter(a => a.finished)).sort((a, b) => b.finished - a.finished)
  const bookmarked = db.questions.length + db.collectionBookmarks.length
  const firstVisit = !recent && !finished.length && !bookmarked
  let correct = 0, graded = 0
  for (const attempt of finished) {
    correct += attempt.score.right
    graded += attempt.score.right + attempt.score.wrong
  }
  const count = value => firstVisit ? '—' : fmt(value)
  const figures = recordFigures([
    ['Completed tests', count(finished.length)],
    ['Graded answers', count(graded)],
    ['Accuracy', graded ? Math.round(100 * correct / graded) + '%' : '—'],
    ['Bookmarked questions', count(bookmarked)],
  ])
  const subjectCards = Array.from(subjects, ([id, subject]) =>
    `<a class="desk-subject" href="#dashboard/${esc(id)}">
      <strong>${esc(subject.title)}</strong>
      <small>${fmt(subject.questionCount)} ${subject.questionCount === 1 ? 'question' : 'questions'}</small>
    </a>`
  ).join('')
  content.innerHTML = `
    <div class="study-desk">
      <header class="desk-head">
        <div><h1>Study dashboard</h1>
          ${firstVisit ? '<p class="record-caption">Ready to begin? Create your first test to start tracking your progress.</p>' : ''}
        </div>
        <a class="btn desk-create" href="#custom">${icon('plus')}Create a test</a>
      </header>
      ${!accountApi.session() ? '<div class="record-row"><div><strong>Study across devices</strong><p>Sign in to save your progress to your account.</p></div><a class="btn" href="#data">Account</a></div>' : ''}
      ${recent ? `<section class="desk-resume"><h2>Continue studying</h2>
        ${sessionRow(recent)}
        <progress aria-label="Questions answered" value="${Object.keys(recent.answers).length}" max="${recent.refs.length}"></progress>
      </section>` : ''}
      <section class="desk-stats"><h2>Study progress</h2>${figures}</section>
      <section><h2>Practice by subject</h2><div class="desk-subjects">${subjectCards}</div></section>
      <div class="desk-columns">
        <section><h2>Recent results</h2>${finished.slice(0, 3).map(resultRow).join('') ||
          '<p class="record-empty">Your results will appear here when you finish a test.</p>'}</section>
        <section><h2>Quick links</h2>
          <a class="desk-entry" href="#library">${icon('book')}Library</a>
          <a class="desk-entry" href="#custom">${icon('sliders')}Custom practice</a>
          <button type="button" class="desk-entry" data-act="search">${icon('search')}Search</button>
        </section>
      </div>
    </div>`
}
function statistics(view) {
  const history = view === 'results'
  const finished = done().slice().sort((a,b) => new Date(b.finished) - new Date(a.finished))
  const tabs = recordTabs('Statistics views', [
    ['statistics', 'Overview', !history], ['statistics/results', 'Test results', history],
  ])
  const emptyHistory = recordEmpty('Finish a test to see your score and review your answers here.', 'custom', 'Create a test')
  if (history) {
    const ongoing = active().slice().reverse()
    recordPage('Statistics', tabs +
      (ongoing.length ? recordSection('In progress', ongoing.map(sessionRow).join('')) : '') +
      recordSection('Completed tests', finished.map(resultRow).join('') || emptyHistory))
    return
  }
  const correct = finished.reduce((total,a) => total + a.score.right, 0)
  const graded = correct + finished.reduce((total,a) => total + a.score.wrong, 0)
  recordPage('Statistics', tabs +
    recordSection('Performance', recordFigures([
      ['Completed tests',fmt(finished.length)], ['Graded answers',fmt(graded)],
      ['Answer accuracy',graded ? Math.round(100 * correct / graded) + '%' : '—', graded ? 100 * correct / graded : null],
    ])) +
    recordSection('Latest result', finished.length ? resultRow(finished[0]) : emptyHistory) +
    recordSection('Question bank', `<p class="record-caption">${fmt(questionTopics.size)} questions across ${fmt(topics.length)} topics.</p>`))
}
function resultRow(a) {
  const date = new Date(a.finished).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})
  return recordRow(a.name, `${date} · ${a.score.right} of ${a.refs.length} correct`,
    `<a class="btn" href="#result/${esc(a.id)}">View result</a>`)
}
function topicsIn(subjectId, systemId) {
  const available = subjects.get(subjectId)?.topics ?? topics
  return systemId ? available.filter((topic) => topic.systems.includes(systemId)) : available
}
function systemOptions(subjectId) {
  const available = new Set(topicsIn(subjectId).flatMap((topic) => topic.systems))
  return [['', 'All systems'], ...[...systems].filter(([id]) => available.has(id))]
}
function questionId(ref) {
  return ref && byID.get(ref.t)?.ids[ref.n]
}
function distinctQuestionCount(topicList) {
  return new Set(topicList.flatMap((topic) => topic.refs.map(questionId))).size
}
function categoriesIn(subjectId, scopedTopics) {
  const eligible = new Set(scopedTopics.map((topic) => topic.id))
  return (categories.get(subjectId) || [])
    .map((category) => ({
      ...category,
      topics: category.topics.filter((topic) => eligible.has(topic.id)),
    }))
    .filter((category) => category.topics.length)
}
function relatedTopicLinks(id) {
  const related = questionTopics.get(id) || []
  if (related.length < 2) return ''
  return '<details class="question-classification"><summary>Related topics</summary><div class="tags">' +
    related.map((topic) =>
      '<a class="chip" href="#test/' + esc(topic.id) + '">' + esc(topic.title) + '</a>',
    ).join('') + '</div></details>'
}
function browseTests(id, system = '') {
  const subject = subjects.get(id)
  if (id !== 'all' && !subject) return go('dashboard')
  const options = systemOptions(id)
  if (!options.some(([key]) => key === system)) return go('dashboard/' + id)
  if (browseSubject !== id) {
    browseSubject = id
    filter = ''
    testStatus = 'all'
    page = 1
  }
  if (browseSystem !== system) {
    browseSystem = system
    page = 1
  }
  const scoped = topicsIn(id, system)
  const title = subject?.title || 'All topics'
  setPage(title)
  content.innerHTML =
    '<a class="back" href="#dashboard">' +
    icon('left') +
    'All subjects</a><div class="headrow"><div id="browse-title">' +
    heading(title, fmt(scoped.length) + ' topics · ' + fmt(distinctQuestionCount(scoped)) + ' questions') +
    '</div><div class="view-toggle"><button class="' +
    (db.layout === 'grid' ? 'sel' : '') +
    '" data-layout="grid" aria-label="Grid view" aria-pressed="' +
    (db.layout === 'grid') +
    '">' +
    icon('dashboard') +
    '</button><button class="' +
    (db.layout === 'list' ? 'sel' : '') +
    '" data-layout="list" aria-label="List view" aria-pressed="' +
    (db.layout === 'list') +
    '">' +
    icon('list') +
    '</button></div></div><div class="shelf-tools">' +
    selectControl('browse-system', 'System', options, system) +
    '<label class="searchbox">' +
    icon('search') +
    '<input id="filter" type="search" placeholder="' +
    (subject ? 'Search topics and categories...' : 'Search topics...') +
    '" aria-label="Filter topics" value="' +
    esc(filter) +
    '"></label>' +
    selectControl('status', 'Filter by status', [
      ['all', 'All topics'],
      ['saved', 'Bookmarked'],
      ['active', 'In progress'],
      ['done', 'Completed'],
    ], testStatus, false) +
    '</div><div id="catalog" aria-busy="true"><div class="catalog-loading" role="status" aria-label="Loading topics">' +
    '<span></span>'.repeat(3) + '</div></div>'
  const catalog = $('catalog')
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (catalog.isConnected && catalog.getAttribute('aria-busy') === 'true') renderCatalog()
  }))
}
function renderCatalog() {
  $('catalog').setAttribute('aria-busy', 'false')
  const term = filter.trim().toLowerCase()
  const available = topicsIn(browseSubject, browseSystem).filter(
    (t) =>
      (testStatus === 'all' ||
        (testStatus === 'saved' && db.saved.includes(t.id)) ||
        (testStatus === 'active' && activeFor(t)) ||
        (testStatus === 'done' && doneFor(t))),
  )
  if (subjects.has(browseSubject)) {
    renderCategories(available, term)
    return
  }
  const found = available.filter((t) => t.title.toLowerCase().includes(term))
  const pages = Math.max(1, Math.ceil(found.length / pageSize))
  page = Math.min(page, pages)
  $('catalog').innerHTML = found.length
    ? '<div class="tests ' +
      (db.layout === 'list' ? 'list-mode' : '') +
      '">' +
      found
        .slice((page - 1) * pageSize, page * pageSize)
        .map(topicCard)
        .join('') +
      '</div><div class="pagination"><span>' +
      fmt((page - 1) * pageSize + 1) +
      '–' +
      fmt(Math.min(page * pageSize, found.length)) +
      ' of ' +
      fmt(found.length) +
      '</span><div class="row"><button aria-label="Previous page" class="btn" data-page="-1" ' +
      (page === 1 ? 'disabled' : '') +
      '>' +
      icon('left') +
      '</button><span>' +
      page +
      ' / ' +
      pages +
      '</span><button aria-label="Next page" class="btn" data-page="1" ' +
      (page === pages ? 'disabled' : '') +
      '>' +
      icon('right') +
      '</button></div></div>'
    : empty('No matching topics', 'Try a different search or filter.', 'search')
}
const openCategories = new Map()
function renderCategories(available, term) {
  const container = $('catalog')
  const previous = openCategories.get(browseSubject) || new Set()
  const groups = categoriesIn(browseSubject, available)
    .map((category) => ({
      ...category,
      topics: category.title.toLowerCase().includes(term)
        ? category.topics
        : category.topics.filter((topic) => topic.title.toLowerCase().includes(term)),
    }))
    .filter((category) => category.topics.length)
  container.innerHTML = groups.length
    ? '<div class="topic-categories">' + groups.map((group) => {
      const count = group.topics.length
      return '<details class="topic-category" data-category="' + esc(group.title) + '"' +
        (term || previous.has(group.title) ? ' open' : '') +
        '><summary>' + icon('folder') + '<strong>' + esc(group.title) + '</strong><span>' +
        fmt(count) + (count === 1 ? ' topic' : ' topics') +
        '</span></summary><div class="tests ' + (db.layout === 'list' ? 'list-mode' : '') +
        '">' + group.topics.map(topicCard).join('') + '</div></details>'
    }).join('') + '</div>'
    : empty('No matching topics', 'Try a different search or filter.', 'search')
  if (!term) {
    openCategories.set(browseSubject, previous)
    for (const group of container.querySelectorAll('[data-category]')) {
      group.addEventListener('toggle', () => {
        if (group.open) previous.add(group.dataset.category)
        else previous.delete(group.dataset.category)
      })
    }
  }
}
function modes(sessionMode = mode, optionAttribute = 'data-mode') {
  return (
    '<div class="modes">' +
    [
      ['study', 'Study mode', 'Immediate answers and explanations.', 'book'],
      ['exam', 'Exam mode', 'Timed, with feedback after submission.', 'clock'],
    ]
      .map(
        ([v, t, s, i]) =>
          '<button type="button" class="mode ' +
          (sessionMode === v ? 'chosen' : '') +
          '" ' + optionAttribute + '="' +
          v +
          '" aria-pressed="' +
          (sessionMode === v) +
          '">' +
          icon(i) +
          '<span><strong>' +
          t +
          '</strong><small>' +
          s +
          '</small></span></button>',
      )
      .join('') +
    '</div>'
  )
}
function startLabel(customized, sessionMode = mode) {
  return sessionMode === 'exam' ? 'Start exam' : customized ? 'Start custom practice' : 'Start practice'
}
function info(t, source, system) {
  setPage('Topic')
  const subject = subjects.get(source)
  const libraryPath = source === 'library' ? route().split('/').slice(3).join('/') : null
  const libraryFolder = libraryPath === '' ? libraryRoot : libraryFolders.get(libraryPath)
  const back =
    subject?.topics.includes(t) || source === 'all'
      ? '/' + source + (system && t.systems.includes(system) ? '/' + system : '')
      : ''
  content.innerHTML =
    '<a class="back" href="' +
    (libraryFolder ? libraryURL(libraryFolder) : '#dashboard' + esc(back)) +
    '">' +
    icon('left') +
    esc(libraryFolder?.title || (back ? subject?.title || 'All topics' : 'All subjects')) +
    '</a>' +
    heading(libraryFolder ? libraryName(t.id) : t.title, fmt(t.refs.length) + (t.refs.length === 1 ? ' question' : ' questions')) +
    '<div class="topic-classification">' +
    '<div><strong>Subjects</strong><div class="tags">' +
    t.subjects.map((id) =>
      '<a class="chip" href="#dashboard/' + esc(id) + '">' + esc(subjects.get(id).title) + '</a>',
    ).join('') +
    '</div></div><div><strong>Systems</strong><div class="tags">' +
    t.systems.map((id) => {
      const context = subject?.id || 'all'
      return '<a class="chip" href="#dashboard/' + esc(context) + '/' + esc(id) + '">' +
        esc(systems.get(id)) + '</a>'
    }).join('') +
    '</div></div></div>' +
    '<div class="setup-card"><h2 class="section-head">Choose a mode</h2>' +
    modes() +
    button(startLabel(false), 'start', 'primary') +
    '</div><div style="margin-top:16px">' +
    active()
      .filter((a) => a.topic === t.id)
      .map(sessionRow)
      .join('') +
    '</div>'
}
function matchingTopics() {
  const term = $('pick-search')?.value.trim().toLowerCase() || ''
  const available = topicsIn(builderSettings.subject, builderSettings.system)
  const folder = libraryFolders.get(builderSettings.libraryPath)
  const ordered = (folder || libraryRoot).topicIds
  const scoped = builderSettings.category
    ? categoriesIn(builderSettings.subject, available)
        .find((group) => group.title === builderSettings.category)?.topics || []
    : available
  const eligible = new Set(scoped)
  return ordered.map((id) => byID.get(id)).filter((t) =>
    eligible.has(t) &&
    (t.title.toLowerCase().includes(term) || libraryName(t.id).toLowerCase().includes(term)),
  )
}
const pickBatch = 150
let pickLimit = pickBatch
function pickerFolderRow(folder, eligible) {
  if (!folder.topicIds.some(id => eligible.has(id))) return ''
  return `<div class="pick-folder-row">
    ${topicSelectionControl('folder', folder.path, folder.title)}
    <button type="button" class="pick-folder" data-pick-folder="${esc(folder.path)}">${esc(folder.title)}</button>
  </div>`
}
function picker(reset = true) {
  const folder = libraryFolders.get(builderSettings.libraryPath) || libraryRoot
  const matches = matchingTopics()
  const eligible = new Set(matches.map((topic) => topic.id))
  const searching = Boolean($('pick-search').value.trim())
  const folders = searching ? [] : folder.children
  const hits = searching ? matches : folder.topics.filter((id) => eligible.has(id)).map((id) => byID.get(id))
  const folderButton = (entry, className) => '<button type="button" class="' + className +
    '" data-pick-folder="' + esc(entry.path) + '">' + esc(entry.title) + '</button>'
  $('pick-location').innerHTML = libraryTrail(folder).map((entry) => entry === folder
    ? '<strong tabindex="-1" aria-current="location">' + esc(entry.title) + '</strong>'
    : folderButton(entry, 'plain')).join('<span aria-hidden="true">/</span>')
  const folderRows = folders.map(entry => pickerFolderRow(entry, eligible)).join('')
  content.querySelector('[data-act=select-all]').disabled = !matches.length

  if (reset) {
    pickLimit = pickBatch
    $('picks').scrollTop = 0
  }
  const list = $('picks')
  const oldLimit = list.querySelectorAll('[data-pick]').length
  const moreWasFocused = document.activeElement?.dataset.act === 'more-topics'
  list.innerHTML = folderRows + hits
      .slice(0, pickLimit)
      .map(
        (t) =>
          '<label><input type="checkbox" data-pick="' +
          esc(t.id) +
          '" ' +
          (selectedTopics.has(t.id) ? 'checked' : '') +
          '>' +
          esc(libraryName(t.id)) +
          ' <small class="dim">(' +
          t.refs.length +
          ')</small></label>',
      )
      .join('') || '<p class="hint">No topics match. Try another folder or clear your filters.</p>'
  if (hits.length > pickLimit)
    list.insertAdjacentHTML(
      'beforeend',
      button('Show more topics (' + fmt(pickLimit) + ' of ' + fmt(hits.length) + ')', 'more-topics', 'pick-more'),
    )
  if (moreWasFocused) list.querySelectorAll('[data-pick]')[oldLimit]?.focus()
  pickSummary()
}
function pickSummary() {
  const count = matchingRefs().length
  const choosing = builderSettings.scope === 'selected'
  if (choosing) {
    syncTopicSelection($('picks'), new Set(matchingTopics().map(topic => topic.id)))
    $('picked').innerHTML = selectedTopics.size > 8
      ? '<span class="chip">' + fmt(selectedTopics.size) + ' topics selected</span>'
      : Array.from(selectedTopics, id =>
          `<button type="button" class="chip" data-unpick="${esc(id)}" aria-label="Remove ${esc(byID.get(id).title)}">${esc(libraryName(id))} ×</button>`
        ).join('')
    content.querySelector('[data-act="clear-topics"]').disabled = !selectedTopics.size
  }
  $('available').textContent = (choosing ? fmt(selectedTopics.size) + (selectedTopics.size === 1 ? ' topic selected' : ' topics selected') : 'All topics') + ' · ' +
    (choosing && !selectedTopics.size ? '0 questions available. Choose at least one topic.'
    : count ? fmt(count) + (count === 1 ? ' question available' : ' questions available')
    : 'No questions match these settings.')
  const input = $('num-q')
  input.max = Math.max(1, count)
  input.value = count ? Math.min(customCount, count) : ''
  input.disabled = !count
  $('start-custom').disabled = !count || selectionBusy
  const missing = [...specificQuestionIds()].filter(id => !qindex.has(id))
  $('qid-status').textContent = missing.length ? 'Unknown IDs: ' + missing.join(', ') : ''
  updateAutomaticTime()
}
function updateAutomaticTime() {
  const count = Number($('num-q').value)
  $('exam-duration').placeholder = count ? `Automatic (${count + 10} min)` : 'Automatic'
}
function builderSystemControl() {
  return selectControl('pick-system', 'System', systemOptions(builderSettings.subject), builderSettings.system)
}
function builderCategoryControl() {
  const { subject, system } = builderSettings
  const available = categoriesIn(subject, topicsIn(subject, system))
  if (!available.some((group) => group.title === builderSettings.category))
    builderSettings.category = ''
  if (!available.length) return ''
  return selectControl('pick-category', 'Category', [
    ['', 'All categories'],
    ...available.map((group) => [group.title, group.title]),
  ], builderSettings.category)
}
function practiceBuilder(settings, sessionMode, topicPicker, prefix = '', entireBankLabel = 'Entire bank') {
  const id = name => prefix + name
  const choosing = settings.scope === 'selected'
  const history = selectControl(id('history-filter'),'Answer history', [
    ['all','Any history'], ['unseen','Not attempted'], ['answered','Previously answered'],
    ['wrong','Last answer incorrect'], ['everWrong','Ever answered incorrectly'],
    ['right','Last answer correct'], ['skipped','Skipped in a completed test'],
  ],settings.history)
  const collection = selectControl(id('collection-filter'),'Question pool', [
    ['all','All questions'], ['saved','Bookmarked questions'], ['flagged','Flagged for review'],
    ['notes','Questions with notes'],
  ],settings.collection)
  const order = selectControl(id('mix-order'),'Question order', [
    ['random','Random order'], ['balanced','Spread evenly across topics'], ['ordered','Topic order'],
  ],settings.order)
  return `<form id="${id('builder')}" class="practice-builder">
    <div class="build-sections">
    <section class="build-section"><h2>Session mode</h2>${modes(sessionMode, prefix ? 'data-bank-mode' : 'data-mode')}
      <label class="build-control exam-time" id="${id('duration-field')}"${sessionMode === 'exam' ? '' : ' hidden'}>Time limit (minutes)
        <input type="number" id="${id('exam-duration')}" min="1" max="1440" placeholder="Automatic" value="${esc(settings.duration)}"${sessionMode === 'exam' ? '' : ' disabled'}>
      </label>
    </section>
    <section class="build-section"><h2>Question selection</h2>
      <fieldset class="build-scope"><legend>Topics</legend>
        <label><input type="radio" name="${id('topic-scope')}" value="all"${choosing ? '' : ' checked'}>${entireBankLabel}</label>
        <label><input type="radio" name="${id('topic-scope')}" value="selected"${choosing ? ' checked' : ''}>Choose topics</label>
      </fieldset>
      <div id="${id('topic-picker')}"${choosing ? '' : ' hidden'}>
        ${topicPicker}
      </div>
      <div class="build-grid build-filters">${collection}${history}</div>
    </section>
    <details class="builder-advanced"${settings.qid || settings.name || settings.order !== 'random' ? ' open' : ''}>
      <summary>More options <small>Order, question IDs and session name</small></summary>
      <div class="build-grid">${order}<label class="build-control">Session name
        <input id="${id('session-name')}" maxlength="100" placeholder="Optional" value="${esc(settings.name)}"></label></div>
      <label class="build-control">Specific question IDs
        <textarea id="${id('specific-qids')}" aria-describedby="${id('qid-status')}" rows="2" placeholder="Separate IDs with spaces or commas">${esc(settings.qid)}</textarea></label>
      <p class="hint" id="${id('qid-status')}" role="status"></p>
    </details>
    </div>
    <aside class="build-summary" aria-labelledby="${id('summary-title')}">
      <div class="build-overview">
        <h2 id="${id('summary-title')}">Your test</h2>
        <p class="build-mode-summary"><span class="summary-study">Study mode</span><span class="summary-exam">Exam mode</span></p>
        <p id="${id('available')}" role="status"></p>
      </div>
      <div class="build-launch">
      <div><label class="build-control" for="${id('num-q')}">Number of questions</label>
        <div class="build-count"><input id="${id('num-q')}" type="number" inputmode="numeric" min="1" step="1" required aria-describedby="${id('available')}" aria-errormessage="${id('count-error')}">
          <small class="count-error" id="${id('count-error')}" role="status">Enter a whole number from 1 up to the available count.</small></div></div>
      <button type="submit" class="btn primary" id="${id('start-custom')}">${startLabel(true, sessionMode)}</button>
    </div>
    </aside>
    ${prefix ? '<p class="bank-error" role="alert"></p>' : ''}
  </form>`
}
function custom() {
  const subject = selectControl('pick-subject','Subject', [
    ['', 'All subjects'], ...Array.from(subjects.values(), s => [s.id,s.title]),
  ],builderSettings.subject)
  const pickerMarkup = `<div class="build-grid">${subject}<div id="pick-system-field">${builderSystemControl()}</div>
        <div id="pick-category-field">${builderCategoryControl()}</div></div>
      <label class="searchbox">${icon('search')}<input type="search" id="pick-search" aria-label="Search topics" placeholder="Search topics in this folder"></label>
      <nav id="pick-location" aria-label="Topic location"></nav>
      <div class="picklist" id="picks"></div>
      <div class="pick-actions">${button('Add all matching topics','select-all')} ${button('Clear selection','clear-topics','plain')}</div>
      <div class="tags" id="picked"></div>`
  recordPage('Custom practice', practiceBuilder(builderSettings, mode, pickerMarkup))
  if (builderSettings.scope === 'selected') picker()
  else pickSummary()
}
function marksList() {
  const showTopics = route() === 'bookmarks/topics'
  const saved = topics.filter(t => db.saved.includes(t.id))
  const tabs = recordTabs('Bookmark collections', [
    ['bookmarks', `Questions (${fmt(db.questions.length)})`, !showTopics],
    ['bookmarks/topics', `Topics (${fmt(saved.length)})`, showTopics],
  ])
  let rows
  if (showTopics) {
    rows = saved.map(t => recordRow(t.title, `${fmt(t.refs.length)} questions`,
      `<div class="record-actions"><a class="btn" href="#test/${esc(t.id)}">Open</a>
        <button class="icon-button" data-save="${esc(t.id)}" aria-label="Remove bookmark for ${esc(t.title)}">${icon('x')}</button></div>`)).join('')
  } else {
    rows = db.questions.map(r => {
      const title = byID.get(r.t)?.title || r.t
      return recordRow(title, `Question ${r.n + 1}${r.q ? ' · ' + r.q : ''}`,
        `<div class="record-actions"><button class="btn" data-openq="${esc(r.t)}" data-n="${esc(r.n)}">Open</button>
          <button class="icon-button" data-removeq="${esc(r.t)}" data-n="${esc(r.n)}" aria-label="Remove bookmark for question ${r.n + 1} in ${esc(title)}">${icon('x')}</button></div>`)
    }).join('')
  }
  const hint = showTopics ? 'Use the bookmark button on a topic to save it here.' : 'Choose Save question during a session to revisit it here.'
  recordPage('Bookmarks', tabs + recordSection(showTopics ? 'Saved topics' : 'Saved questions',
    rows || recordEmpty(hint, showTopics ? 'dashboard/all' : 'custom', showTopics ? 'Browse topics' : 'Create a test')))
}
function dataPage() {
  const backup = recordRow('Backup file', 'Download your sessions, results, notes, bookmarks and settings, or restore a Casequire backup in this browser.',
    '<div class="record-actions">' + button('Export backup', 'export', '', 'download') +
    button('Restore backup', 'restore', '', 'upload') + '</div>') +
    '<input type="file" accept=".json,application/json" id="backup-file" hidden>'
  const feedback = db.feedback.length ? recordSection('Question feedback',
    recordRow('Saved feedback', `${fmt(db.feedback.length)} feedback entries on this device.`,
      button('Export feedback', 'export-feedback', '', 'download'))) : ''
  recordPage('My data', accountSection() + recordSection('Study backup', backup) + feedback)
}
async function loadTest(id) {
  if (!additionalBanks.owns(id) && !byID.has(id)) throw Error('Unknown test.')
  if (cache.has(id)) return cache.get(id)
  if (pending.has(id)) return pending.get(id)
  const task = (async () => {
    if (additionalBanks.owns(id)) {
      const data = await additionalBanks.loadQuestions(id)
      cache.set(id, data)
      return data
    }
    const response = await accountApi.studyFile('tests/' + id + '.json.gz')
    if (!response.ok)
      throw Error('This site could not load the test (HTTP ' + response.status + ').')
    // A host can serve the gzip file directly or apply its own HTTP compression.
    const bytes = new Uint8Array(await response.arrayBuffer())
    const body = new Response(bytes)
    const json = bytes[0] === 0x1f && bytes[1] === 0x8b
      ? new Response(body.body.pipeThrough(new DecompressionStream('gzip')))
      : body
    const data = await json.json()
    if (!Array.isArray(data.questions) || !data.questions.length)
      throw Error('The test file contains no questions.')
    if (
      data.questions.length !== byID.get(id).count ||
      data.questions.some((q, i) => String(q.id) !== byID.get(id).ids[i])
    )
      throw Error(
        'This test file does not match the question index.',
      )
    cache.set(id, data)
    return data
  })()
  pending.set(id, task)
  try {
    return await task
  } finally {
    pending.delete(id)
  }
}
function safeURL(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  try {
    const u = new URL(raw, document.baseURI)
    return u.protocol === 'https:' ? u.href : ''
  } catch {
    return ''
  }
}
function rich(raw, keys = false) {
  const source = document.createElement('template')
  source.innerHTML = String(raw || '')
  const allow = new Set([
    'p',
    'div',
    'ul',
    'ol',
    'li',
    'strong',
    'b',
    'em',
    'i',
    'u',
    'sub',
    'sup',
    'table',
    'caption',
    'tfoot',
    'tbody',
    'tr',
    'td',
    'th',
    'thead',
    'br',
    'hr',
    'span',
    'a',
    'img',
    'h3',
    'h4',
    'blockquote',
    'small',
    'figure',
    'figcaption',
  ])
  function walk(node) {
    if (node.nodeType === 3) return esc(clean(node.nodeValue))
    if (node.nodeType !== 1) return ''
    const tag = node.localName
    if (
      [
        'style',
        'script',
        'iframe',
        'object',
        'embed',
        'svg',
        'math',
        'form',
        'video',
        'audio',
        'link',
      ].includes(tag)
    )
      return ''
    const inside = Array.from(node.childNodes, walk).join('')
    if (!allow.has(tag)) return inside
    if (tag === 'img') {
      const url = safeURL(node.getAttribute('src'))
      return url
        ? '<img loading="lazy" referrerpolicy="no-referrer" src="' +
            esc(url) +
            '" alt="' +
            esc(node.getAttribute('alt') || 'Clinical illustration') +
            '">'
        : ''
    }
    if (tag === 'a') {
      const url = safeURL(node.getAttribute('href'))
      return url
        ? '<a target="_blank" rel="noopener noreferrer" href="' +
            esc(url) +
            '">' +
            inside +
            '</a>'
        : inside
    }
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>'
    if (tag === 'table')
      return '<div class="reader-table" tabindex="0" role="region" aria-label="Question table"><table>' +
        inside + '</table></div>'
    if (tag === 'th' || tag === 'td') {
      const spans = ['rowspan', 'colspan'].map((attr) => {
        const value = node.getAttribute(attr)
        return /^\d{1,3}$/.test(value || '') ? ' ' + attr + '="' + value + '"' : ''
      }).join('')
      return '<' + tag + spans + '>' + inside + '</' + tag + '>'
    }
    if (node.classList.contains('Highlight') && keys)
      return '<mark class="key-visible">' + inside + '</mark>'
    if (node.classList.contains('wichtig'))
      return '<strong>' + inside + '</strong>'
    if (
      tag === 'div' &&
      node.firstElementChild?.tagName === 'STRONG' &&
      /^tip$/i.test(node.firstElementChild.textContent.trim())
    )
      return (
        '<div class="tip">' +
        inside.replace(
          '<strong>Tip</strong>',
          '<strong>Attending tip</strong>',
        ) +
        '</div>'
      )
    return '<' + tag + '>' + inside + '</' + tag + '>'
  }
  return Array.from(source.content.childNodes, walk).join('')
}
function media(urls, alt) {
  const items = Array.from(
    new Set(
      (Array.isArray(urls) ? urls : [])
        .map((x) => safeURL(typeof x === 'string' ? x : x?.url))
        .filter(Boolean),
    ),
  )
  return items.length
    ? '<div class="media-row">' +
        items
          .map(
            (url) =>
              '<a href="' +
              esc(url) +
              '" target="_blank" rel="noopener noreferrer"><img referrerpolicy="no-referrer" loading="lazy" src="' +
              esc(url) +
              '" alt="' +
              alt +
              '"></a>',
          )
          .join('') +
        '</div>'
    : ''
}
function correctLabels(q) {
  const data = q._grade?.correct_labels
  if (Array.isArray(data) && data.length) return data.map(String)
  const z = String(q.correct_answer || '').match(/^\s*([A-Z])(?:[.)\s]|$)/i)
  if (z) return [z[1].toUpperCase()]
  return (q.options || [])
    .filter((o) => clean(o.text).trim() === clean(q.correct_answer).trim())
    .map((o) => String(o.label))
}
function explanation(q, guidance) {
  const audio = safeURL(typeof q.audio === 'string' ? q.audio : q.audio?.url),
    video = safeURL(typeof q.video === 'string' ? q.video : q.video?.url)
  const body = guidance.general || (!q.collectionQuestion && !guidance.options.size
    ? '<p>' + esc(q.correct_answer || 'Explanation unavailable.') + '</p>' : '')
  return (
    (body ? '<div class="rich">' + body + '</div>' : '') +
    media(q.explanation_images, 'Explanation image') +
    (audio
      ? '<audio controls preload="none" src="' + esc(audio) + '"></audio>'
      : '') +
    (video
      ? '<a class="btn" target="_blank" rel="noopener noreferrer" href="' +
        esc(video) +
        '">Open video explanation</a>'
      : '') +
    (guidance.credits ? '<footer class="question-source">' + guidance.credits + '</footer>' : '')
  )
}
function score(a) {
  const vals = Object.values(a.answers),
    right = vals.filter((v) => v.right === true).length,
    ungraded = vals.filter((v) => v.right === null).length,
    wrong = vals.length - right - ungraded
  return {
    right,
    wrong,
    ungraded,
    blank: a.refs.length - vals.length,
    marks: right * 4 - wrong,
  }
}
function finish(a, at = Date.now()) {
  if (a.finished) return
  if (activeStudyClock?.attempt === a) stopStudyClock(at)
  delete a.pausedAt
  a.finished = at
  a.score = score(a)
  save()
}
function expire() {
  const now = Date.now()
  let updateList = false
  for (const a of [...active(), ...db.collectionAttempts.filter(a => !a.finished)]) {
    if (a.deadline && now >= a.deadline) {
      finish(a, a.deadline)
      if (route() === 'session/' + a.id) {
        if (dialog.open) dialog.close()
        go('result/' + a.id)
        notice('Time is up. Your exam has been submitted.')
      } else updateList = true
    }
  }
  const current = route().split('/')
  if (topics.length && updateList && !dialog.open &&
      (['dashboard', 'results', 'test', 'statistics'].includes(current[0]) ||
        current[0] === 'banks' && current[2] === 'statistics')) render()
}
function timerText(a) {
  const sec = Math.max(0, Math.ceil(((a.deadline || 0) - Date.now()) / 1000))
  return [Math.floor(sec / 60), String(sec % 60).padStart(2, '0')].join(':')
}
function makeSession(name, topic, refs, minutes, sessionMode) {
  const start = Date.now(),
    a = {
      id: uid(),
      name,
      topic,
      refs,
      mode: sessionMode,
      at: 0,
      start,
      finished: 0,
      answers: {},
      flags: [],
      deadline: sessionMode === 'exam' ? start + minutes * 60000 : null,
    }
  db.attempts.push(a)
  save()
  resetQuestionView()
  go('session/' + a.id)
}
function mix(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
async function startSession(customized = false) {
  if (selectionBusy) return
  const t = byID.get(route().split('/')[1]),
    buildRoute = route(),
    sessionMode = mode
  let refs, name, topic, minutes
  if (customized) {
    const limit = Number($('num-q')?.value)
    if (!Number.isInteger(limit) || limit < 1) return
    refs = chooseRefs(matchingRefs(), limit).map(({ t, n }) => ({ t, n }))
    name =
      builderSettings.name.trim() ||
      (builderSettings.scope === 'selected' && selectedTopics.size === 1
        ? byID.get([...selectedTopics][0]).title + ' practice'
        : 'Custom practice')
    topic = null
    minutes = Number(builderSettings.duration) || refs.length + 10
  } else {
    if (!t) return
    refs = t.refs
    name = t.title
    topic = t.id
    minutes = t.minutes + t.refs.length - t.count
  }
  if (!refs.length) return
  selectionBusy = true
  const startButton = customized
    ? $('start-custom')
    : content.querySelector('[data-act=start]')
  if (startButton) {
    startButton.disabled = true
    startButton.textContent = 'Loading questions…'
  }
  try {
    await loadTest(refs[0].t)
    if (route() === buildRoute) makeSession(name, topic, refs, minutes, sessionMode)
  } catch (err) {
    if (route() === buildRoute) sourceError(err)
  } finally {
    selectionBusy = false
    if (startButton) {
      startButton.disabled = customized && !matchingRefs().length
      startButton.textContent = startLabel(customized)
    }
  }
}
function sourceError(err) {
  modal(
    'Could not load questions',
    '<p>The topic could not be loaded. Check your connection and try again.</p><p class="hint">' +
      esc(err.message) +
      '</p><div class="modal-actions">' +
      button('Close', 'close') +
      '</div>',
  )
}
function currentA() {
  const [view,id] = route().split('/')
  if (!['session','review','result'].includes(view)) return
  return db.attempts.find(a => a.id === id) || db.collectionAttempts.find(a => a.id === id)
}
function collectionReturn(attempt) {
  const path = 'banks/' + attempt.collection
  return attempt.topic ? path + '/topics/' + attempt.topic : path
}
const qRef = (a) => a.refs[a.at]
const qData = (a) => {
  const r = qRef(a)
  return cache.get(r.t)?.questions[r.n]
}
function currentQKey(t, n) {
  if (additionalBanks.owns(t)) return db.collectionBookmarks.some(ref => ref.t === t && ref.n === n)
  const id = questionId({ t, n })
  return db.questions.some((r) => questionId(r) === id)
}
function toggleQ(t, n) {
  const on = currentQKey(t, n)
  if (additionalBanks.owns(t)) {
    const collectionBookmarks = on ? db.collectionBookmarks.filter(ref => ref.t !== t || ref.n !== n)
      : [...db.collectionBookmarks, { t, n, title: questionExcerpt(cache.get(t).questions[n]) }]
    if (!save({ ...db, collectionBookmarks })) return on
    db.collectionBookmarks = collectionBookmarks
    return !on
  }
  if (on) db.questions = db.questions.filter((r) => questionId(r) !== questionId({ t, n }))
  else db.questions.push({ t, n, q: byID.get(t).ids[n] })
  save()
  return !on
}
function optionRow(a, label, html) {
  const struck = a.eliminated?.[a.at]?.includes(label) || false
  const title = (struck ? 'Restore' : 'Strike out') + ' option ' + label
  return '<div class="choice-row' + (struck ? ' struck' : '') + '">' + html +
    '<button class="strike-choice" data-strike="' + esc(label) + '" aria-pressed="' + struck +
    '" aria-label="' + esc(title) + '" title="' + esc(title) + '">' + icon(struck ? 'history' : 'x') + '</button></div>'
}

function question(a, review = false) {
  const q = qData(a),
    ans = a.answers[a.at],
    labels = correctLabels(q),
    flag = a.flags.includes(a.at)
  const studyTools = review || a.mode === 'study'
  const state = !review && studyTools ? choiceState(a, q) : null
  const collection = q.collectionQuestion
  const show = review || studyAnswerVisible(q, state, labels)
  const guidance = studyTools ? questionGuidance(q) : null
  const keyAvailable = studyTools && /class=["'][^"']*Highlight/i.test(q.raw_text || '')
  const hasTimer = a.deadline && !a.finished
  const note = db.notes.find((entry) => entry.q === q.id)
  const existingNotes = $('question-notes')
  const noteContext = [review ? 'review' : 'session', a.id, a.at, q.id].join('/')
  const sameNotes = existingNotes?.dataset.context === noteContext
  const liveEditor = sameNotes && existingNotes.querySelector('form')
  const noteVisible = sameNotes && existingNotes.querySelector('.saved-note')
  const highlight = quizKeys ?? show
  const tipOpen = quizView.tip ?? show
  const activeQuestion = a.id + '/' + a.at
  if (!review) trackStudyClock(a)
  if (review && !quizView.reviewExpanded)
    quizView.reviewExpanded = new Set(q.options.map((option) => String(option.label)))
  if (viewedQuestion !== activeQuestion) {
    viewedQuestion = activeQuestion
    questionOpenedAt = studyElapsed(a)
  }
  const tool = (label, action, symbol, pressed) =>
    '<button class="plain" data-act="' + action + '"' +
    (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') +
    '>' + (symbol ? icon(symbol) : '') + esc(label) + '</button>'
  const ankiReady = labels.length && (collection ? show : review || (studyTools && (ans || state?.shown)))
  const marked = currentQKey(qRef(a).t, qRef(a).n)
  const menuItem = (label, name, symbol, { disabled, pressed, toolbarFallback } = {}) =>
    '<button type="button" data-act="' + name + '"' +
    (toolbarFallback ? ' class="toolbar-fallback"' : '') + (disabled ? ' disabled' : '') +
    (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') + '>' + icon(symbol) + esc(label) + '</button>'
  const more = '<div class="question-overflow"><button class="plain overflow-tools" type="button" aria-label="More actions" ' +
    'aria-expanded="false" aria-controls="question-actions" data-act="question-menu">' + icon('more') + '</button>' +
    '<div id="question-actions" class="question-actions" role="group" aria-label="Question actions" hidden>' +
    menuItem(note ? 'View notes' : 'Add notes', 'notes', 'note', { toolbarFallback: true }) +
    menuItem('Mark', 'flag', 'flag', { toolbarFallback: true, pressed: flag }) +
    menuItem(marked ? 'Remove bookmark' : 'Save question', 'qmark', 'bookmark') +
    menuItem('Share question', 'share-question', 'upload') +
    (studyTools ? menuItem('Get Anki card', 'anki', 'star', { toolbarFallback: true, disabled: !ankiReady }) : '') +
    '<hr>' + '<button type="button" data-feedback="">' + icon('feedback') + 'Give feedback</button>' +
    menuItem('Copy question ID', 'copy-qid', 'link') +
    (!a.finished ? menuItem('Finish session', 'finish', 'checkcircle') : '') + '</div></div>'
  const selected = ans?.label.split(',') || []
  const draft = a.drafts?.[a.at] || selected
  const renderOption = o => {
    const label = String(o.label)
    if (collection && show) return reviewOption(o, ans, labels, guidance, false, true)
    if (collection && state?.revealed.has(label))
      return reviewOption(o, { label }, labels, guidance, false, true)
    const chosen = q.groups ? draft[o.group] === label : selected.includes(label)
    if (review) return reviewOption(o, ans, labels, guidance, quizView.reviewExpanded.has(label))
    if (state?.revealed.has(label))
      return optionRow(a, label, reviewOption(o, ans, labels, guidance, state.expanded.has(label)))
    const disabled = a.eliminated?.[a.at]?.includes(label)
    const html = '<button class="option' + (chosen ? ' chosen' : '') + '" data-option="' +
      esc(label) + '"' + (disabled ? ' disabled' : '') + ' aria-pressed="' + chosen + '"><strong>' + esc(o.letter || label) +
      '</strong><span>' + esc(clean(o.text)) + '</span></button>'
    return optionRow(a, label, html)
  }
  const options = q.groups
    ? q.groups.map((group, index) => '<section class="matching-group" aria-label="Part ' + (index + 1) +
        '"><p class="matching-prompt">' + esc(group.prompt) + '</p>' + group.options.map(renderOption).join('') + '</section>').join('')
    : q.options.map(renderOption).join('')
  const topicLink = q.classifiedTopic
    ? '<div class="classification"><a class="chip" href="#banks/' + a.collection + '/topics/' +
      q.classifiedTopic.id + '">' + esc(q.classifiedTopic.title) + '</a></div>' : ''
  const rationale = show ? explanation(q, guidance) : ''
  const extra = collection
    ? (rationale ? '<section class="collection-explanation" aria-labelledby="collection-explanation-title" tabindex="-1">' +
        '<h2 id="collection-explanation-title">Explanation</h2>' + rationale + '</section>' : '') +
      (show ? topicLink : '')
    : rationale + (show ? relatedTopicLinks(questionId(qRef(a))) : '')
  const canSubmitParts = q.groups?.every((_, index) =>
    draft[index] && !state?.revealed.has(draft[index]) && !a.eliminated?.[a.at]?.includes(draft[index]))
  const submitParts = q.groups && !show
    ? '<div class="matching-submit"><button class="btn primary" data-act="submit-parts"' +
      (canSubmitParts ? '' : ' disabled') + '>Submit answer</button></div>' : ''
  const last = a.at === a.refs.length - 1
  content.innerHTML =
    '<header class="session-header"><div class="session-brandbar">' +
    '<button id="question-menu-button" data-act="palette" aria-haspopup="dialog" aria-label="Open session navigation">' +
    icon('menu') + '</button><div class="reader-identity"><img src="assets/mark.svg?v=casequire" alt="" width="30" height="30"><div><b>Casequire</b><span>' + (review ? 'Answer review' : a.mode === 'exam' ? 'Exam mode' : 'Study mode') +
    '</span></div></div></div><button class="session-search" data-act="search">' + icon('search') +
    (collection ? 'Search collection' : 'Search question bank') + '</button></header>' +
    '<article class="question-sheet"><header class="sheet-meta"><h1>' + esc(a.name) + '</h1><span>' +
    (a.at + 1) + ' / ' + a.refs.length + '</span>' +
    (hasTimer ? '<span id="countdown"' + (quizView.hideTimer ? ' hidden' : '') + '>' + esc(timerText(a)) + ' remaining</span>' +
      tool(quizView.hideTimer ? 'Show timer' : 'Hide timer', 'toggle-timer') : '') +
    readerFontControl() + '</header>' +
    '<div class="stem">' + (q.raw_text ? rich(q.raw_text, highlight && keyAvailable) : esc(clean(q.text))) +
    '</div>' + media(q.question_images, 'Question image') +
    '<div id="question-notes" data-context="' + esc(noteContext) + '">' + (noteVisible ? savedNoteMarkup(note) : '') + '</div>' +
    '<div class="question-tools" role="group" aria-label="Question tools"><div>' +
    (keyAvailable ? tool('Key info', 'keys', 'list', highlight) : '') +
    (guidance?.tip ? tool('Attending tip', 'tip', 'help', tipOpen) : '') +
    tool('Labs', 'labs', 'clipboard', !$('lab-pane').hidden) + '</div><div class="reader-secondary">' +
    tool(note ? 'View notes' : 'Add notes', 'notes', 'note') + tool('Mark', 'flag', 'flag', flag) +
    (studyTools ? (ankiReady ? tool('Get Anki card', 'anki', 'star')
      : '<button class="plain" type="button" disabled>' + icon('star') + 'Get Anki card</button>') : '') +
    more + '</div></div>' +
    (guidance?.tip ? '<section class="attending-tip" id="attending-tip" aria-label="Attending tip"' +
      (tipOpen ? '' : ' hidden') + '>' + icon('steth') + '<div class="rich">' +
      guidance.tip + '</div><div class="feedback-row"><button class="plain" data-feedback="tip">' + icon('feedback') + 'Give feedback</button></div></section>' : '') +
    '<div class="options">' + options + '</div>' + submitParts +
    (extra ? '<div class="question-extra">' + extra + '</div>' : '') + '</article>' +
    '<div class="review-tools" role="group" aria-label="Review tools">' +
    (state && labels.length && !show ? tool('Show answer', 'show-answer', 'checkbox') : '') +
    (!collection && show && (review || state) ? '<button class="plain" id="toggle-explanations" data-act="toggle-explanations">Hide all explanations</button>' : '') +
    '<div class="review-secondary">' +
    (!a.finished ? (ans || state?.shown ? tool('Reset question', 'reset-question', 'history') :
      '<button class="plain" type="button" disabled>' + icon('history') + 'Reset question</button>') : '') +
    (studyTools ? (show && guidance?.rates ? tool(quizView.hideStats ? 'Show stats' : 'Hide stats', 'toggle-stats', quizView.hideStats ? 'eye' : 'eyeoff')
      : (collection ? '' : '<button class="plain" type="button" disabled>' + icon('eyeoff') + 'Hide stats</button>')) : '') +
    '</div></div>' +
    '<nav class="session-footer" aria-label="Question navigation">' +
    button(review ? 'Exit review' : 'Exit session', review ? 'summary' : 'exit-reader') +
    '<button aria-label="Previous question" data-jump="' + (a.at - 1) + '"' + (a.at === 0 ? ' disabled' : '') + '>' + icon('left') + '<span>Previous</span></button>' +
    (last ? button(review || a.mode === 'study' ? 'See analysis' : 'Finish exam', review ? 'summary' : 'finish', 'advance')
      : '<button class="advance" aria-label="' + (ans || review ? 'Next' : 'Skip') + ' question" data-jump="' + (a.at + 1) + '"><span>' + (ans || review ? 'Next' : 'Skip') + '</span> ' + icon('right') + '</button>') + '</nav>'
  if (liveEditor) $('question-notes').replaceWith(existingNotes)
  updateExplanationToggle()
  updateReaderFont()
  rememberQuestionPreview(a, q)
  if (a.pausedAt && !dialog.open) pauseDialog()
}
function updateExplanationToggle() {
  const tool = $('toggle-explanations')
  if (tool) tool.textContent = content.querySelector('details[data-rationale]:not([open])')
    ? 'Show all explanations' : 'Hide all explanations'
}
function resetQuestionView() {
  quizKeys = null
  quizView.tip = null
  quizView.reviewExpanded = null
}
async function showQuestion(a, review, version) {
  if (!a) return go('statistics/results')
  if (!review && a.finished) return go('result/' + a.id)
  if (review && !a.finished) return go('session/' + a.id)
  setPage(review ? 'Answer review' : 'Questions')
  const r = qRef(a)
  if (!cache.has(r.t))
    content.innerHTML =
      '<div class="panel" role="status">Loading questions…</div>'
  try {
    await loadTest(r.t)
    if (version === routeVersion) {
      if (!qData(a)) throw Error('This question is unavailable in this browser.')
      question(a, review)
      const next = a.refs[a.at + 1]
      if (next && next.t !== r.t) loadTest(next.t).catch(() => {})
    }
  } catch (e) {
    if (version === routeVersion)
      content.innerHTML =
        empty('Unable to load this test', e.message, 'book') +
        '<div class="data-actions">' +
        button('Try again', 'retry') +
        button(a.collection ? 'Back to collection' : 'Back to dashboard', 'exit-reader') +
        '</div>'
  }
}
function choose(label) {
  const a = currentA()
  if (!a || a.finished || a.pausedAt || !route().startsWith('session/')) return
  expire()
  if (a.finished) return
  const q = qData(a)
  const option = q?.options.find(option => String(option.label) === label)
  if (!option) return
  const labels = correctLabels(q)
  const state = a.mode === 'study' ? choiceState(a, q) : null
  if (q.groups) {
    if (studyAnswerVisible(q, state, labels) || state?.revealed.has(label) || a.eliminated?.[a.at]?.includes(label)) return
    a.drafts ??= {}
    const choices = a.drafts[a.at] ||= a.answers[a.at]?.label.split(',') || []
    choices[option.group] = label
    save()
    question(a)
    content.querySelector('[data-option="' + CSS.escape(label) + '"]')?.focus({ preventScroll: true })
    return
  }
  if (state?.revealed.has(label)) {
    const detail = content.querySelector('details[data-rationale="' + CSS.escape(label) + '"]')
    if (detail) {
      detail.classList.add('reveal-rationale')
      detail.open = !detail.open
    }
    return
  }
  if (a.eliminated?.[a.at]?.includes(label)) return
  if (state) {
    state.revealed.add(label)
    state.expanded.add(label)
    if (labels.includes(label))
      for (const option of q.options) state.revealed.add(String(option.label))
    saveChoiceState(a, state)
  }
  if (!state || !a.answers[a.at])
    a.answers[a.at] = { label, at: Date.now(), right: labels.length ? labels.includes(label) : null }
  save()
  question(a)
  const key = CSS.escape(label)
  const selector = !state ? 'button[data-option="' + key + '"]'
    : q.collectionQuestion ? '[data-graded-option="' + key + '"]'
    : 'details[data-rationale="' + key + '"] summary'
  const choice = content.querySelector(selector)
  choice?.classList.add('answer-picked')
  choice?.closest('details')?.classList.add('reveal-rationale')
  choice?.focus({ preventScroll: true })
}
function toggleStrike(label) {
  const a = currentA()
  if (!a || a.finished || a.pausedAt || !qData(a)?.options.some(o => String(o.label) === label)) return
  a.eliminated ??= {}
  const current = a.eliminated[a.at] || []
  a.eliminated[a.at] = current.includes(label) ? current.filter(id => id !== label) : [...current, label]
  save()
  question(a)
  content.querySelector('[data-strike="' + CSS.escape(label) + '"]')?.focus({ preventScroll: true })
}
function jump(n) {
  const a = currentA()
  if (!a || a.pausedAt || n < 0 || n >= a.refs.length) return
  if (dialog.open) dialog.close()
  if (n !== a.at) $('question-notes')?.replaceChildren()
  a.at = n
  resetQuestionView()
  save()
  render()
  window.scrollTo(0, 0)
}
function askFinish() {
  const a = currentA()
  if (!a || a.finished) return
  const missing = a.refs.length - Object.keys(a.answers).length
  modal(
    'Finish this test?',
    '<p>' +
      (missing
        ? 'You have ' +
          missing +
          ' unanswered question' +
          (missing === 1 ? '' : 's') +
          '. '
        : 'You have answered every question. ') +
      'Submit to see your score and review the explanations.</p><div class="modal-actions">' +
      button('Continue test', 'close') +
      button('Submit test', 'submit', 'primary') +
      '</div>',
  )
}
function summary(a) {
  if (!a || !a.finished) return go('statistics/results')
  const s = a.score
  const revealed = Object.entries(a.studyReview || {}).filter(([index, state]) =>
    state.shown && !a.answers[index],
  ).length
  const breakdown = [['Correct',s.right],['Incorrect',s.wrong],['Unanswered',s.blank]]
  if (s.ungraded) breakdown.push(['Ungraded',s.ungraded])
  let offset = 0
  const segments = breakdown.map(([label, count]) => {
    const start = offset
    offset += count
    return `<rect class="outcome-${label.toLowerCase()}" x="${start}" y="0" width="${count}" height="1"/>`
  }).join('')
  const details = `<svg class="result-bar" aria-hidden="true" viewBox="0 0 ${a.refs.length} 1" preserveAspectRatio="none">${segments}</svg>
    <dl class="record-breakdown">${breakdown.map(([label,value]) =>
      `<div><dt><i aria-hidden="true" class="outcome-${label.toLowerCase()}"></i>${label}</dt><dd>${fmt(value)}</dd></div>`
    ).join('')}</dl>`
  recordPage(a.name,
    `<p class="record-caption">Completed ${esc(new Date(a.finished).toLocaleString())}</p>` +
    recordFigures([['Correct overall',Math.round(100 * s.right / a.refs.length) + '%'],
      ['Marks',`${s.marks} / ${a.refs.length * 4}`],['Questions',fmt(a.refs.length)]]) +
    recordSection('Answer breakdown', details + (revealed ? `<p class="record-caption">Revealed without answering: ${fmt(revealed)}</p>` : '')) +
    button('Review answers', 'review', 'primary', 'book'),
    `<a class="back" href="#${a.collection ? 'banks/' + a.collection + '/statistics' : 'statistics/results'}">${icon('left')}${a.collection ? 'Collection statistics' : 'Test results'}</a>`)
}
function settings() {
  modal(
    'Display settings',
    '<div class="settings-line"><div><strong>Theme</strong><p class="hint">' +
      (db.theme === 'dark' ? 'Dark' : 'Light') +
      ' appearance</p></div>' +
      button('Switch theme', 'theme') +
      '</div><div class="settings-line"><strong>Text size</strong><div class="number-actions">' +
      button('A−', 'smaller') +
      '<button class="plain" data-act="reset-size">' +
      db.scale +
      '%</button>' +
      button('A+', 'larger') +
      '</div></div>',
  )
}
function searchResults() {
  const field = $('global'),
    term = field.value.trim().toLowerCase(),
    output = $('search-results')
  const attempt = currentA()
  if (!term) {
    output.innerHTML = '<p class="hint">' + (attempt?.collection
      ? 'Enter question text or a question ID.' : 'Enter a topic name or a question ID.') + '</p>'
    return
  }
  if (attempt?.collection && qData(attempt)) {
    output.innerHTML = additionalBanks.searchItems(attempt, term) || '<p class="hint">No matching questions in this collection.</p>'
    return
  }
  const words = term.split(/\s+/)
  const results = topics
      .filter((t) => {
        const titles = (t.title + ' ' + libraryName(t.id)).toLowerCase()
        return words.every((word) => titles.includes(word))
      })
      .slice(0, 18),
    qs = term.length >= 3 ? qindex.get(term) || [] : []
  output.innerHTML =
    qs
      .slice(0, 30)
      .map(
        (r) =>
          '<button data-openq="' +
          esc(r.t) +
          '" data-n="' +
          r.n +
          '">' +
          icon('file') +
          '<span>' +
          esc(byID.get(r.t).ids[r.n]) +
          '<small>' +
          esc(byID.get(r.t).title) +
          ' · Question ' +
          (r.n + 1) +
          '</small></span></button>',
      )
      .join('') +
      results
        .map(
          (t) =>
            '<button data-topic="' +
            esc(t.id) +
            '">' +
            icon('book') +
            '<span>' +
            esc(t.title) +
            '<small>' +
            t.refs.length +
            ' questions</small></span></button>',
        )
        .join('') || '<p class="hint">No matching topics or question IDs.</p>'
}
function searchDialog() {
  const collection = currentA()?.collection
  const placeholder = collection ? 'Question text or question ID' : 'Topic name or question ID'
  modal(
    collection ? 'Search collection' : 'Search question bank',
    '<label class="searchbox">' + icon('search') +
      '<input id="global" type="search" aria-label="' + placeholder + '" placeholder="' + placeholder +
      '"></label><div class="modal-list" id="search-results"></div>',
  )
  $('global').focus()
  searchResults()
}
function downloadFile(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function exportData() {
  downloadFile(JSON.stringify({ app: 'clinical-qbank', version: 1, data: db }),
    'casequire-backup.json', 'application/json')
}
function validRef(r) {
  return (
    r &&
    byID.has(r.t) &&
    Number.isInteger(r.n) &&
    r.n >= 0 &&
    r.n < byID.get(r.t).count
  )
}
function validBackup(raw) {
  if (raw?.app !== 'clinical-qbank' || raw.version !== 1)
    throw Error('Choose a Casequire backup file.')
  const d = raw.data
  if (
    !d ||
    !Array.isArray(d.saved) ||
    !d.saved.every((t) => byID.has(t)) ||
    !Array.isArray(d.questions) ||
    !d.questions.every(validRef) ||
    !Array.isArray(d.attempts) ||
    (d.collectionAttempts !== undefined && !Array.isArray(d.collectionAttempts)) ||
    (d.collectionBookmarks !== undefined && (!Array.isArray(d.collectionBookmarks) ||
      !d.collectionBookmarks.every(ref => additionalBanks.validRef(ref) && typeof ref.title === 'string')))
  )
    throw Error('This backup contains unrecognized records.')
  for (const a of [...d.attempts, ...(d.collectionAttempts || [])]) {
    const collection = d.collectionAttempts?.includes(a)
    if (
      !a ||
      typeof a.name !== 'string' ||
      !/^[\da-f-]{36}$/i.test(a.id) ||
      !['exam', 'study'].includes(a.mode) ||
      !Array.isArray(a.refs) ||
      !a.refs.length ||
      !a.refs.every(ref => collection ? additionalBanks.validRef(ref) && ref.t === 'collection:' + a.collection : validRef(ref)) ||
      (collection && a.topic !== undefined && !/^[a-z0-9-]+$/.test(a.topic)) ||
      !Number.isInteger(a.at) ||
      a.at < 0 ||
      a.at >= a.refs.length ||
      !Array.isArray(a.flags) ||
      !a.flags.every(
        (n) => Number.isInteger(n) && n >= 0 && n < a.refs.length,
      ) ||
      !a.answers ||
      typeof a.answers !== 'object' ||
      Array.isArray(a.answers) ||
      !Number.isFinite(a.start) ||
      !Number.isFinite(a.finished) ||
      (a.mode === 'exam' && !(collection && a.deadline === null) && !Number.isFinite(a.deadline))
    )
      throw Error('The backup includes an incomplete session.')
    for (const [k, v] of Object.entries(a.answers)) {
      if (
        !/^\d+$/.test(k) ||
        Number(k) >= a.refs.length ||
        !v ||
        typeof v.label !== 'string' ||
        ![true, false, null].includes(v.right)
      )
        throw Error('Invalid answer record.')
    }
    if (a.drafts !== undefined && (!collection || !a.drafts || typeof a.drafts !== 'object' ||
      Array.isArray(a.drafts) || !Object.entries(a.drafts).every(([i, ids]) =>
        /^\d+$/.test(i) && Number(i) < a.refs.length && Array.isArray(ids) &&
        ids.every(id => id === null || typeof id === 'string'))))
      throw Error('Invalid matching answer drafts.')
    if (a.eliminated !== undefined) {
      if (!a.eliminated || typeof a.eliminated !== 'object' || Array.isArray(a.eliminated) ||
        !Object.entries(a.eliminated).every(([i, ids]) => /^\d+$/.test(i) && Number(i) < a.refs.length &&
          Array.isArray(ids) && ids.every(id => typeof id === 'string')))
        throw Error('Invalid eliminated choices.')
    }
    if (a.studyReview !== undefined) {
      if (!a.studyReview || typeof a.studyReview !== 'object' || Array.isArray(a.studyReview) ||
        !Object.entries(a.studyReview).every(([i, state]) =>
          /^\d+$/.test(i) && Number(i) < a.refs.length && state &&
          typeof state.shown === 'boolean' &&
          [state.revealed, state.expanded].every((labels) =>
            Array.isArray(labels) && labels.every((label) => typeof label === 'string'))))
        throw Error('Invalid study review state.')
    }
    if (a.questionPreviews !== undefined &&
      (!a.questionPreviews || typeof a.questionPreviews !== 'object' || Array.isArray(a.questionPreviews) ||
        !Object.entries(a.questionPreviews).every(([i, value]) =>
          /^\d+$/.test(i) && Number(i) < a.refs.length &&
          typeof value === 'string' && value.length <= questionPreviewLimit + 1)))
      throw Error('Invalid question previews.')
    if ((a.pausedAt !== undefined && (a.mode !== 'study' || !Number.isFinite(a.pausedAt))) ||
      (a.studyMs !== undefined && (!Number.isFinite(a.studyMs) || a.studyMs < 0)))
      throw Error('Invalid timer state.')
    if (a.finished) a.score = score(a)
  }
  return {
    ...blank(),
    saved: [...new Set(d.saved)],
    questions: d.questions.map((r) => ({
      t: r.t,
      n: r.n,
      q: byID.get(r.t).ids[r.n],
    })),
    attempts: d.attempts,
    collectionAttempts: d.collectionAttempts || [],
    collectionBookmarks: d.collectionBookmarks || [],
    notes: Array.isArray(d.notes) ? d.notes.filter(validQuestionEntry).map(restoredNote) : [],
    feedback: Array.isArray(d.feedback) ? d.feedback.filter((entry) =>
      validQuestionEntry(entry) && typeof entry.section === 'string' && Number.isFinite(entry.at),
    ) : [],
    theme: d.theme === 'dark' ? 'dark' : 'light',
    layout: d.layout === 'list' ? 'list' : 'grid',
    readerScale: normalizeReaderFont(d.readerScale),
    scale: Number.isFinite(d.scale)
      ? Math.max(85, Math.min(130, d.scale))
      : 100,
  }
}
let restoreCandidate = null
async function readBackup(input) {
  try {
    const file = input.files[0]
    if (!file) return
    restoreCandidate = validBackup(JSON.parse(await file.text()))
    modal(
      'Restore study backup?',
      '<p>Replace this browser’s saved progress with ' +
        restoreCandidate.attempts.length +
        ' session(s) and ' +
        (restoreCandidate.saved.length + restoreCandidate.questions.length) +
        ' bookmark(s) from the backup.</p><div class="modal-actions">' +
        button('Cancel', 'close') +
        button('Restore backup', 'confirm-restore', 'primary') +
        '</div>',
    )
  } catch (e) {
    notice(e.message)
  } finally {
    input.value = ''
  }
}
async function openSingle(t, n) {
  if (!validRef({ t, n })) return
  const startRoute = route()
  try {
    await loadTest(t)
    if (route() !== startRoute) return
    const existing = active().find(
      (a) =>
        a.mode === 'study' &&
        a.refs.length === 1 &&
        a.refs[0].t === t &&
        a.refs[0].n === n,
    )
    if (existing) return go('session/' + existing.id)
    makeSession(byID.get(t).title, null, [{ t, n }], 1, 'study')
  } catch (e) {
    sourceError(e)
  }
}
function showAccessPage(message = '') {
  document.body.classList.remove('reading-session')
  document.title = 'Account · Casequire'
  $('crumb').textContent = 'Account'
  $('workspace-nav').replaceChildren()
  content.innerHTML = '<section class="record-page"><header class="desk-head"><h1>Casequire</h1></header>'+
    recordRow('Private question bank', message || 'Sign in to study and sync your progress.',
      button('Sign in','account-sign-in','primary')+(accountApi.session() ? button('Retry','account-reload')+button('Switch account','account-switch') : button('Create account','account-register')))+'</section>'
}
function render() {
  if (accountBoot) return
  closeDropdown()
  const version = ++routeVersion
  const [tab, id, source, system] = route().split('/')
  const inSession = tab === 'session' || tab === 'review'
  if (!inSession) closeLabs(false)
  document.body.classList.toggle('reading-session', inSession)
  if (inSession) syncLabLayout()
  if (activeStudyClock && (tab !== 'session' || activeStudyClock.attempt.id !== id))
    stopStudyClock()
  if (!inSession) {
    viewedQuestion = ''
    quizView.navigatorFilter = 'all'
  }
  switch (tab) {
    case 'question': {
      const ref = qindex.get(id?.toLowerCase())?.[0]
      return ref ? openSingle(ref.t, ref.n) : go('dashboard')
    }
    case 'dashboard':
      return id ? browseTests(id, source) : dashboard()
    case 'statistics':
      return statistics(id)
    case 'library':
      return renderLibrary(route().slice('library/'.length))
    case 'custom':
      return custom()
    case 'bookmarks':
      return marksList()
    case 'results':
      history.replaceState(null, '', '#statistics/results')
      return statistics('results')
    case 'banks':
      return additionalBanks.render(id, source, system, version)
    case 'data':
      return dataPage()
    case 'test':
      return byID.has(id) ? info(byID.get(id), source, system) : go('dashboard')
    case 'session':
    case 'review':
      return showQuestion(currentA(), tab === 'review', version)
    case 'result':
      return summary(currentA())
    default:
      return go('dashboard')
  }
}
function action(type) {
  const a = currentA()
  switch (type) {
    case 'account-sign-in': return accountDialog(false)
    case 'account-reload': return location.reload()
    case 'account-switch': return accountApi.signOut(accountApi.session().id).then(() => location.reload()).catch(err => notice(err.message))
    case 'account-register': return accountDialog(true)
    case 'account-sync': return accountSync.sync().then(ok => { if (!ok) { dataPage(); notice(accountSync.status()) } })
    case 'account-versions': return accountSync.exportVersions()
    case 'account-sign-out': return accountSync.signOut().catch(error => notice(error.message))
    case 'exit-reader':
      if (dialog.open) dialog.close()
      return go(a?.collection ? collectionReturn(a) : 'dashboard')
    case 'dashboard':
    case 'custom':
      return go(type)
    case 'search':
      return searchDialog()
    case 'close':
      dialog.close()
      return
    case 'close-nav':
      return closeMenu(true)
    case 'more-topics':
      pickLimit += pickBatch
      return picker(false)
    case 'select-all':
      for (const topic of matchingTopics()) selectedTopics.add(topic.id)
      return picker(false)
    case 'clear-topics':
      selectedTopics.clear()
      return picker(false)
    case 'select-library':
      return toggleLibrarySelection()
    case 'clear-library-selection':
      selectedTopics.clear()
      return updateLibrarySelection()
    case 'practice-selection':
      return practiceLibrarySelection()
    case 'practice-library':
      return practiceLibraryFolder()
    case 'settings':
      closeMenu(true)
      return settings()
    case 'reader-font':
      return toggleReaderFont($('reader-font-popover')?.hidden)
    case 'theme':
      db.theme = db.theme === 'dark' ? 'light' : 'dark'
      save()
      theme()
      if (dialog.open) settings()
      return
    case 'smaller':
    case 'larger':
    case 'reset-size':
      db.scale =
        type === 'reset-size'
          ? 100
          : Math.max(85, Math.min(130, db.scale + (type === 'larger' ? 5 : -5)))
      save()
      theme()
      return settings()
    case 'start':
      return startSession(false)
    case 'finish':
      return askFinish()
    case 'submit':
      if (a) {
        expire()
        if (!a.finished) finish(a)
        if (dialog.open) dialog.close()
        return go('result/' + a.id)
      }
      return
    case 'summary':
      if (a) return go('result/' + a.id)
      return
    case 'review':
      if (a) {
        a.at = 0
        save()
        return go('review/' + a.id)
      }
      return
    case 'flag':
      if (a) {
        a.flags = a.flags.includes(a.at)
          ? a.flags.filter((n) => n !== a.at)
          : [...a.flags, a.at]
        save()
        render()
      }
      return
    case 'qmark':
      if (a) {
        if (dialog.open) dialog.close()
        const r = qRef(a)
        notice(toggleQ(r.t, r.n) ? 'Question bookmarked' : 'Bookmark removed')
        render()
      }
      return
    case 'tip':
      quizView.tip = $('attending-tip').hidden
      $('attending-tip').hidden = !quizView.tip
      content.querySelector('[data-act="tip"]').setAttribute('aria-pressed', quizView.tip)
      return
    case 'labs':
      return showLabs()
    case 'notes': {
      if (!a || !qData(a)) return
      const slot = $('question-notes')
      const note = db.notes.find(entry => entry.q === qData(a).id)
      if (!note || slot.querySelector('form')) return showNoteEditor(qData(a))
      slot.innerHTML = savedNoteMarkup(note)
      slot.querySelector('[data-act="edit-note"]').focus({ preventScroll: true })
      slot.scrollIntoView({ block: 'nearest' })
      return
    }
    case 'hide-note':
      $('question-notes').replaceChildren()
      focusNoteTrigger()
      return
    case 'edit-note':
      if (a && qData(a)) showNoteEditor(qData(a))
      return
    case 'anki': {
      const q = a && qData(a)
      if (q && (a.finished || (a.mode === 'study' && (q.collectionQuestion
        ? studyAnswerVisible(q, choiceState(a, q), correctLabels(q))
        : a.answers[a.at] || a.studyReview?.[a.at]?.shown)))) exportAnki(q)
      return
    }
    case 'question-menu':
      return toggleQuestionActions($('question-actions')?.hidden)
    case 'copy-qid':
      if (a && qData(a) && navigator.clipboard)
        navigator.clipboard.writeText(qData(a).sourceId || qData(a).id)
          .then(() => notice('Question ID copied'))
          .catch(() => notice('Select the question ID to copy it.'))
      else notice('Select the question ID to copy it.')
      return
    case 'share-question':
      if (a && qData(a)) shareQuestion(qData(a))
      return
    case 'copy-question-link': {
      const field = $('share-url')
      if (!field) return
      field.select()
      navigator.clipboard?.writeText(field.value)
        .then(() => notice('Question link copied'))
        .catch(() => notice('Copy the selected link.'))
      return
    }
    case 'submit-parts': {
      if (!a || a.finished || a.pausedAt || !route().startsWith('session/')) return
      expire()
      if (a.finished) return
      const q = qData(a)
      if (!q?.groups) return
      const draft = a.drafts?.[a.at] || a.answers[a.at]?.label.split(',') || []
      const correct = correctLabels(q)
      const state = a.mode === 'study' ? choiceState(a, q) : null
      if (studyAnswerVisible(q, state, correct) || !q.groups.every((group, index) =>
        group.options.some(o => o.label === draft[index]) && !state?.revealed.has(draft[index]) &&
        !a.eliminated?.[a.at]?.includes(draft[index]))) return
      const wrong = draft.filter(label => !correct.includes(label))
      const right = !wrong.length
      if (state) {
        const visible = right ? q.options.map(option => String(option.label)) : wrong
        for (const label of visible) state.revealed.add(label)
        saveChoiceState(a, state)
      }
      if (!state || !a.answers[a.at])
        a.answers[a.at] = { label: draft.join(','), at: Date.now(), right }
      save()
      question(a)
      if (state) {
        const feedback = wrong.length ? '[data-graded-option="' + CSS.escape(wrong[0]) + '"]' : '.collection-explanation, [data-graded-option]'
        content.querySelector(feedback)?.focus({ preventScroll: true })
      }
      return
    }
    case 'show-answer':
      if (a?.mode === 'study' && !a.finished && !a.pausedAt && qData(a)) {
        const alreadyOpen = new Set([...content.querySelectorAll('details[data-rationale][open]')].map(el => el.dataset.rationale))
        revealStudyAnswer(a, qData(a))
        question(a)
        for (const detail of content.querySelectorAll('details[data-rationale][open]')) {
          if (!alreadyOpen.has(detail.dataset.rationale)) detail.classList.add('reveal-rationale')
        }
        content.querySelector('.collection-explanation, #toggle-explanations')?.focus({ preventScroll: true })
        if (!a.answers[a.at]) notice('Answer revealed without recording an answer')
      }
      return
    case 'toggle-explanations': {
      const show = !!content.querySelector('details[data-rationale]:not([open])')
      if (a?.mode === 'study' && !a.finished) {
        const state = choiceState(a, qData(a))
        state.expanded = show ? new Set(state.revealed) : new Set()
        saveChoiceState(a, state)
        save()
      }
      content.querySelectorAll('details[data-rationale]').forEach((detail) => {
        if (show && !detail.open) detail.classList.add('reveal-rationale')
        detail.open = show
      })
      updateExplanationToggle()
      return
    }
    case 'toggle-stats':
      quizView.hideStats = !quizView.hideStats
      content.querySelectorAll('.answer-rate').forEach((rate) => { rate.hidden = quizView.hideStats })
      content.querySelector('[data-act="toggle-stats"]').innerHTML = icon(quizView.hideStats ? 'eye' : 'eyeoff') +
        (quizView.hideStats ? 'Show stats' : 'Hide stats')
      return
    case 'toggle-timer':
      quizView.hideTimer = !quizView.hideTimer
      if (a && qData(a)) {
        question(a)
        content.querySelector('[data-act="toggle-timer"]')?.focus({ preventScroll: true })
      }
      return
    case 'pause-study':
      if (a?.mode === 'study' && !a.finished) {
        setStudyPaused(a, true)
        updateReaderClocks(a)
        pauseDialog()
      }
      return
    case 'resume-study':
      if (a?.mode === 'study' && a.pausedAt) {
        setStudyPaused(a, false)
        trackStudyClock(a)
        dialog.close()
        updateReaderClocks(a)
        content.querySelector('#question-menu-button')?.focus({ preventScroll: true })
      }
      return
    case 'reset-question':
      if (a && !a.finished)
        modal('Reset this question?', '<p>Clear your answer, revealed explanations, and crossed-out options for this question.</p><div class="modal-actions">' +
          button('Cancel', 'close') + button('Reset question', 'confirm-question-reset', 'primary') + '</div>')
      return
    case 'confirm-question-reset':
      if (dialog.open) dialog.close()
      expire()
      if (a && !a.finished && route().startsWith('session/')) {
        delete a.answers[a.at]
        if (a.studyReview) delete a.studyReview[a.at]
        if (a.eliminated) delete a.eliminated[a.at]
        if (a.drafts) delete a.drafts[a.at]
        resetQuestionView()
        save()
        render()
      }
      return
    case 'export-feedback':
      downloadFile(JSON.stringify(db.feedback, null, 2), 'casequire-feedback.json', 'application/json')
      return
    case 'keys':
      quizKeys = content.querySelector('[data-act="keys"]')?.getAttribute('aria-pressed') !== 'true'
      return render()
    case 'palette':
      return showSessionMenu(a)
    case 'session-main':
      return showSessionMenu(a, true)
    case 'retry':
      return render()
    case 'export':
      return exportData()
    case 'restore':
      return $('backup-file')?.click()
    case 'confirm-restore':
      if (restoreCandidate && save(restoreCandidate)) {
        activeStudyClock = null
        db = restoreCandidate
        restoreCandidate = null
        dialog.close()
        expire()
        render()
        notice('Study backup restored')
      }
      return
  }
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.question-overflow')) toggleQuestionActions(false)
  else if (e.target.closest('#question-actions button:not(:disabled)')) toggleQuestionActions(false, true)
  if (e.target.closest('#sidebar a') && document.body.classList.contains('nav-open')) closeMenu(true)
  if (!e.target.closest('.reader-font-control')) toggleReaderFont(false)
  const target = e.target.closest('summary.answer-summary,button[data-option]')
  if (target) {
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.toString().length) {
      e.preventDefault()
      return
    }
  }
  if (target?.matches('summary.answer-summary')) target.parentElement.classList.add('reveal-rationale')
  const b = e.target.closest('button')
  if (!b || b.disabled) return
  if (b.id === 'menu') {
    document.body.classList.add('nav-open')
    $('scrim').hidden = false
    $('sidebar').inert = false
    $('sidebar').setAttribute('role', 'dialog')
    $('sidebar').setAttribute('aria-modal', 'true')
    $('menu').setAttribute('aria-expanded', 'true')
    $('close-nav').focus()
    $('workspace').inert = true
    return
  }
  const d = b.dataset
  if (d.fontSize) return setReaderFontSize(d.fontSize)
  if (d.feedback !== undefined) {
    const a = currentA()
    if (a && qData(a)) questionEditor(qData(a), d.feedback)
    return
  }
  if (d.topic) {
    const source =
      !dialog.open && route().startsWith('dashboard/') ? route().slice('dashboard'.length) : ''
    if (dialog.open) dialog.close()
    mode = 'study'
    go('test/' + d.topic + source)
    return
  }
  if (d.openq) {
    if (dialog.open) dialog.close()
    openSingle(d.openq, Number(d.n))
    return
  }
  if (d.removeq) {
    toggleQ(d.removeq, Number(d.n))
    marksList()
    return
  }
  if (d.save) {
    db.saved = db.saved.includes(d.save)
      ? db.saved.filter((v) => v !== d.save)
      : [...db.saved, d.save]
    save()
    if (route().startsWith('dashboard/')) renderCatalog()
    else marksList()
    return
  }
  if (d.page) {
    page += Number(d.page)
    renderCatalog()
    $('browse-title').scrollIntoView({ block: 'start' })
    return
  }
  if (d.layout) {
    db.layout = d.layout
    save()
    browseTests(browseSubject, browseSystem)
    content.querySelector('[data-layout="' + db.layout + '"]')?.focus({ preventScroll: true })
    return
  }
  if (d.mode) {
    e.preventDefault()
    mode = d.mode
    const area = b.closest('.modes')
    for (const item of area.querySelectorAll('[data-mode]')) {
      item.classList.toggle('chosen', item === b)
      item.setAttribute('aria-pressed', item === b)
    }
    if ($('duration-field')) {
      $('duration-field').hidden = mode !== 'exam'
      $('exam-duration').disabled = mode !== 'exam'
    }
    const start = $('start-custom') || content.querySelector('[data-act="start"]')
    if (start && !selectionBusy) start.textContent = startLabel(!!$('start-custom'))
    return
  }
  if (d.pickFolder !== undefined) {
    builderSettings.libraryPath = d.pickFolder
    $('pick-search').blur()
    $('pick-search').value = ''
    picker()
    $('pick-location').querySelector('[aria-current]').focus({ preventScroll: true })
    return
  }
  if (d.unpick) {
    e.preventDefault()
    selectedTopics.delete(d.unpick)
    picker(false)
    return
  }
  if (d.session) return go('session/' + d.session)
  if (d.result) return go('result/' + d.result)
  if (d.strike) return toggleStrike(d.strike)
  if (d.option) return choose(d.option)
  if (d.jump !== undefined) return jump(Number(d.jump))
  if (d.act) {
    e.preventDefault()
    action(d.act)
  }
})
document.addEventListener('input', (e) => {
  if (e.target.id === 'session-name') builderSettings.name = e.target.value
  if (e.target.id === 'exam-duration') builderSettings.duration = e.target.value
  if (e.target.id === 'specific-qids') {
    builderSettings.qid = e.target.value
    pickSummary()
  }
  if (e.target.id === 'filter') {
    filter = e.target.value
    page = 1
    renderCatalog()
  }
  if (e.target.id === 'global') searchResults()
  if (e.target.id === 'pick-search') picker()
  if (e.target.id === 'num-q') {
    if (e.target.validity.valid) customCount = Number(e.target.value)
    updateAutomaticTime()
  }
})
document.addEventListener('change', (e) => {
  if (e.target.id === 'drawer-question-filter') {
    quizView.navigatorFilter = e.target.value
    filterQuestionRows(dialog)
  }
  if (e.target.name === 'topic-scope') {
    builderSettings.scope = e.target.value
    const choosing = builderSettings.scope === 'selected'
    $('topic-picker').hidden = !choosing
    if (choosing) picker()
    else pickSummary()
  }
  if (e.target.id === 'collection-filter') {
    builderSettings.collection = e.target.value
    pickSummary()
  }
  if (e.target.id === 'pick-subject') {
    builderSettings.subject = e.target.value
    builderSettings.category = ''
    if (!systemOptions(builderSettings.subject).some(([id]) => id === builderSettings.system))
      builderSettings.system = ''
    $('pick-system-field').innerHTML = builderSystemControl()
    $('pick-category-field').innerHTML = builderCategoryControl()
    picker()
  }
  if (e.target.id === 'pick-system') {
    builderSettings.system = e.target.value
    $('pick-category-field').innerHTML = builderCategoryControl()
    picker()
  }
  if (e.target.id === 'pick-category') {
    builderSettings.category = e.target.value
    picker()
  }
  if (e.target.id === 'browse-system') {
    const system = e.target.value
    go('dashboard/' + browseSubject + (system ? '/' + system : ''))
  }
  if (e.target.id === 'history-filter') {
    builderSettings.history = e.target.value
    pickSummary()
  }
  if (e.target.id === 'mix-order') builderSettings.order = e.target.value
  if (e.target.id === 'status') {
    testStatus = e.target.value
    page = 1
    renderCatalog()
  }
  if (e.target.matches('[data-select-folder], [data-select-topic]')) {
    const inBuilder = Boolean($('builder'))
    const eligible = inBuilder ? new Set(matchingTopics().map(topic => topic.id)) : null
    for (const id of selectionIds(e.target, eligible)) {
      if (e.target.checked) selectedTopics.add(id)
      else selectedTopics.delete(id)
    }
    if (inBuilder) {
      $('picks').querySelectorAll('[data-pick]').forEach(input => {
        input.checked = selectedTopics.has(input.dataset.pick)
      })
      pickSummary()
    } else updateLibrarySelection()
  }
  if (e.target.dataset.pick) {
    const t = e.target.dataset.pick
    if (e.target.checked) selectedTopics.add(t)
    else selectedTopics.delete(t)
    pickSummary()
  }
  if (e.target.id === 'backup-file') readBackup(e.target)
})
document.addEventListener('submit', (e) => {
  if (e.target.id === 'question-editor') {
    e.preventDefault()
    return saveQuestionEditor(e.target)
  }
  if (e.target.id === 'builder') {
    e.preventDefault()
    startSession(true)
  }
})
content.addEventListener('invalid', (event) => {
  const section = event.target.closest('.builder-advanced')
  if (section) section.open = true
}, true)
content.addEventListener('toggle', (e) => {
  const label = e.target.dataset?.rationale
  if (!label || !content.contains(e.target)) return
  const a = currentA()
  if (!a || !qData(a)) return
  if (route().startsWith('review/')) {
    if (e.target.open) quizView.reviewExpanded.add(label)
    else quizView.reviewExpanded.delete(label)
  } else if (a.mode === 'study' && !a.finished) {
    const state = choiceState(a, qData(a))
    if (state.expanded.has(label) !== e.target.open) {
      if (e.target.open) state.expanded.add(label)
      else state.expanded.delete(label)
      saveChoiceState(a, state)
      save()
    }
  }
  updateExplanationToggle()
}, true)
$('lab-tabs').innerHTML = labReference.map((entry, i) =>
  '<button type="button" data-lab-tab="' + i + '">' + esc(entry.tab) + '</button>').join('')
$('lab-pane').addEventListener('click', (event) => {
  if (event.target.closest('[data-close-labs]')) return closeLabs()
  const tab = event.target.closest('[data-lab-tab]')
  if (!tab) return
  labTab = Number(tab.dataset.labTab)
  $('lab-search').value = ''
  updateLabs()
})
$('lab-search').addEventListener('input', updateLabs)
compactLabs.addEventListener('change', syncLabLayout)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && document.body.classList.contains('nav-open') && !dialog.open) {
    const links = $('sidebar').querySelectorAll('a[href], button:not(:disabled)')
    const first = links[0], last = links[links.length - 1]
    if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
      e.preventDefault()
      const next = e.shiftKey ? last : first
      next.focus()
    }
    return
  }
  if (!$('lab-pane').hidden && !dialog.open) {
    if (e.key === 'Escape') {
      e.preventDefault()
      return closeLabs()
    }
    if (compactLabs.matches || e.target.closest('#lab-pane')) return
  }
  if (e.target.closest('.note-editor')) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (topics.length && !dialog.open) {
      closeMenu()
      searchDialog()
    }
    return
  }
  if (e.key === 'Escape') {
    if ($('question-actions') && !$('question-actions').hidden) {
      e.preventDefault()
      return toggleQuestionActions(false, true)
    }
    if ($('reader-font-popover') && !$('reader-font-popover').hidden) {
      e.preventDefault()
      toggleReaderFont(false, true)
      return
    }
    closeMenu(true)
  }
  if (
    dialog.open ||
    e.target.closest('input,select,textarea,[contenteditable=true],.reader-font-control') ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  )
    return
  const kind = route().split('/')[0],
    a = currentA()
  if (!a || !['session', 'review'].includes(kind) || !qData(a)) return
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    jump(a.at + (e.key === 'ArrowLeft' ? -1 : 1))
    return
  }
  const k = e.key.toLowerCase()
  if (k === 'm') action('flag')
  else if (k === 's') action('qmark')
  else if (k === 'p') action('palette')
  else if (kind === 'session' && !qData(a).groups) {
    const q = qData(a),
      o = /^[1-9]$/.test(k)
        ? q.options[Number(k) - 1]
        : q.options.find((v) => String(v.label).toLowerCase() === k)
    if (o) choose(String(o.label))
  }
})
document.querySelector('.skip').addEventListener('click', (e) => {
  e.preventDefault()
  content.focus()
})
function applyAccountView(state, redraw) {
  db = state
  if (activeStudyClock) {
    const a = currentA()
    if (a?.id === activeStudyClock.attempt.id && !a.pausedAt && !a.finished) activeStudyClock.attempt = a
    else activeStudyClock = null
  }
  if (redraw && !accountBoot) {
    if (route() === 'custom' && $('builder')) pickSummary()
    else render()
  }
}
$('scrim').addEventListener('click', () => closeMenu(true))
dialog.addEventListener('click', (e) => {
  if (e.target === dialog && !dialog.classList.contains('study-pause')) dialog.close()
})
dialog.addEventListener('cancel', (e) => {
  if (dialog.classList.contains('study-pause')) e.preventDefault()
})
dialog.addEventListener('close', () => {
  restoreCandidate = null
})
window.addEventListener('hashchange', () => {
  closeMenu(true)
  $('question-notes')?.replaceChildren()
  if (dialog.open) dialog.close()
  resetQuestionView()
  window.scrollTo(0, 0)
  if (topics.length || route().split('/')[0] === 'banks') render()
})
function tick() {
  updateSidebarAccount()
  expire()
  const a = currentA()
  if (a) updateReaderClocks(a)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopStudyClock()
  else {
    if (route().startsWith('session/')) trackStudyClock(currentA())
    tick()
  }
})
window.addEventListener('pagehide', () => stopStudyClock())
window.addEventListener('pageshow', event => {
  if (event.persisted) location.reload()
})
setInterval(tick, 1000)
async function init() {
  updateSidebarAccount()
  document
    .querySelectorAll('i[data-icon]')
    .forEach((el) => (el.innerHTML = icon(el.dataset.icon)))
  theme()
  // Older versions stored question files in a shared browser cache.
  try { indexedDB.deleteDatabase('clinical-qbank-test-cache') } catch {}
  if (!accountApi.session()) return showAccessPage()
  try {
    const files = await Promise.all(
      ['catalog.json', 'subjects.json', 'taxonomy.json', 'categories.json', 'library.json'].map((name) => accountApi.studyFile(name)),
    )
    if (files.some((file) => !file.ok)) throw Error()
    const [catalog, groups, taxonomy, categoryData, libraryData] = await Promise.all(files.map((file) => file.json()))
    indexCatalog(catalog, groups, taxonomy, categoryData)
    indexLibrary(libraryData)
    const openingAccount = accountBoot
    await accountSync.init(topics, additionalBanks.accountIndexes)
    accountBoot = false
    expire()
    if (openingAccount || route().split('/')[0] !== 'banks') render()
  } catch (e) {
    accountBoot = true
    showAccessPage([400,401,403].includes(e.status) ? 'Sign in with your approved account to continue.' : 'Could not load the bank. Reconnect and retry.')
  }
}
function indexCatalog(catalog, groups, taxonomy, categoryData) {
  topics = catalog
  byID = new Map(topics.map((topic) => [topic.id, topic]))
  systems = new Map(Object.entries(taxonomy.systems))
  categories = new Map(Object.entries(categoryData).map(([subject, entries]) => [
    subject,
    entries.map((entry) => ({
      title: entry.title,
      topics: entry.topics.map((id) => byID.get(id)),
    })),
  ]))
  const canonical = new Map()
  for (const topic of topics) {
    topic.systems = taxonomy.topics[topic.id]
    topic.subjects = []
    topic.refs = topic.ids.map((id, n) => {
      const ref = { t: topic.id, n }
      if (!canonical.has(id)) canonical.set(id, ref)
      return ref
    })
  }
  for (const topic of topics) {
    for (const id of taxonomy.relatedQuestions[topic.id] || []) {
      const ref = canonical.get(id)
      if (ref) topic.refs.push(ref)
    }
    for (const ref of topic.refs) {
      const id = questionId(ref)
      if (!questionTopics.has(id)) questionTopics.set(id, [])
      questionTopics.get(id).push(topic)
    }
  }
  for (const [id, ref] of canonical) {
    const key = id.toLowerCase()
    if (!qindex.has(key)) qindex.set(key, [])
    qindex.get(key).push(ref)
  }
  subjects = new Map(
    groups.map((group) => {
      const scoped = taxonomy.subjects[group.id].map((id) => byID.get(id))
      for (const topic of scoped) topic.subjects.push(group.id)
      return [
        group.id,
        { ...group, topics: scoped, questionCount: distinctQuestionCount(scoped) },
      ]
    }),
  )
}
init()
