// Public / private, shared by popup and side panel.
// Before starting (popup only): #vis-choice radios name="visibility" (default private, not remembered:
// a stranger-visible room should be a choice every time).
// While live: #vis-row with #vis-state (text), #vis-toggle (button), #vis-warn (shown when public).
;(() => {
  const $ = (id) => document.getElementById(id)
  const { t, text } = WatchPartyI18n

  // Fill the radio labels (they hold a title + a hint line).
  for (const [value, title, hint] of [['private', 'visPrivate', 'visPrivateHint'], ['public', 'visPublic', 'visPublicHint']]) {
    const label = document.querySelector(`#vis-choice label[data-vis="${value}"]`)
    if (!label) continue
    const render = () => {
      label.querySelector('.vis-title').textContent = t(title)
      label.querySelector('.vis-hint').textContent = t(hint)
    }
    render()
    WatchPartyI18n.onChange(render)
  }

  const row = $('vis-row')
  if (!row) return
  let last = null
  function render(party) {
    last = party
    const live = party?.status === 'live'
    row.hidden = !live
    if (!live) return
    const pub = party.visibility === 'public'
    row.classList.toggle('public', pub)
    $('vis-state').textContent = pub ? t('visPublic') : t('visPrivate')
    $('vis-toggle').textContent = pub ? t('makePrivate') : t('makePublic')
    $('vis-warn').hidden = !pub
    $('vis-warn').textContent = t('publicWarn')
  }
  $('vis-toggle').addEventListener('click', async () => {
    const next = last?.visibility === 'public' ? 'private' : 'public'
    $('vis-toggle').disabled = true
    const res = await chrome.runtime.sendMessage({ target: 'background', type: 'visibility', visibility: next })
    $('vis-toggle').disabled = false
    if (res?.error) alert(res.errorI18n ? text(res.errorI18n) : res.error)
  })
  chrome.storage.session.onChanged.addListener((changes) => { if (changes.party) render(changes.party.newValue) })
  WatchPartyI18n.onChange(() => render(last))
  chrome.storage.session.get('party').then(({ party }) => render(party))
})()
