'use strict'

const libraryFolders = new Map()
const expandedLibraryFolders = new Set()
let librarySelecting = false
let libraryRoot, libraryNames, librarySearch = '', libraryCurrentPath

function indexLibrary(data) {
  libraryNames = data.displayNames
  function index(folder, parent) {
    const path = parent.path ? parent.path + '/' + folder.id : folder.id
    const entry = { ...folder, parent, path }
    libraryFolders.set(path, entry)
    entry.children = folder.children.map((child) => index(child, entry))
    entry.topicIds = [...new Set([
      ...entry.topics,
      ...entry.children.flatMap((child) => child.topicIds),
    ])]
    return entry
  }
  libraryRoot = { path: '', title: 'Library', topics: [] }
  libraryRoot.children = data.folders.map((folder) => index(folder, libraryRoot))
  libraryRoot.topicIds = [...new Set(libraryRoot.children.flatMap((child) => child.topicIds))]
}

function libraryName(id) {
  return libraryNames[id] || byID.get(id).title
}

function libraryURL(folder) {
  return '#library' + (folder.path ? '/' + folder.path : '')
}

function libraryTrail(folder) {
  const parents = []
  for (let item = folder; item; item = item.parent) parents.unshift(item)
  return parents
}

function libraryTree(folder, current) {
  const selected = folder.path === current.path
  const expanded = expandedLibraryFolders.has(folder.path) ||
    current.path.startsWith(folder.path + '/')
  const link = '<a href="' + libraryURL(folder) + '"' +
    (selected ? ' aria-current="page"' : '') + '>' + esc(folder.title) + '</a>'
  return '<li><div class="library-tree-row">' +
    (folder.children.length
      ? '<button type="button" class="library-toggle" data-library-toggle="' + esc(folder.path) +
        '" aria-label="Toggle ' + esc(folder.title) + '" aria-expanded="' + expanded + '">' +
        icon('chevron') + '</button>'
      : '<span class="library-tree-indent" aria-hidden="true"></span>') +
    link + '</div>' +
    (folder.children.length
      ? '<ul' + (expanded ? '' : ' hidden') + '>' +
        (expanded ? folder.children.map((child) => libraryTree(child, current)).join('') : '') + '</ul>'
      : '') + '</li>'
}

function topicSelectionControl(kind, id, title, text = '') {
  return `<label class="topic-selection-control">
    <input type="checkbox" data-select-${kind}="${esc(id)}" aria-label="Include ${kind} ${esc(title)} in practice">${esc(text)}
  </label>`
}
function selectionIds(input, eligible) {
  const path = input.dataset.selectFolder
  if (path === undefined) return [input.dataset.selectTopic]
  const ids = libraryFolders.get(path).topicIds
  return eligible ? ids.filter(id => eligible.has(id)) : ids
}
function syncTopicSelection(root, eligible) {
  root.querySelectorAll('[data-select-folder], [data-select-topic]').forEach(input => {
    const ids = selectionIds(input, eligible)
    const included = ids.filter(id => selectedTopics.has(id)).length
    input.checked = ids.length > 0 && included === ids.length
    input.indeterminate = included > 0 && !input.checked
  })
}
function updateLibrarySelection() {
  syncTopicSelection(content)
  const count = selectedTopics.size
  $('library-selection-count').textContent = count === 1 ? '1 topic selected' : `${fmt(count)} topics selected`
  $('library-selection-bar').hidden = !librarySelecting && !count
  content.querySelector('[data-act="practice-selection"]').disabled = !count
  content.querySelector('[data-act="clear-library-selection"]').disabled = !count
}

function libraryEntries(folders, ids, current) {
  const suffix = current.path ? '/' + current.path : ''
  return '<ul class="library-entries">' +
    folders.map((folder) =>
      '<li>' + (librarySelecting ? topicSelectionControl('folder', folder.path, folder.title) : '') +
      '<a class="library-entry folder-entry" href="' + libraryURL(folder) + '">' +
      '<span class="library-entry-type">' + icon('folder') + '</span><strong>' +
      esc(folder.title) + '</strong><small>' + fmt(folder.topicIds.length) +
      (folder.topicIds.length === 1 ? ' topic' : ' topics') + '</small>' + icon('right') + '</a></li>',
    ).join('') +
    ids.map((id) => {
      const count = byID.get(id).refs.length
      return '<li>' + (librarySelecting ? topicSelectionControl('topic', id, libraryName(id)) : '') +
        '<a class="library-entry" href="#test/' + esc(id) + '/library' + suffix +
        '"><span class="library-entry-type">' + icon('file') + '</span><strong>' +
        esc(libraryName(id)) + '</strong><small>' + fmt(count) +
        (count === 1 ? ' question' : ' questions') + '</small></a></li>'
    }).join('') + '</ul>'
}

function renderLibraryEntries(folder) {
  const term = librarySearch.trim().toLowerCase()
  const results = $('library-results')
  if (!term) {
    results.innerHTML = libraryEntries(folder.children, folder.topics, folder)
  } else {
    const tokens = term.split(/\s+/)
    const matches = title => tokens.every(token => title.toLowerCase().includes(token))
    const folders = [...libraryFolders.values()].filter(entry =>
      (!folder.path || entry.path.startsWith(folder.path + '/')) && matches(entry.title),
    )
    const ids = folder.topicIds.filter(id => matches(libraryName(id)) || matches(byID.get(id).title))
    results.innerHTML = folders.length || ids.length
      ? libraryEntries(folders, ids, folder)
      : empty('No matching topics or folders', 'Try a different search.', 'search')
  }
  updateLibrarySelection()
}

function renderLibrary(path) {
  const folder = path ? libraryFolders.get(path) : libraryRoot
  if (!folder) return go('library')
  if (path !== libraryCurrentPath) {
    librarySearch = ''
    libraryCurrentPath = path
  }
  setPage('Library')
  const trail = libraryTrail(folder)
  for (const parent of trail.slice(1)) expandedLibraryFolders.add(parent.path)
  content.innerHTML =
    '<div class="library-page"><div class="library-page-heading"><h1>Library</h1>' +
    '<label class="searchbox">' + icon('search') +
    '<input type="search" id="library-search" aria-label="' + (path ? 'Search this folder' : 'Search the library') +
    '" placeholder="' + (path ? 'Search this folder' : 'Find a topic or folder') + '" value="' +
    esc(librarySearch) + '"></label></div><div class="library-browser">' +
    '<button class="btn library-tree-trigger" type="button" aria-controls="library-tree" aria-expanded="false">' +
    icon('folder') + 'Folder navigation' + icon('chevron') + '</button>' +
    '<nav id="library-tree" class="library-tree" aria-label="Library folders"><ul>' +
    libraryRoot.children.map((entry) => libraryTree(entry, folder)).join('') +
    '</ul></nav><section class="library-list" aria-labelledby="library-folder-title">' +
    '<nav class="library-breadcrumbs" aria-label="Library location">' +
    trail.slice(0, -1).map((part) =>
      '<a href="' + libraryURL(part) + '">' + esc(part.title) + '</a>',
    ).join('') + '</nav><div class="library-list-heading"><div><h2 id="library-folder-title">' +
    esc(folder.path ? folder.title : 'Browse folders') + '</h2><p>' +
    fmt(folder.topicIds.length) + ' topics · ' +
    fmt(distinctQuestionCount(folder.topicIds.map((id) => byID.get(id)))) +
    ' unique questions</p></div>' +
    '<div class="library-practice-actions">' +
    '<button type="button" class="btn" data-act="select-library" aria-pressed="' + librarySelecting + '">Select for practice</button>' +
    (folder.path && !librarySelecting ? button('Practice this folder', 'practice-library') : '') +
    '</div></div>' +
    (folder.path && librarySelecting
      ? '<div class="library-select-current">' + topicSelectionControl('folder', folder.path, folder.title, 'Select entire folder') + '</div>'
      : '') +
    '<div id="library-results" aria-live="polite"></div>' +
    '<div class="library-selection-bar" id="library-selection-bar" hidden>' +
    '<span id="library-selection-count" role="status"></span>' +
    button('Clear selection', 'clear-library-selection', 'plain') +
    button('Set up practice', 'practice-selection', 'primary') + '</div>' +
    '</section></div><dialog class="library-sheet" aria-label="Folder navigation">' +
    '<header><strong>Folder navigation</strong><button type="button" class="icon-button" aria-label="Close folders">' +
    icon('x') + '</button></header></dialog></div>'
  $('library-results').addEventListener('click', blurLibrarySearch)
  content.querySelector('.library-breadcrumbs').addEventListener('click', blurLibrarySearch)
  $('library-tree').addEventListener('click', blurLibrarySearch)
  $('library-search').addEventListener('input', (event) => {
    librarySearch = event.target.value
    renderLibraryEntries(folder)
  })
  const trigger = content.querySelector('.library-tree-trigger')
  const tree = $('library-tree')
  const sheet = content.querySelector('.library-sheet')
  const mobile = matchMedia('(max-width: 800px)')
  const onResize = () => { if (!mobile.matches) sheet.close() }
  const onNavigate = () => sheet.close()
  trigger.addEventListener('click', () => {
    sheet.append(tree)
    trigger.setAttribute('aria-expanded', 'true')
    sheet.showModal()
    mobile.addEventListener('change', onResize, { once: true })
    window.addEventListener('hashchange', onNavigate, { once: true })
  })
  sheet.addEventListener('close', () => {
    window.removeEventListener('hashchange', onNavigate)
    mobile.removeEventListener('change', onResize)
    trigger.after(tree)
    trigger.setAttribute('aria-expanded', 'false')
  })
  sheet.addEventListener('keydown', event => event.stopPropagation())
  sheet.addEventListener('click', event => {
    if (event.target === sheet || event.target.closest('header button, a[href]')) sheet.close()
  })
  content.querySelector('.library-tree').addEventListener('click', (event) => {
    const toggle = event.target.closest('[data-library-toggle]')
    if (!toggle) return
    const path = toggle.dataset.libraryToggle
    const open = toggle.getAttribute('aria-expanded') !== 'true'
    toggle.setAttribute('aria-expanded', open)
    const list = toggle.closest('li').lastElementChild
    if (open && !list.childElementCount)
      list.innerHTML = libraryFolders.get(path).children.map((child) => libraryTree(child, folder)).join('')
    list.hidden = !open
    if (open) expandedLibraryFolders.add(path)
    else expandedLibraryFolders.delete(path)
  })
  renderLibraryEntries(folder)
}

function blurLibrarySearch(event) {
  if (event.target.closest('a')) $('library-search').blur()
}

function toggleLibrarySelection() {
  librarySelecting = !librarySelecting
  renderLibrary(libraryCurrentPath)
  content.querySelector('[data-act="select-library"]').focus({ preventScroll: true })
}

function practiceLibraryFolder() {
  const folder = libraryFolders.get(libraryCurrentPath)
  if (!folder) return
  for (const id of folder.topicIds) selectedTopics.add(id)
  builderSettings.collection = 'all'
  builderSettings.history = 'all'
  builderSettings.qid = ''
  builderSettings.name = ''
  practiceLibrarySelection()
}

function practiceLibrarySelection() {
  if (!selectedTopics.size) return
  builderSettings.subject = ''
  builderSettings.system = ''
  builderSettings.category = ''
  builderSettings.libraryPath = libraryCurrentPath
  builderSettings.scope = 'selected'
  go('custom')
}
