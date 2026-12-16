// Quality / codec selects shared by popup and side panel; persisted in chrome.storage.local.
// Quality changes apply live (background forwards them); codec applies on the next start.
// Expects #quality (select) and optionally #codec (select). Needs quality-presets.js.
;(() => {
  const quality = document.getElementById('quality')
  const codec = document.getElementById('codec')
  if (!quality) return

  const { t } = WatchPartyI18n
  // Rebuilt on language change; keeps the selected values.
  function fill() {
    const q = quality.value
    const c = codec?.value
    quality.replaceChildren(
      new Option(t('qualityAuto'), 'auto'),
      ...Object.entries(WatchPartyQuality.PRESETS).map(([key, p]) => new Option(p.label, key)),
    )
    codec?.replaceChildren(
      new Option(t('codecAuto'), 'auto'),
      new Option(t('codecH264'), 'h264'),
      new Option(t('codecVp8'), 'vp8'),
      new Option(t('codecVp9'), 'vp9'),
    )
    if (q) quality.value = q
    if (codec && c) codec.value = c
  }
  fill()
  WatchPartyI18n.onChange(fill)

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
