// Quality / codec selects shared by popup and side panel; persisted in chrome.storage.local.
// Quality changes apply live (background forwards them); codec applies on the next start.
// Expects #quality (select) and optionally #codec (select). Needs quality-presets.js.
;(() => {
  const quality = document.getElementById('quality')
  const codec = document.getElementById('codec')
  if (!quality) return

  quality.replaceChildren(
    new Option('อัตโนมัติ (แนะนำ)', 'auto'),
    ...Object.entries(WatchPartyQuality.PRESETS).map(([key, p]) => new Option(p.label, key)),
  )
  codec?.replaceChildren(
    new Option('อัตโนมัติ (H.264, Linux ใช้ VP8)', 'auto'),
    new Option('H.264 — ใช้ hardware encode ได้', 'h264'),
    new Option('VP8 — ใช้ CPU', 'vp8'),
    new Option('VP9 — ภาพดีกว่าที่ bitrate เท่ากัน แต่หนัก CPU', 'vp9'),
  )

  chrome.storage.local.get(['quality', 'codec']).then((saved) => {
    quality.value = saved.quality ?? 'auto'
    if (codec) codec.value = saved.codec ?? 'auto'
  })
  quality.addEventListener('change', () => chrome.storage.local.set({ quality: quality.value }))
  codec?.addEventListener('change', () => chrome.storage.local.set({ codec: codec.value }))
  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes.quality) quality.value = changes.quality.newValue
    if (changes.codec && codec) codec.value = changes.codec.newValue
  })
})()
