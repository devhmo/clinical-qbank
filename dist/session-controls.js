'use strict'

function clockLabel(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

let activeStudyClock = null

function studyElapsed(attempt, now = Date.now()) {
  if (attempt.mode !== 'study') return Math.max(0, (attempt.finished || now) - attempt.start)
  const active = activeStudyClock?.attempt === attempt
    ? Math.max(0, now - activeStudyClock.since) : 0
  return (attempt.studyMs || 0) + active
}

function stopStudyClock(now = Date.now()) {
  if (!activeStudyClock) return
  const { attempt } = activeStudyClock
  attempt.studyMs = studyElapsed(attempt, now)
  activeStudyClock = null
  save()
}

function trackStudyClock(attempt, now = Date.now()) {
  if (activeStudyClock && activeStudyClock.attempt !== attempt) stopStudyClock(now)
  if (!activeStudyClock && attempt?.mode === 'study' &&
    !attempt.finished && !attempt.pausedAt && !document.hidden)
    activeStudyClock = { attempt, since: now }
}

function setStudyPaused(attempt, paused, now = Date.now()) {
  if (attempt?.mode !== 'study' || attempt.finished || Boolean(attempt.pausedAt) === paused)
    return
  if (paused) {
    if (activeStudyClock?.attempt === attempt) stopStudyClock(now)
    attempt.pausedAt = now
  } else {
    delete attempt.pausedAt
  }
  save()
}

function pauseDialog() {
  modal('Session paused',
    '<p>Your study timer is paused and your answers are saved.</p><div class="modal-actions">' +
    button('Exit session', 'dashboard') + button('Resume', 'resume-study', 'primary') + '</div>')
  $('modal').querySelector('.modal-head button').hidden = true
  dialog.classList.add('study-pause')
}

function choiceState(attempt, question, index = attempt.at) {
  const previous = attempt.studyReview?.[index]
  if (previous) return {
    revealed: new Set(previous.revealed),
    expanded: new Set(previous.expanded),
    shown: previous.shown,
  }
  const selected = attempt.answers[index]?.label
  const revealed = new Set(selected ? [selected] : [])
  const expanded = new Set(revealed)
  if (correctLabels(question).includes(selected))
    for (const option of question.options) revealed.add(String(option.label))
  return { revealed, expanded, shown: false }
}

function saveChoiceState(attempt, state) {
  attempt.studyReview ??= {}
  attempt.studyReview[attempt.at] = {
    revealed: [...state.revealed],
    expanded: [...state.expanded],
    shown: Boolean(state.shown),
  }
}

function revealStudyAnswer(attempt, question) {
  const state = choiceState(attempt, question)
  const correct = correctLabels(question)
  if (!correct.length) return
  state.shown = true
  for (const option of question.options) state.revealed.add(String(option.label))
  for (const label of correct) state.expanded.add(label)
  saveChoiceState(attempt, state)
  save()
}

function questionStatus(attempt, index) {
  const answer = attempt.answers[index]
  if (!answer) return attempt.studyReview?.[index]?.shown ? 'Revealed' : 'Unanswered'
  if ((!attempt.finished && attempt.mode === 'exam') || answer.right === null) return 'Answered'
  return answer.right ? 'Correct' : 'Incorrect'
}

function questionRows(attempt, id) {
  const rows = attempt.refs.map((ref, index) => {
    const status = questionStatus(attempt, index)
    const symbol = { Correct: '✓', Incorrect: '×', Revealed: '◉', Answered: '•', Unanswered: '·' }[status]
    const marked = attempt.flags.includes(index)
    const preview = clean(cache.get(ref.t)?.questions[ref.n]?.text || byID.get(ref.t).title)
    return '<button class="drawer-question" data-jump="' + index + '"' +
      ' data-question-state="' + status + '" data-question-marked="' + marked + '"' +
      ' aria-label="Question ' + (index + 1) + ' · ' + status + (marked ? ' · Marked' : '') + '"' +
      (index === attempt.at ? ' aria-current="step"' : '') + '>' +
      '<span class="drawer-status" data-status="' + status + '" aria-hidden="true">' +
      symbol + '</span><b>' + (index + 1) + '</b><span class="drawer-preview">' +
      esc(preview) + '</span>' +
      (marked ? '<span aria-hidden="true">' + icon('flag') + '</span>' : '') + '</button>'
  }).join('')
  return selectControl(id, 'Filter questions', [
    ['all', 'All questions'], ['Unanswered', 'Unanswered'], ['marked', 'Marked'],
    ...(attempt.mode === 'study' || attempt.finished
      ? [['Correct', 'Correct'], ['Incorrect', 'Incorrect'], ['Revealed', 'Revealed']]
      : [['Answered', 'Answered']]),
  ], quizView.navigatorFilter) + '<nav class="drawer-list" aria-label="Questions">' + rows +
    '<p class="drawer-empty hint" hidden>No matching questions.</p></nav>'
}

function filterQuestionRows(container) {
  if (!container) return
  let visible = 0
  for (const row of container.querySelectorAll('[data-question-state]')) {
    const filter = quizView.navigatorFilter
    row.hidden = filter !== 'all' &&
      !(filter === 'marked' ? row.dataset.questionMarked === 'true' : row.dataset.questionState === filter)
    if (!row.hidden) visible++
  }
  const empty = container.querySelector('.drawer-empty')
  if (empty) empty.hidden = visible > 0
}

function readerNavigator(attempt) {
  const answered = Object.keys(attempt.answers).length
  return '<aside class="reader-navigator" aria-label="Session navigator">' +
    '<div class="navigator-top"><h2>Questions</h2>' +
    '<button class="icon-button" data-act="toggle-reader-nav" aria-label="Collapse question list">' +
    icon('panel') + '</button></div><div class="drawer-progress">' +
    answered + ' of ' + fmt(attempt.refs.length) + ' answered' +
    '<progress aria-label="Session progress" value="' + answered + '" max="' + attempt.refs.length +
    '"></progress></div>' + questionRows(attempt, 'rail-question-filter') + '</aside>'
}

function showSessionMenu(attempt, mainMenu = false) {
  if (!attempt) return
  const answered = Object.keys(attempt.answers).length
  const links = [['dashboard', 'Dashboard'], ['library', 'Library'], ['custom', 'Custom practice'],
    ['results', 'Results'], ['bookmarks', 'Bookmarks'], ['data', 'My data']]
  dialog.classList.remove('study-pause', 'reader-font-panel')
  dialog.classList.add('session-drawer')
  dialog.setAttribute('aria-label', 'Session navigation')
  $('modal').innerHTML = '<header class="drawer-tabs"><button data-act="close" class="icon-button" aria-label="Close navigation">' +
    icon('x') + '</button><button data-act="session-main" aria-pressed="' + mainMenu + '">Main menu</button>' +
    '<button data-act="palette" aria-pressed="' + !mainMenu + '">Questions</button></header>' +
    '<h2>' + esc(attempt.name) + '</h2><div class="drawer-progress">' + answered + ' of ' + attempt.refs.length +
    ' answered<progress aria-label="Session progress" value="' + answered + '" max="' + attempt.refs.length + '"></progress></div>' +
    (mainMenu ? '<nav class="drawer-list" aria-label="Main menu">' +
      links.map(([path, label]) => '<a href="#' + path + '">' + label + '</a>').join('') + '</nav>'
      : questionRows(attempt, 'drawer-question-filter')) +
    '<footer class="drawer-clock">' + icon('clock') +
    '<div><b id="session-elapsed"></b><small>Session</small></div>' +
    '<div><b id="question-elapsed"></b><small>This visit</small></div></footer>'
  filterQuestionRows(dialog)
  updateReaderClocks(attempt)
  if (!dialog.open) dialog.showModal()
  dialog.querySelector('[aria-current="step"]:not([hidden])')?.scrollIntoView({ block: 'nearest' })
}

function updateReaderClocks(attempt) {
  const elapsed = studyElapsed(attempt)
  if ($('session-elapsed')) $('session-elapsed').textContent = clockLabel(elapsed)
  if ($('question-elapsed'))
    $('question-elapsed').textContent = clockLabel(elapsed - questionOpenedAt)
  if ($('reader-clock'))
    $('reader-clock').textContent = attempt.mode === 'exam'
      ? timerText(attempt) + ' remaining'
      : clockLabel(elapsed) + ' elapsed'
}

function readerTimer(attempt, tool) {
  if (attempt.finished) return ''
  return '<time class="reader-clock" id="reader-clock"' +
    (quizView.hideTimer ? ' hidden' : '') + '></time>' +
    tool(quizView.hideTimer ? 'Show timer' : 'Hide timer', 'toggle-timer', 'clock', !quizView.hideTimer) +
    (attempt.mode === 'study' ? tool('Pause timer', 'pause-study', 'pause') : '')
}

function shareQuestion(question) {
  const url = new URL('#question/' + encodeURIComponent(question.id), window.location.href).href
  modal('Share question', '<label class="build-control" for="share-url">Question link' +
    '<input id="share-url" readonly value="' + esc(url) + '"></label><div class="modal-actions">' +
    button('Copy link', 'copy-question-link', 'primary') + '</div>')
  $('share-url').select()
}
