'use strict'

const noteTextLimit = 4000
const noteMarkupLimit = 32000
const noteImageLimit = 4
const noteImageSize = 180000
const noteTags = new Set(['b', 'strong', 'i', 'em', 'u', 'div', 'p', 'br', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote'])

function cleanNoteMarkup(html) {
  const source = document.createElement('template')
  source.innerHTML = html
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) return esc(node.textContent)
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const tag = node.localName
    if (['script', 'style', 'iframe', 'object', 'svg', 'template'].includes(tag)) return ''
    if (tag === 'br') return '<br>'
    const contents = Array.from(node.childNodes, walk).join('')
    return noteTags.has(tag) ? '<' + tag + '>' + contents + '</' + tag + '>' : contents
  }
  return Array.from(source.content.childNodes, walk).join('')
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

function savedNoteMarkup(note) {
  if (!note) return ''
  const images = (note.images || []).filter(validNoteImage)
  return '<section class="saved-note" aria-label="Your notes"><header>' +
    '<h2>Your notes</h2><button type="button" class="plain" data-act="notes">' + icon('note') +
    'Edit</button></header><div class="note-copy">' + noteBody(note) + '</div>' +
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
  slot.innerHTML =
    '<form class="note-editor" aria-label="Edit question notes">' +
    '<div class="note-toolbar" role="group" aria-label="Note formatting">' +
    toolbarButton('bold', 'Bold', '<b>B</b>') +
    toolbarButton('italic', 'Italic', '<i>I</i>') +
    toolbarButton('underline', 'Underline', '<u>U</u>') +
    toolbarButton('insertUnorderedList', 'Bulleted list', icon('list')) +
    toolbarButton('insertOrderedList', 'Numbered list', icon('numbered-list')) +
    '<select class="note-block-style" aria-label="Paragraph style" title="Paragraph style">' +
    '<option value="p">¶ Paragraph</option><option value="h3">Heading</option>' +
    '<option value="h4">Subheading</option><option value="blockquote">Quote</option></select>' +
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
    if (current?.rangeCount && editor.contains(current.getRangeAt(0).commonAncestorContainer))
      selection = current.getRangeAt(0).cloneRange()
  }
  function applyFormat(command, value = null) {
    editor.focus({ preventScroll: true })
    if (selection && editor.contains(selection.commonAncestorContainer)) {
      const current = document.getSelection()
      current.removeAllRanges()
      current.addRange(selection)
    }
    document.execCommand(command, false, value)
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
    currentSlot.innerHTML = savedNoteMarkup(note)
    content.querySelector('.reader-secondary > [data-act="notes"]').lastChild.textContent =
      note ? 'Edit notes' : 'Add notes'
    content.querySelector('#question-actions [data-act="notes"]').lastChild.textContent =
      note ? 'Edit notes' : 'Add notes'
    const inline = content.querySelector('.reader-secondary > [data-act="notes"]')
    const target = currentSlot.querySelector('button') ||
      (inline.getClientRects().length ? inline : content.querySelector('[data-act="question-menu"]'))
    target?.focus({ preventScroll: true })
  }
  for (const event of ['keyup', 'pointerup', 'focusout']) editor.addEventListener(event, rememberSelection)
  toolbar.addEventListener('pointerdown', (event) => {
    if (event.target.closest('[data-note-command]')) event.preventDefault()
  })
  toolbar.addEventListener('click', (event) => {
    const command = event.target.closest('[data-note-command]')
    if (command) applyFormat(command.dataset.noteCommand)
    else if (event.target.closest('[data-note-image]')) picker.click()
  })
  toolbar.querySelector('select').addEventListener('change', (event) => applyFormat('formatBlock', event.target.value))
  picker.addEventListener('change', () => {
    attachImage(picker.files[0])
    picker.value = ''
  })
  editor.addEventListener('paste', (event) => {
    event.preventDefault()
    const image = [...event.clipboardData.files].find((file) => file.type.startsWith('image/'))
    if (image) attachImage(image)
    else document.execCommand('insertText', false, event.clipboardData.getData('text/plain'))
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
