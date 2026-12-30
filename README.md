# @punyts/statenet-server

A statenet provider: the browser edge of `@punyts/statenet/edge` composed over Postgres, and the `statenet-server`
command the Docker image runs. It serves a product: a folder with its system seed (`seed/`, owner 1: its pages, theme
and settings) and that seed's vectors (`seed.embeddings.json`). Magnetic, the AI app builder, is the product
`@punyts/magnetic`. The design is `docs/design/statenet-server.md` in the workspace.

What it builds on:

- `@punyts/statenet/edge`: the routes, pages, texts, the editor's server and the agent's port (statenet's README,
  "The browser edge");
- `@punyts/statenet-pg` and `/edge`: the database, migrations, roles, the node's and the edge's stores;
- `@punyts/stateui-pg`: StateUI's workspace tables, the part read model, embeddings and search;
- `@punyts/stateui-mcp` and `@punyts/stateui-components`: the agent's browser and the component library.
- `@punyts/magnetic-agent`: Magnetic's agent, which `startPgEdge` passes the edge as `agent.make` unless the options
  make another (`withMagneticAgent`).

## API

- `pgEdgeBackend(db, { embedder, embedEveryMs, report, agentBrowsers })`: the edge's `EdgeBackend`. Its stores are
  statenet-pg's and stateui-pg's workspace tables; its node pieces are statenet-pg's (`PgAuthorityKeys`,
  `PgDirectory`, `aggregateStorage` with `workspaceSaves`, local claims, the part-change feed); search over the
  embeddings comes with an embedder (`Search`, `CatalogEmbeddings`, `RecordSimilarity`, the agent's `parts_search`,
  `chat_recall` and `data_similar`, logic's `similar`); the component library is `@punyts/stateui-components`
  (`componentLibrary()`).
- `chromiumAgentBrowsers()`: the agent's headless browsers, one Chromium (stateui-mcp's `SharedChromium`) with a
  context per workspace signed in as its agent, each preview a `BrowserPreview` over the workspace's hub.
- `chromiumPrinter(chromium)`, `imagePdf(sheets)`: the `EdgePrinter` of app logic's `$.functions.host.pdf`, which
  `chromiumAgentBrowsers` gives as its `printer`: in the workspace's context of the same Chromium it opens the app's
  screen with print styles and takes each page of a `document` (`ui-page`) or slide of a `slideDeck` (`ui-slide`)
  as a JPEG at twice the CSS pixels, one on each sheet of the PDF. The app runs in a frame of its own origin, which
  Chromium's own PDF cuts at one page, so the PDF holds pictures, not text. `serve` gives the edge `ClaudeAskModel`
  as its model for `$.functions.host.ask` (with `--mock-agent`, a mock answering `{}`).
- `communicationAdapters()`: the edge's adapters for email, texts and calls (`src/channels/`): `gmail`, `jmap`,
  `twilioSms`, `twilioVoice`, `deepgram`, `elevenLabs`, with `twilioVerifier` and `mailTokenVerifier` for their hooks.
  Each provider posts to the connection's hook at the public origin; Twilio's hook secret is the account's auth token,
  a mailbox push carries the hook's secret as `token`. Played sound is served at `/channels/audio/<token>`.
- `startPgEdge(options)`: `startEdge` over `pgEdgeBackend`, with `database`, `embedder` and `agentBrowser` beside the
  edge's options (`systemSeed`, the product's system seed folder, among them); it answers the running edge with `database`, `index` and `similarity`.
- `ALL_MIGRATIONS`: statenet-pg's, the edge's and stateui-pg's, in order. `AGGREGATE_READS`.
- `@punyts/statenet-server/testing`: `edgeTestDatabase()`, `roleDatabases(test)` (the hosted roles over a test
  schema) and `TEST_SYSTEM_SEED` (Magnetic's system seed, which the tests serve).

## The command

`statenet-server [serve|migrate|reindex|seed-embeddings|feedback|aggregate|relay-certificate|org|assets|bytes|vapid-keys]`;
`statenet-server --help` lists every option. `serve` needs `--product <dir>` (`EDGE_PRODUCT`).
Its environment variables are `EDGE_*`, such as `EDGE_DATABASE_URL`, `EDGE_SECRET_KEY`, `EDGE_PUBLIC_ORIGIN`;
`EDGE_MAIL_SERVICE` names the service in the emails and is needed with `EDGE_MAIL_FROM`. The service's name, the
amounts of agent use to buy, the company org's name and the operator and privacy contact are not
options: they are the system owner's dataset `settings`, which admins edit on Admin, Settings (`/admin/settings`).

Orgs and their libraries (docs/design/magnetic-market.md), each with `--product` and the database, then exit:
`org create <slug> --name <name>` makes an org whose owners join by invite; `org grant <publisher> <reader>` lets the
reader org's workspace read the publisher's library and `org revoke` takes it back; `org bytes <slug> <GiB>` sets how
many bytes of files the org keeps (`default` sets it back). `assets load --org <slug> <dir>` loads a converter's
folder (`<dir>/manifest.json`): its sources, textures and models become released assets of the org, in batches, and
each pack in it becomes the bundles `<prefix>.<pack>.bundle` and `<prefix>.<pack>.sources`, free with the pack's
credit. Running it again writes only what changed; with `--prune` it also removes each model and source of the same
package edition (its `source`) that the pack's bundles name and the folder no longer has, so a new conversion's
leftovers go (textures carry no edition and stay).

The record (docs/design/statenet-persistence.md): every namespace, file content, released part body, dataset setting,
private key and owner entry is kept in an object store, a folder per workspace; Postgres is the index. With
`--record-bucket <bucket>[/<prefix>]` (`EDGE_RECORD_BUCKET`) and `--record-region` (`EDGE_RECORD_REGION`) it is that
S3 bucket, which the machine's AWS role reaches; without one it is `--record-dir` (default `<data dir>/record`). The
servers and the aggregate must share it. Migrating (`migrate`, `--migrate`) first writes what Postgres kept
before the record to it (each namespace, private keys, owner entries, release bodies, dataset settings), read from the
tables as they are, then applies the migrations that drop those tables, then indexes the record; on a moved database
both steps do nothing. `bytes move [--drop]` copies byte contents still in Postgres into the record, each checked against its
hash, and with `--drop` deletes them from Postgres; run it again until it copies nothing.

The server serves Magnetic's market (`@punyts/magnetic-market`, `withMagneticMarket`) at `/market` and installs
its seed into the system owner beside the product's.

Web Push of notices needs `EDGE_VAPID_PUBLIC_KEY`, `EDGE_VAPID_PRIVATE_KEY` and `EDGE_VAPID_SUBJECT` (a `mailto:` or
`https:` contact); `statenet-server vapid-keys` prints a new pair. Without them notices reach people in Your apps and by
email only.

It reports the advisory locks it holds as `statenet-server.lock` (the key's kind, `files` or `errors`, and the `ms` waited).

From the workspace root: `npm run db`, `npm run edge:build`, then `npm run edge` (dev users alice and bob, the mock
provider and agent) or `npm run edge:live` (the
real Claude API with `ANTHROPIC_API_KEY` from the root `.env`). Open `http://127.0.0.1:4300/`.

## Develop

```bash
npm run build
npm test              # needs the test database; the route tests run over HTTP
npm run test:browser  # the agent's browser in Chromium (src/server/*.browser.test.ts)
```

The tests serve Magnetic from `../magnetic` (`npm run clone:magnetic` in the workspace), or the product folder
`PUNYTS_TEST_PRODUCT` names. The test database is `PUNYTS_TEST_DATABASE_URL`, or the one `npm run db` starts in Docker
(`postgres://magnetic:magnetic@127.0.0.1:5433/magnetic`). The workspace's Playwright suite (`e2e/`, `npm run e2e`
from the root) runs the edge from this package's `dist`.

`brand/` holds the logo's art.

## License

FSL-1.1-ALv2, the Functional Source License 1.1 with Apache-2.0 as the future license. See `LICENSE`. Anyone may use, change and redistribute this software for any purpose except a competing product or service; each release becomes Apache-2.0 two years after it is made available. The punyts libraries it uses are Apache-2.0.
