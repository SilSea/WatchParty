# Watch Party

Stream a browser tab to friends through your own server. The host uses a Chrome extension; friends just open a link.

```
Host (extension) --WebRTC--> LiveKit SFU --WebRTC--> Friends (web page)
                 --REST----> Token API (Node)
```

## Layout

| Path | What |
|---|---|
| `docker-compose.yml`, `livekit.yaml` | LiveKit SFU |
| `server/` | Token API (create / join / close rooms) + serves the viewer page |
| `web/` | Viewer page (`/r/<code>`) |
| `extension/` | Chrome MV3 extension for the host: popup (start/stop), offscreen (tab capture -> LiveKit), side panel (chat) |

## Run locally

Requires Docker and Node 23.6+.

```sh
cp .env.example .env          # then set LIVEKIT_API_SECRET to a random 32+ char string
docker compose up -d          # LiveKit on :7880
cd server
npm install                   # also copies livekit-client into extension/vendor
npm start                     # Token API on :3000
npm test                      # API smoke test (needs both running)
```

## Status

- [x] Step 1: LiveKit in Docker
- [x] Step 2: Token API
- [x] Step 3: Viewer page
- [x] Step 4: Extension (tab capture + publish)
- [x] Step 5: Chat (viewer page + host side panel)
- [x] Step 6: Edge cases (room full, host leaves, room closed, friendly errors)
- [ ] Step 7: Expose to the internet
