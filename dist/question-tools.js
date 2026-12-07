'use strict'

const guidanceCache = new WeakMap()
const importedQuestionReview = {
  v80Ao3: {
    topic: 'achalasia',
    rates: { A: 72, B: 2, C: 9, D: 0, E: 1, F: 1, G: 15 },
    learningPoint: 'Diffuse esophageal spasm manifests with dysphagia and retrosternal chest pain that is often relieved by nitrates and is characterized by simultaneous, multi-peak contractions on esophageal manometry.',
  },
  QZauYQ: {
    topic: 'induced_abortion',
    rates: { A: 5, B: 63, C: 22, D: 3, E: 6, F: 1 },
    learningPoint: 'Mifepristone is a competitive progesterone receptor antagonist that is used for medical abortion and acts by inducing decidual necrosis, cervical softening, and detachment of the products of conception.',
  },
}

const explanationSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('en', { granularity: 'sentence' }) : null
const explanationAbbreviation = /(?:\b(?:e\.g|i\.e|vs|Dr|Mr|Mrs|Ms|Prof|Fig|No|approx|et al)\.|\bQ\d+\.|(?:\b[a-z]\.){2,})$/i

function explanationSentences(line) {
  const pieces = explanationSegmenter
    ? Array.from(explanationSegmenter.segment(line), part => part.segment)
    : line.split(/(?<=[.!?])(?=\s+[A-Z0-9])/)
  const sentences = []
  for (const piece of pieces) {
    const previous = sentences.at(-1)
    if (previous && explanationAbbreviation.test(previous.trimEnd()))
      sentences[sentences.length - 1] = previous + piece
    else sentences.push(piece)
  }
  return sentences.map(sentence => sentence.trim()).filter(Boolean)
}

function formatCollectionExplanation(text, matching) {
  const blocks = []
  let list = null

  function addListItem(type, text, number) {
    if (list?.type !== type) {
      list = { type, items: [] }
      blocks.push(list)
    }
    const value = number === undefined ? '' : ' value="' + number + '"'
    list.items.push('<li' + value + '>' + esc(text) + '</li>')
  }

  for (const original of (text || '').split(/\r?\n/)) {
    const line = original.trim()
    const item = line.match(/^([-*•]|(\d{1,4})[.)])\s+(.+)$/)
    if (item) {
      addListItem(item[2] ? 'ol' : 'ul', item[3], item[2])
      continue
    }
    list = null
    if (!line || /^jump to review$/i.test(line)) continue
    const sentences = explanationSentences(line)
    const isCase = sentence => /\b(?:correct for|scenario\s+\d+|for\s+Q\d+)\b/i.test(sentence)
    // Keep separate cases together while leaving connecting prose as paragraphs.
    for (const [index, sentence] of sentences.entries()) {
      const adjacent = [sentences[index - 1], sentences[index + 1]]
      if (matching && isCase(sentence) && adjacent.some(value => value && isCase(value))) {
        addListItem('ul', sentence)
      } else {
        list = null
        blocks.push('<p>' + esc(sentence) + '</p>')
      }
    }
  }

  return blocks.map(block => typeof block === 'string'
    ? block : '<' + block.type + '>' + block.items.join('') + '</' + block.type + '>').join('')
}

function questionGuidance(q) {
  if (guidanceCache.has(q)) return guidanceCache.get(q)
  if (q.collectionQuestion) {
    const guidance = { options: new Map(), tip: '', general: formatCollectionExplanation(q.explanation, Boolean(q.groups)), credits: '' }
    guidanceCache.set(q, guidance)
    return guidance
  }
  const source = document.createElement('template')
  source.innerHTML = q.explanation || ''
  for (const signature of source.content.querySelectorAll('.exp-attribution')) {
    if (signature.textContent.normalize('NFKC').trim().toLowerCase() === 'aseel') signature.remove()
  }
  const options = new Map()
  const other = []
  const credits = []
  let tip = ''
  for (const node of source.content.childNodes) {
    const heading = node.firstElementChild
    const label = heading?.localName === 'strong' ? heading.textContent.trim() : ''
    const option = label.match(/^Option\s+([A-Z])\s*:?$/i)
    if (node.nodeName === 'DIV' && (option || /^Tip\s*:?$/i.test(label))) {
      const copy = node.cloneNode(true)
      copy.firstElementChild.remove()
      const text = copy.firstChild
      if (text?.nodeType === 3) text.nodeValue = text.nodeValue.replace(/^\s*:\s*/, '')
      if (option) {
        const letter = option[1].toUpperCase()
        options.set(letter, (options.get(letter) || '') + rich(copy.innerHTML))
      } else tip += rich(copy.innerHTML)
    } else if (node.classList?.contains('exp-attribution')) {
      credits.push(rich(node.outerHTML))
    } else if (node.nodeType === 1) {
      other.push({ label, node })
    } else if (node.nodeType === 3 && node.textContent.trim()) {
      other.push({ label: '', node })
    }
  }
  const general = other
    .filter(({ label, node }) =>
      !options.size || (node.nodeName !== 'HR' && !/^Correct answer:/i.test(label)),
    )
    .map(({ node }) => node.nodeType === 3 ? esc(clean(node.textContent)) : rich(node.outerHTML))
    .join('')
  const entry = Object.hasOwn(importedQuestionReview, q.id) ? importedQuestionReview[q.id] : {}
  const guidance = { options, tip, general, credits: credits.join(''), ...entry }
  guidanceCache.set(q, guidance)
  return guidance
}

function reviewOption(option, answer, labels, guidance, expanded, summaryOnly = false) {
  const label = String(option.label)
  const correct = labels.includes(label)
  const selected = summaryOnly ? answer?.label.split(',').includes(label) : answer?.label === label
  const rate = guidance.rates?.[label]
  const rationale = guidance.options.get(label) || ''
  const learningPoint =
    correct && guidance.learningPoint && !/key learning point/i.test(rationale)
      ? '<div class="learning-point"><strong>Key learning point</strong><p>' +
        esc(guidance.learningPoint) +
        '</p></div>'
      : ''
  const header =
    '<span class="answer-letter">' + esc(option.letter || label) + '</span><span class="answer-title">' +
    esc(clean(option.text)) + '<span class="sr">' +
    (correct ? ' · Correct answer' : '') +
    (selected ? ' · Your answer' : '') +
    '</span></span>' +
    (Number.isFinite(rate)
      ? '<span class="answer-rate" title="Answer rate in the reference"' +
        (quizView.hideStats ? ' hidden' : '') + '>' + rate + '%</span>'
      : '')
  const classes = 'answer-review' + (correct ? ' is-correct' : labels.length ? (selected ? ' is-incorrect' : ' distractor') : '') + (selected ? ' selected' : '')
  if (summaryOnly) return '<div class="' + classes + '"><div class="answer-summary" tabindex="-1" data-graded-option="' +
    esc(label) + '">' + header +
    '<span class="answer-result" aria-hidden="true">' + (correct ? '✓' : selected ? '×' : '') +
    '</span></div></div>'
  const topic = correct && byID.get(guidance.topic)
  const topicLink = topic ? '<a class="answer-topic" href="#test/' + esc(topic.id) + '">' +
    icon('book') + esc(topic.title) + '</a>' : ''
  return '<details class="' + classes + '" data-rationale="' + esc(label) + '"' +
    (expanded ? ' open' : '') + '><summary class="answer-summary">' +
    header + '<span class="answer-result" aria-hidden="true">' + (correct ? '✓' : labels.length ? '−' : '') + '</span></summary>' +
    '<div class="answer-body rich">' + (rationale || learningPoint ? rationale + learningPoint :
      '<p class="hint">The source has no explanation for this option.</p>') +
    '<div class="feedback-row">' + topicLink + '<button class="plain" data-feedback="' + esc(label) +
    '">' + icon('feedback') + 'Give feedback</button></div></div></details>'
}

const compactLabs = window.matchMedia('(max-width: 719px)')
let labTab = 0

function labSearchText(value) {
  return String(value).normalize('NFKC').toLowerCase()
}

function labTable(table, tab, query) {
  let group = '', pendingHeading = '', body = ''
  for (const row of table.rows) {
    if (typeof row === 'string') {
      group = pendingHeading = row
      continue
    }
    const [name, ...ranges] = row
    const terms = labSearchText([tab, table.title, group, name, ...ranges.flat()].join(' '))
    if (!query.every((word) => terms.includes(word))) continue
    if (pendingHeading) {
      body += '<tr class="lab-section"><th colspan="3">' + esc(pendingHeading) + '</th></tr>'
      pendingHeading = ''
    }
    const indent = group ? ' class="lab-child"' : ''
    ranges.forEach(([range, si = range], index) => {
      body += '<tr>' + (index ? '' : '<th scope="row"' + indent + ' rowspan="' + ranges.length + '">' + esc(name) + '</th>') +
        '<td>' + esc(range) + '</td><td>' + esc(si) + '</td></tr>'
    })
  }
  return body ? '<table aria-label="' + esc(table.title) + '"><thead><tr><th>' + esc(table.title) +
    '</th><th>Reference Range</th><th>' + (table.title.includes('BMI') ? 'SI Reference Intervals' : 'SI Reference') +
    '</th></tr></thead><tbody>' + body + '</tbody></table>' +
    (table.title === 'Hematologic' && body.includes('Hemoglobin, plasma')
      ? '<p class="lab-source-note">Plasma hemoglobin: the SI value is transcribed from the supplied image. Its units do not match the conventional range.</p>' : '') : ''
}

function updateLabs() {
  const query = labSearchText($('lab-search').value.trim()).split(/\s+/).filter(Boolean)
  const results = $('lab-card')
  results.innerHTML = labReference.map(({ tab, tables }, index) => {
    if (!query.length && labTab !== index) return ''
    return tables.map(table => labTable(table, tab, query)).join('')
  }).join('') || '<p>No matching lab values.</p>'
  if (!query.length && labTab === 0) results.insertAdjacentHTML('afterbegin', '<h2 class="lab-title">Lab values</h2>')
  $('lab-results').scrollTop = 0
  $('lab-tabs').querySelectorAll('button').forEach((button, index) =>
    button.setAttribute('aria-pressed', !query.length && index === labTab))
}

function syncLabLayout() {
  if (!$('lab-pane').hidden) $('workspace').inert = compactLabs.matches
}

function closeLabs(focus = true) {
  if ($('lab-pane').hidden) return
  $('lab-pane').hidden = true
  document.body.classList.remove('labs-open')
  $('workspace').inert = false
  const trigger = content.querySelector('[data-act="labs"]')
  trigger?.setAttribute('aria-pressed', 'false')
  if (focus) trigger?.focus({ preventScroll: true })
}

function showLabs() {
  if (!$('lab-pane').hidden) return closeLabs()
  $('lab-pane').hidden = false
  document.body.classList.add('labs-open')
  content.querySelector('[data-act="labs"]')?.setAttribute('aria-pressed', 'true')
  $('lab-pane').focus({ preventScroll: true })
  syncLabLayout()
  updateLabs()
}
function questionEditor(q, section = '') {
  const subject = section === 'tip' ? 'Attending tip' : section ? 'Option ' + section : 'Question'
  modal('Feedback · ' + subject,
    '<form id="question-editor" data-qid="' + esc(q.id) + '" data-section="' + esc(section) +
    '"><label for="question-text">Describe the issue</label>' +
    '<textarea id="question-text" name="text" rows="6" maxlength="4000" required></textarea>' +
    '<p class="hint">Saved on this device. Export your feedback from My data to share it.</p>' +
    '<div class="modal-actions"><button type="button" class="btn" data-act="close">Cancel</button>' +
    '<button class="btn primary" type="submit">Save feedback</button></div></form>')
  $('question-text').focus()
}

function saveQuestionEditor(form) {
  const q = form.dataset.qid
  const text = new FormData(form).get('text').trim()
  if ((!qindex.has(q.toLowerCase()) && !additionalBanks.validQuestionId(q)) || !text) return
  const feedback = [...db.feedback, { q, section: form.dataset.section, text, at: Date.now() }]
  if (!save({ ...db, feedback })) return
  db.feedback = feedback
  dialog.close()
  notice('Feedback saved on this device')
}

function validQuestionEntry(entry) {
  return entry && typeof entry.q === 'string' && (qindex.has(entry.q.toLowerCase()) || additionalBanks.validQuestionId(entry.q)) &&
    typeof entry.text === 'string' && entry.text.length <= 4000
}

function exportAnki(q) {
  const correct = correctLabels(q)
  const guidance = questionGuidance(q)
  const answer = q.options.filter((option) => correct.includes(String(option.label)))
    .map((option) => esc(option.label) + '. ' + esc(clean(option.text))).join('<br>')
  const format = (value) => value.replace(/[\t\r\n]+/g, ' ').replace(/"/g, '""')
  const front = esc(clean(q.text)) + '<br><br>' + (q.groups || [q]).map(group =>
    (group.prompt ? esc(group.prompt) + '<br>' : '') + group.options.map(option =>
      esc(option.label) + '. ' + esc(clean(option.text))).join('<br>')).join('<br><br>')
  const rationale = correct.map((label) => guidance.options.get(label) || '').join('<br>')
  const back = (answer || esc(clean(q.correct_answer))) + '<br><br>' + (rationale || guidance.general)
  const filename = 'casequire-' + q.id.replace(/[^\w-]/g, '_') + '-anki.txt'
  downloadFile('#separator:Tab\n#html:true\n"' + format(front) + '"\t"' + format(back) + '"\n', filename, 'text/plain;charset=utf-8')
  notice('Anki card downloaded')
}
