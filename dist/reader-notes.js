'use strict'

const noteTextLimit = 4000
const noteMarkupLimit = 32000
const noteImageLimit = 4
const noteImageSize = 180000
const noteTags = new Set(['b', 'strong', 'i', 'em', 'u', 'div', 'p', 'br', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'code', 'pre', 'del', 's', 'sub', 'sup', 'a', 'hr', 'table', 'thead', 'tbody', 'tr', 'td', 'th'])

const noteMarkers = {
  ul: { disc: '• Solid circle', circle: '◦ Open circle', square: '▪ Square' },
  ol: { decimal: '1. 2. 3.', 'lower-alpha': 'a. b. c.', 'upper-alpha': 'A. B. C.',
    'lower-roman': 'i. ii. iii.', 'upper-roman': 'I. II. III.' },
}
const orderedTypes = { '1': 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' }

function cleanNoteMarkup(html) {
  const source = document.createElement('template')
  source.innerHTML = html
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) return esc(node.textContent)
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    let tag = node.localName
    if (['script', 'style', 'iframe', 'object', 'svg', 'template'].includes(tag)) return ''
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>'
    let contents = Array.from(node.childNodes, walk).join('')
    const style = node.style
    if (!['b', 'strong'].includes(tag) && (style.fontWeight === 'bold' || Number(style.fontWeight) >= 600))
      contents = '<strong>' + contents + '</strong>'
    if (!['i', 'em'].includes(tag) && style.fontStyle === 'italic') contents = '<em>' + contents + '</em>'
    if (tag !== 'u' && style.textDecoration.includes('underline')) contents = '<u>' + contents + '</u>'
    if (node.getAttribute('role') === 'heading' && /^[1-6]$/.test(node.getAttribute('aria-level')))
      tag = 'h' + node.getAttribute('aria-level')
    if (tag === 'a') {
      const href = node.getAttribute('href') || ''
      return /^https?:\/\//i.test(href) ? '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' +
        contents + '</a>' : contents
    }
    let attrs = ''
    if (tag === 'ul' || tag === 'ol') {
      const type = node.getAttribute('type')
      const marker = style.listStyleType || (tag === 'ol' ? orderedTypes[type] : type)
      if (Object.hasOwn(noteMarkers[tag], marker)) attrs += ' style="list-style-type:' + marker + '"'
      const start = node.getAttribute('start')
      if (tag === 'ol' && /^-?\d{1,7}$/.test(start)) attrs += ' start="' + start + '"'
    }
    return noteTags.has(tag) ? '<' + tag + attrs + '>' + contents + '</' + tag + '>' : contents
  }
  return Array.from(source.content.childNodes, walk).join('')
}

// Some editors copy Markdown inside an unformatted HTML wrapper as well as text/plain.
function noteClipboardMarkup(clipboard) {
  const html = clipboard.getData('text/html')
  const safe = html && cleanNoteMarkup(html)
  const plain = clipboard.getData('text/markdown') || clipboard.getData('text/plain')
  const hasMarkdown = /^ {0,3}(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>\s|`{3})/m.test(plain) ||
    /(?:\*\*[^\n]+?\*\*|__[^\n]+?__|\*[^*\n]+?\*|(?:^|\s)_[^_\n]+?_(?=\s|$)|\[[^\]]+\]\([^)]+\))/.test(plain)
  if (safe && (!hasMarkdown || /<(?:h[1-6]|ul|ol|li|strong|b|em|i|u|a|blockquote|code)(?:[ >])/i.test(safe))) return safe
  if (!hasMarkdown) return safe
  const markdown = new marked.Marked({ breaks: true, renderer: { html(token) { return esc(token.text) } } })
  return cleanNoteMarkup(markdown.parse(plain))
}

function validNoteImage(value) {
  return typeof value === 'string' && value.length <= noteImageSize &&
    /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
}

function restoredNote(entry) {
  const note = { q: entry.q, text: entry.text }
  if (typeof entry.html === 'string' && entry.html.length <= noteMarkupLimit)
    note.html = cleanNoteMarkup(entry.html)
  if (Array.isArray(entry.images))
    note.images = entry.images.filter(validNoteImage).slice(0, noteImageLimit)
  return note
}

function noteBody(note) {
  return typeof note?.html === 'string' && note.html.length <= noteMarkupLimit
    ? cleanNoteMarkup(note.html)
    : esc(note?.text || '').replace(/\r?\n/g, '<br>')
}

function noteImagePreviews(images, editing = false) {
  return images.map((image, index) => '<figure><img src="' + esc(image) +
    '" alt="Note attachment ' + (index + 1) + '">' +
    (editing ? '<button class="icon-button" type="button" data-remove-note-image="' + index +
      '" aria-label="Remove image ' + (index + 1) + '">' + icon('x') + '</button>' : '') + '</figure>').join('')
}

function focusNoteTrigger() {
  const inline = content.querySelector('.reader-secondary > [data-act="notes"]')
  const trigger = inline?.getClientRects().length ? inline : content.querySelector('[data-act="question-menu"]')
  trigger?.focus({ preventScroll: true })
}

function savedNoteMarkup(note) {
  if (!note) return ''
  const images = (note.images || []).filter(validNoteImage)
  return '<section class="saved-note" aria-label="Your notes"><header>' +
    '<h2>Your notes</h2><button type="button" class="plain" data-act="edit-note">' + icon('note') +
    'Edit</button><button type="button" class="plain" data-act="hide-note">Hide notes</button></header><div class="note-copy">' + noteBody(note) + '</div>' +
    (images.length ? '<div class="note-images">' + noteImagePreviews(images) + '</div>' : '') + '</section>'
}

async function prepareNoteImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 20 * 1024 * 1024)
    throw Error('Choose a JPG, PNG, or WebP image under 20 MB.')
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    for (const factor of [1, .78, .6, .45]) {
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale * factor))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale * factor))
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const encoded = canvas.toDataURL('image/jpeg', .8)
      if (validNoteImage(encoded)) return encoded
    }
    throw Error('This image could not fit in the note. Try a smaller image.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

function showNoteEditor(question) {
  const slot = $('question-notes')
  const activeEditor = slot.querySelector('form')
  if (activeEditor) {
    activeEditor.scrollIntoView({ block: 'nearest' })
    return
  }
  const existing = db.notes.find((entry) => entry.q === question.id)
  const images = (existing?.images || []).filter(validNoteImage)
  const toolbarButton = (command, label, content) =>
    '<button type="button" data-note-command="' + command + '" aria-label="' + label +
    '" title="' + label + '">' + content + '</button>'
  const formatChoice = (command, label, value = '') =>
    '<button type="button" data-note-command="' + command + '" data-value="' + value + '">' + label + '</button>'
  const formatMenu = (label, symbol, choices) =>
    '<details class="note-tool-menu"><summary aria-label="' + label + '" title="' + label + '">' +
    symbol + icon('chevron') + '</summary><div class="choices">' + choices + '</div></details>'
  const listTool = (command, label, symbol, tag) =>
    '<div class="note-list-tools">' + toolbarButton(command, label, icon(symbol)) +
    formatMenu(label + ' options', '', Object.entries(noteMarkers[tag])
      .map(([value, name]) => formatChoice(command, name, value)).join('')) + '</div>'
  slot.innerHTML =
    '<form class="note-editor" aria-label="Edit question notes">' +
    '<p class="note-toolbar-help">Alt + F10 (Windows) or Fn + Option + F10 (Mac) to focus the toolbar</p>' +
    '<div class="note-toolbar" role="group" aria-label="Note formatting">' +
    toolbarButton('bold', 'Bold', '<b>B</b>') +
    toolbarButton('italic', 'Italic', '<i>I</i>') +
    toolbarButton('underline', 'Underline', '<u>U</u>') +
    listTool('insertUnorderedList', 'Bulleted list', 'list', 'ul') +
    listTool('insertOrderedList', 'Numbered list', 'numbered-list', 'ol') +
    toolbarButton('outdent', 'Decrease indent', icon('outdent')) +
    toolbarButton('indent', 'Increase indent', icon('indent')) +
    formatMenu('Paragraph style', '¶', [['p', 'Normal'], ['h2', 'Heading 2'], ['h3', 'Heading 3'],
      ['h4', 'Heading 4']].map(([value, label]) => formatChoice('formatBlock', label, value)).join('')) +
    toolbarButton('undo', 'Undo', icon('undo')) +
    toolbarButton('redo', 'Redo', icon('redo')) +
    '<button type="button" data-note-image aria-label="Add image" title="Add image">' + icon('image') + '</button>' +
    '<input type="file" accept="image/jpeg,image/png,image/webp" hidden></div>' +
    '<div class="note-input" role="textbox" aria-label="Your notes" aria-multiline="true" ' +
    'contenteditable="true" data-placeholder="Write your notes…">' + noteBody(existing) + '</div>' +
    '<div class="note-images"></div><p class="note-message" role="status" hidden></p>' +
    '<div class="note-editor-actions"><button type="button" class="btn" data-cancel-note>Cancel</button>' +
    '<button type="submit" class="btn primary">Save</button></div></form>'
  const form = slot.querySelector('form')
  const editor = form.querySelector('.note-input')
  const preview = form.querySelector('.note-images')
  const message = form.querySelector('.note-message')
  const toolbar = form.querySelector('.note-toolbar')
  const picker = toolbar.querySelector('input')
  const submit = form.querySelector('[type="submit"]')
  let selection = null
  function rememberSelection() {
    const current = document.getSelection()
    if (!current?.rangeCount || !editor.contains(current.getRangeAt(0).commonAncestorContainer)) return
    selection = current.getRangeAt(0).cloneRange()
    const node = selection.startContainer
    const block = (node.nodeType === 1 ? node : node.parentElement)?.closest('h2,h3,h4')
    for (const option of toolbar.querySelectorAll('[data-note-command="formatBlock"]'))
      option.setAttribute('aria-pressed', String(option.dataset.value === (block?.localName || 'p')))
  }
  function applyFormat(command, value = null) {
    editor.focus({ preventScroll: true })
    if (selection && editor.contains(selection.commonAncestorContainer)) {
      const current = document.getSelection()
      current.removeAllRanges()
      current.addRange(selection)
    }
    if (value && ['insertOrderedList', 'insertUnorderedList'].includes(command)) {
      const tag = command === 'insertOrderedList' ? 'ol' : 'ul'
      const selectedList = () => {
        const node = document.getSelection()?.anchorNode
        const element = node?.nodeType === 1 ? node : node?.parentElement
        return editor.contains(element) ? element?.closest('ol,ul') : null
      }
      if (selectedList()?.localName !== tag) document.execCommand(command, false, null)
      const list = selectedList()
      if (list?.localName === tag && Object.hasOwn(noteMarkers[tag], value)) list.style.listStyleType = value
    } else {
      document.execCommand(command, false, value)
    }
    rememberSelection()
  }
  function showMessage(text = '') {
    message.textContent = text
    message.hidden = !text
  }
  function renderImages() {
    preview.innerHTML = noteImagePreviews(images, true)
    preview.hidden = !images.length
  }
  async function attachImage(file) {
    if (!file || submit.disabled) return
    if (images.length >= noteImageLimit) return showMessage('You can attach up to four images per note.')
    submit.disabled = true
    try {
      const image = await prepareNoteImage(file)
      if (form.isConnected) {
        images.push(image)
        renderImages()
        showMessage()
      }
    } catch (error) {
      showMessage(error.message || 'This image could not be opened.')
    } finally {
      submit.disabled = false
    }
  }
  function closeEditor(note) {
    const currentSlot = form.closest('#question-notes')
    if (!currentSlot) return
    currentSlot.replaceChildren()
    for (const trigger of content.querySelectorAll('[data-act="notes"]'))
      trigger.lastChild.textContent = note ? 'View notes' : 'Add notes'
    focusNoteTrigger()
  }
  for (const event of ['keyup', 'pointerup', 'focusout']) editor.addEventListener(event, rememberSelection)
  const menus = [...toolbar.querySelectorAll('details')]
  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (!menu.open) return
      for (const other of menus) if (other !== menu) other.open = false
      const choices = menu.querySelector('.choices')
      choices.style.insetInlineEnd = '0px'
      const left = choices.getBoundingClientRect().left
      if (left < 8) choices.style.insetInlineEnd = (left - 8) + 'px'
    })
    menu.addEventListener('focusout', event => {
      if (!menu.contains(event.relatedTarget)) menu.open = false
    })
  }
  toolbar.addEventListener('pointerdown', (event) => {
    rememberSelection()
    if (event.target.closest('[data-note-command]')) event.preventDefault()
  })
  toolbar.addEventListener('click', (event) => {
    const command = event.target.closest('[data-note-command]')
    if (command) {
      applyFormat(command.dataset.noteCommand, command.dataset.value || null)
      for (const menu of menus) menu.open = false
    } else if (event.target.closest('[data-note-image]')) picker.click()
  })
  form.addEventListener('keydown', event => {
    if (event.key === 'Escape' && menus.some(menu => menu.open)) {
      event.preventDefault()
      const menu = menus.find(menu => menu.open)
      menu.open = false
      menu.querySelector('summary').focus()
    }
    if (event.key === 'Tab' && event.target === editor) {
      const current = document.getSelection()
      const node = current?.anchorNode
      const element = node?.nodeType === 1 ? node : node?.parentElement
      if (!element?.closest('li') || !editor.contains(element)) return
      // Alt+F10 always provides a keyboard path back out of the editor.
      event.preventDefault()
      rememberSelection()
      applyFormat(event.shiftKey ? 'outdent' : 'indent')
    }
  })
  picker.addEventListener('change', () => {
    attachImage(picker.files[0])
    picker.value = ''
  })
  editor.addEventListener('paste', (event) => {
    event.preventDefault()
    const image = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'))
    if (image) attachImage(image)
    else {
      const safe = noteClipboardMarkup(event.clipboardData)
      if (safe) {
        const current = document.getSelection()
        if (current?.rangeCount && !current.isCollapsed &&
            current.toString().replace(/\s/g, '') === editor.textContent.replace(/\s/g, '')) {
          // Chromium otherwise merges pasted lists into the first selected heading.
          current.selectAllChildren(editor)
          document.execCommand('delete', false, null)
          editor.replaceChildren()
          current.collapse(editor, 0)
        }
        document.execCommand('insertHTML', false, safe)
      } else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
      rememberSelection()
    }
  })
  editor.addEventListener('drop', (event) => event.preventDefault())
  preview.addEventListener('click', (event) => {
    const remove = event.target.closest('[data-remove-note-image]')
    if (!remove) return
    images.splice(Number(remove.dataset.removeNoteImage), 1)
    renderImages()
    showMessage()
    toolbar.querySelector('[data-note-image]').focus()
  })
  form.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'F10') {
      event.preventDefault()
      toolbar.querySelector('button').focus()
    }
  })
  form.querySelector('[data-cancel-note]').addEventListener('click', () =>
    closeEditor(db.notes.find((entry) => entry.q === question.id)))
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (submit.disabled) return
    const text = (editor.innerText || '').trim()
    const html = cleanNoteMarkup(editor.innerHTML)
    if (text.length > noteTextLimit || html.length > noteMarkupLimit)
      return showMessage('Keep your note under 4,000 characters and simplify its formatting.')
    const notes = db.notes.filter((entry) => entry.q !== question.id)
    const next = text || images.length ? { q: question.id, text, html: text ? html : '', images: [...images] } : null
    if (next) notes.push(next)
    if (!save({ ...db, notes })) return showMessage('Browser storage is full. Remove an attachment or free up space and try again.')
    db.notes = notes
    closeEditor(next)
    notice('Notes saved on this device')
  })
  renderImages()
  form.scrollIntoView({ block: 'center' })
}
