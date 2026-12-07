'use strict'

function selectControl(id, label, options, value, showLabel = true) {
  const [selected, title] = options.find(([key]) => key === value) || options[0]
  return `<div class="build-control dropdown-field">
    ${showLabel ? `<span>${esc(label)}</span>` : ''}
    <input type="hidden" id="${id}" value="${esc(selected)}">
    <button type="button" class="dropdown-trigger" aria-label="${esc(label)}" aria-describedby="${id}-value"
      aria-haspopup="listbox" aria-controls="${id}-options" aria-expanded="false">
      <span id="${id}-value">${esc(title)}</span>${icon('chevron')}
    </button>
    <div class="dropdown-options" id="${id}-options" popover="manual" hidden role="listbox" aria-label="${esc(label)}">
      ${options.map(([key, name]) => `<button type="button" role="option" tabindex="-1" class="dropdown-option"
        aria-selected="${key === selected}" data-dropdown-value="${esc(key)}">
        <span>${esc(name)}</span>${icon('check')}
      </button>`).join('')}
    </div>
  </div>`
}

let openDropdown = null

function closeDropdown(restoreFocus = false) {
  if (!openDropdown) return
  const { trigger, popup } = openDropdown
  openDropdown = null
  if (popup.isConnected) popup.hidePopover?.()
  popup.hidden = true
  trigger.setAttribute('aria-expanded', 'false')
  if (restoreFocus && trigger.isConnected) trigger.focus({ preventScroll: true })
}

function focusDropdownOption(popup, option) {
  option.focus({ preventScroll: true })
  const bounds = popup.getBoundingClientRect()
  const row = option.getBoundingClientRect()
  if (row.top < bounds.top) popup.scrollTop += row.top - bounds.top
  else if (row.bottom > bounds.bottom) popup.scrollTop += row.bottom - bounds.bottom
}

function showDropdown(trigger) {
  closeDropdown()
  const field = trigger.closest('.dropdown-field')
  const popup = field.querySelector('.dropdown-options')
  const anchor = trigger.getBoundingClientRect()
  const viewportWidth = document.documentElement.clientWidth
  const viewportHeight = document.documentElement.clientHeight
  const margin = 8
  const gap = 5
  const width = Math.min(Math.max(176, anchor.width), viewportWidth - 2 * margin)
  const left = Math.max(margin, Math.min(anchor.left, viewportWidth - width - margin))
  const below = viewportHeight - anchor.bottom - gap - margin
  const above = anchor.top - gap - margin
  const openAbove = below < Math.min(popup.childElementCount * 42 + 10, 280) && above > below
  popup.style.width = width + 'px'
  popup.style.left = left + 'px'
  popup.style.maxHeight = Math.min(320, Math.max(0, openAbove ? above : below)) + 'px'
  popup.style.top = openAbove ? 'auto' : anchor.bottom + gap + 'px'
  popup.style.bottom = openAbove ? viewportHeight - anchor.top + gap + 'px' : 'auto'
  popup.hidden = false
  popup.showPopover?.()
  trigger.setAttribute('aria-expanded', 'true')
  openDropdown = { field, trigger, popup, search: '', lastTyped: 0 }
  focusDropdownOption(popup, popup.querySelector('[aria-selected="true"]'))
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('.dropdown-trigger')
  if (trigger) {
    if (openDropdown?.trigger === trigger) closeDropdown(true)
    else showDropdown(trigger)
    return
  }
  const option = event.target.closest('.dropdown-option')
  if (!option || !openDropdown?.popup.contains(option)) return
  const { field } = openDropdown
  const input = field.querySelector('input')
  closeDropdown(true)
  if (input.value === option.dataset.dropdownValue) return
  field.querySelector('[aria-selected="true"]').setAttribute('aria-selected', 'false')
  option.setAttribute('aria-selected', 'true')
  field.querySelector('.dropdown-trigger span').textContent = option.querySelector('span').textContent
  input.value = option.dataset.dropdownValue
  input.dispatchEvent(new Event('change', { bubbles: true }))
})

function closeDropdownOutside(event) {
  if (openDropdown && !openDropdown.field.contains(event.target)) closeDropdown()
}
document.addEventListener('pointerdown', closeDropdownOutside)
document.addEventListener('focusin', closeDropdownOutside)
window.addEventListener('resize', () => closeDropdown(true))
document.addEventListener('scroll', event => {
  if (openDropdown && !openDropdown.popup.contains(event.target)) closeDropdown(true)
}, true)

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && openDropdown) {
    event.preventDefault()
    event.stopImmediatePropagation()
    closeDropdown(true)
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const { key, target } = event
  const trigger = target.closest('.dropdown-trigger')
  if (trigger && (key === 'ArrowDown' || key === 'ArrowUp')) {
    event.preventDefault()
    showDropdown(trigger)
    return
  }
  if (!openDropdown?.popup.contains(target)) return
  const { popup } = openDropdown
  const options = Array.from(popup.children)
  const current = options.indexOf(target)
  let next
  if (key === 'ArrowDown') next = options[Math.min(current + 1, options.length - 1)]
  else if (key === 'ArrowUp') next = options[Math.max(current - 1, 0)]
  else if (key === 'Home') next = options[0]
  else if (key === 'End') next = options.at(-1)
  else if (key.length === 1 && key !== ' ') {
    const now = Date.now()
    if (now - openDropdown.lastTyped > 650) openDropdown.search = ''
    openDropdown.search += key.toLowerCase()
    openDropdown.lastTyped = now
    next = options.find(option => option.textContent.trim().toLowerCase().startsWith(openDropdown.search))
  } else return
  event.preventDefault()
  if (next) focusDropdownOption(popup, next)
}, true)
