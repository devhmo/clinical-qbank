function toggleQuestionActions(open, restoreFocus = false) {
  const panel = $('question-actions')
  if (!panel || panel.hidden === !open) return
  const trigger = content.querySelector('[data-act="question-menu"]')
  panel.hidden = !open
  trigger.setAttribute('aria-expanded', String(open))
  if (!open) {
    if (restoreFocus) trigger.focus({ preventScroll: true })
    return
  }
  const bounds = trigger.getBoundingClientRect()
  const headerBottom = content.querySelector('.session-header').getBoundingClientRect().bottom
  const spaceAbove = bounds.top - headerBottom - 8
  const footerTop = content.querySelector('.session-footer').getBoundingClientRect().top
  const spaceBelow = footerTop - bounds.bottom - 8
  const openAbove = spaceAbove >= Math.min(panel.scrollHeight, spaceBelow)
  panel.classList.toggle('opens-below', !openAbove)
  panel.style.maxHeight = Math.max(80, openAbove ? spaceAbove : spaceBelow) + 'px'
  const firstVisible = [...panel.querySelectorAll('button:not(:disabled)')]
    .find((button) => button.getClientRects().length)
  firstVisible?.focus({ preventScroll: true })
}

'use strict'

const readerFontMin = 85
const readerFontMax = 130
const readerFontStep = 5

function normalizeReaderFont(value) {
  return Number.isFinite(value)
    ? Math.max(readerFontMin, Math.min(readerFontMax, Math.round(value / readerFontStep) * readerFontStep))
    : 100
}

function readerFontControl() {
  return '<div class="reader-font-control">' +
    '<button type="button" class="plain text-settings" id="reader-font-button" data-act="reader-font" ' +
    'aria-label="Change font size" aria-controls="reader-font-popover" aria-expanded="false" title="Change font size">ᴀA</button>' +
    '<div class="reader-font-popover" id="reader-font-popover" role="group" aria-label="Font size" hidden>' +
    '<button type="button" data-font-size="smaller" aria-label="Decrease font size" title="Decrease font size">−</button>' +
    '<button type="button" data-font-size="reset" aria-label="Reset font size" title="Reset font size">ᴀA</button>' +
    '<button type="button" data-font-size="larger" aria-label="Increase font size" title="Increase font size">+</button>' +
    '<span class="sr" id="reader-font-status" role="status"></span></div></div>'
}

function updateReaderFont() {
  const scale = normalizeReaderFont(db.readerScale)
  const popover = $('reader-font-popover')
  if (!popover) return
  popover.closest('.question-sheet').style.setProperty('--reader-font-scale', scale / 100)
  popover.querySelector('[data-font-size="smaller"]').disabled = scale === readerFontMin
  popover.querySelector('[data-font-size="larger"]').disabled = scale === readerFontMax
  popover.querySelector('[data-font-size="reset"]').disabled = scale === 100
  $('reader-font-status').textContent = 'Font size ' + scale + '%'
}

function setReaderFontSize(action) {
  const scale = normalizeReaderFont(db.readerScale)
  db.readerScale = normalizeReaderFont(action === 'reset' ? 100 :
    scale + (action === 'larger' ? readerFontStep : -readerFontStep))
  updateReaderFont()
  save()
  const popover = $('reader-font-popover')
  if (popover.contains(document.activeElement) && document.activeElement.disabled)
    popover.querySelector('button:not(:disabled)')?.focus()
}

function toggleReaderFont(open, restoreFocus = false) {
  const popover = $('reader-font-popover')
  if (!popover) return
  const trigger = $('reader-font-button')
  popover.hidden = !open
  trigger.setAttribute('aria-expanded', open)
  if (open) popover.querySelector('button:not(:disabled)')?.focus()
  else if (restoreFocus) trigger.focus()
}

const questionPreviewLimit = 96

function questionExcerpt(question) {
  const text = clean(question?.text).replace(/\s+/g, ' ').trim()
  if (text.length <= questionPreviewLimit) return text
  return text.slice(0, questionPreviewLimit).replace(/\s+\S*$/, '').trimEnd() + '…'
}

function rememberQuestionPreview(attempt, question) {
  attempt.questionPreviews ??= {}
  if (Object.hasOwn(attempt.questionPreviews, attempt.at)) return
  attempt.questionPreviews[attempt.at] = questionExcerpt(question)
  save()
}

function visitedQuestionPreview(attempt, ref, index) {
  if (Object.hasOwn(attempt.questionPreviews || {}, index)) return attempt.questionPreviews[index]
  const previouslyOpened = attempt.answers[index] || attempt.studyReview?.[index] ||
    attempt.eliminated?.[index]?.length || attempt.flags.includes(index)
  return previouslyOpened ? questionExcerpt(cache.get(ref.t)?.questions[ref.n]) : ''
}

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
    button('Exit session', 'exit-reader') + button('Resume', 'resume-study', 'primary') + '</div>')
  $('modal').querySelector('.modal-head button').hidden = true
  dialog.classList.add('study-pause')
  $('modal').querySelector('[data-act="resume-study"]').focus()
}

function choiceState(attempt, question, index = attempt.at) {
  const previous = attempt.studyReview?.[index]
  if (previous) return {
    revealed: new Set(previous.revealed),
    expanded: new Set(previous.expanded),
    shown: previous.shown,
  }
  const answer = attempt.answers[index]
  const correct = correctLabels(question)
  const selected = (answer?.label || '').split(',').filter(Boolean)
  const visible = question.groups && !answer?.right
    ? selected.filter(label => !correct.includes(label)) : selected
  const revealed = new Set(visible)
  const expanded = new Set(revealed)
  if (question.groups ? answer?.right : correct.includes(answer?.label))
    for (const option of question.options) revealed.add(String(option.label))
  return { revealed, expanded, shown: false }
}

function studyAnswerVisible(question, state, labels) {
  if (!state) return false
  if (state.shown) return true
  const revealed = label => state.revealed.has(label)
  if (!labels.length) return question.options.every(option => revealed(String(option.label)))
  return question.groups ? labels.every(revealed) : labels.some(revealed)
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
    const preview = visitedQuestionPreview(attempt, ref, index)
    const symbol = { Correct: '✓', Incorrect: '×', Revealed: '◉', Answered: '•', Unanswered: preview ? '•' : '' }[status]
    const marked = attempt.flags.includes(index)
    const label = 'Question ' + (index + 1)
    return '<button class="drawer-question" data-jump="' + index + '"' +
      ' data-question-state="' + status + '" data-question-marked="' + marked + '"' +
      ' aria-label="' + label + (preview ? ' · ' + esc(preview) : '') +
      ' · ' + status + (marked ? ' · Marked' : '') + '"' +
      (index === attempt.at ? ' aria-current="step"' : '') + '>' +
      '<span class="drawer-status" data-status="' + status + '" aria-hidden="true">' +
      symbol + '</span>' +
      '<b>' + (index + 1) + '</b>' + (preview ? '<span class="drawer-preview">' + esc(preview) + '</span>' : '') +
      (marked ? '<span aria-hidden="true">' + icon('flag') + '</span>' : '') + '</button>'
  }).join('')
  return '<details class="drawer-filters"' + (quizView.navigatorFilter === 'all' ? '' : ' open') + '><summary>' + icon('sliders') + 'Filter questions</summary>' + selectControl(id, 'Filter questions', [
    ['all', 'All questions'], ['Unanswered', 'Unanswered'], ['marked', 'Marked'],
    ...(attempt.mode === 'study' || attempt.finished
      ? [['Correct', 'Correct'], ['Incorrect', 'Incorrect'], ['Revealed', 'Revealed']]
      : [['Answered', 'Answered']]),
  ], quizView.navigatorFilter) + '</details><nav class="drawer-list" aria-label="Questions">' + rows +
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

function showSessionMenu(attempt, mainMenu = false) {
  if (!attempt) return
  const answered = Object.keys(attempt.answers).length
  dialog.classList.remove('study-pause')
  dialog.classList.add('session-drawer')
  dialog.setAttribute('aria-label', 'Session navigation')
  $('modal').innerHTML = '<header class="drawer-tabs"><button data-act="close" class="icon-button" aria-label="Close navigation">' +
    icon('x') + '</button><div class="drawer-switch"><button data-act="session-main" aria-pressed="' + mainMenu + '">Main menu</button>' +
    '<button data-act="palette" aria-pressed="' + !mainMenu + '">Questions</button></div></header>' +
    '<h2>' + esc(attempt.name) + '</h2><div class="drawer-progress">' + answered + ' / ' + attempt.refs.length + ' answered' +
    '<progress aria-label="Session progress" value="' + answered + '" max="' + attempt.refs.length + '"></progress></div>' +
    (mainMenu ? '<nav class="drawer-list drawer-main" aria-label="Main menu">' +
      (attempt.collection ? additionalBanks.readerLinks(attempt.collection) : navigationLinks()) + '</nav>'
      : questionRows(attempt, 'drawer-question-filter')) +
    '<footer class="drawer-clock">' + icon('stopwatch') +
    '<div><b id="session-elapsed"></b><small>Session</small></div>' +
    '<div><b id="question-elapsed"></b><small>Question</small></div>' +
    (attempt.mode === 'study' && !attempt.finished ? '<button type="button" data-act="pause-study" aria-label="Pause timer" title="Pause timer">' + icon('pause') + '</button>' : '') +
    '</footer>'
  filterQuestionRows(dialog)
  updateReaderClocks(attempt)
  if (!dialog.open) dialog.showModal()
  else dialog.querySelector('.drawer-switch [aria-pressed="true"]')?.focus({ preventScroll: true })
  dialog.querySelector('[aria-current="step"]:not([hidden])')?.scrollIntoView({ block: 'nearest' })
}

function updateReaderClocks(attempt) {
  const elapsed = studyElapsed(attempt)
  if ($('session-elapsed')) {
    const minutes = Math.floor(elapsed / 60000)
    $('session-elapsed').textContent = Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm'
  }
  if ($('question-elapsed'))
    $('question-elapsed').textContent = clockLabel(elapsed - questionOpenedAt).padStart(5, '0')
  if ($('countdown'))
    $('countdown').textContent = timerText(attempt) + ' remaining'
}

function shareQuestion(question) {
  const url = new URL('#' + (question.path || 'question/' + encodeURIComponent(question.id)), window.location.href).href
  modal('Share question', '<label class="build-control" for="share-url">Question link' +
    '<input id="share-url" readonly value="' + esc(url) + '"></label><div class="modal-actions">' +
    button('Copy link', 'copy-question-link', 'primary') + '</div>')
  $('share-url').select()
}
