const $ = (id) => document.getElementById(id)
const { t, text } = WatchPartyI18n
const DEFAULT_SERVER = 'http://localhost:3000'
let windowId = null
let currentTabId = null

let lastParty = null
let copiedTimer = null

async function init() {
  await WatchPartyI18n.init()
  WatchPartyI18n.mountToggle($('lang'))
  WatchPartyI18n.onChange(() => render(lastParty))
  $('version').textContent = `v${chrome.runtime.getManifest().version}`
  const saved = await chrome.storage.local.get(['name', 'server'])
  $('name').value = saved.name ?? ''
  $('server').value = saved.server ?? DEFAULT_SERVER

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  $('title').placeholder = tab?.title ?? ''
  windowId = tab?.windowId ?? null
  currentTabId = tab?.id ?? null

  const { party } = await chrome.storage.session.get('party')
  render(party)
}

function render(party) {
  lastParty = party
  const status = party?.status ?? 'idle'
  $('idle').hidden = status !== 'idle'
  $('starting').hidden = status !== 'starting'
  $('live').hidden = status !== 'live'
  $('advanced').hidden = status !== 'idle' // server/codec only matter before starting
  $('stop').hidden = status !== 'live'
  $('error').hidden = !party?.error
  $('error').textContent = party?.errorI18n ? text(party.errorI18n) : party?.error ?? ''
  if (status === 'live') {
    $('live-status').textContent = t('liveRoom', { code: party.code })
    $('link').value = party.viewerUrl
    const n = party.viewers ?? 0
    $('viewers').textContent = n ? t('viewersWatching', { n }) : t('noViewers')
    // Popup opened on another tab -> offer to move the stream here.
    $('switch-tab').hidden = currentTabId == null || currentTabId === party.tabId
  }
}

chrome.storage.session.onChanged.addListener((changes) => {
  if (changes.party) render(changes.party.newValue)
})

$('start').addEventListener('click', async () => {
  const name = $('name').value.trim() || 'Host'
  const server = ($('server').value.trim() || DEFAULT_SERVER).replace(/\/$/, '')
  await chrome.storage.local.set({ name, server })

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return
  const title = $('title').value.trim() // empty = auto (YouTube video title, else tab title)

  const visibility = document.querySelector('input[name="visibility"]:checked')?.value === 'public' ? 'public' : 'private'
  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'start', tabId: tab.id, server, name, title, visibility })
  if (res?.error) render({ status: 'idle', error: res.error, errorI18n: res.errorI18n })
})

$('switch-tab').addEventListener('click', async () => {
  $('switch-tab').disabled = true
  $('switch-tab').textContent = t('switching')
  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'switch', tabId: currentTabId })
  $('switch-tab').disabled = false
  $('switch-tab').textContent = t('switchTab')
  if (res?.error) {
    $('error').hidden = false
    $('error').textContent = res.errorI18n ? text(res.errorI18n) : res.error
  }
})

for (const id of ['stop', 'cancel']) {
  $(id).addEventListener('click', () => {
    chrome.runtime.sendMessage({ target: 'background', type: 'stop' })
  })
}

// Must call sidePanel.open synchronously inside the click (user gesture), so windowId is preloaded.
$('open-chat').addEventListener('click', () => {
  if (windowId == null) return
  chrome.sidePanel.open({ windowId }).then(() => window.close(), (err) => render({ status: 'live', error: err.message }))
})

$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('link').value)
  $('copy').textContent = t('copied')
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => { $('copy').textContent = t('copy') }, 1500)
})

init()
