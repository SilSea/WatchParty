// "My sound" control shared by popup and side panel.
// Only changes what the host hears; viewers always get the tab audio at full volume.
// Expects: #monitor-mute (button), #monitor-volume (range 0-100), #monitor-label (text).
;(() => {
  const muteBtn = document.getElementById('monitor-mute')
  const slider = document.getElementById('monitor-volume')
  const label = document.getElementById('monitor-label')
  if (!muteBtn || !slider) return

  let state = { volume: 1, muted: false }

  function render() {
    slider.value = String(Math.round(state.volume * 100))
    const off = state.muted || state.volume === 0
    muteBtn.textContent = off ? '🔇' : state.volume < 0.5 ? '🔉' : '🔊'
    const { t } = WatchPartyI18n
    muteBtn.title = off ? t('monitorUnmute') : t('monitorMute')
    if (label) label.textContent = off ? t('monitorOff') : `${Math.round(state.volume * 100)}%`
  }

  function save(patch) {
    state = { ...state, ...patch }
    render()
    chrome.storage.local.set({ monitor: state })
  }

  WatchPartyI18n.onChange(render)
  muteBtn.addEventListener('click', () => save({ muted: !state.muted }))
  slider.addEventListener('input', () => save({ volume: Number(slider.value) / 100, muted: false }))

  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes.monitor?.newValue) { state = { ...state, ...changes.monitor.newValue }; render() }
  })
  chrome.storage.local.get('monitor').then(({ monitor }) => {
    if (monitor) state = { ...state, ...monitor }
    render()
  })
})()
