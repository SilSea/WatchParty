const $ = (id) => document.getElementById(id)
const DEFAULT_SERVER = 'http://localhost:3000'
let windowId = null

async function init() {
  $('version').textContent = `v${chrome.runtime.getManifest().version}`
  const saved = await chrome.storage.local.get(['name', 'server'])
  $('name').value = saved.name ?? ''
  $('server').value = saved.server ?? DEFAULT_SERVER

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  $('title').placeholder = tab?.title ?? ''
  windowId = tab?.windowId ?? null

  const { party } = await chrome.storage.session.get('party')
  render(party)
}

function render(party) {
  const status = party?.status ?? 'idle'
  $('idle').hidden = status !== 'idle'
  $('starting').hidden = status !== 'starting'
  $('live').hidden = status !== 'live'
  $('error').hidden = !party?.error
  $('error').textContent = party?.error ?? ''
  if (status === 'live') {
    $('code').textContent = party.code
    $('link').value = party.viewerUrl
    $('viewers').textContent = party.viewers ?? 0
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
  const title = $('title').value.trim() || tab.title || 'Watch Party'

  const res = await chrome.runtime.sendMessage({ target: 'background', type: 'start', tabId: tab.id, server, name, title })
  if (res?.error) render({ status: 'idle', error: res.error })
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
  $('copy').textContent = 'Copied'
  setTimeout(() => { $('copy').textContent = 'Copy' }, 1500)
})

init()
