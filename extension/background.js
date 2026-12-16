// Orchestrates a party: room API calls, the offscreen capture document, and shared state.
// State lives in chrome.storage.session so it survives service-worker restarts:
//   party: status, room info, members, connection
//   chat:  last MAX_CHAT_LOG messages (side panel renders it)

importScripts('title-utils.js', 'i18n.js')
const { youtubeTitle, cleanTitle } = WatchPartyTitle
const { t, i18nError } = WatchPartyI18n
WatchPartyI18n.init() // language for errors / system messages (pages re-translate stored keys)

/** State patch for an error; keeps the translation key so pages can show it in the current language. */
const errorPatch = (err) => ({ error: err?.message ?? String(err), errorI18n: err?.i18n ?? null })
/** Chat system message in the current language, with its key for re-translation. */
const systemMsg = (key, vars) => ({ system: true, key, vars, text: t(key, vars), ts: Date.now() })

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
  visibility: 'private', // private: link only | public: listed in the server's lobby
  name: null,
  members: [],
  bans: [], // [{ banId, name, at }] this room's bans (host view: no IP)
  viewers: 0,
  stats: null,
  error: null, // text in the language at the time
  errorI18n: null, // { key, vars } when the error is one of ours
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

const OFFSCREEN_READY_MS = 15000

async function ensureOffscreen() {
  const existing = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
  if (!existing.length) {
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: ['USER_MEDIA'],
      justification: 'Capture the current tab and stream it to the watch party.',
    })
  }
  await waitForOffscreen()
}

/**
 * The offscreen document exists before its scripts have run (it loads the large LiveKit bundle first; slow on
 * some PCs). Messages sent before then fail with "Receiving end does not exist", so wait until it answers a ping.
 * Never answering means its scripts failed to load (e.g. vendor/livekit-client.umd.js missing).
 */
async function waitForOffscreen() {
  const until = Date.now() + OFFSCREEN_READY_MS
  while (Date.now() < until) {
    const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'ping' }).catch(() => null)
    if (res?.ok) return
    await new Promise((r) => setTimeout(r, 150))
  }
  throw i18nError('errOffscreenNotReady')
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
    throw i18nError('errServerDown', { server })
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 502) throw i18nError('errLivekit')
  if (data.reason === 'too-many-rooms') throw i18nError('errTooManyRooms')
  if (res.status === 429) throw i18nError('errRateLimited')
  if (data.reason === 'lobby-off') throw i18nError('errLobbyOff')
  if (data.reason === 'public-full') throw i18nError('errPublicFull')
  if (res.status === 404 && /Room not found/.test(data.error ?? '')) throw i18nError('errRoomGone')
  if (res.status === 503) throw i18nError('errServerFull')
  if (!res.ok) throw data.error || data.message ? new Error(data.error ?? data.message) : i18nError('errServer', { status: res.status })
  return data
}

// Turn Chrome's tab-capture errors into something actionable.
function friendlyCaptureError(message) {
  if (/active stream/i.test(message)) return i18nError('errCaptureActive')
  if (/not been invoked|activeTab/i.test(message)) return i18nError('errCaptureInvoke')
  if (/chrome pages|cannot be captured/i.test(message)) return i18nError('errCaptureBrowserPage')
  return new Error(message)
}

async function startParty({ tabId, server, name, title, visibility = 'private' }) {
  const current = await getState()
  if (current.status === 'live' || current.status === 'starting') throw i18nError('errAlreadyLive')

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
      throw friendlyCaptureError(err.message ?? String(err))
    }
    const room = await api(server, '/api/rooms', { name, title, visibility })
    await setState({ code: room.code, hostKey: room.hostKey, viewerUrl: room.viewerUrl, visibility: room.visibility ?? 'private' })

    await ensureOffscreen()
    const { monitor, quality = 'auto', codec = 'auto' } = await chrome.storage.local.get(['monitor', 'quality', 'codec'])
    const res = await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'start',
      streamId,
      token: room.token,
      livekitUrl: room.livekitUrl,
      livekitPublicUrl: room.livekitPublicUrl, // fallback when the first URL is only reachable on the server's PC
      monitor,
      quality,
      codec,
    })
    if (!res?.ok) throw res?.error ? friendlyCaptureError(res.error) : i18nError('errCaptureFailed')

    if (room.visibility === 'public') await chrome.runtime.sendMessage({ target: 'offscreen', type: 'thumbs', enabled: true }).catch(() => {})
    await chrome.action.setBadgeBackgroundColor({ color: '#e5484d' })
    await chrome.action.setBadgeText({ text: 'LIVE' })
    return await setState({ status: 'live' })
  } catch (err) {
    await stopParty()
    return await setState(errorPatch(err))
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
  if (state.status !== 'live') throw i18nError('errNotLive')
  if (state.tabId === tabId) return state
  let streamId
  try {
    // Allowed because the user just invoked us on this tab (popup or keyboard shortcut).
    streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
  } catch (err) {
    throw friendlyCaptureError(err.message ?? String(err))
  }
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'switch', streamId })
  if (!res?.ok) throw res?.error ? friendlyCaptureError(res.error) : i18nError('errSwitchFailed')
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  const next = await setState({ tabId, tabTitle: tab?.title ?? null, error: null, errorI18n: null })
  await appendChat(systemMsg('sysSwitched'))
  if (next.titleMode === 'auto') await syncTitleFromTab(tab)
  return getState()
}

/** Push a new party title to the server (-> LiveKit room metadata -> every viewer). */
async function setTitle(title, mode) {
  const state = await getState()
  if (state.status !== 'live' && state.status !== 'starting') throw i18nError('errNotLive')
  title = cleanTitle(title)
  if (!title) throw i18nError('errEmptyTitle')
  if (title !== state.title) {
    await api(state.server, `/api/rooms/${state.code}/title`, { hostKey: state.hostKey, title })
    await appendChat(systemMsg('sysNowPlaying', { title }))
  }
  return setState({ title, ...(mode ? { titleMode: mode } : {}) })
}

/** Auto mode: follow the YouTube video title. Non-YouTube tab titles are never sent automatically. */
async function syncTitleFromTab(tab) {
  const state = await getState()
  if (state.status !== 'live' || state.titleMode !== 'auto' || tab?.id !== state.tabId) return
  const title = youtubeTitle(tab)
  if (title && title !== state.title) await setTitle(title).catch((err) => setState(errorPatch(err)))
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
  if (state.status !== 'live') throw i18nError('errNotStarted')
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'chat-send', text })
  if (!res?.ok) throw res?.error ? new Error(res.error) : i18nError('errSendFailed')
  await appendChat({ from: state.name ?? 'Host', text, ts: Date.now(), self: true })
  return { ok: true }
}

async function setVisibility(visibility) {
  const state = await getState()
  if (state.status !== 'live') throw i18nError('errNotStarted')
  const res = await api(state.server, `/api/rooms/${state.code}/visibility`, { hostKey: state.hostKey, visibility })
  // Thumbnails only while public (the server also drops the old one on private).
  await chrome.runtime.sendMessage({ target: 'offscreen', type: 'thumbs', enabled: res.visibility === 'public' }).catch(() => {})
  return setState({ visibility: res.visibility })
}

/** Lobby thumbnail from the offscreen document. Best effort: a failed upload is just skipped. */
async function uploadThumb(data) {
  const state = await getState()
  if (state.status !== 'live' || state.visibility !== 'public' || typeof data !== 'string') return { ok: false }
  try {
    await api(state.server, `/api/rooms/${state.code}/thumb`, { hostKey: state.hostKey, image: data })
    return { ok: true }
  } catch (err) {
    console.warn('thumbnail upload failed', err?.message ?? err)
    return { ok: false }
  }
}

// ---- Moderation (host only; the server checks hostKey) ----
async function moderate(action, body) {
  const state = await getState()
  if (state.status !== 'live') throw i18nError('errNotStarted')
  try {
    return await api(state.server, `/api/rooms/${state.code}/${action}`, { hostKey: state.hostKey, ...body })
  } catch (err) {
    if (/No such viewer/.test(err.message)) throw i18nError('errViewerGone')
    throw err
  }
}
const memberName = (state, identity) => state.members.find((m) => m.identity === identity)?.name ?? '?'

async function kickViewer(identity) {
  const name = memberName(await getState(), identity)
  await moderate('kick', { identity })
  await appendChat(systemMsg('sysKicked', { name }))
  return { ok: true }
}

async function banViewer(identity) {
  const res = await moderate('ban', { identity })
  const { bans = [] } = await getState()
  await setState({ bans: [...bans, { banId: res.banId, name: res.name, at: res.at }] })
  await appendChat(systemMsg('sysBanned', { name: res.name }))
  return { ok: true }
}

async function unbanViewer(banId) {
  const { bans = [] } = await getState()
  const ban = bans.find((b) => b.banId === banId)
  await moderate('unban', { banId }).catch((err) => {
    if (!/No such ban/.test(err.message)) throw err // already gone on the server: just drop it here
  })
  await setState({ bans: bans.filter((b) => b.banId !== banId) })
  if (ban) await appendChat(systemMsg('sysUnbanned', { name: ban.name }))
  return { ok: true }
}

async function updateMembers(members) {
  const prev = (await getState()).members ?? []
  const prevIds = new Set(prev.map((m) => m.identity))
  const nextIds = new Set(members.map((m) => m.identity))
  for (const m of members) if (!prevIds.has(m.identity)) await appendChat(systemMsg('sysJoined', { name: m.name }))
  for (const m of prev) if (!nextIds.has(m.identity)) await appendChat(systemMsg('sysLeft', { name: m.name }))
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
    'chat-flood': () => appendChat(systemMsg('sysChatFlood', { name: String(msg.name ?? '?').slice(0, 40) })),
    'chat-send': () => sendChat(msg.text),
    switch: () => switchTab(msg.tabId),
    'set-title': () => setTitle(msg.title, 'manual'),
    'title-auto': () => setAutoTitle(),
    visibility: () => setVisibility(msg.visibility === 'public' ? 'public' : 'private'),
    thumb: () => uploadThumb(msg.data),
    kick: () => kickViewer(msg.identity),
    ban: () => banViewer(msg.identity),
    unban: () => unbanViewer(msg.banId),
    ended: async () => {
      if ((await getState()).status === 'idle') return
      await stopParty()
      // offscreen sends reasonKey; plain reason kept for older callers
      await setState(msg.reasonKey ? { error: t(msg.reasonKey), errorI18n: { key: msg.reasonKey } } : { error: msg.reason ?? null, errorI18n: null })
    },
  }[msg.type]
  if (!run) return
  run().then(sendResponse, (err) => sendResponse({ error: err.message ?? String(err), errorI18n: err.i18n ?? null }))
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
    await setState(errorPatch(err))
  }
})
