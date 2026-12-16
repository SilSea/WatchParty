# Watch Party

Stream a browser tab to friends through your own server. The host uses a Chrome/Edge extension; friends just open a link.

```
Host (extension) --WebRTC--> LiveKit SFU --WebRTC--> Friends (web page)
                 --REST----> Token API (Node)  <--- viewer page + API
```

## Features

- **Host extension**: stream the current tab (video + audio), chat in a side panel, live send stats.
- **Move the stream to another tab** without ending the party (popup button or `Alt+Shift+S`).
- **Quality**: auto, 1080p60, 1080p30, 720p60, 720p30, 480p30; changeable while live. H.264 by default
  (hardware encode on Windows/macOS), VP8/VP9 selectable.
- **Live title**: set it by hand, or let it follow the YouTube video title of the streamed tab.
  Other sites' tab titles are never sent automatically.
- **Host monitor volume**: mute/turn down your own speakers; friends still hear full volume.
- **Viewer page**: YouTube-like player, theater mode, fullscreen, picture-in-picture, chat.

DRM-protected sites (Netflix, Disney+, ...) show a black picture to viewers; this project does not try to bypass DRM.

## Layout

| Path | What |
|---|---|
| `docker-compose.yml`, `livekit.yaml` | LiveKit SFU |
| `server/` | Token API (create / join / title / close rooms) + serves the viewer page |
| `web/` | Viewer page (`/r/<code>`) |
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
Open a video tab, click the extension icon, **Start**, and send the link to friends.

## Put it on the internet

Two parts must be reachable from outside:

| Part | Protocol | Notes |
|---|---|---|
| Viewer page + API (token server, `:3000`) | HTTPS | behind a reverse proxy / CDN; never expose `:3000` as plain HTTP |
| LiveKit signaling (`:7880`, path `/rtc`) | WSS | same; block every other path (the LiveKit API lives under `/twirp`) |
| LiveKit media (`RTC_UDP_PORT`) | **UDP** | direct, not through a CDN. **Same port number outside and inside** |

Why the same UDP number: LiveKit tells viewers "send media to `NODE_IP:RTC_UDP_PORT`". If the outside port differs
from the one LiveKit listens on, viewers send to the wrong port and see no picture.

### Example setup: DDNS relay + Cloudflare (no ports 80/443 needed)

Works behind CGNAT if your DDNS provider offers a TCP/UDP relay with fixed outside ports.
Below, `example.com`, `your-ddns-host.example.net` and ports `20001-20003` are placeholders: use your own.

1. **DDNS / router rules** (outside -> this PC):

   | Outside | Protocol | Inside |
   |---|---|---|
   | 20001 | TCP | `:3000` (viewer page + API) |
   | 20002 | TCP | `:7880` (LiveKit signaling) |
   | 20003 | UDP | `:20003` (media, same number) |

2. **Cloudflare** (domain on Cloudflare DNS):
   - DNS: `watch` and `lk` -> CNAME to `your-ddns-host.example.net`, **Proxied**.
   - Origin Rules: hostname `watch.example.com` -> rewrite port to `20001`; `lk.example.com` -> `20002`.
   - SSL/TLS for these two hostnames: **Flexible** (the origin speaks plain HTTP), via a Configuration Rule.
   - Security rules (WAF) -> custom rule, action **Block**:
     `(http.host eq "lk.example.com" and not starts_with(http.request.uri.path, "/rtc"))`
3. **Windows Firewall** (admin PowerShell):
   ```powershell
   New-NetFirewallRule -DisplayName "WatchParty web" -Direction Inbound -Protocol TCP -LocalPort 3000,7880 -Action Allow
   New-NetFirewallRule -DisplayName "WatchParty media" -Direction Inbound -Protocol UDP -LocalPort 20003 -Action Allow
   ```
4. **`.env`**:
   ```env
   PUBLIC_URL=https://watch.example.com
   LIVEKIT_URL=wss://lk.example.com          # viewers
   LIVEKIT_HOST_URL=ws://localhost:7880       # the host, on this PC
   RTC_UDP_PORT=20003
   NODE_IP_HOST=your-ddns-host.example.net    # LiveKit advertises this name's IP and follows changes
   ```
5. `npm run up`, then open a room link
   **from a phone on mobile data** (not your home Wi-Fi) to check it really works from outside.

With a plain public IP and port forwarding instead of a relay, set `NODE_IP` to that IP (or leave `NODE_IP_HOST`
pointing at a DDNS name for it) and forward the same ports on the router.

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
- `MAX_ROOMS` caps open rooms (`503` beyond it); `MAX_VIEWERS` caps viewers per room.
- Add a Cloudflare WAF rule (see above) so the LiveKit API (`/twirp`) isn't reachable through the proxy.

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
| Page doesn't open from outside | DNS / Origin Rule / SSL mode, or the `:3000` rule |
| Choppy, low fps (side panel says "browser captures few frames") | streamed tab hidden or minimized: keep it visible |
| Side panel says CPU limited | lower the quality, or use H.264 (hardware encode) |
| Black picture on Netflix etc. | DRM; not supported |

## Status

- [x] Step 1: LiveKit in Docker
- [x] Step 2: Token API
- [x] Step 3: Viewer page
- [x] Step 4: Extension (tab capture + publish)
- [x] Step 5: Chat (viewer page + host side panel)
- [x] Step 6: Edge cases (room full, host leaves, room closed, friendly errors)
- [x] Step 7: Expose to the internet (relay/DDNS + Cloudflare guide, rate limits, relay-IP watcher, Docker auto-start)
