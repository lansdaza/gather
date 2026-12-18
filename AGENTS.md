# Gather

Collects a studio case study's published images into 16:9 boards, and keeps the ones worth keeping in Primary's shared library.
Runs on Netlify (site `primary-gather`, id `bad0bda1-611d-4b95-bf80-ce39a31a505d`). TanStack Start, built by nitro with the `netlify` preset. No Lovable.

## Architecture rules
- Remote fetching lives only in server routes `src/routes/api/collect.ts`, `src/routes/api/media.ts` and the connector's `gather_url` tool in `src/routes/api/mcp.$key.ts`; every hop goes through `safeFetch` in `src/lib/gather/net.ts` (SSRF checks via DNS-over-HTTPS, manual redirects).
- The media route only serves URLs inside HMAC-signed claims issued by a completed scan (`GATHER_SIGNING_KEY`). Why: prevents an open proxy.
- Collections are local-first: metadata and blobs in IndexedDB (`src/lib/gather/db.ts`). Only what someone chooses to Save to library leaves the browser.
- The library (`src/lib/library/server.ts`) lives in Netlify Blobs, store `primary-library`: `index`, `p/<id>` per project, `img/<id>/<n>.{l,s}.jpg` at 1600px and 800px. Images are made in the browser at save time.
- `/api/library` needs the team key (`LIBRARY_KEY`) in `x-library-key`. The connector lives at `/api/mcp/<MCP_KEY>`: plain JSON-RPC over HTTP, no sessions. Never commit either key.
- Board preview (CSS object-fit/position) and canvas export share `placeMedia` in `src/lib/gather/layout.ts`. Why: preview and export must match exactly.
- tsconfig has noUncheckedIndexedAccess/exactOptionalPropertyTypes disabled. Why: kept code readable for this utility.

## Deploy
`npm run build` builds to `dist` and `.netlify/`. Deploy with the Netlify MCP deploy-site flow from a clean checkout of main, with `.git` moved aside.
