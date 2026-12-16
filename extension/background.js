// Orchestrates a party: room API calls, the offscreen capture document, and shared state.
// State lives in chrome.storage.session so it survives service-worker restarts:
//   party: status, room info, members, connection
//   chat:  last MAX_CHAT_LOG messages (side panel renders it)

importScripts('title-utils.js')
const { youtubeTitle, cleanTitle } = WatchPartyTitle

const MAX_CHAT_LOG = 100
const TITLE_DEBOUNCE_MS = 1500 // YouTube updates the tab title a moment after navigating
const IDLE = {
  status: 'idle', // idle | starting | live
  connection: 'connected', // connected | reconnecting
  code: null,
  hostKey: null,
  viewerUrl: null,
  server: null,
  tabId: null,
  tabTitle: null, // captured tab's title, shown to the host only
  title: null, // party title viewers see
  titleMode: 'auto', // auto: follow the YouTube video title | manual: host typed one
  name: null,
  members: [],
  viewers: 0,
  stats: null,
  error: null,
}

// Serialize storage read-modify-write so concurrent events (chat bursts, joins) don't overwrite each other.
let queue = Promise.resolve()
function serialized(fn) {
  const run = queue.then(fn)
  queue = run.catch(() => {})
  return run
}

async function getState() {
  const { party } = await chrome.storage.session.get('party')
  return party ?? IDLE
}

function setState(patch) {
  return serialized(async () => {
    const next = { ...(await getState()), ...patch }
    await chrome.storage.session.set({ party: next })
    return next
  })
}

function appendChat(entry) {
  return serialized(async () => {
    const { chat = [] } = await chrome.storage.session.get('chat')
    chat.push(entry)
    await chrome.storage.session.set({ chat: chat.slice(-MAX_CHAT_LOG) })
  })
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
  let res
  try {
    res = await fetch(`${server}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error(`ต่อ server ไม่ได้ (${server}) — เปิด server อยู่ไหม และ URL ถูกไหม`)
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 502) throw new Error('Server ต่อ LiveKit ไม่ได้ — เปิด docker compose อยู่ไหม')
  if (res.status === 429) throw new Error('เรียก server ถี่เกินไป รอสักครู่แล้วลองใหม่')
  if (res.status === 503) throw new Error('Server มีห้องเปิดอยู่เต็มแล้ว (MAX_ROOMS) — ปิดห้องเก่าก่อน')
  if (!res.ok) throw new Error(data.error ?? data.message ?? `Server error ${res.status}`)
  return data
}

// Turn Chrome's tab-capture errors into something actionable.
function friendlyCaptureError(message) {
  if (/active stream/i.test(message)) return 'แท็บนี้ถูกจับภาพอยู่แล้ว — หยุดของเดิมก่อน หรือปิดแล้วเปิดแท็บใหม่'
  if (/not been invoked|activeTab/i.test(message)) return 'ให้กด icon Watch Party บนแท็บที่จะ stream แล้วกดเริ่มใหม่'
  if (/chrome pages|cannot be captured/i.test(message)) return 'หน้านี้จับภาพไม่ได้ (หน้าของ browser เอง) — เปิดเว็บวิดีโอก่อน'
  return message
}

async function startParty({ tabId, server, name, title }) {
  const current = await getState()
  if (current.status === 'live' || current.status === 'starting') throw new Error('กำลัง stream อยู่แล้ว')

  const tab = await chrome.tabs.get(tabId).catch(() => null)
  const typed = cleanTitle(title)
  // Typed title -> manual. Otherwise follow YouTube, falling back to the tab title the host saw
  // as the placeholder in the popup.
  const titleMode = typed ? 'manual' : 'auto'
  title = typed || youtubeTitle(tab) || cleanTitle(tab?.title) || 'Watch Party'

  await setState({ ...IDLE, status: 'starting', server, tabId, name, title, titleMode, tabTitle: tab?.title ?? null })
  await chrome.storage.session.set({ chat: [] })
  try {
    let streamId
    try {
      // Allowed because the user just opened our popup on this tab (activeTab invocation).
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
    } catch (err) {
      throw new Error(friendlyCaptureError(err.message ?? String(err)))
    }
    const room = await api(server, '/api/rooms', { name, title })
    await setState({ code: room.code, hostKey: room.hostKey, viewerUrl: room.viewerUrl })

    await ensureOffscreen()
    const { monitor, quality = 'auto', codec = 'auto' } = await chrome.storage.local.get(['monitor', 'quality', 'codec'])
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'start',
      streamId,
      token: room.token,
      livekitUrl: room.livekitUrl,
      monitor,
      quality,
      codec,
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

/** Move the stream to another tab without leaving the room (viewers keep watching). */
async function switchTab(tabId) {
  const state = await getState()
  if (state.status !== 'live') throw new Error('ยังไม่ได้ stream')
  if (state.tabId === tabId) return state
  let streamId
  try {
    // Allowed because the user just invoked us on this tab (popup or keyboard shortcut).
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
  } catch (err) {
    throw new Error(friendlyCaptureError(err.message ?? String(err)))
  }
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'switch', streamId })
  if (!res?.ok) throw new Error(friendlyCaptureError(res?.error ?? 'ย้ายแท็บไม่สำเร็จ'))
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  const next = await setState({ tabId, tabTitle: tab?.title ?? null, error: null })
  await appendChat({ system: true, text: 'ย้าย stream มาแท็บใหม่แล้ว', ts: Date.now() })
  if (next.titleMode === 'auto') await syncTitleFromTab(tab)
  return getState()
}

/** Push a new party title to the server (-> LiveKit room metadata -> every viewer). */
async function setTitle(title, mode) {
  const state = await getState()
  if (state.status !== 'live' && state.status !== 'starting') throw new Error('ยังไม่ได้ stream')
  title = cleanTitle(title)
  if (!title) throw new Error('ชื่อว่างไม่ได้')
  if (title !== state.title) {
    await api(state.server, `/api/rooms/${state.code}/title`, { hostKey: state.hostKey, title })
    await appendChat({ system: true, text: `กำลังเล่น: ${title}`, ts: Date.now() })
  }
  return setState({ title, ...(mode ? { titleMode: mode } : {}) })
}

/** Auto mode: follow the YouTube video title. Non-YouTube tab titles are never sent automatically. */
async function syncTitleFromTab(tab) {
  const state = await getState()
  if (state.status !== 'live' || state.titleMode !== 'auto' || tab?.id !== state.tabId) return
  const title = youtubeTitle(tab)
  if (title && title !== state.title) await setTitle(title).catch((err) => setState({ error: err.message }))
}

async function setAutoTitle() {
  await setState({ titleMode: 'auto' })
  const { tabId } = await getState()
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  await syncTitleFromTab(tab)
  return getState()
}

async function sendChat(text) {
  text = String(text ?? '').trim().slice(0, 500)
  if (!text) return { ok: false }
  const state = await getState()
  if (state.status !== 'live') throw new Error('ยังไม่ได้เริ่ม stream')
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'chat-send', text })
  if (!res?.ok) throw new Error(res?.error ?? 'ส่งไม่สำเร็จ')
  await appendChat({ from: state.name ?? 'Host', text, ts: Date.now(), self: true })
  return { ok: true }
}

async function updateMembers(members) {
  const prev = (await getState()).members ?? []
  const prevIds = new Set(prev.map((m) => m.identity))
  const nextIds = new Set(members.map((m) => m.identity))
  for (const m of members) if (!prevIds.has(m.identity)) await appendChat({ system: true, text: `${m.name} เข้าห้อง`, ts: Date.now() })
  for (const m of prev) if (!nextIds.has(m.identity)) await appendChat({ system: true, text: `${m.name} ออกจากห้อง`, ts: Date.now() })
  return setState({ members, viewers: members.length })
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.target !== 'background') return
  const run = {
    start: () => startParty(msg),
    stop: () => stopParty(),
    members: () => updateMembers(msg.members ?? []),
    connection: () => setState({ connection: msg.state }),
    stats: () => setState({ stats: msg.stats }),
    'chat-in': () => appendChat({ from: msg.from, text: msg.text, ts: msg.ts }),
    'chat-send': () => sendChat(msg.text),
    switch: () => switchTab(msg.tabId),
    'set-title': () => setTitle(msg.title, 'manual'),
    'title-auto': () => setAutoTitle(),
    ended: async () => {
      if ((await getState()).status === 'idle') return
      await stopParty()
      await setState({ error: msg.reason ?? null })
    },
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

// Live settings written by popup / side panel; the offscreen document can't read storage, so forward.
// (Codec changes apply on the next start: switching codec needs a re-publish.)
chrome.storage.local.onChanged.addListener(async (changes) => {
  if (!changes.monitor && !changes.quality) return
  const offscreen = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (!offscreen.length) return
  if (changes.monitor) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'monitor', monitor: changes.monitor.newValue }).catch(() => {})
  }
  if (changes.quality) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'quality', quality: changes.quality.newValue }).catch(() => {})
  }
})

// Captured tab closed -> end the party.
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState()
  if (state.status !== 'idle' && state.tabId === tabId) await stopParty()
})

// Follow the captured tab: its title for the host, and the YouTube video title in auto mode.
// Tab titles/URLs are only visible to us for youtube.com (host permission), so other sites never leak.
let titleTimer = null
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (!('title' in change) && !('url' in change)) return
  const state = await getState()
  if (state.status !== 'live' || state.tabId !== tabId) return
  if (change.title) await setState({ tabTitle: change.title })
  clearTimeout(titleTimer)
  titleTimer = setTimeout(async () => {
    const fresh = await chrome.tabs.get(tabId).catch(() => null)
    await syncTitleFromTab(fresh)
  }, TITLE_DEBOUNCE_MS)
})

// Keyboard shortcut (default Alt+Shift+S): start streaming this tab, or move the stream here.
// A command counts as invoking the extension on the tab, so tab capture is allowed.
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'stream-this-tab' || !tab?.id) return
  const state = await getState()
  try {
    if (state.status === 'live') await switchTab(tab.id)
    else if (state.status === 'idle') {
      const saved = await chrome.storage.local.get(['name', 'server'])
      await startParty({ tabId: tab.id, server: saved.server ?? 'http://localhost:3000', name: saved.name || 'Host', title: '' })
    }
  } catch (err) {
    await setState({ error: err.message ?? String(err) })
  }
})
