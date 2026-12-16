Put the TLS files for `TLS_MODE=cloudflare` here. Everything in this folder except this README
is git-ignored: never commit a private key.

| File | What | Where from |
|---|---|---|
| `origin.pem` | Origin Certificate | Cloudflare -> SSL/TLS -> Origin Server -> Create Certificate (PEM) |
| `origin.key` | its private key | shown once when the certificate is created |
| `origin-pull-ca.pem` | CA of Cloudflare's client certificate (public) | https://developers.cloudflare.com/ssl/static/authenticated_origin_pull_ca.pem |
