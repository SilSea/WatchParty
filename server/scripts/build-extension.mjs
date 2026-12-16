// Builds the host extension as a zip that works on any PC: npm run build:extension (in server/)
//   -> dist/watch-party-extension-<version>.zip, with manifest.json at the zip root and the
//      vendored livekit-client included (it is not in git, so a plain clone of extension/ lacks it).
// On the other PC: unzip, then edge://extensions (or chrome://extensions) -> Developer mode -> Load unpacked.
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '../..')
const extDir = path.join(root, 'extension')

// Fresh copy of the LiveKit browser bundle (same as postinstall), so the zip never ships a stale or missing one.
const bundle = path.resolve(here, '../node_modules/livekit-client/dist/livekit-client.umd.js')
mkdirSync(path.join(extDir, 'vendor'), { recursive: true })
copyFileSync(bundle, path.join(extDir, 'vendor', 'livekit-client.umd.js'))

const { version } = JSON.parse(readFileSync(path.join(extDir, 'manifest.json'), 'utf8'))

/** Every file under dir, as paths relative to it with forward slashes. */
function filesIn(dir, prefix = '') {
  return readdirSync(dir).sort().flatMap((name) => {
    const full = path.join(dir, name)
    const rel = prefix + name
    return statSync(full).isDirectory() ? filesIn(full, `${rel}/`) : [rel]
  })
}

// Minimal zip writer (deflate, no dependencies).
function zip(entries) {
  const local = []
  const central = []
  let offset = 0
  const d = new Date()
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const packed = deflateRawSync(data, { level: 9 })
    const crc = crc32(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4) // version needed
    head.writeUInt16LE(0x0800, 6) // UTF-8 names
    head.writeUInt16LE(8, 8) // deflate
    head.writeUInt16LE(dosTime, 10)
    head.writeUInt16LE(dosDate, 12)
    head.writeUInt32LE(crc, 14)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(nameBuf.length, 26)
    local.push(head, nameBuf, packed)
    const dir = Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50, 0)
    dir.writeUInt16LE(20, 4)
    dir.writeUInt16LE(20, 6)
    dir.writeUInt16LE(0x0800, 8)
    dir.writeUInt16LE(8, 10)
    dir.writeUInt16LE(dosTime, 12)
    dir.writeUInt16LE(dosDate, 14)
    dir.writeUInt32LE(crc, 16)
    dir.writeUInt32LE(packed.length, 20)
    dir.writeUInt32LE(data.length, 24)
    dir.writeUInt16LE(nameBuf.length, 28)
    dir.writeUInt32LE(offset, 42)
    central.push(dir, nameBuf)
    offset += head.length + nameBuf.length + packed.length
  }
  const centralBuf = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, centralBuf, end])
}

const files = filesIn(extDir)
const out = path.join(root, 'dist', `watch-party-extension-${version}.zip`)
mkdirSync(path.dirname(out), { recursive: true })
writeFileSync(out, zip(files.map((name) => ({ name, data: readFileSync(path.join(extDir, name)) }))))
console.log(`built ${path.relative(root, out)} (${files.length} files, extension ${version})`)
