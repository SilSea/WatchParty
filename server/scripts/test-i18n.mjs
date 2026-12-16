// Every UI string exists in Thai and English with the same {placeholders}, and every
// data-i18n* key used in the HTML exists. Run: node scripts/test-i18n.mjs (from server/).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let passed = 0
let failed = 0
const check = (name, ok, detail = '') => (ok ? passed++ : (failed++, console.log(`FAIL ${name} ${detail}`)))

function load(file) {
  const sandbox = { navigator: { language: 'en' } }
  sandbox.globalThis = sandbox
  vm.runInNewContext(readFileSync(path.join(root, file), 'utf8'), sandbox)
  return sandbox.WatchPartyI18n
}
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

const sources = {
  'extension/i18n.js': ['extension/popup.html', 'extension/sidepanel.html'],
  'web/i18n.js': ['web/room.html', 'web/lobby.html'],
}
for (const [file, pages] of Object.entries(sources)) {
  const { STRINGS, t, setLang } = load(file)
  const th = Object.keys(STRINGS.th).sort()
  const en = Object.keys(STRINGS.en).sort()
  check(`${file}: same keys`, JSON.stringify(th) === JSON.stringify(en),
    `only th: ${th.filter((k) => !en.includes(k))} | only en: ${en.filter((k) => !th.includes(k))}`)
  for (const k of th) {
    if (!STRINGS.en[k]) continue
    check(`${file}: ${k} placeholders`, vars(STRINGS.th[k]) === vars(STRINGS.en[k]), `${STRINGS.th[k]} / ${STRINGS.en[k]}`)
    check(`${file}: ${k} not empty`, STRINGS.th[k].trim() && STRINGS.en[k].trim())
  }
  for (const page of pages) {
    const html = readFileSync(path.join(root, page), 'utf8')
    const used = [...html.matchAll(/data-i18n(?:-placeholder|-title|-aria)?="(\w+)"/g)].map((m) => m[1])
    check(`${page}: uses i18n`, used.length > 0)
    for (const k of used) check(`${page}: key ${k} exists`, k in STRINGS.en)
    check(`${page}: no Thai left in markup`, !/[฀-๿]/.test(html.replace(/<!--[\s\S]*?-->/g, '')))
  }
  // t() fills placeholders and falls back to the key
  setLang('en')
  check(`${file}: unknown key falls back`, t('no-such-key') === 'no-such-key')
}
console.log(`${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
