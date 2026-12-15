// Party-title helpers. Pure functions (unit-testable in Node); loaded by background and popup.
;(function (root) {
  const MAX_TITLE = 200

  function isYouTube(url) {
    try {
      const host = new URL(url).hostname
      return host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com'
    } catch {
      return false
    }
  }

  /**
   * The video title of a YouTube tab, or null when there is no video title to show
   * (not YouTube, home/search page, title not loaded yet).
   * "(3) Lofi beats - YouTube" -> "Lofi beats"
   */
  function youtubeTitle(tab) {
    if (!tab?.url || !isYouTube(tab.url)) return null
    const path = new URL(tab.url).pathname
    if (!(path === '/watch' || path.startsWith('/shorts/') || path.startsWith('/live/'))) return null
    const title = String(tab.title ?? '')
      .replace(/^\(\d+\)\s*/, '') // unread-notification counter
      .replace(/\s+-\s+YouTube( Music)?$/, '')
      .trim()
    if (!title || /^YouTube( Music)?$/.test(title) || title === new URL(tab.url).host + path) return null
    return title.slice(0, MAX_TITLE)
  }

  function cleanTitle(title) {
    return String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE)
  }

  root.WatchPartyTitle = { MAX_TITLE, isYouTube, youtubeTitle, cleanTitle }
})(globalThis)
