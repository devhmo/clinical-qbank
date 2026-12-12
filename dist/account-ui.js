'use strict'

function accountSection() {
  const session = accountApi.session()
  if (!session) return recordSection('Account',recordRow('Study across devices','Sign in before starting a session to sync it to your account.',
    button('Sign in','account-sign-in','primary')+button('Create account','account-register')))
  const heading = '<div class="record-row"><div><strong>'+esc(session.email)+'</strong><p>Sync status <strong id="account-sync-status" role="status">'+esc(accountSync.status())+'</strong></p>'+
    '<p>Last successful sync <span id="account-last-sync">'+esc(accountSync.lastSyncLabel())+'</span></p></div>'+
    '<div class="record-actions">'+button('Sync now','account-sync')+(accountSync.status().startsWith('Sign in again') ? button('Sign in again','account-sign-in') : '')+button('Sign out','account-sign-out')+'</div></div>'
  const versions = accountSync.conflictCount ? recordRow('Other note versions','Saved when the same note was edited on two devices.',
    button('Download versions','account-versions')) : ''
  return recordSection('Account',heading+versions)
}
function accountDialog(create) {
  const current = accountApi.session()
  const title = create ? 'Create your account' : 'Sign in'
  modal(title,'<form id="account-form"><label>Email<input name="email" type="email" autocomplete="username" required'+
    (current ? ' value="'+esc(current.email)+'" readonly' : '')+'></label><label>Password<input name="password" type="password" autocomplete="'+
    (create ? 'new-password' : 'current-password')+'" required'+(create ? ' minlength="8"' : '')+'></label>'+
    '<p class="hint" role="status" id="account-message">'+(create ? 'Use the email approved for this workspace.' : '')+'</p>'+
    '<div class="modal-actions">'+button('Cancel','close')+'<button type="submit" class="btn primary">'+esc(title)+'</button></div></form>')
  const form = $('account-form')
  form.onsubmit = async event => {
    event.preventDefault()
    const submit = form.querySelector('[type=submit]')
    if (submit.disabled) return
    submit.disabled = true
    const msg = form.querySelector('[role=status]')
    msg.textContent = create ? 'Creating account…' : 'Signing in…'
    try {
      const signed = await accountApi.sign(form.email.value.trim(),form.password.value,create)
      form.password.value = ''
      if (signed) {
        history.replaceState(null,'',location.pathname+'#data')
        location.reload()
      } else {
        msg.textContent = 'Check your email to confirm your address. Then return here and sign in.'
        submit.hidden = true
      }
    } catch (error) {
      msg.textContent = error.message
      submit.disabled = false
    }
  }
}
