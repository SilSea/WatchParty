# Watch Party

Stream a browser tab to friends through your own server. The host uses a Chrome/Edge extension; friends just open a link,
or find public rooms on the server's home page.

```
Host (extension) --WebRTC--> LiveKit SFU --WebRTC--> Friends (web page)
                 --REST----> Token API (Node)  <--- lobby (/), viewer page (/r/CODE) + API
```

## Features

- **Host extension**: stream the current tab (video + audio), chat in a side panel, live send stats.
- **Move the stream to another tab** without ending the party (popup button or `Alt+Shift+S`).
- **Quality**: auto, 1080p60, 1080p30, 720p60, 720p30, 480p30; changeable while live. VP8 by default,
  H.264/VP9 selectable.
- **Live title**: set it by hand, or let it follow the YouTube video title of the streamed tab.
  Other sites' tab titles are never sent automatically.
- **Host monitor volume**: mute/turn down your own speakers; friends still hear full volume.
- **Viewer page**: YouTube-like player, theater mode, fullscreen, picture-in-picture, chat.
- **Public or private rooms**: private (link only) by default; public rooms show on the home page (the lobby) with
  a thumbnail of the streamed tab, refreshed about once a minute. Join any room by code or link from the lobby.
- **Kick and ban**: in the side panel, click a viewer's name to kick them (they may come back) or ban them from
  the room until it closes; unban from the Banned list.
- **Thai and English**: extension and viewer page follow the browser language; switch with the TH | EN
  button (remembered per browser).

DRM-protected sites (Netflix, Disney+, ...) show a black picture to viewers; this project does not try to bypass DRM.

## Layout

| Path | What |
|---|---|
| `docker-compose.yml`, `livekit.yaml` | LiveKit SFU |
| `server/` | Token API (rooms, join, title, visibility, thumbnail, kick / ban, LiveKit webhook) + serves the pages |
| `web/` | Lobby (`/`: join by code, public rooms) and viewer page (`/r/<code>`) |
| `extension/` | MV3 extension for the host: popup, offscreen (tab capture -> LiveKit), side panel (chat, stats) |

## Run locally

Requires Docker and Node 23.6+.

```sh
cp .env.example .env          # then set LIVEKIT_API_SECRET to a random 32+ char string
cd server
npm install                   # also copies livekit-client into extension/vendor
npm run up                    # builds + starts LiveKit (:7880) and the token server (:3000) in Docker
npm test                      # API smoke test
```

Both containers use `restart: unless-stopped`, so they come back by themselves whenever Docker starts.
Turn on Docker Desktop -> Settings -> General -> **Start Docker Desktop when you sign in** so that happens after a reboot.
After changing server or viewer code, run `npm run up` again (it rebuilds the image).

For development with auto-reload instead: `docker compose stop server`, then `npm run dev` (port 3000).

Load the extension: `chrome://extensions` (or `edge://extensions`) -> Developer mode -> **Load unpacked** -> `extension/`.

**Hosting from another PC:** don't copy `extension/` from a fresh clone: it lacks `vendor/livekit-client.umd.js`
(not in git; `npm install` copies it in). Build a ready-to-load zip instead and copy that over:

```sh
cd server
npm run build:extension      # -> dist/watch-party-extension-<version>.zip (manifest.json at the zip root)
```

On the other PC: unzip, **Load unpacked** the unzipped folder, and in the popup set the server address to your
public URL (`https://...`), not `localhost`.
Open a video tab, click the extension icon, choose **Private** (link only) or **Public** (listed on the lobby),
**Start**, and send the link to friends. The side panel (button in the popup) has the chat, the viewer list
(click a name to kick or ban) and the stream stats. Open `http://localhost:3000/` to see the lobby.

## Put it on the internet

What must be reachable from outside:

| Part | Protocol | How |
|---|---|---|
| Viewer page + API (token server) | HTTPS | through Caddy (`TLS_MODE`), never `:3000` directly |
| LiveKit signaling (path `/rtc`) | WSS | through Caddy; Caddy blocks the LiveKit API (`/twirp`) |
| LiveKit media (`RTC_UDP_PORT`) | **UDP** | direct (no proxy or CDN can carry it). **Same port number outside and inside** |
| LiveKit media fallback (`7881`) | TCP | optional, for viewers on networks that block UDP. Same number outside and inside; set `RTC_TCP_BIND=0.0.0.0` |

Why the same number: LiveKit tells viewers "send media to `NODE_IP:port`". If the outside port differs from the one
LiveKit listens on, viewers send to the wrong port and see no picture.

The media ports always connect straight to your server, so viewers can see its IP (or the relay's) even behind
Cloudflare. Cloudflare protects the web part only.

`:3000` and `:7880` listen on `127.0.0.1` only (`LOCAL_BIND`); the host's extension on the same PC uses them directly.
The TCP fallback `:7881` is local too until you set `RTC_TCP_BIND=0.0.0.0` (only if you forward it).

Pick the setup that matches your machine. Below, `example.com`, `your-ddns-host.example.net` and ports
`20001`/`20003` are placeholders: use your own.

### A. Public IP, no CDN (simplest)

A VPS, or a home line with a public IP where you can forward ports. Caddy gets Let's Encrypt certificates itself.

1. DNS: `watch.example.com` and `lk.example.com` -> A record to your public IP.
2. Open / forward (same number outside and inside): TCP `80`, `443`; UDP `RTC_UDP_PORT`. Optional TCP `7881`
   (then `RTC_TCP_BIND=0.0.0.0`).
3. `.env`:
   ```env
   TLS_MODE=direct
   WATCH_HOST=watch.example.com
   LK_HOST=lk.example.com
   CLIENT_IP_HEADER=x-forwarded-for
   PUBLIC_URL=https://watch.example.com
   LIVEKIT_URL=wss://lk.example.com
   LIVEKIT_HOST_URL=ws://localhost:7880
   NODE_IP=203.0.113.10                        # your public IP, or NODE_IP_HOST=<ddns name> if it changes
   RTC_UDP_PORT=7882
   ```
4. `npm run up` (in `server/`). On Linux also `sudo systemctl enable docker` so it all starts at boot.

### B. Public IP + Cloudflare proxy

As A, but the web part goes through Cloudflare (hides the web origin, adds DDoS protection and WAF).

1. Cloudflare DNS: `watch` and `lk` -> your IP, **Proxied**.
2. Certificates in `deploy/certs/` (see `deploy/certs/README.md`): Cloudflare Origin Certificate + key, and
   Cloudflare's origin-pull CA.
3. Cloudflare:
   - SSL/TLS -> Origin Server -> **Authenticated Origin Pulls**: on. Caddy then refuses every connection that
     doesn't come from Cloudflare, which is what makes `CF-Connecting-IP` trustworthy.
   - Configuration Rule for the two hostnames: SSL **Full (strict)**.
   - Security rules (WAF) -> custom rule, action **Block** (extra layer; Caddy blocks `/twirp` too):
     `(http.host eq "lk.example.com" and not starts_with(http.request.uri.path, "/rtc"))`
4. Open / forward: TCP `CADDY_PORT` (and `7881` with `RTC_TCP_BIND=0.0.0.0`), UDP `RTC_UDP_PORT`. With `CADDY_PORT=443` no Origin Rule is
   needed; any other port needs an Origin Rule that rewrites the destination port to it.
5. `.env`: as in A, but
   ```env
   TLS_MODE=cloudflare
   CLIENT_IP_HEADER=cf-connecting-ip
   CADDY_PORT=443
   ```

### C. No public IP: DDNS relay with fixed ports + Cloudflare

Works behind CGNAT if your DDNS provider offers a TCP/UDP relay with fixed outside ports. Same as B, plus:

1. Relay rules (outside -> this PC):

   | Outside | Protocol | Inside |
   |---|---|---|
   | 20001 | TCP | `CADDY_PORT` (e.g. `8443`): Caddy, for both hostnames |
   | 20003 | UDP | `20003` (media, same number) |

2. Cloudflare DNS: `watch` and `lk` -> CNAME to `your-ddns-host.example.net`, **Proxied**.
   Origin Rules: both hostnames -> rewrite destination port to `20001`.
3. `.env`: as in B, with `CADDY_PORT=8443`, `RTC_UDP_PORT=20003`, `NODE_IP_HOST=your-ddns-host.example.net`.
   Your media then also goes through the relay, so it needs bandwidth for the host's stream as well.
4. Windows: Docker Desktop -> Settings -> General -> **Start Docker Desktop when you sign in**, and allow the ports
   (admin PowerShell):
   ```powershell
   New-NetFirewallRule -DisplayName "WatchParty https" -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow
   New-NetFirewallRule -DisplayName "WatchParty media" -Direction Inbound -Protocol UDP -LocalPort 20003 -Action Allow
   ```

### Check it

| Check | Expected |
|---|---|
| `curl https://watch.example.com/api/health` | `{"ok":true}` |
| room link opened **on a phone on mobile data** (not your Wi-Fi) | picture + sound |
| B/C: `curl -k https://<origin or relay>:<port>/api/health` straight, skipping Cloudflare | TLS error (no client certificate) |
| `curl -X POST https://lk.example.com/twirp/x` | `403` |

### Relay / DDNS IP changes

With `NODE_IP_HOST` set, the LiveKit container (`deploy/livekit-entry.sh`) resolves it at start, re-checks it every
`NODE_IP_CHECK_SECONDS` (default 300) and, when the IP has changed on two checks in a row, restarts LiveKit with the
new IP. A DNS failure keeps the current IP. Rooms that are live at that moment drop; the host starts again.

### Abuse protection

- Per-IP rate limits on the API (room create, join, lookup, title/close) and on all requests.
  Over the limit -> `429` with `Retry-After`.
- `CLIENT_IP_HEADER` says where the real client IP comes from. Set it to match what is in front of the server:

  | In front of the server | `CLIENT_IP_HEADER` |
  |---|---|
  | nothing (clients connect directly) | `none` (default: socket address) |
  | Cloudflare proxy | `cf-connecting-ip` |
  | a reverse proxy such as Caddy / nginx | `x-forwarded-for` (last entry is used) or `x-real-ip` |

  Only name a header that your proxy always sets **and** make sure clients can't reach the server without going
  through that proxy; otherwise anyone can send a fake header and get a fresh limit with every request.
  An unknown value stops the server at start-up.
- `MAX_ROOMS` caps open rooms (`503` beyond it) and `MAX_ROOMS_PER_IP` the rooms one public IP may hold (default 3,
  `429`); `MAX_VIEWERS` caps viewers per room. A room is freed as soon as LiveKit closes it (nobody in it for
  10 minutes), not only when the host ends it; every 5 minutes the server also drops rooms LiveKit no longer has,
  and any room older than `ROOM_MAX_HOURS` (default 24). LiveKit itself never creates rooms on its own
  (`auto_create: false`).
- Room codes are 8 characters (40 bits): a private room's link is its only secret. Each IP may try 20 unknown codes
  per 10 minutes (`429` after that), on top of the per-minute limits.
- Names and titles lose control characters and invisible / text-direction marks; pages isolate stranger-written
  text. Pages are served with a strict Content-Security-Policy (scripts and styles from the same origin only,
  connections only to this server and `LIVEKIT_URL`, no framing).
- Rooms are private (link only) unless the host makes them public. `LOBBY=off` turns public rooms and the room
  list off; `MAX_PUBLIC_ROOMS` caps how many can be public at once. The list (`GET /api/rooms`) shows only public
  rooms whose host is streaming, is cached for 5 seconds, and never includes host keys or tokens.
- Caddy blocks the LiveKit API (`/twirp`) on the public hostname; behind Cloudflare also add the WAF rule (setup B).
- The host can kick a viewer (they may come back) or ban them from the room until it closes. A ban matches the
  viewer's browser (a random id the viewer page keeps) or their IP, so it also uses `CLIENT_IP_HEADER`. The IP part
  only stops browsers new to the room (someone on the same connection who was already watching stays), and LAN /
  loopback addresses are never banned, so a proxy address can't lock everyone out.
- Chat is rate-limited in every client (host and viewers drop a sender's messages beyond a short burst).
  Viewer tokens live 5 minutes, and LiveKit reports every join to the token server (`WEBHOOK_URL`, internal
  network only; Caddy refuses `/api/livekit/*` from outside), which removes a banned viewer at once.

### Pinned versions

Docker images are pinned by tag **and** digest (`docker-compose.yml`, `server/Dockerfile`) and npm packages by exact
version + `package-lock.json`, so restarts and rebuilds never pick up an untested release. To upgrade: change the
tag, `docker pull` it, copy the new digest, run the tests, commit.

### Bandwidth

The server sends one copy of the stream to every viewer:

| Quality | Per viewer | 5 viewers | 10 viewers |
|---|---|---|---|
| 720p30 | ~3 Mbps | ~15 Mbps | ~30 Mbps |
| 1080p30 | ~6 Mbps | ~30 Mbps | ~60 Mbps |
| 1080p60 | ~10 Mbps | ~50 Mbps | ~100 Mbps |

Your upload (and any relay) must carry that, plus the host's own stream when it goes through a relay.
Quality starts low and sharpens over ~10-25 s while WebRTC measures the available bandwidth.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Page opens but no picture | media UDP port not reachable, or outside/inside numbers differ, or wrong `NODE_IP` |
| Page doesn't open from outside | DNS / Origin Rule / SSL mode, the port rule to Caddy, or `docker logs watch-party-caddy-<mode>-1` |
| Cloudflare error 525 (SSL handshake failed) | B/C: Authenticated Origin Pulls is off, so Caddy rejects Cloudflare; or the hostname isn't `WATCH_HOST`/`LK_HOST` |
| Cloudflare error 526 (invalid certificate) | B/C: `deploy/certs/origin.pem` isn't a Cloudflare Origin Certificate covering that hostname |
| Cloudflare error 521 / 522 | Caddy isn't running or the port rule doesn't reach `CADDY_PORT` |
| Choppy, low fps (side panel says "browser captures few frames") | streamed tab hidden or minimized: keep it visible |
| Side panel says CPU limited | lower the quality |
| Stutters on fast cuts / heavy effects with H.264 | through WebRTC the browser often encodes H.264 in software (OpenH264), which adds a keyframe at every scene cut and drops frames around it; use VP8 (the default) |
| Black picture on Netflix etc. | DRM; not supported |

## Status

- [x] Step 1: LiveKit in Docker
- [x] Step 2: Token API
- [x] Step 3: Viewer page
- [x] Step 4: Extension (tab capture + publish)
- [x] Step 5: Chat (viewer page + host side panel)
- [x] Step 6: Edge cases (room full, host leaves, room closed, friendly errors)
- [x] Step 7: Expose to the internet (relay/DDNS + Cloudflare guide, rate limits, relay-IP watcher, Docker auto-start)
- [x] Thai / English, kick and ban, public / private rooms, lobby with thumbnails, abuse hardening (v0.9.2)
