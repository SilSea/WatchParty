// Lobby: join by code/link, and the list of public rooms that are streaming (GET /api/rooms).
// Refreshes every REFRESH_MS while the tab is visible. All text goes in with textContent (titles and
// names come from strangers).
const $ = (id) => document.getElementById(id)
const { t } = WatchPartyI18n
const REFRESH_MS = 15000
const CODE_RE = /^[A-Za-z0-9]{8}$/

let rooms = [] // last list from the server
let state = 'loading' // loading | ok | error | off
let timer = null

WatchPartyI18n.apply()
WatchPartyI18n.mountToggle($('lang'))
WatchPartyI18n.onChange(render)

// ---------- Join by code ----------
/** Accepts "ABCD2345", "abcd2345" or a full link ".../r/ABCD2345". */
function codeFrom(input) {
  const s = input.trim()
  const fromLink = s.match(/\/r\/([A-Za-z0-9]{8})(?:[/?#]|$)/)
  if (fromLink) return fromLink[1].toUpperCase()
  return CODE_RE.test(s) ? s.toUpperCase() : null
}
$('code-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const code = codeFrom($('code').value)
  $('code-error').hidden = !!code
  if (!code) {
    $('code-error').textContent = t('badCode')
    return
  }
  location.href = `/r/${code}`
})
$('code').addEventListener('input', () => { $('code-error').hidden = true })

// ---------- Room list ----------
async function load() {
  try {
    const res = await fetch('/api/rooms', { cache: 'no-store' })
    if (res.status === 404) state = 'off'
    else if (!res.ok) throw new Error(String(res.status))
    else {
      rooms = (await res.json()).rooms ?? []
      state = 'ok'
    }
  } catch {
    state = rooms.length ? 'ok' : 'error' // keep showing the last list on a blip
  }
  render()
}

function initial(name) {
  const m = String(name ?? '').match(/[\p{L}\p{N}]/u)
  return m ? m[0].toUpperCase() : '?'
}
function hue(name) {
  let h = 0
  for (const ch of String(name ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return h % 360
}
function since(ms) {
  const rtf = new Intl.RelativeTimeFormat(WatchPartyI18n.lang === 'th' ? 'th' : 'en', { numeric: 'auto' })
  const min = Math.round((Date.now() - ms) / 60000)
  if (min < 60) return rtf.format(-Math.max(min, 0), 'minute')
  return rtf.format(-Math.round(min / 60), 'hour')
}
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children.filter((c) => c != null))
  return node
}

function card(room) {
  const h = hue(room.title + room.code)
  const thumb = el('div', { className: 'lb-thumb' },
    el('span', { className: 'lb-initial', textContent: initial(room.title) }),
    el('span', { className: 'lb-badge lb-live', textContent: 'LIVE' }),
    el('span', { className: 'lb-badge lb-viewers', textContent: t('cardViewers', { n: room.viewers }) }),
  )
  thumb.style.background = `linear-gradient(135deg, hsl(${h} 55% 32%), hsl(${(h + 60) % 360} 55% 18%))`
  // Thumbnail from the host's tab (only a same-origin /api path is accepted); letter stays as fallback.
  if (typeof room.thumb === 'string' && room.thumb.startsWith(`/api/rooms/${room.code}/thumb.jpg`)) {
    const img = el('img', { src: room.thumb, alt: '', loading: 'lazy', decoding: 'async' })
    img.addEventListener('error', () => img.remove())
    thumb.prepend(img)
  }
  const avatar = el('span', { className: 'avatar', textContent: initial(room.hostName), ariaHidden: 'true' })
  avatar.style.background = `hsl(${hue(room.hostName)} 45% 42%)`
  const a = el('a', { className: 'lb-card', href: `/r/${encodeURIComponent(room.code)}` },
    thumb,
    el('div', { className: 'lb-meta' },
      avatar,
      el('div', { className: 'lb-text' },
        el('h2', { className: 'lb-card-title', textContent: room.title }),
        el('div', { className: 'lb-sub', textContent: room.hostName }),
        el('div', { className: 'lb-sub', textContent: t('cardStarted', { when: since(room.createdAt) }) }),
      ),
    ),
  )
  a.title = room.title
  return el('li', {}, a)
}

function render() {
  const q = $('search').value.trim().toLowerCase()
  const shown = q ? rooms.filter((r) => `${r.title} ${r.hostName}`.toLowerCase().includes(q)) : rooms
  $('live').hidden = state === 'off'
  $('live-title').textContent = t('liveNow', { n: rooms.length })
  $('search').hidden = rooms.length < 2 && !q
  const status = $('lobby-status')
  if (state === 'loading') status.textContent = t('loadingRooms')
  else if (state === 'error') status.textContent = t('roomsError')
  else status.textContent = ''

  if (state === 'ok' && !rooms.length) {
    $('rooms').replaceChildren(el('li', { className: 'lb-empty' }, el('strong', { textContent: t('noRooms') }), el('span', { textContent: t('noRoomsHint') })))
  } else if (state === 'ok' && !shown.length) {
    $('rooms').replaceChildren(el('li', { className: 'lb-empty' }, el('span', { textContent: t('noMatch') })))
  } else {
    $('rooms').replaceChildren(...shown.map(card))
  }
  if (!$('code-error').hidden) $('code-error').textContent = t('badCode')
}
$('search').addEventListener('input', render)

function schedule() {
  clearTimeout(timer)
  if (document.hidden) return // no polling in background tabs
  timer = setTimeout(async () => { await load(); schedule() }, REFRESH_MS)
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load().then(schedule)
  else clearTimeout(timer)
})

render()
load().then(schedule)
