// Live party-title editor shared by popup and side panel.
// Expects: #party-title (input), #party-title-form (form), #party-title-auto (button), #title-mode (text),
// #stream-tab (text: which tab is being streamed). Renders from chrome.storage.session `party`.
;(() => {
  const $ = (id) => document.getElementById(id)
  const form = $('party-title-form')
  if (!form) return
  const input = $('party-title')

  const { t } = WatchPartyI18n
  let last = null
  function render(party) {
    last = party
    const live = party?.status === 'live'
    form.hidden = !live
    if (!live) return
    // Don't clobber what the host is typing.
    if (document.activeElement !== input) input.value = party.title ?? ''
    const auto = party.titleMode === 'auto'
    $('party-title-auto').hidden = auto
    $('title-mode').textContent = auto ? t('titleModeAuto') : t('titleModeManual')
    const streamTab = $('stream-tab')
    if (streamTab) streamTab.textContent = party.tabTitle ? t('streamTab', { title: party.tabTitle }) : ''
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const title = input.value.trim()
    if (!title) return
    const res = await chrome.runtime.sendMessage({ target: 'background', type: 'set-title', title })
    if (res?.error) alert(res.errorI18n ? WatchPartyI18n.text(res.errorI18n) : res.error)
    input.blur()
  })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { input.blur(); chrome.storage.session.get('party').then(({ party }) => render(party)) }
  })
  $('party-title-auto').addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ target: 'background', type: 'title-auto' })
    if (res?.error) alert(res.errorI18n ? WatchPartyI18n.text(res.errorI18n) : res.error)
  })

  WatchPartyI18n.onChange(() => render(last))
  chrome.storage.session.get('party').then(({ party }) => render(party))
  chrome.storage.session.onChanged.addListener((changes) => {
    if (changes.party) render(changes.party.newValue)
  })
})()
