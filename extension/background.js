// Orchestrates a party: room API calls, the offscreen capture document, and shared state.
// State lives in chrome.storage.session so it survives service-worker restarts.

const IDLE = { status: 'idle', code: null, hostKey: null, viewerUrl: null, server: null, tabId: null, viewers: 0, error: null }

async function getState() {
  const { party } = await chrome.storage.session.get('party')
  return party ?? IDLE
}

async function setState(patch) {
  const next = { ...(await getState()), ...patch }
  await chrome.storage.session.set({ party: next })
  return next
}

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (existing.length) return
  await chrome.offscreen.createDocument({
    url: 'offscreen.html',
    reasons: ['USER_MEDIA'],
    justification: 'Capture the current tab and stream it to the watch party.',
  })
}

async function closeOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (existing.length) await chrome.offscreen.closeDocument()
}

async function api(server, path, body) {
  const res = await fetch(`${server}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error ?? data.message ?? `Server error ${res.status}`)
  return data
}

async function startParty({ tabId, server, name, title }) {
  const current = await getState()
  if (current.status === 'live' || current.status === 'starting') throw new Error('Already streaming')

  await setState({ ...IDLE, status: 'starting', server, tabId })
  try {
    // Allowed because the user just opened our popup on this tab (activeTab invocation).
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
    const room = await api(server, '/api/rooms', { name, title })
    await setState({ code: room.code, hostKey: room.hostKey, viewerUrl: room.viewerUrl })

    await ensureOffscreen()
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'start',
      streamId,
      token: room.token,
      livekitUrl: room.livekitUrl,
    })
    if (!res?.ok) throw new Error(res?.error ?? 'Capture failed')

    await chrome.action.setBadgeBackgroundColor({ color: '#e5484d' })
    await chrome.action.setBadgeText({ text: 'LIVE' })
    return await setState({ status: 'live' })
  } catch (err) {
    await stopParty()
    return await setState({ error: err.message ?? String(err) })
  }
}

async function stopParty() {
  const state = await getState()
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop' }).catch(() => {})
  await closeOffscreen().catch(() => {})
  if (state.code && state.hostKey && state.server) {
    await api(state.server, `/api/rooms/${state.code}/close`, { hostKey: state.hostKey }).catch(() => {})
  }
  await chrome.action.setBadgeText({ text: '' })
  return await setState(IDLE)
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'background') return
  const run = {
    start: () => startParty(msg),
    stop: () => stopParty(),
    viewers: () => setState({ viewers: msg.count }),
    ended: () => stopParty().then(() => setState({ error: msg.reason ?? null })),
  }[msg.type]
  if (!run) return
  run().then(sendResponse, (err) => sendResponse({ error: err.message ?? String(err) }))
  return true // async response
})

// On service-worker wake: if state says we're streaming but the offscreen document is gone
// (extension reloaded, crash), reset so the user isn't stuck.
;(async () => {
  const state = await getState()
  if (state.status === 'idle') return
  const offscreen = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (!offscreen.length) await stopParty()
})()

// Captured tab closed -> end the party.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState()
  if (state.status !== 'idle' && state.tabId === tabId) await stopParty()
})
