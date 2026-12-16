// Unit tests for src/client-ip.ts (node scripts/test-client-ip.mjs)
import { clientIpFrom, isPublicIp, parseClientIpHeader } from '../src/client-ip.ts'

let passed = 0
let failed = 0
function check(name, ok, detail = '') {
  if (ok) passed++
  else {
    failed++
    console.log(`FAIL ${name} ${detail}`)
  }
}
const eq = (name, got, want) => check(name, got === want, `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
const throws = (name, fn) => {
  try {
    fn()
    check(name, false, 'did not throw')
  } catch {
    check(name, true)
  }
}

const SOCK = '172.24.0.1'
eq('default none', parseClientIpHeader(undefined), 'none')
eq('empty -> none', parseClientIpHeader('  '), 'none')
eq('case-insensitive', parseClientIpHeader('CF-Connecting-IP'), 'cf-connecting-ip')
throws('unknown header rejected', () => parseClientIpHeader('x-client-ip'))
throws('typo rejected', () => parseClientIpHeader('cf-connecting-ips'))

const h = { 'cf-connecting-ip': '203.0.113.5', 'x-forwarded-for': '6.6.6.6, 198.51.100.7', 'x-real-ip': '192.0.2.9' }
eq('none ignores all headers', clientIpFrom(h, SOCK, 'none'), SOCK)
eq('cf header used', clientIpFrom(h, SOCK, 'cf-connecting-ip'), '203.0.113.5')
eq('xff takes last entry (forged first one ignored)', clientIpFrom(h, SOCK, 'x-forwarded-for'), '198.51.100.7')
eq('xff single', clientIpFrom({ 'x-forwarded-for': '198.51.100.8' }, SOCK, 'x-forwarded-for'), '198.51.100.8')
eq('xff repeated header lines', clientIpFrom({ 'x-forwarded-for': ['6.6.6.6', '198.51.100.9'] }, SOCK, 'x-forwarded-for'), '198.51.100.9')
eq('x-real-ip used', clientIpFrom(h, SOCK, 'x-real-ip'), '192.0.2.9')
eq('ipv6 ok', clientIpFrom({ 'cf-connecting-ip': '2001:db8::1' }, SOCK, 'cf-connecting-ip'), '2001:db8::1')
eq('missing header -> socket', clientIpFrom({}, SOCK, 'cf-connecting-ip'), SOCK)
eq('garbage -> socket', clientIpFrom({ 'cf-connecting-ip': 'not-an-ip' }, SOCK, 'cf-connecting-ip'), SOCK)
eq('xff trailing garbage -> socket', clientIpFrom({ 'x-forwarded-for': '1.2.3.4, evil' }, SOCK, 'x-forwarded-for'), SOCK)
eq('other header not used in cf mode', clientIpFrom({ 'x-forwarded-for': '1.2.3.4' }, SOCK, 'cf-connecting-ip'), SOCK)

for (const ip of ['203.0.113.5', '8.8.8.8', '172.32.0.1', '2001:db8::1', '::ffff:1.2.3.4', '100.128.0.1'])
  eq(`public ${ip}`, isPublicIp(ip), true)
for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.1', '192.168.1.1', '169.254.1.1', '100.64.0.1',
  '::1', '::', 'fd00::1', 'fe80::1', '::ffff:192.168.1.1', '::ffff:127.0.0.1', 'garbage', ''])
  eq(`not public ${ip}`, isPublicIp(ip), false)

console.log(`${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
