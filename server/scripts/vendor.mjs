// Copies the livekit-client browser bundle into the extension,
// because MV3 extensions cannot load remote scripts.
import { copyFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const src = path.resolve(here, '../node_modules/livekit-client/dist/livekit-client.umd.js')
const destDir = path.resolve(here, '../../extension/vendor')

mkdirSync(destDir, { recursive: true })
copyFileSync(src, path.join(destDir, 'livekit-client.umd.js'))
console.log('copied livekit-client.umd.js -> extension/vendor')
