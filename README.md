# klangweb

KLANG – transcription in one page: record or pick an audio file, get the text, copy it. Nothing is
kept. Moved from Lovable 2026-12-06 (project `klangweb`, TanStack Start with two server routes) to
Shipholm as a plain site: Vite + React + Tailwind, no server.

## No key
The speech service needs a key, and a page must never hold one. On Lovable two server routes put
it on. Here the app has none at all:

| The page calls | What answers |
|---|---|
| `POST https://api.shipholm.com/transcribe` | Shipholm's own speech to text (capability `transcribe`, skill `shipholm-transcribe`): pianissimo on a server in Sweden, with the platform's key. 15 MB a file, 40 a visitor a day, 1000 a day for the app. |
| `GET /.shipholm/proxy/status` | a proxy on the app (`set_proxy`, skill `shipholm-proxy`) to the speech service's open model list, `https://pianissimo.autoversio.ai/v1/models` – no key, for the status light (the page asks every 20 s). |

What the Lovable routes did besides the key is in `src/klang.ts`: the checks of file size and
type, for the visitor's sake – Shipholm holds the size too. Their limit of 10 an hour per address,
kept in the memory of one server instance, is Shipholm's limit per visitor and day.

## Develop
    cp .env.example .env.local     # a key of your own for the dev server; never committed
    npm install
    npm run dev                    # the dev server stands in for Shipholm (vite.config.ts)
    npm test
    npm run build                  # dist/ is the site

## Publish
Push to `main`: Shipholm builds this repository and shows the new version at
https://klangweb.shipholm.dev a few minutes later.
