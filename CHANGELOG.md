# Changelog

## Unreleased
- **`assets load` leaves a shared pack's assets alone when another package carries them.** Fix: each load stamped its package edition as the `source` of every model and source it wrote, so Synty's generic assets, carried by most packages, were rewritten by every pack's load (about 1,700 writes a pack). An asset of another pack than the manifest's that is already stored keeps its `source`, and is unchanged when its file and other fields are. Test: `src/server/assets.test.ts`.
- **`--seeds off` (`EDGE_SEEDS`) starts a server without installing the seed owners' seeds.** For servers far from the database, which read what the near ones installed: offering every seed release one round trip at a time took a us-west-2 edge most of an hour against us-east-2. Default on. Test: `src/options.test.ts`.
- **The hard IP scan is stricter.** `src/hardipGuarantees.test.ts` exempts only the http transports' files, matches
  `fetch` as an identifier (`window.fetch`, aliases, `fetch.call`), also flags `XMLHttpRequest`, `new WebSocket(` and
  `node:net`/`node:tls` client sockets, scans stateui-mcp, statenet-pg and stateui-pg, and lists each exception by file
  and kind with a reason; an entry no longer needed fails it.
- **The relay's binding over HTTP.** `src/connections/appCalls.test.ts` checks the relay answers an endpoint the app's
  client-lane logic names, refuses another with `SUI-HTTP-UNBOUND` and relays no `mail`.
- **SAML metadata gets the connection guard.** `OrgSaml` is made with `context.connectionGuard`;
  `src/server/saml.test.ts` runs with a guard that reaches loopback.
- **The connection tests match refusals by catalog code.** `src/connections/connections.test.ts` checks the code,
  the value-free message and the API's `status` of the edge's refusals instead of their old text.
- **The health check and the sealed sign-in cookie over HTTP.** `src/server/publicOrigins.test.ts` checks `/healthz` answers at a private address on both origins while other paths are refused; `src/server/providerSignIn.test.ts` checks the sign-in cookie is sealed.
- **`vapid-keys` makes its keys with the crypto primitive.** The command awaits stateui-app's `generateVapidKeys(edgeCrypto())`, and `EDGE_VAPID_*` are checked with `vapidKeysProblem`. Test: `src/options.test.ts`.
- **The hard IP guarantee allows an SDK only where its client gets the transport.** `src/hardipGuarantees.test.ts` no longer lists SDK files: in any folder, adapters included, a file that imports a provider SDK as a value must make a client of it, and every client it makes must be given `fetch: transportFetch(…)` (Claude API) or `requestHandler: transportHandler(…)` (AWS).
- **A guarantee that network calls go through the hard IP adapters.** `src/hardipGuarantees.test.ts` scans statenet, statenet-server, stateui-app and magnetic-agent and fails on `fetch`, a `node:http`/`node:https` client or a provider SDK outside a `hardip/` adapter folder, tests and test helpers; the few known exceptions are listed with their reasons. The billing and connection tests use stateui-app's core and an `HttpTransport` stand-in for Stripe.
- **The SES mail and the Chromium printer behind the hard IP primitives.** The command sends mail through `ServerMail` over `sesDelivery`, the mock agent answers `ask` with `MockModelProvider`, and `chromiumPrinter` is an `EdgePrinter` (`pdf(page)`, sized by `pageSize`). Tests: `src/mail/mail.test.ts` and `src/server/feedback.test.ts` read the sent `MailMessage`s.
- **A Data page setting with an empty change log and retention.** `src/server/dataChanges.test.ts` saves one and checks the retention is kept.
- **A host task does not sweep bytes.** `startPgEdge` takes `byteSweeps: false`, which the host task passes, so a load into a large org no longer reads all its namespaces after every batch; the servers sweep. Covered by statenet's `ByteCollection.test.ts`.
- **The byte collection reads the workspace's namespaces 32 at a time.** Fix: `states` read every namespace from the record one after another, so a sweep of an org of 30,000 parts took about 12 minutes, and a server or a host task that stopped waited for it. Covered by `src/storage/workspace/workspaceStorage.test.ts`.
- **The library's communication templates over HTTP.** `src/connections/communication.test.ts` takes gmail, jmap,
  deepgram and elevenlabs with their endpoints and hooks, stores a Twilio-signed inbound text by its MessageSid with
  the TwiML reply `<Response/>` while refusing a forged one, and answers a Twilio call with TwiML that plays a media
  link and records the caller.
- **Tests for stamping merges and part store writes, and family readers.** `recordRights.test.ts` checks that a merge
  from Bob's session keeps the other records and stamps the new one, that `ui_data_write` cannot change a stamp, and
  that a readers dataset people may write admits nobody.
- **Fix: datasets' change logs credit an agent's change to its person and record the log's stop.** Test:
  `src/server/dataChanges.test.ts`.
- **Hook tests: a request sent again and a flood of unsigned requests.** A request sent twice is answered `again` and delivered once; a signed request is taken after more unsigned ones than the hook's minute allows. Test: `src/connections/hooks.test.ts`.
- **Notices and Web Push.** `pgEdgeBackend` gives the edge `PgNoticeStore` as `notices`. `EDGE_VAPID_PUBLIC_KEY`,
  `EDGE_VAPID_PRIVATE_KEY` and `EDGE_VAPID_SUBJECT` (all three or none, checked as a P-256 pair) turn on Web Push;
  `statenet-server vapid-keys` prints a new pair. Tests: `src/server/notices.test.ts` (list, open, mark read,
  preferences, push subscription and service worker over HTTP), `src/options.test.ts`.
- **Payments through the library's Stripe record, tested over HTTP.** `src/connections/payments.test.ts` takes
  `stripe` from the library seed's `universal.connection.templates` and covers the checkout effect's form body (return
  URLs on the app's page), its `leave` path, a Stripe-signed paid event and a full refund merging what Stripe reported
  into the `payments` record (its state is the library logic's), and `/leave/` redirecting. The billing test signs with
  `stripeSignatureOf`.
- **Datasets' change logs.** `pgEdgeBackend` gives the edge `PgDataChangeLog` as `dataChanges`, so a dataset with
  `audit: true` keeps a change log and apps read it through `$.functions.host.history`. Test:
  `src/server/dataChanges.test.ts` (no sensitive or other value reaches the log or the report; a dataset without audit
  logs nothing; the Data page turns it off and sets retention).
- **The channel adapters are gone.** Breaking. `src/channels/` (`communicationAdapters`, the Gmail, JMAP, Twilio,
  Deepgram and ElevenLabs adapters, `twilioVerifier`, `mailTokenVerifier`) and `src/testing/providerAccess.ts` are
  removed, and `pgEdgeBackend` no longer gives the edge a channel ledger: those providers are records of the
  library's connection templates. Test: `src/connections`.
- **Parties, stamps, the add setting and `$.runtime.me` over Postgres.** `pgEdgeBackend` gives the edge `Parties`.
  Tests: `src/server/recordRights.test.ts` ("should let Bob add notes stamped with his party and the time"),
  `src/server/sharing.test.ts` ("should tell the app who uses it").
- **Durable logic jobs over Postgres.** `pgEdgeBackend` gives the edge `PgJobStore` as `logicJobs`, so `after`, `at` and `every` timers of apps' server logic survive a restart and run on one server each.
- **Apps ask Claude and print PDFs.** `statenet-server serve` gives the edge `ClaudeAskModel` as its model (a mock answering `{}` with `--mock-agent`), and the agent's Chromium prints: `chromiumPrinter` opens the app's screen in the workspace's signed-in context with print styles, takes each page of a document or slide of a deck as a picture at twice the CSS pixels and joins them into a PDF (`imagePdf`), as the app runs in a frame of its own origin that Chromium's own PDF cuts at one page. Test: `src/print/imagePdf.test.ts`.
- **Hooks are kept in Postgres.** `pgEdgeBackend` gives the edge statenet-pg's `HookInbox` as `hookInbox`, so `/hooks/<id>` keeps each request before it answers. Tests: `src/connections/hooks.test.ts` (a signed request delivered as a mapped record, refusals, headers with a named secret, cursor pages, a person's own connection, a template taken by the agent).
- **The part index is rebuilt from the record's index.** A workspace's namespaces give `heads` from `namespace_head`,
  so each server's first read of an owner's part index adds the parts it lacks. Fix: a part whose index entry was lost
  (a load stopped between the part and its entry) was missing from listings and refused in bundles. Covered by the
  route tests; `statenet.test.ts` adds a part made at one server while the index is ordered at the other.
- **An asset load writes and releases each batch together.** `assets load` writes a batch of 25 files through
  `writeFileAssets` and releases them through `ReleasePart.executeAll`, two or three saves of the parts a batch
  instead of two a file. Test: `src/server/assets.test.ts`.
- **The record.** The servers and the aggregate share one record (`--record-bucket`, `--record-region`,
  `--record-dir`; `EDGE_RECORD_*`), and `--bytes-bucket` is gone. Breaking. The route tests write through
  (`writeBehind: false`). Tests: `src/server/statenet.test.ts`, the route tests.
- **Migrating moves the state to the record.** `migrate` and `--migrate` write what Postgres kept before the record
  to it, read from the tables as they are, before the migrations drop them, and index the record after. Test:
  statenet-pg's `moveToRecord.test.ts`.
- **`--bytes-bucket` keeps file contents in S3.** With `--bytes-bucket <bucket>[/<prefix>]` (`EDGE_BYTES_BUCKET`) and
  `--bytes-region` (`EDGE_BYTES_REGION`), every workspace's byte store keeps contents in the bucket and only their rows
  in Postgres. Test: `src/options.test.ts`.
- **`bytes move [--drop]` moves the contents already in Postgres.** It copies each value's contents to the bucket,
  checked against its hash, prints the count and size, and with `--drop` deletes the copied rows; it exits 1 when a
  value does not match. Test: `src/options.test.ts`; the move itself in statenet-pg's `src/state/bytes.test.ts`.

- **`assets load --prune` removes what a new conversion no longer has.** Each asset of the pack (`<prefix>.<pack>.…`)
  from the same package edition (its `source`) that the folder lacks is taken out of the bundles, then removed in writes of
  50, so a load stopped after its bundles were written still finds them; another package's assets in a shared pack, and textures, stay. Test: `server/assets.test.ts`.

- **Host tasks join the mesh.** `org` and `assets` commands started with `--mesh-port` (hosted: `EDGE_MESH_PORT` and
  `EDGE_RELAYS`) run their edge as a node of the statenet, so their saves reach the aggregate; before, a hosted grant
  failed with "permission denied for table namespace_head". Run on the host by the workspace's `infra/aws/host-task.mjs`.
  Fix. Tests: none (checked by the hosted grant and the Dark Fantasy load).

- **Host tasks start the edge without the seed owners.** The `org` and `assets` commands pass `installSeeds: false`,
  so they run while the server is up. Test: `src/server/assets.test.ts`.
- **Byte collection keeps the bytes released parts name.** The workspace's byte states include `part_release` bodies
  holding a byte reference, so a library's earlier release keeps its files while readers link to it. Fix. Tests: none
  (`src/server/assets.test.ts` loads and reads assets).
- **Org and asset commands.** `org create <slug> --name <name>`, `org grant|revoke <publisher> <reader>`,
  `org bytes <slug> <GiB|default>` and `assets load --org <slug> <dir>` (`src/hostTasks.ts`), run on an edge on a
  loopback port: the load writes a converter's sources, textures and models as released assets in batches of 25,
  flushing the byte tier between them, then per pack `<prefix>.<pack>.bundle` and `<prefix>.<pack>.sources`, free
  with the pack's credit; a rerun writes only what changed. Tests: `src/options.test.ts`, `src/server/assets.test.ts`.
- **The server serves Magnetic's market.** `withMagneticMarket` gives `startPgEdge` (and `startTestEdge`)
  `@punyts/magnetic-market`'s market and seed; the backend's stores have `library` (`OrgLibrary`). Test:
  `src/server/assets.test.ts`.
- **The dataset handover test writes the new field at once again.** It waited for server two to hear the model
  change; statenet now reads a model again before refusing records against an older read of it. Test:
  `src/server/statenet.test.ts`.
- **The view route tests read as the page does.** `viewRoutes.test.ts` reads the Locale, Logic and Code views from the
  live document, the source and the editor library, and checks `GET views/code` is refused; `blocksRoutes.test.ts`
  reads the app's revision from `/source`.
- **The org and SCIM tests read `builder` and `scimCounts`.** `orgSettings.test.ts` checks `builder` and
  `scim.test.ts` checks `scimCounts` where they checked `notBuilder`, `scimIsOn` and `scimIsOff`.
- **The page tests read `opensOn`.** `sitePages.test.ts`, `orgSettings.test.ts` and `admin.test.ts` check the tab a
  page opens on as `opensOn`.
- **The org, billing and data tests check facts, not flags.** `orgSettings.test.ts` and `scim.test.ts` read
  `ssoAvailable`, `scimOn` and the lists; `billing.test.ts` and `sharedData.test.ts` read the packs and the shared
  datasets.
- **A persona switch ends the person's settings streams.** The route test opens a stream and switches the persona,
  and the stream ends; the pages no longer carry `/assets/settings.js`. Test: `src/server/agentRoutes.test.ts`.
- **The Screens and Statenet page tests read the split pages.** The canvas and the board hold their own settings and
  the page no data; the canvas follows the view the editor binds by rules (6s). Tests:
  `src/screens/ScreensPage.test.ts`, `src/statenet/StatenetPage.test.ts`.
- **The route tests read the editor's facts.** A blank app, the notice and the fallback editor are read from the
  facts (`blank`, `notice`), not the settings the editor's rules derive. Tests: `agentRoutes`, `inspectRoutes`,
  `statenet`.
- **The route tests read the editor's page.** They read the editor and the running page from their HTML
  (`appPageOf`) instead of `/assets/editor.json` and the shell. Tests: `agentRoutes`, `inspectRoutes`,
  `sitePages`, `statenet`.
- **The screens board page's test follows its logic.** It checks the canvas and board linked to the board's data and
  the page's `boardStep` and `boardShown` computes. Test: `src/screens/ScreensPage.test.ts`.
- **Statenet's page test checks the tree is heard by the page's own logic.** It no longer expects ids the page script
  heard. Test in `src/statenet/StatenetPage.test.ts`.
- **The locale route's test saves two trees in one change.** The test that refused it now checks both trees are
  written, at two revisions. Test in `src/server/viewRoutes.test.ts`.
- **Magnetic's agent comes from magnetic-agent.** `startPgEdge` and `startTestEdge` pass the edge magnetic-agent's
  `magneticAgent()` as `agent.make` unless the options make another (`withMagneticAgent`); `serve` passes
  `magneticAgent` the model, models, effort and `--mock-agent`'s `MockAgentModel`. `RunningEdge.turns` is `agent`.
  Tests: `src/server/agentRoutes.test.ts`, `src/server/enterprise.test.ts`, `src/server/reporting.test.ts`.
- **The edge's records are state.** `pgEdgeBackend` composes statenet's records stores over
  `PgEdgeRecordStorage`; `ALL_MIGRATIONS` no longer runs the edge migrations. The `import` command is removed. Breaking. Tests: the route tests,
  `src/options.test.ts`.
- **No beta; agent use is paid by the app's workspace.** The options `--seed`, `--user-allowance`, `--beta-org` and
  `--beta-budget` (`EDGE_SEED`, `EDGE_USER_ALLOWANCE`, `EDGE_BETA_ORG`, `EDGE_BETA_BUDGET`), `src/testing/betaPersonas.ts`
  and `start:beta` are removed; the only server org is the company's. `src/testing/credit.ts` (`giveCredit`) gives a
  test person agent use. Breaking. Tests: `src/options.test.ts`, `src/server/enterprise.test.ts`,
  `src/server/agentRoutes.test.ts`, `src/server/billing.test.ts`, `src/server/admin.test.ts`.
- **The knowledge load and the embedding worker start after the seeds.** `pgEdgeBackend`'s search starts its
  embedding worker and the knowledge load in `start`, after the seed install, and the knowledge load runs under the
  database lock `knowledge`, so of two servers starting on an empty database one loads it. Two servers in 1.5 GB
  containers on an empty database peaked at 1.13 GB and 474 MB. Test: `src/server/search.test.ts`.
- **Route tests for the Components view's scope and the universal org.** A component is made for the view's app by
  default and for the owner with `scope: 'owner'`; the read gives the owner kind, the app and the universal list; the
  start installs the universal org. Tests: `src/server/viewRoutes.test.ts`, `src/server/startEdge.test.ts`,
  `src/storage/ownerNumbers.test.ts`.
- **A route test for the Components view.** A component is made, described, changed and deleted; a taken or library
  name, a stale revision and a component in use are refused. Test: `src/server/viewRoutes.test.ts`.
- **A route test for Make component.** A part becomes an owner component and the node that uses it; a taken name, a
  root and a stale revision are refused. Test: `src/server/inspectRoutes.test.ts`.
- **Route tests for the editor's fixes.** A taken dataset name answers 400; an empty dataset is made; Save a record's
  rules run in the browser. Tests: `src/server/viewRoutes.test.ts`, `src/server/inspectRoutes.test.ts`.
- **The agent's `knowledge_search`.** `serve` reads the product's `knowledge/` (`readKnowledgeCorpus`) and, with an
  embedder, `pgEdgeBackend` loads it with the guide's topics (`guideKnowledge`) into a `KnowledgeIndex` in the
  background and adds `knowledge_search` to the search tools. Test: `src/server/search.test.ts` ("should give the agent
  knowledge_search over the product's corpus and the guide's topics").
- **The shapes showcase is the shapes org's own.** The start's route test checks that a new workspace holds no copy
  of the board, that Your apps lists it as not the person's own, that it opens and its view socket answers, and that its editor sends the person to
  the app. Test: `src/server/startEdge.test.ts` ("should install the seed owners, … open the shapes org showcase board
  to everyone, …").
- **Route tests for record and field rights.** `src/server/recordRights.test.ts` gives Bob a field right on the Data
  page under "Only what you allow" and takes it back, keeps a change that asks for more than his right as one request,
  refuses a field the model lacks, and makes a `created` entry once. The grants and requests tests read `Access.grants`.
- **The inspector route tests read through the page's reads.** `inspectRoutes.test.ts` and `viewRoutes.test.ts`
  compute a node, a scope, the screens, a screen and the state with statenet's `reads.ts` over the document the views
  are sent, the editor library and `GET /edit/<id>/source`, since those routes moved into the page.
- **The home's starters list the one shapes showcase board.** `startEdge.test.ts` expects `shape-showcase-board` in place of the eight showcase apps.
- **Route tests for the editor's blocks.** `src/server/blocksRoutes.test.ts` starts a server with the library and lists each layer's blocks with their icons. It makes a theme preset the app's default theme and binds a library dataset once. `src/server/inspectRoutes.test.ts` checks the Blocks modal's tree. The editor's browser test no longer sets `magnetic.library`.
- **Two more shape showcase starters.** `shape-showcase-work` and `shape-showcase-world` install with the others. Test: `src/server/startEdge.test.ts`.
- **Seed vectors come from `seedEmbeddingsFileOf`.** `migrate` and `seed-embeddings` read and write each seed's
  vectors where statenet says they are, so the showcase's and the shapes org's sit beside their seeds in
  stateui-components and stateui-2d. Covered by the route tests.
- **Licensed under FSL-1.1-ALv2 instead of MIT.** The Functional Source License 1.1 allows any use except a competing
  product or service, and each release becomes Apache-2.0 two years after it is made available. Releases before this
  one remain under MIT. Breaking.
- **The cold tier.** `--cold-bytes <dir>` (`EDGE_COLD_BYTES`) keeps bytes no one read for 90 days in a folder,
  under each workspace's Postgres byte store; off by default. `PgEdgeBackendOptions.coldBytesDir`.
- **Packs bought and leased.** `pgEdgeBackend` stores pack licences (`PackLicences`). Covered by
  `src/billing/billing.test.ts` ("Buying and leasing a pack": a sale paid at its own price and currency, a yearly lease
  ended by its subscription, refusals).
- **Test: raster images at a width.** `src/server/sharing.test.ts` reads a raster image as WebP at a width step, a 304
  on its `ETag`, and a refused width.
- **Test: a server-side record copy.** `src/server/sharing.test.ts` copies a record within an owner and to another
  owner with a view link's grant, and is refused a source it may not read.
- **Fix: a server start makes the system and seed owners known.** `pgEdgeBackend`'s `assertReady` inserts the rows of
  `SYSTEM_OWNERS` a database lacks (`ensureSystemOwners`) and leaves the rest as they are, so a seed owner added after
  the database was made no longer stops the server with "No owner number is known here"; `edgeTestDatabase` does the
  same. Covered by `src/storage/ownerNumbers.test.ts`.
- **Each workspace keeps its bytes in `PgByteStore`.** `pgWorkspaceStorage` gives `bytes: { store, states }`; the
  collection counts references in state rows, pending requests, undo history and logged changes. Tests:
  `src/storage/workspace/workspaceStorage.test.ts`, `src/orgs/orgs.test.ts` (a moved app's bytes), `src/server/sharing.test.ts`
  (media records by `/paths`).
- **The owner numbers test covers the scene org.** Owner 9 maps to its fixed workspace. Covered by
- **Owner 8 is the images org.** The owner-number test checks the images org's workspace is owner 8. Tests:
  `src/storage/ownerNumbers.test.ts`.
- **The owner numbers test covers the icons org.** Owner 7 maps to its fixed workspace. Covered by `src/storage/ownerNumbers.test.ts`.
- **The full-server tests wait twenty minutes for the seed owners.** A fresh database installs the icons org's 4,872 parts beside the library. `startEdge.test.ts`, `appRole.test.ts`.
- **The owner numbers test covers the shapes org.** Owner 6 maps to its fixed workspace. Covered by
  `src/storage/ownerNumbers.test.ts`.
- **The tests find Magnetic as a folder.** `TEST_SYSTEM_SEED` is `../magnetic/seed` beside this package, or the
  `seed/` of the folder `PUNYTS_TEST_PRODUCT` names, and stops with a message when it is missing. Breaking:
  `@punyts/magnetic` is no longer a dev dependency. Tests: every route test.
- **The server is statenet-server, and serves a product.** This repo was magnetic: the package is
  `@punyts/statenet-server`, the bin `statenet-server`, and `serve` needs `--product <dir>` (`EDGE_PRODUCT`), a
  folder with the system seed (`seed/`) and its vectors (`seed.embeddings.json`), such as `@punyts/magnetic`.
  `migrate` loads and `seed-embeddings` writes the product's vectors there. `magneticStores` is `pgEdgeStores`,
  `seedBeta` takes the beta org's name, and `@punyts/statenet-server/testing` adds `TEST_SYSTEM_SEED`, which every
  route test serves. Breaking: the CLI's lines start `statenet-server:`, the locks report as `statenet-server.lock`
  and `brand/` moved to magnetic. Tests: every route test; `reporting.test.ts`.
- **A test for a dataset after a model change on two servers.** `statenet.test.ts` builds an app over a dataset with
  tools at server one, opens a view at server two, changes the model and writes the dataset at each server; before
  statenet's `DatasetModels.prime` fix the write at server two never finished.
- **A test for the editor chord on Magnetic's pages.** `sitePages.test.ts` checks Your apps names the person's copy,
  the error page names its draft to an admin and nothing to anyone else, and the draft opens.
- **Tests for translated emails and the board's own state.** `mail.test.ts` checks an invite in German and a sign-in
  link in French and the language each mail is given; `ScreensPage.test.ts` checks the board's state is on its nodes.
- **Test the error page.** `sitePages.test.ts` opens an address that leads nowhere as a German browser (`magnetic-error`,
  status 404) and as a request (JSON).
- **The route tests read the pages' app data.** `orgSettings.test.ts`, `scim.test.ts`, `billing.test.ts`,
  `requests.test.ts`, `sharedData.test.ts`, `beta.test.ts` and `admin.test.ts` check the `page-app-data` each
  page is sent with and post changes as JSON, as the pages' apps do, following `next`.
- **`magnetic seed-embeddings`, and `migrate` loads the seeds' vectors.** The command embeds the installed seeds with
  the configured model and writes `statenet/seed/<owner>.embeddings.json`; `migrate` loads the files of its model, so
  a server after a reset copies the library seed's 2,523 vectors instead of embedding them. Covered by
  `options.test.ts` and stateui-pg's `embeddings.test.ts`.
- **The server tests that start a full server allow four minutes.** A fresh install of the library seed (2,523
  namespaces) takes about 70 seconds; `appRole.test.ts` and `startEdge.test.ts` gave 60 to 120.
- **The server is back here, as `magnetic`.** stateui-pg's `serve` moved to this package: `pgEdgeBackend`,
  `chromiumAgentBrowsers`, `startPgEdge`, `ALL_MIGRATIONS`, the options and the CLI are `@punyts/magnetic`, and
  `edgeTestDatabase` and `roleDatabases` are `@punyts/magnetic/testing`. Breaking: the bin is `magnetic` (was
  `stateui-pg`), the CLI's lines start `magnetic:` and the advisory locks report as `magnetic.lock` (was
  `stateui-pg.lock`). The route tests are `src/**/*.test.ts`, the browser tests `npm run test:browser`; the search
  route test moved here (`src/server/search.test.ts`).

## 0.1.0 (unreleased)
- **The server left for statenet and stateui-pg** (docs/design/statenet-seed.md, stage 5c). Breaking: `src/`, the CLI,
  the route and browser tests, the e2e suite, its Playwright, Vitest and TypeScript configs, `beta.dev.env` and the CI
  are gone. The routes, pages and agent service are `@punyts/statenet/edge`; the composer and CLI are
  `stateui-pg serve`; the e2e suite and CI are the workspace's (`e2e/`, `.github/workflows/ci.yml`). The package
  holds the README, this changelog, CLAUDE.md, the licence and `brand/`.
- **The node services left for statenet** (docs/design/statenet-seed.md, stage 5b). Breaking: `src/statenet/` keeps
  only `StatenetPage.ts`; the node, the aggregate, the authority, owner numbers, `StateWriter`, the write tokens'
  socket and `workspaceNode` come from `@punyts/statenet/node` and `@punyts/statenet/stateui`, their storage from
  statenet-pg (`PgAuthorityKeys`, `PgDirectory`, `PgOwnerStore`, `PgNamespaceWorkspaces`, `aggregateStorage`).
  `startMagnetic` passes stateui-pg's `listenToPartChanges` as the part-change feed and `workspaceSaves` as each
  save's work. `statenet_namespace` is an edge table now. The report category `magnetic.statenet` is
  `statenet.namespaces`. Covered by `statenet.test.ts`, `orgs.test.ts`, `workspaceStorage.test.ts` and
  `reporting.test.ts`.
- **The edge's protocols and stores left for statenet** (docs/design/statenet-seed.md, stage 5a). Breaking: sign-in
  (OIDC, SAML metadata), secrets, cookies, SCIM, mail, Stripe, the outside-call guard, local TLS, route reporting and
  the stand-in providers are imported from `@punyts/statenet/edge` (and `/edge/testing`); accounts, sessions, orgs,
  permissions, grants, owner keys, budgets, credits, chats, connections, preferences, feedback, beta and admin from
  `@punyts/statenet-pg/edge`; `localClaims` from `@punyts/statenet-pg`. Their tables run as
  `STATENET_EDGE_MIGRATIONS` before Magnetic's, whose baseline keeps `magnetic_page`, `editor_view`, `preview_error`,
  `app_move`, `dataset_setting`, `statenet_namespace` and the system owners' rows; reset the database. The index no
  longer re-exports the moved modules. `docker-compose.yml` moved to the workspace (`docker/db.compose.yml`,
  `npm run db`, `npm run db:reset`). Tests: the whole suite against the split schema.
- **A workspace keeps its released bodies and reads the library's.** `pgWorkspaceStorage` gives the services
  `PgReleasedBodies`, so releases diff against the kept body and every workspace links and copies library parts
  (`ui_version` take). Test: `src/server/startMagnetic.test.ts` ("should install the seed owners, the library with
  its released bodies…").
- **The apps boards and the editor's pages are apps of the system seed.** `/orgs`, `/orgs/me` and `/orgs/<id>` serve
  `magnetic-apps` through `appPage` with the board's data (`src/apps/AppsBoard.ts`); the editor and its views
  (`/assets/{editor,screens,statenet,theme,logic,locale,side}.json`) are served by `SeedPages` from an admin's published
  edit or the seed. Admins edit and publish all of them in the Pages list; a page with a contract
  (`src/pages/contracts.ts`: the ids its script hears, the keys it finds, its own map in `ownMaps.ts`) is not published
  without it. Each person's editor is copied from the published edit or the seed (`PersonPages` over `PageSource`).
  Breaking: `PageSpec`, `PageApps`, `SitePages`, `AppsPage`, `http/apps.ts` (with `/assets/apps.js` and
  `apps.css`), `stateui/localize.ts` and `stateui/theme.ts` are gone. Tests: `src/server/sitePages.test.ts` ("should
  serve the editor and each view on its canvas from the system seed...", "should copy each person's own editor from
  the seed...", "should show the orgs level as a board...").
- **An agent's tool calls and Magnetic's own agent's turns name the agent.** `/agent/call` runs the tool as the
  bearer token's agent (`src/agent/acting.ts`, `asAgent`), and a turn of the in-app agent as `MAGNETIC_AGENT_ID`;
  each workspace's services read `actingAgent` as their `agent`, so part writes and tokens log the agent as their
  actor. Test: `src/server/agent.test.ts` ("should name the agent as the actor of the parts its tool calls write...").
- **An agent's changes over the token socket name the agent.** An agent signed in as a person opens the write-token
  socket with its bearer access token: it acts as the person, and `agentOf` gives the node the agent's id, so the
  changes it orders are logged with the agent as their actor (a person's device's, with the person's owner number).
  Each agent has an id (`agent_token.agent_id`, kept across refreshes; `AgentTokens.find` answers `agentId`), so the
  baseline changed: reset the database. A bearer that is not a live agent token refuses the socket even with a
  session cookie. `WriteTokenHost.device` and `workspaceNode`'s device take the agent a step acts for. Tests:
  `src/server/writeTokens.test.ts` ("should log a person's device's changes as the person's, and an agent's as the
  agent's", "should refuse a token socket with an agent's bearer token that is not one"),
  `src/accounts/agentTokens.test.ts`.
- **Admin is the system seed's page.** Breaking. `/admin`, `/admin/feedback`, `/admin/people` and `/admin/pages` serve
  the seed's `magnetic-admin` app (English only) with the server's data (`src/admin/AdminApp.ts`: the numbers, the
  feedback, the people and the pages, each a record by id); its own logic marks feedback done, gives agent use and
  edits, publishes and resets pages through request effects, which get `{ next }` or `{ message }`. Forms keep
  working. `src/http/adminPage.ts` is removed. Tests: `src/server/admin.test.ts`, `src/server/beta.test.ts`.
- **Admins edit every seeded page again.** Sign-in, the link page, Your apps and admin are on the Pages list beside the
  spec pages: Edit copies the seed's page into a draft in the pages workspace, Publish keeps the draft's page in
  `magnetic_page` and serves it from then on, Reset puts the seed's back, and `?page=default` serves the seed's page
  (`SeedPages`). A seed update leaves a published edit as it is and the list says the seed is newer; a database reset
  loses it (owner, 2026-12-01). Tests: `src/server/sitePages.test.ts` ("should let an admin edit sign-in…", "should
  refuse to publish a seeded page an admin never opened…").
- **The reporting test makes the editor copy itself.** Fix: since Your apps is the seed's, `GET /` makes no copy;
  the test posts `/editor`, and checks the app's own parts for a saved namespace. Test:
  `src/server/reporting.test.ts`.
- **Shows a computed value writes its rule with `onLoad: true`.** Rules run on change now (stateui-app), so the
  rule also runs at start to show the value before the first change; `computedOf` reads such a rule back. The
  inspector and link-chooser tests no longer count `hidden` as own state. Tests: `src/http/computedValue.test.ts`,
  `src/server/inspectRoutes.test.ts`, `src/inspector/editInfo.test.ts`, `src/http/linkSweep.test.ts`.
- **The page runs on the page's `core` runtime package.** The start no longer checks for a page bundle, which every
  runtime bundle has; `/assets/page/` serves the other packages beside it (stateui-mcp).
- **Sign-in and the link page are the system seed's.** Breaking. The system seed (owner 1, `statenet/seed/1`) is installed
  at every start; `/signin`, a device link's page, a share link's page and the device-link page serve its
  `magnetic-signin` and `magnetic-link` apps (`SeedPages`) in place with the server's data, and the app's own logic signs
  in, uses a link and remixes through request effects. `appPage` lost its hearing, actions, own-state writes and the
  `?page=default` fallback; `SIGN_IN`, `LINK` and their texts are gone. A request that asks for JSON gets
  `200 { next }` (with the cookies) instead of a `303`, and `{ message }` where it got a page; `readForm` takes a JSON object. Tests: `src/server/sitePages.test.ts`.
- **The app page and the editor carry `/paths`.** Fix: `appShellPage` renders `data-paths` and `data-grant` for the
  instance the page syncs with (the person's own, or the test run's in the editor), signed with the same keys `/paths`
  checks. Test: `src/server/sharing.test.ts` ("should give the owner's app page and editor the /paths…").
- **Moving an app into an org copies its streams.** Fix: `moveAppToOrg` copies the `stream` and `stream_chunk` rows
  the app's instances and copied parts hold into the org's store inside the move's transaction. Test:
  `src/orgs/orgs.test.ts` ("should copy the streams its instances hold into the org's stream store").
- **The stream collection reads state rows only.** Its `states()` reads the values of `state_node` and the pending
  requests of `namespace_head`, not whole namespaces with their logs.
- **Stored media are streams in Postgres** (docs/design/statenet-media.md, stage 2). Breaking (the database is reset).
  A workspace's storage keeps its streams in statenet-pg's `PgStreamStore` and lists every namespace of the workspace
  for the collection; tables `app_file` and `app_file_content`, `PgUiFileStore` and `PgUiFileRepository` are removed.
  Every tenant carries the workspace's `streamEdge`, and an app request is also `/paths/<owner>/instance/<id>[.test]/…`,
  so uploads and reads by record path reach the owner's, an org's or a shared app's instance. A view link may read
  but not upload (`403`); a signed-out read without a token is `401`. Deleting an org deletes its streams; its export
  lists each stream's hash and size instead of files. Moving an app to an org moves its preview errors, not its
  streams. `importPeople` no longer copies files. Tests: `src/server/sharing.test.ts` ("should let whoever may open an
  app read its stream records by /paths…", "should refuse an upload whose bytes are not an allowed type…", the view
  link test), `src/storage/workspace/workspaceStorage.test.ts` ("streams", isolation), `src/server/startMagnetic.test.ts`.
- **The library seed owner** (docs/design/statenet-seed.md, "The library seed"). Breaking (the database is reset).
  Owner 4 (`LIBRARY_WORKSPACE_ID`, `…0004`, "Library") is a system owner whose workspace is installed from
  `statenet/seed/4` at start beside the demo and showcase owners, each part keeping its release. Each start brings
  the seed owners (2, 3, 4) up to their seeds (`installStarters` with `seedOwner`), so a changed seed reaches a database
  without a reset. People's workspaces get no copy of it. Fix: the start test checked a person's workspace for copies
  without that workspace in its scope, so it passed with copies present; it now includes it, and runs in the default
  timeout. Covered by `src/server/startMagnetic.test.ts` and `src/storage/ownerNumbers.test.ts`.
- **Seed owners and the demo apps as starters** (docs/design/statenet-seed.md, stage 2). Breaking (the database is
  reset). The demo (2) and showcase (3) seed owners are system owners with workspaces of their own, installed from
  their seeds at start through `installStarters`, so the showcase owner has its files; Magnetic's pages are owner 100
  (1 to 99 are kept for seeds) and people and orgs are numbered from 1,000,000,000. A new person's workspace gets the
  showcase and the demo apps, Tide & Timber included, under the lock `starters:<workspaceId>`. A starter app is not
  moved to an org (409); `isMadeAppId` is the one test of an app made in a workspace. Covered by
  `src/server/startMagnetic.test.ts`, `src/storage/ownerNumbers.test.ts` and `src/orgs/orgs.test.ts`.
- **The Statenet view is drawn over the owner's namespaces** (docs/design/statenet-seed.md, "Proposed, not yet
  decided"). `GET /edit/<id>/views/graph` labels `$` with the owner and each branch with the key its parts are stored
  at (`<owner>/component`, …); each part carries its address, `@part`, revision, the node ordering it with the epoch,
  and whether a held write token covers it. Patterns hang under `$.components`. The derived part index
  (`<owner>/system/parts`) and the write tokens held over the owner's namespaces, linked to what they cover, are nodes
  of their own; the person's instances carry `<person>/instance/<appId>`, and the one of the app being edited marks
  the nodes it sets values of and lists its other keys. New view context `statenetOf`. Tests:
  `src/inspector/viewInfo.test.ts`, `src/server/viewRoutes.test.ts` ("should draw the statenet over the owner's
  namespaces…").
- **Agent tests use SVG data URLs for images**, since raster `data:` sources are refused. Tests:
  `src/agent/AgentTurns.test.ts`, `src/agent/imageHosts.test.ts`.
- **Servers on one database without a mesh hand namespaces to each other** (docs/design/statenet-seed.md, stage 1).
  `localClaims` asks the holder over `LISTEN`/`NOTIFY`; the holder hands the namespace off and moves
  `namespace_owner` to the asker in one update fenced by its epoch, and the asker waits up to the lease and a margin.
  Writes queued during the handoff are sent again through the asker; the listener reconnects. Part changes of other
  servers reach this one's index through `listenToPartChanges`. Test: `src/statenet/LocalClaims.test.ts`.
- **Moving an app to an org survives a failure part way** (docs/design/statenet-seed.md, stage 1). A pending row in
  `app_move` records the copy; a move started again skips parts the org already has, then moves files, chats,
  permissions and state, and removes the personal app last. The file tables (`app_file`, `app_file_content`,
  `preview_error`) are in the baseline with the workspace policies. Tests: `src/orgs/orgs.test.ts` ("should finish
  a move cut short after its commit when tried again, copying and recording it once", "should take up a move whose
  copy landed before it was recorded, without copying the app again").
- **Fix: state grants name the `component` key**, as part addresses do, not `components`; the inspector names an
  instance `<person>/instance/<appId>`. The write-token URL is built from the public origin. Test:
  `src/server/grants.test.ts`.
- **The by-hand Logic step scrolls every list of the side panel to reach a form line.** `formControl` asked for the
  side panel's one `ui-list`, and the panel holds four (the form's lines, links, fields, a record), so the step stopped
  on a strict-mode error. Test: `e2e/build-by-hand.spec.ts` ("Logic: a text shows the count of the records…").
- **Fix: a token value typed in the Theme view is saved.** The page writes a field's value into the record it was
  given, and `themeRows` held those same records, so the record that came back matched what it was compared with and
  nothing was written. `loadTheme` in `src/http/views.ts` keeps copies. Test: `e2e/views.spec.ts` ("the Theme view
  makes a theme and edits a token's value in one mode", which failed at both sizes).
- **Fix: a token set for all modes in the Theme view shows in every mode the theme writes.** Since the runtime lays a
  mode's own value over the base, a base value written for all modes was hidden wherever the theme's own light or dark
  set the token (every preset does for the accent), so the app did not change and no contrast notice came.
  `writeToken` in `src/http/views.ts` now also removes the token from each mode overlay the theme writes; a shipped
  mode the theme leaves alone (high contrast) keeps its shipped value, as the by-hand Theme step now expects. Test:
  `e2e/build-by-hand.spec.ts` ("Theme: a theme is made from a preset…": the accent #aa0055 on the Clean preset's dark
  `color.accent.on`, neutral 950, is hard to read and named; the button takes the accent).
- **Fix: an inspector translation refused for a conflict shows what the app holds.** Text kept across a redraw
  (`typedFields`) drew the refused text over the part read again, so the French field still showed "Commandes" after
  its save got a conflict. `sendLocale` in `src/http/inspect.ts` now drops the typed text on a conflict or a refusal
  of the person's own write, as `sendNodes` does; text typed while another revision redraws the fields is still kept.
  Test: `e2e/locale-view.spec.ts` ("shows an inspector translation a conflict refused as the app holds it…"), with
  `e2e/inspector.spec.ts` still passing.
- **The Locale view's e2e counts the texts left at their components' defaults.** The seeded app lists 20 texts, not 6:
  each screen's panel's Toggle section and the text field's password and error texts, which the components translate
  into German and French, so German shows "16 of 20 translated" and French "15 of 20" (21 and 25 with the toast
  region). A part's texts share their field's name, so the spec finds the app node's title and the field's label by
  the text they translate (`translationOf`), and the by-hand Locale step checks German's count between 1 and the total.
  Tests: `e2e/locale-view.spec.ts`, `e2e/build-by-hand.spec.ts` ("Locale: a second language is added…").
- **Fix: the views say Saved or Not saved after a write whose answer the connection lost.** A change of the app from
  the Logic, Theme, Locale and Statenet views and the tree's + screen (`sendChange` and `addScreen` in
  `src/http/views.ts`) lets the fetch's `TypeError` reach the shell's `write`, which notes the lost write and asks the
  server once it is back; the view's line says "The connection dropped while this was saved…" instead of "The change
  was refused.", then Saved or Not saved through the shell's new `onLostWrite(listener)`. A change that does not write
  the app says the server could not be reached. Covered by the typecheck and `src/http/lostWrite.test.ts`; no new test.
- **Fix: a logic form saved after its unit changed elsewhere says so, and its Undo goes back to the latest unit.** When
  the Logic view reads the logic again (after the agent, another window, or the inspector's Undo or Redo of a unit) and
  the unit open at the side differs from what the form was opened on, its lines (or JSON) stay as typed and the side
  panel says "This unit changed somewhere else while it was open. Save writes the form over that change." Save's
  Undo step takes its way back from the page's latest read of the unit, the revision the write goes at, not from the
  unit as first opened (`unitReread`, `heldNow` in `src/http/views.ts`). Covered by the typecheck; no new test.
- **Fix: an image set or linked from a web turn's URL is refused in any later turn, and through `from`.** A command
  that sets an image from a path through `from` (`set` with `from` in a node's `on`, `copy` or `pull-data` in a logic
  rule) is refused after a web call as `unknown`, as one with a path `value` was. A command that copies `from` a path
  given a URL on an unnamed host (`copy`, `pull-data`, `query`, `set`) gives its target that URL too. What an app's
  turns gave such URLs after a web call, and the paths its images link to, are kept from turn to turn per app
  (`ImageHostMemory`, held by `AgentTurns` while the server runs), so a later turn without a web call is refused an
  image linked or set from that data (`linked`). At a web turn's first checked write the app is read resolved
  (`ui_get`) and its image links noted, so a data write that gives a field an image already links to a URL on an
  unnamed host is refused. `TurnImageHosts.refusal` and `record` take whether the turn made a web call. Tests:
  `src/agent/imageHosts.test.ts` ("should refuse a command that sets an image from a path, in a node's on or a logic
  copy or pull-data, and follow a copy of a URL to another path", "should refuse in a later turn without a web call an
  image linked or set from data a web turn gave a URL on an unnamed host", "should refuse a data write after a web call
  where an image the app already has links to it").
- **Logic units are made and edited as forms in the Logic view.** A unit of the app's own opens at the side as lines
  (`unitEditor` in `src/http/views.ts` over `src/http/logicForms.ts`; the side panel's `unit` part in
  `src/side/SidePage.ts`, a list of rows each showing one choice, text, number or switch, with Add, Move up and
  Remove): rules with their triggers, conditions and sentences, machines, lookup tables, computes and effects. A choice
  redraws the lines; typing does not. Edit as JSON and Back to the form switch between the two, Back to the form saying
  what the form does not show when the JSON no longer fits; a unit the form cannot hold opens as JSON with that note.
  Save writes the whole unit once at the page's revision, after checking its expressions in the page; a refusal is
  said on the line its path names. A rule the inspector made says so, with Open in the inspector. A new unit is an
  empty form, and a taken name is refused in words. Breaking: `UNIT_TEMPLATES` is gone. The sentence keys come from
  stateui-app's `LOGIC_COMMAND_SHAPES`. The `views.logic.*` texts are in four languages. Tests:
  `src/http/logicForms.test.ts` ("every choice of the forms": each trigger, condition and sentence built by the form
  passes `readLogic` with no error or warning, and a table Add a row starts has no gap; "should be part of the views'
  page script"), `src/side/SidePage.test.ts`, `e2e/logic-forms.spec.ts` (F1 to F5), and `e2e/build-by-hand.spec.ts`,
  whose Logic step makes its rule with the form.
- **A logic save from the Logic view is a step of the inspector's Undo and Redo.** `unitStep` (`src/http/history.ts`)
  records the unit as saved and as it was (a new unit's Undo removes it); the inspector replays a unit step through
  `POST views/logic` (`sendUnits`) and the Logic view reads its logic again. The views page keeps the step through
  `shell.keepLogicStep` before the revision moves on. Undo and Redo show where they always have, in the inspector's
  properties. Tests: `src/http/history.test.ts` ("should set a unit saved again to what it was, and remove a unit that
  was new", "should replay a unit step through the logic route, and the Logic view keep its saves as steps").
- **A turn that used the web checks URLs only where they reach an image.** Breaking. After a web call, a URL on a
  host the person did not name is refused only in an image property (`src`, `poster`, `tiles`), a string of pattern
  or logic params and a command that sets an image; a link's `href`, a field's value and the URLs of `ui_data_write`
  and `ui_state_set` pass, so "search for five bakeries and list their websites" saves the websites. The turn notes
  what its writes put where (`TurnImageHosts`): an image linked to a `# Changelog

 path that this turn gave a URL on an
  unnamed host is refused, and so is that data or state write when an image of this turn already links to it, with a
  refusal that says so. Fix: naming a host names only that host and its `www.` form, not its subdomains, so naming
  `blogspot.com` or `s3.amazonaws.com` no longer allows `attacker.blogspot.com`; and a bare name with a file's
  ending (`readme.md`, `index.ts`, `photo.png`) names no host without a scheme or `www.`. The system prompt's web
  rule says so. Tests: `src/agent/imageHosts.test.ts` ("should save the websites of a web search as data and show them
  as links", "should refuse an image linked to data or state this turn gave a URL on an unnamed host, in either
  order", "should name only the exact host and its www. form", "should not take a file name for a host"),
  `src/agent/AgentTurns.test.ts` ("should save the websites a web search found as data", "should refuse an image
  linked to data that a write of this turn gave a URL on an unnamed host", "should run a node write whose image is on a
  host the person named or its www. form, and refuse a subdomain of it").
- **The editor logs no error as it loads or while a Set a value text is typed.** Fix: the 84 select-controller errors
  on every load came from the frame-size choice, whose options map the page replaces when the device changes
  (stateui-components now gives an option the new map lacks its key and an empty label); the "could not write value"
  error came from the inspector drawing its fields anew while the Set to text had the focus (stateui now drops the
  write-back of a field removed with its state). Test: `e2e/inspector.spec.ts` ("the editor logs no error to the
  console as it loads and while a Set a value text is typed and left").
- **Logic units as forms: what the server answers.** `GET /edit/<id>/scope` without `path` answers what a logic
  unit may name across the app (`appScopeOf` in `src/inspector/editInfo.ts`): every screen with its route params, the
  data bindings with their fields, the parts of every tree with their nameable properties and text content (`_text`,
  `_label`) and whether `#name` reaches them alone, the unit names, and each `as` result with the unit that names it.
  Nothing under `$.server`. `GET views/logic` gains `functions`: each compute and effect function with its path,
  kind, summary, sides and schemas, never its code. Tests: editInfo.test.ts "should offer the logic forms every part of
  the app …", inspectRoutes.test.ts "should answer what logic may name across the app …", viewRoutes.test.ts "should
  list in the Logic view the functions …".
- **Logic units as forms: the core.** `src/http/logicForms.ts` turns a rule, machine, lookup table, compute or effect
  into a flat list of lines (`unitForm`, `unitLines`) and back (`unitValue`). A unit fits when the round trip gives it
  back; otherwise `fitsNot` names the part the form does not hold (a query, a condition with several values, an object
  value, a delay that is not whole seconds, …). Places are chosen by group, then place (`logicPlaces`). The edits
  `unitChosen`, `unitAdded`, `unitMoved` and `unitRemoved` answer the form drawn again. Save a record's `await: applied`
  is a line, so the rules the inspector writes fit. Not yet drawn: the side panel, `views.ts` and the texts come next.
  The page script's text is `LOGIC_FORMS_JS`. Tests: `src/http/logicForms.test.ts` (a round trip per kind, each
  does-not-fit case, forms filled in that `readLogic` takes, and the example app's logic).
- **The editor says Saved or Not saved for a write whose answer was lost.** A write of the app that fails because the
  connection dropped is remembered with the revision it was sent at; on reconnect (body `data-sync` back to online, or
  the browser's `online`) the page reads the revision from `/screens` and the inspector's line says "Saved" when it
  moved past that one, else "Not saved" (four languages, `inspect.notSaved`). Test: "should say Saved when the
  revision moved past the one the write was sent at, and Not saved when it did not" in `src/http/lostWrite.test.ts`.
- **The run page speaks the visitor's browser language when the app lacks theirs.** `/apps/<id>` runs an app in the
  person's interface language when the app holds it, else in the one their browser asks for of those the app holds;
  the editor keeps the person's language, and `<html lang>` stays the interface's (`ShellPageOptions.locale`). Test:
  "should run an app in the browser's language it holds when it lacks the person's, …" in
  `src/server/agentRoutes.test.ts`.
- **The Locale view lists content maps and the texts left at their component's default.** A content map such as
  `_errors` gives a row per text (`_errors.required`), and each non-empty text a node takes from its component (a
  field's `_errors.min`, a panel's `_toggleLabel`) gets a row with the component's own words, under its node, so the
  view lists what the language check counts. Breaking: the counts of translated texts grow. Tests:
  `src/locale/localeInfo.test.ts`, "should list the texts of the app node and two screens …" in
  `src/server/viewRoutes.test.ts`.
- **Save a record refuses an empty required field.** The press rule Save a record writes now guards the source of
  each required text or number field (`"if": "!empty(#title.value) && …"`), so neither the app server nor the browser
  saves "" into the record, and a third rule, `<name>Required`, runs in the browser on the same press and sets each
  guarded field's `error` to `required`: the field shows its own required message in the app's language (de, fr,
  es from the component) until it is filled. The form says it ("Nothing is saved while title is empty …", new text
  `inspect.saveGuard`); a save is read back with its guard and its `required` rule (`ScopeSave.required`), which
  Remove and a rewrite include (`guardedField`, `guardedFields`, `guardedParts`, `saveGuard`, `requiredMarks`,
  `guardParts` in `src/http/saveRecord.ts`). Needs stateui-app's node references in expressions. Tests:
  `src/http/saveRecord.test.ts` ("should guard the source of each required text or number field …"),
  `src/inspector/editInfo.test.ts`, `src/server/inspectRoutes.test.ts` ("should take the writes Save a record makes,
  its guard on the empty title included, …"); stateui-app `src/core/logic/saveRecord.test.ts`.
- **The Logic view shows a failing unit's failure on its card.** `GET views/logic` reads the test run's logic trace
  and gives each unit whose last run failed its `failed` reason (`unitFailures` in `src/inspector/viewInfo.ts`: a
  later fire or guard refusal clears it); the card says it in a danger caption (new text `views.unitFailed`), not only
  `/edit/<id>/trace`. Tests: `src/inspector/viewInfo.test.ts` ("should keep the last failure of each unit …"),
  `src/server/viewRoutes.test.ts` ("should show on a unit of the Logic view why its last run in the test run failed"),
  `e2e/views.spec.ts` ("the Logic view shows on a rule's card why its last run failed").
- **A person's Statenet leaves out Magnetic's own page models.** The models the person's copies of Your apps and the
  editor write into their workspace (`magnetic-home-*`, `magnetic-editor-*`) are no longer drawn under `$.models`,
  unless the app being edited binds one, as their own copy of a page does (`pageModels` in `ViewRouteContext`). Tests:
  `src/server/viewRoutes.test.ts` ("should leave Magnetic's own page models out of a person's statenet"),
  `e2e/views.spec.ts`.
- **The dataset panel calls a record by its first text field.** A record's row, its fields' labels, its Remove button
  and the question before removing it name the record by the model's first `string` field with a value (or, with no
  model fields, its first text value), and by its generated key only when it has none (`recordLabel`,
  `src/side/recordLabel.ts`, in the page script as `RECORD_LABEL_JS`). Tests: `src/side/recordLabel.test.ts`,
  `e2e/build-by-hand.spec.ts` ("Statenet: a model with fields of three types, …").
- **A taken theme name is refused in the person's words.** `POST views/theme` refuses a new theme or a clone under a
  name a theme of the workspace has, before the revision moves, answering 400 with `reason: 'themeTaken'` and the
  name; the Theme view says it in four languages (new text `views.themeTaken`) instead of the tool's message. Tests:
  `src/server/viewRoutes.test.ts` ("should refuse a new theme or a copy under a name a theme has, …"),
  `e2e/views.spec.ts` ("the Theme view makes a theme and edits a token's value in one mode").
- **Expressions are checked on the server: functions expressions lack, unbound data and a field a dataset's records
  lack.** stateui-app's `readLogic` now refuses a call of a name outside `LOGIC_FUNCTION_NAMES` (`SUI-LOGIC-EXPRESSION`),
  so every logic write refuses it, the agent's and `POST views/logic` included; the inspector's list is that export.
  `POST views/logic` also refuses, with `SUI-LOGIC-EXPRESSION`, an app unit whose `{{ … }}` or `if` reads
  `$.data.<name>` the app binds no data at, or names a field the model of a bound dataset lacks, after a record's key
  (`$.data.books.b1.pagse`) or as the field of `sum`, `min`, `max` or `count` (`logicDataProblems` in
  `src/inspector/editInfo.ts`, `expressionFieldMiss` in `src/http/computedValue.ts`); a binding to a model holds the
  person's records, whose fields are not checked. The expression field of Shows a computed value says a field the
  records lack in words (new text `inspect.expressionNoField`). `scopePartsFor` (editInfo) reads the parts a scope
  needs for both. Tests: `src/http/computedValue.test.ts` ("should catch a field a dataset's records lack, …"),
  `src/server/inspectRoutes.test.ts` ("should refuse a logic unit that calls a function expressions lack, …"),
  `e2e/inspector.spec.ts` ("a text shows a computed value: …").
- **Removing a computed value drops the text its rule wrote into the running app.** The text a removed rule last
  wrote stayed in the person's test-run instance and survived a reload. `POST views/logic` now reads, before the write,
  the content properties each removed app rule holds (`heldContent` in `src/inspector/editInfo.ts`: a rule `computedOf`
  reads, its `_` properties of the named part) and afterwards removes each from the instance with `ui_state_set` and
  `remove: true` (stateui-mcp), so the part's own text shows again. Tests: `src/inspector/editInfo.test.ts` ("should
  name the instance paths of the content …"), `src/server/inspectRoutes.test.ts` ("should take the writes Shows a
  computed value makes …").
- **Copying a screen gives its named parts free names; every route that writes nodes checks names.** A copy's
  `@id`s are renamed by Rename's rule (the name without its number, then the first number free in the app), and the
  links and `on` targets of the copy that name them follow (`copiedTree` in `src/inspector/editInfo.ts`); logic keeps
  naming the original's parts. `POST /screens` add and copy now refuse a name another node has with
  `SUI-NODE-ID-TWICE`, as `POST /nodes` does (`refusedClashes`). Tests: `src/inspector/editInfo.test.ts` ("should give
  a copied screen's names free names …"), `src/server/inspectRoutes.test.ts` ("should give a copied screen's named
  parts free names …").
- **Text typed in the inspector survives a revision.** When the page reads a later revision (another window, the agent)
  or a write answers while a field of the inspector is focused (a property, a name, Set a value, the Save form, an
  action, the Data section), the redraw keeps the person's text and caret in that field, by its `@id`, and shows the
  new revision in the others; once the field is left and the saves are written, the fields are drawn from the part, so
  it shows the server's value, as the Theme and Locale views do. A conflict on the field's own write still shows the
  app's value at once. Tests: `src/http/typedFields.test.ts`, `e2e/inspector.spec.ts` ("text typed in a property
  survives a revision from another window, …").
- **The inspector lets go of a part of the screen just left.** When the live app's route goes to another screen (the
  Screens panel, a link pressed in the app, Back), a selected part of a screen's tree is let go of and the inspector
  says how to select; a part of the app's tree stays selected. Test: `e2e/inspector.spec.ts` ("a part of the screen
  just left is let go of, …").
- **Undo of a link puts the text's translations back.** Linking a text drops its translations (an overlay may not set a
  linked property); the link's Undo step now writes the node back and then each translation the text held, one
  Locale write per language (`linkBack` in `src/http/history.ts`), so the language comes back too when it held only
  that text. Redo links it again. Tests: `src/http/history.test.ts` ("linkBack"), `e2e/inspector.spec.ts` ("Undo of a
  link puts back the text's translations the link dropped").
- **Undo in the inspector is many steps, with Redo.** A stack of the last 20 setting writes of the page (names,
  actions, links, unlinks and, new, Translations) each with its inverse; Redo makes an undone step again. A 409, a write
  the stack cannot invert (a property, layout or place), a revision the page did not write and a reload empty both.
  The line says what the next Undo and Redo take ("Undo: Remove", "Redo: Go to a screen"); Ctrl+Z and Ctrl+Shift+Z
  work while focus is not in a text field. New texts `inspect.redo`. Tests: `src/http/history.test.ts`,
  `e2e/inspector.spec.ts` ("three Undos take three changes back, …"), `e2e/build-by-hand.spec.ts`.
- **Tell a part to… never offers a command that takes the event's payload.** A viewport's `lookAt` needs a `box` and a
  map's a `place` (stateui-app's payload kinds in `commandNeeds`), given as a value or carried by the event; a sentence
  gives neither, so When pressed leaves them out (`actionChoices` offers only an unmarked, `value` or `row` command), as
  it did the `payload` need they replace. The README and `actionChoices` now say so; the behaviour is unchanged.
- **Fix: the Theme view shows high contrast and a mode the theme leaves alone as the app shows them.** stateui-app now
  keeps a shipped mode the theme does not write (high contrast, dark without the theme's own) over its base tokens, and
  `themeTokensOf` follows it. A value set in one mode for a token the base sets moves the base's value only into light
  and the modes the theme writes that have no value of their own, so it no longer adds a High contrast overlay that
  would take the base over the shipped contrast colours (`writeToken`); a mode's own value shows in its cell even when
  the base sets one. Test: `src/inspector/viewInfo.test.ts` ("should show high contrast as shipped over the base
  tokens while the theme does not write that mode").
- **Fix: the Theme view shows each mode's values as the app shows them.** `themeTokensOf` laid a theme's every-mode
  tokens over its own mode values; it now uses stateui-app's `themeTokens`, so a colour set for one mode shows in that
  mode's column and on the app at mount. Test: `src/inspector/viewInfo.test.ts`.
- **Fix: a turn that used the web also refuses the other ways to an image on an unnamed host.** After a web call, any
  string the browser reads as a URL on a host the person did not name is refused whatever its key (a hidden field's
  value that an image links to), and the check covers `ui_logic_write`, `ui_data_write`, `ui_state_set` and
  `ui_app_configure` as well as the node writes. An image property refuses a value whose host cannot be known when
  written: a `{{ }}` template, a `<-` link to a node, and an `on` or rule command that sets it from a path or
  template. Bare host names are taken whole and as punycode from the request outside its URLs, so
  `my_blog.blogspot.com` or `https://café.github.io/` no longer names `blogspot.com` or `github.io`. The refusal says
  whether the host was not named or cannot be known. Tests: `src/agent/imageHosts.test.ts` ("should find a URL on an
  unnamed host under any key of a node write", "should refuse an image whose host cannot be known when written",
  "should check the logic, data, state and configure writes too", "should take bare host names only outside URLs and
  whole"), `src/agent/AgentTurns.test.ts` ("should refuse a node write that links an image to another node", "should
  refuse a node write after a web search in an earlier answer of the turn").
- **A turn that used the web refuses images on hosts the person did not name.** After the API ran `web_fetch` or
  `web_search` in a turn, a node write (`ui_app_create`, `ui_screen_create`, `ui_nodes_write`, `ui_composed_write`,
  `ui_pattern_write`) whose image URL (`src`, `poster`, `tiles`, nested items included, and any string of pattern
  params) is on a host not named in the turn's request is not run. The model gets a tool error naming the property
  path and why, never the URL; subdomains of a named host pass, and so do `data:` URLs and paths of the app itself.
  Only `Tool refused` with the tool name is reported. The web rules of the system prompt say so. Tests:
  `src/agent/AgentTurns.test.ts` ("images after a web call"), `src/agent/imageHosts.test.ts` (the catalog check
  "should list every URL property of the component catalog that takes an https: URL").
- **Fix: the inspector's Translations cover the texts a part takes from its component.** `GET /node` (`nodeLocale`)
  also lists each non-empty unlinked string text the part leaves at its component's default (an alert's
  `_closeLabel`, a panel's `_toggleLabel`), read from the resolved tree, with the app's translations and the
  component's own. The language check counts these texts, so in a language the components do not ship (`pt-BR`) the
  part could not be made to validate from the inspector. Test: `src/server/inspectRoutes.test.ts` ("should list a
  text left at its component's default…").
- **Fix: a translation the inspector could not save no longer looks saved.** After a conflict or a refusal the field
  shows what the app holds, as the base fields do. When the server is not reached the text stays as typed and the
  status says it was not saved (`inspect.translationNotSaved`). A text typed while a save of the same field is being
  sent is compared with what is being sent, so typing back to the old value writes it after that save instead of
  being dropped. Test: `e2e/locale-view.spec.ts` ("shows an inspector translation a conflict refused…").
- **Each translation field in the inspector names its text and its language.** The fields read "Title in German"
  (`inspect.translationOf`, en/de/fr/es) instead of the language alone, so a part with several texts has no two
  fields of the same name. Tests: the inspector tests in `e2e/locale-view.spec.ts` and `e2e/build-by-hand.spec.ts`.
- **A person translates a text from the part itself, in the inspector's Translations.** Under each unlinked text the
  selected part holds, while the app, the Locale view or the board has a language besides the default, the inspector
  draws "Translations": a field per language (`tr<i>_<n>`, heard like `prop<i>`), labelled with the language's name,
  holding the app's translation, with the component's own translation as its placeholder. The languages are the
  app's, the ones the Locale view holds before their first translation (`magneticShell.languagesHeld`) and the one
  the board shows (`magneticShell.previewLocale`); that one comes first, and the text's own field then reads
  "Title (English)" (`inspect.inDefault`). A translation is saved after the inspector's pause in typing as one
  `POST views/locale` write through `magneticShell.write`, a cleared field removes it, the first one in a held
  language adds the language, and a refusal of a text that is gone or a linked one is said in words. A linked text
  keeps its line and has no fields. The inspector draws the fields again when the board's language changes
  (`magneticShell.onShownIn`). `GET /node` answers `languages` (the default first), `translations` and `library` for
  each unlinked string text the part holds (`nodeLocale` in `src/locale/localeInfo.ts`; `localeInfo` takes the one
  tree to read). Text in en/de/fr/es (`inspect.translations`, `inspect.inDefault`). Tests:
  `src/server/inspectRoutes.test.ts` ("should answer a node's languages…"), the inspector test in
  `e2e/locale-view.spec.ts` (desktop and the phone sheet), and the Locale test in `e2e/build-by-hand.spec.ts`.
- **Fix: the line saying the board's language follows what the live view shows, and sits in the chat bar.** The shell
  reads the language from `stateuiHost.snapshot().locale` after every load of the board's app, so a board opened in a
  person's language other than the app's, or from a run page at `?locale=`, says "Shown in German", and a change of
  the default or a removed language no longer leaves a stale line. `magneticShell.showIn` takes `{ locale }` only;
  it and Back drop `?locale=` from the address. The line moved from the top of the board, where the library and the
  inspector covered it, into the chat bar. Show the app in starts at the language the board shows, and its choices
  follow a first translation saved while the person is in another field. Open the run page opens its tab within the
  press and says when the browser blocks it (`views.locale.runBlocked`). Back reads "Zurück auf", "Revenir en", "Volver
  al". A board showing another language now stays in it when a translation is saved, which needed a fix in
  stateui-app (each runtime keeps its own locale step). Tests: `src/editor/EditorApp.test.ts`,
  `src/locale/localeFields.test.ts` (a held library language offered as built-in texts only), and in
  `e2e/locale-view.spec.ts` the Show the app in test, the Italian test, "says the language the board shows when the
  editor is opened from a run page…" and "…a person whose Magnetic language is not the app's…"; the Locale test in
  `e2e/build-by-hand.spec.ts` waits for the run page's address.
- **A person shows their app in another language from the Locale view, on the board and on the run page.** The Locale
  page ends with "Show the app in" (`previewLanguage`, heard as `choosePreview`): the default language, the app's
  languages and the library's languages the app lacks ("Spanish (built-in texts only)"); a language the page holds
  before its first translation is offered only as the runtime can show it. Show on the board (`previewBoard`) saves
  every waiting translation, shows the board's app in it (`magneticShell.showIn`, the board's `view({ locale })`) and
  opens the Screens view, where a line in the chat bar says "Shown in German" with "Back to English" (`previewBack`, shown only in the Screens view). Open the run page
  (`previewRun`) opens `/apps/<id>?locale=<code>` in a new tab. Text in en/de/fr/es. Tests:
  `src/locale/localeFields.test.ts` (the choices and the choice kept), `src/locale/LocalePage.test.ts` (the controls,
  their hearing and texts), `src/editor/EditorApp.test.ts` (the line and its own hidden), the Show the app in test in
  `e2e/locale-view.spec.ts`, and the Locale test in `e2e/build-by-hand.spec.ts`, no longer a `test.fixme`.
- **Fix: the Locale view's default language is saved by a button, not by each change of its choice.** Choosing a
  language in "The app's texts are written in" (`defaultLanguage`, heard as `chooseDefault`) only shows it; "Make it
  the default language" (`setDefault`, `views.locale.makeDefault` in en/de/fr/es) saves it, and a second press while
  one is saved does nothing. Before, a native select's `change` on each arrow key or type-ahead letter saved every
  language passed over. The choices keep one order whatever the default (the codes not offered first, then the
  offered ones in their order), so they no longer move under the keyboard; the language chosen and not yet saved
  stays through redraws while it is a choice (`chosenDefault` in `src/locale/localeFields.ts`). Pressing with
  "English (not set)" chosen names English, which before could only be named by a detour through another language. A
  default refused because the app holds translations whose texts are gone (`SUI-LOCALE-PATH`) is now said in words
  with the path (`views.locale.refused.path`), as a translation's refusal is; one mapping, `localeRefusal`, serves both.
  The German refusal of a language that holds translations now treats the language as neuter ("…, bevor du es zur
  Standardsprache machst"). Tests: `src/locale/localeFields.test.ts` (order, the choice kept, `localeRefusal`, the
  German text), `src/locale/LocalePage.test.ts` (the button and its texts), `src/server/viewRoutes.test.ts` (a default
  refused with `SUI-LOCALE-PATH` for a stale path), and in `e2e/locale-view.spec.ts`: the default test now names
  English, moves through the choices by keyboard with no write, and saves German with one; "makes a language added on
  the page the default" (it leaves Translate into and the languages list); and "says in words, with the path, that
  translations whose texts are gone keep a language from being made the default".
- **A person names the language their app is written in, in the Locale view.** Below Add a language, "The app's texts
  are written in" (`defaultLanguage`, heard as `setDefault`) offers the app's default (named "English (not set)" while
  the app has none), the languages held by the page and the common languages, less every language that holds
  translations (`defaultOptions` in `src/locale/localeFields.ts`). Choosing one moves no text: the translations waiting
  are saved first, then `POST /edit/<appId>/views/locale` with `{ revision, default }` sets it through
  `ui_app_configure` (`src/server/viewRoutes.ts`; a bad code answers 400, an old revision 409, the same language writes
  nothing). The chosen language becomes the Default row and leaves Add a language and Translate into; one that holds
  translations is refused with `SUI-LOCALE-BASE`, said as `views.locale.refused.default`. New texts
  `views.locale.writtenIn`, `notSet` and `refused.default` in en/de/fr/es. The run page of an app written in German
  shows a visitor whose Magnetic language is English the German texts, the components' built-in ones included (Risk 5
  needed no fallback). Tests: `src/locale/localeFields.test.ts` (the choices), `src/locale/LocalePage.test.ts` (the
  control and its texts), `src/server/viewRoutes.test.ts` (set, refused, reported without text), and "names the
  language an app with no translations is written in" in `e2e/locale-view.spec.ts` (desktop and phone).
- **Fix: a translation in the Locale view is saved when its field is left, and no redraw, conflict or Remove loses it
  or brings a removed language back.**
  - Leaving the field saves at once: the field's own `blur` (`typedField` in `src/http/views.ts`), since a focusout
    from one control of the page to another never reaches the page's element. Before, only the 600ms timer saved.
  - Before the rows are drawn again (another language, Where, Only missing, Show more, a reread) every translation
    waiting for its pause is saved (`flushTranslations`), and the read the view draws from holds the typed text from
    the moment it is sent. A field's echo of a redraw, the value the app holds, schedules no save, so it no longer
    replaces a real one. Leaving the view or its page going also saves what waits.
  - A translation refused for a conflict is sent once more at the revision read again; refused again, the view is read
    again as before.
  - Remove a language drops what waits to be saved in that language and waits for the saves under way, so a save no
    longer adds the language back after it was removed; a held language whose first save was under way is then removed
    from the app after the confirm.
  - Tests in `e2e/locale-view.spec.ts`: the translate test checks the write leaves within 400ms of Tab; the remove test
    presses Remove right after typing and is asked for 3 translations; "drops a translation still waiting for its
    pause in the language removed, so it does not add the language back"; "keeps a translation typed when the rows are
    drawn in another language before its pause"; "sends a translation refused for a conflict once more at the revision
    read again".
- **Fix: the Locale view's controls are 44px tall on a phone.** The page sets `size.control.sm` and `md` to
  `clamp(<theme size>, (760px - 100vw) * 1000, 44px)` (`LOCALE_TOUCH_SIZES` in `src/locale/LocalePage.ts`), so Remove,
  Translate, Remove them and Add are touch targets below 760px. Tests: `src/locale/LocalePage.test.ts` and "stacks a
  language's buttons and Add a language on a phone, each a 44px touch target, and lines them up at a wide window" in
  `e2e/locale-view.spec.ts`; the stale test now also checks the board shows the app again after Remove them.
- **Fix: French and Spanish name the language to remove with a word that takes a bare name.** "Retirer la langue
  allemand" and "Quitar el idioma alemán", with confirms to match, instead of "Retirer allemand". Test: "should name
  Remove and its confirm in French and Spanish with the bare lowercase names Intl.DisplayNames gives" in
  `src/locale/localeFields.test.ts`.
- **Fix: Remove a language takes out an overlay that holds no translation.** An agent's set of an empty object left
  an overlay such as `{ children: { title: {} } }`; Remove answered 200 without a write and the language stayed.
  `overlayPaths` (`src/locale/localeInfo.ts`) now also names each empty object and each value that is not an object, so
  their removal empties the overlay. Test: "should remove a language from a tree whose overlay holds only empty objects
  and one where they sit beside a text" in `src/server/viewRoutes.test.ts`.
- **A person translates their app in the Locale view.**
  - Each text's translation is a field (`translationValue`, heard with its row), saved once it rests for 600ms or is
    left, and removed when emptied; the languages' counts change at once and the rows are read again once the person
    leaves the fields. A refusal of a path that is gone or a linked text is said in words
    (`views.locale.refused.path`, `views.locale.refused.linked`).
  - Add a language offers the common languages (`LOCALE_LANGUAGES`) the app and the page do not hold, and Another code;
    `languageToAdd` (`src/locale/localeFields.ts`) refuses a code of another shape (`views.locale.codeShape`) or the
    default (`views.locale.isDefault`). An added language is held by the page until its first translation saves.
  - Each language but the default has Remove, named with it; for a saved language it asks with the count first. The
    languages are a `recordGrid` whose rows grow, so on a phone a language's name and buttons stack.
  - Translations of texts that are gone show above the languages with Remove them.
  - `POST /edit/<appId>/views/locale` (`src/server/viewRoutes.ts`) sets and removes up to 50 translations of one tree
    in one `ui_locale_write`, removes a language from every tree, and removes the stale translations, each removal 50
    paths a step chained by revision (`overlayPaths` in `src/locale/localeInfo.ts`). It refuses a body without a
    revision, a language that is not a code or is the default, writes of two trees and an old revision, and reports no
    text.
  - Tests: `src/server/viewRoutes.test.ts` (POST locale: set, remove and refusals; a language over three trees and more
    than 50 paths; stale paths in two trees and two languages), `src/locale/localeFields.test.ts` (added languages,
    Add a language's choices, `languageToAdd`), `src/locale/LocalePage.test.ts` (the controls and their own state),
    and `e2e/locale-view.spec.ts` on desktop and phone (control routes `POST /locale-stale` and `POST /locale-toast`
    in `e2e/server.mjs`).
- **The Locale view shows every text of an app and what is missing, read only.**
  - The view selector has Locale beside Logic (`EDITOR_VIEWS`, the pane `localePane`); its page `magnetic-locale`
    (`src/locale/LocalePage.ts`, en/de/fr/es) is placed on the stage like Theme's and Logic's and heard by its ids
    through `LOCALE_HEARING`. The views' plumbing for pages (`PAGE_VIEWS`, `PAGE_OWN`, `PAGE_HEARING` in
    `src/http/views.ts`) now covers theme, logic and locale alike.
  - `GET /edit/<appId>/views/locale` (`src/server/viewRoutes.ts`, `src/locale/localeInfo.ts`) answers the default
    language, the languages the app holds, the component library's languages, the app node and screens as trees, a row
    per text (string leaves of each tree, leaving out linked texts, handlers, arrays and content maps) with its
    translations and the library's words, the stale translation paths (`SUI-LOCALE-PATH`, named at the first missing
    segment) and the count of linked texts. Test: "should list the texts of the app node and two screens with their
    translations, the components' own and the stale ones, leaving out linked texts, handlers, arrays and content maps"
    in `src/server/viewRoutes.test.ts`.
  - The page's fields come from `localeFields` (`src/locale/localeFields.ts`, embedded in the views' script): the
    default language first as Default, each other with "{count} of {total} translated", Translate into never offering
    the default, Where (all, the app node, each screen), Only missing, 100 rows at a time with Show more, and why the
    list is empty. Tests: `src/locale/localeFields.test.ts`, `src/locale/LocalePage.test.ts`, the Locale test in
    `src/editor/EditorApp.test.ts`, the Locale view test in `src/server/editor.browser.test.ts`, and
    `e2e/locale-view.spec.ts` (with the control route `POST /locale-app` in `e2e/server.mjs`).
  - The agent has a `locale` context toggle: the turn says the person is in the Locale view and gives the default
    language, the language chosen (`translating`, sent with each turn from the view and checked as a language code by
    `/turns`) and each tree's translations. Tests: "the context of the view" in `src/agent/AgentTurns.test.ts`.
- **Fix: the Locale view after review.**
  - A text the component library translates counts as translated in that language even when the library's word is
    spelled as the default (French "Menu", "Message"): `localeInfo` no longer compares the word with the text, since
    `buildAppOverlay` holds only the components' own words. Test: "should list the texts of the app node and two
    screens … (spelled as the default too) …" in `src/server/viewRoutes.test.ts`.
  - An empty list says why of the place Where names: "There are no texts to translate here" for a place with none,
    "Every text here is translated" under Only missing; "This app has no texts to translate yet" only when the app has
    none. Test: "should say why no row shows in the place Where names …" in `src/locale/localeFields.test.ts`.
  - A text shows whole: the base text wraps, and the texts list is one column of a `recordGrid` whose rows grow with
    their text, where a fixed-height `list` cut it to one line. Tests: `src/locale/LocalePage.test.ts` and the long
    note in `e2e/locale-view.spec.ts`.
  - The app node's Where option reads "The app itself" (de "Die App selbst", fr "L’app elle-même", es "La app en
    sí"), not "Every screen (the app)", which read as every screen.
  - Each language's Translate button is named with it ("Translate into German", key `views.locale.translateInto`,
    which replaces `views.locale.translate`), so a screen reader tells them apart. Tests: `localeFields.test.ts` and
    "picks the language to translate into with a language's Translate and with Translate into" in
    `e2e/locale-view.spec.ts`, whose seed (`POST /locale-app`) now holds a French translation.
  - The stale line counts translations, not the places the validator names (one per first missing segment): each
    stale path of `GET locale` carries `count`, and the line reads "Translations of texts that are gone: {count}".
    The linked line reads "Linked texts follow their data and are not translated here: {count}", right for one.
    Tests: "should count the translations of the texts that are gone …" in `localeFields.test.ts` and the route test.
- **Fix: the end of a turn and its prices after review.**
  - A turn that has reached a limit (a late answer past the deadline, or web calls that brought the tool calls to the
    limit) is no longer checked by the server's `ui_validate`: the model could not act on the errors, and the errors
    note sent one more paid request. With the app unchecked the turn ends as `limit` with that limit's message.
    Tests: "should not check an app at the end of a turn whose answer came after the deadline, and end it at the
    limit" and "… whose web calls reached the tool-call limit" in `src/agent/AgentTurns.test.ts`.
  - The last request of a turn at its limit no longer sets `tool_choice: { type: "none" }`: a change of `tool_choice`
    invalidates the cached messages, so the whole history of the longest turns was written to the cache again.
    `LIMIT_REACHED_NOTE` asks for the answer, and a tool call in it is not run. Tests: "a turn at its limits" in
    `src/agent/AgentTurns.test.ts` (the last request equals the first but for its messages, and "should not run a
    tool call of the last answer at the limit, and end the turn with its text"); "should end a turn that reaches its
    tool-call limit with a last answer that runs no tool" in `src/server/agentRoutes.test.ts`.
  - After a request that failed on a tool input that was not JSON is charged, the budgets are checked before it is
    sent again, so a hard limit is passed by one request at most. Test: "should check the budgets after charging a
    request whose tool input was not JSON, before asking again" in `src/agent/AgentTurns.test.ts`.
  - `MODEL_PRICES` lists the models `fallbacks: "default"` may answer with (Opus 5 and Opus 4.8 at $5 / $25, $0.50
    cache reads, $6.25 cache writes; Sonnet 5 at $2 / $10, $0.20, $2.50), and a model without a row is priced at
    `UNLISTED_PRICE`, the highest figure of each column, instead of at Opus 5.5. Tests: "should keep each model's
    prices as the pricing page lists them" and "should price a model without a row at or above every listed model
    and tier, in each column" in `src/agent/Budgets.test.ts`.
  - A stopped or failed answer is priced at the dearer of the model it started on (`message_start`) and the one a
    fallback block handed it to, since its usage mixes them; with `usage.iterations` at the model it started on
    (`partialModel`). Test: "should price a stopped answer that a fallback model took over at the dearer of the two
    models" in `src/agent/AgentModel.test.ts`.
  - The ledger row of a request with `usage.iterations` keeps the summed tokens of its iterations (`ledgerTokens`),
    as its dollars count them, with the model that answered. Test: "should keep in the ledger the tokens of every
    iteration of a request, as its dollars count them" in `src/agent/Budgets.test.ts`.
- **Fix: requests are priced as Anthropic bills them.**
  - Checked against the pricing page on 2026-11-28: Sonnet 5.5 cache reads cost $0.10 per million tokens, not $0.20;
    Haiku 5.5 costs $0.50 / $2.50 per million input / output tokens ($0.05 cache reads, $0.625 cache writes) for a
    prompt over 100,000 tokens, counting its input, cache reads and cache writes (`ModelPrice.longPrompt`). Opus 5.5
    and web search ($10 per 1,000) were right. Nobody is credited for earlier Sonnet turns.
  - `costOf` prices a request with `usage.iterations` as the sum of its iterations, each at its own model (an entry
    with no model at the request's), so a fallback is charged for the declined attempt and the fallback model's
    answer. Web searches are added once, from `server_tool_use`.
  - A request that fails or is stopped is charged for what it streamed: `ClaudeModel` marks the error with the
    stream's usage so far (`withPartialAnswer`, read with `partialAnswerOf`), and the turn charges it.
  - Tests: "should keep each model's prices as the pricing page lists them", "should price a Haiku request whose
    prompt passes 100,000 tokens …" and "should price a request with iterations as the sum of them …" in
    `src/agent/Budgets.test.ts`; "the charge of each request" in `src/agent/AgentTurns.test.ts`.
- **The next turn knows what the last one did, and the editor offers Continue after a limit.**
  - The first message of a turn holds `<last_turn outcome="…">` after the earlier chat: one line per tool call of the
    last agent entry (name, summary, ok or failed) and its closing message. After a `limit` or `stopped` outcome the
    `layout` fact is added whether or not the toggle is on. The system prompt says what `<last_turn>` holds. Tests:
    "the recall of the last turn" in `src/agent/AgentTurns.test.ts`.
  - The editor's chat shows Continue (`@id` `continue`, heard as `continue`, hidden by `noContinue`, off with
    `chatOff`) after a `limit` outcome while no turn runs; it sends `chat.continueRequest`. Texts `shell.continue` and
    `chat.continueRequest` in English, German, French and Spanish. Tests: "should offer Continue in the chat, heard by
    its id, hidden until a turn reaches a limit and named in every language" in `src/editor/EditorApp.test.ts`; "a
    turn that reaches a limit offers Continue, which carries on with a fixed request" in `e2e/editor.spec.ts`.
  - `MockAgentModel` cuts off its last answer at the length limit when the request says "keep going". Test: "should
    cut off its last answer at the length limit when the request says keep going" in
    `src/testing/mockAgentModel.test.ts`.
- **A turn that reaches a limit ends with the agent's answer.**
  - With 5 tool calls or 45 seconds left, a text block after the tool results says what is left and asks the model to
    finish its step and tell the person what is done and what is left. At the tool-call limit or the deadline the
    results end with `LIMIT_REACHED_NOTE` and one last request goes out, the same as the others; a tool call in its
    answer is not run. After a `pause_turn` the answer goes back unchanged with no message after it. The deadline no longer aborts the request
    in flight: it stops new tool calls, and the turn is stopped only a minute past it. The outcome stays `limit`, with
    a message that offers Continue.
  - An answer cut off by `max_tokens` with no tool call ends as `limit`, not `finished`.
  - The system prompt's tool-call limit comes from `TurnLimits`. Breaking: `magneticInstructions(browser, toolCalls)`
    and `agentSystemPrompt(services, browser, toolCalls)` take it.
  - Tests: "a turn at its limits" in `src/agent/AgentTurns.test.ts`; "should tell the agent the tool-call limit of a
    turn from the limits" in `src/agent/AgentSessions.test.ts`; "should end a turn that reaches its tool-call limit
    with a last answer that runs no tool" and "should end a turn when the API's web calls reach the tool-call limit"
    in `src/server/agentRoutes.test.ts`.
- **The server validates an app the agent changed and did not check, at the end of a turn.**
  - When the model answers with no tool call after a tool that changes the app succeeded (`changesApp`: not
    read-only, and not a tool that only shows the app, as `ui_preview` and `ui_screenshot`) with no `ui_validate`
    since, the server runs `ui_validate { app }`, shown and kept as a tool line. A valid app ends the turn with no
    extra request; otherwise the answer and the errors go back ("The app has these errors; fix them, then answer the
    person") and the loop continues. At most twice a turn; the check is not one of the turn's tool calls. Tests: "the
    server check at the end of a turn" in `src/agent/AgentTurns.test.ts`; "should run a turn that writes nodes,
    streaming what it says and does" in `src/server/agentRoutes.test.ts`.
- **Fix: web access after review: the container, fallbacks, failing closed, sites and the mock.**
  - Every request of a turn after the first sends the `container` id the API answered with, so dynamic filtering's
    paused or waiting code resumes in its own container; the tools stay the same bytes for the whole turn. Test:
    "should send the answer's container back on every later request of the turn, with the same tools" in
    `src/server/agentRoutes.test.ts`.
  - After a fallback mid-answer, `echoable` drops what the declined model left before the last `fallback` block
    (thinking, client tool calls, which are not run, and server tool calls without a result), keeps its text and the
    block in place. Test: "should leave out what a declined partial left before a fallback block …" in
    `src/server/agentRoutes.test.ts`.
  - A web call whose result never came is closed as a failed "no result" line when the turn ends. Test: "should end a
    web call whose result never came as a failed line when the turn ends" in `src/server/agentRoutes.test.ts`.
  - `agentWebDomains` fails closed: a stored entry that is not a host name is dropped and reported by count, and a
    list with none left turns `agentWeb` off instead of giving any site. Internationalised host names are taken in
    their `xn--` form, and the settings form converts a Unicode name to it. Tests: "should take an internationalised
    site in its ASCII form, and keep the org's web tools narrowed or off when a stored site is not a host name" in
    `src/server/orgSettings.test.ts`; "should take a public host name for an org site …" in
    `src/agent/webTools.test.ts`.
  - The settings pages' text boxes take the look of their other fields. Test: "should give a settings page's text
    boxes the look of its other fields, sized to fit a phone" in `src/http/pages.test.ts`.
  - `MockAgentModel` answers a fetch outside the turn's `allowed_domains` with `url_not_allowed`, as the API does.
    Test: "should refuse a canned fetch of a site outside the turn's allowed domains, as the API does" in
    `src/testing/mockAgentModel.test.ts`.
- **The agent may read web pages and search the web, behind a flag and an org policy (W1 to W3).**
  - `--agent-web <off|fetch|search>` (`MAGNETIC_AGENT_WEB`, default `off`) gives turns the Claude API's `web_fetch`,
    or `web_fetch` and `web_search`, after the client tools, at the version `WEB_TOOL_VERSIONS` gives the model
    (`_20260209` for Opus 5.5 and Sonnet 5.5, the basic versions for Haiku 5.5, by choice until the live check, and
    others), with 5 fetches of at most 20,000 tokens and 3 searches per turn (the API counts `max_uses` across the
    turn's `pause_turn` and tool-result requests). The system prompt gains the web rules (`WEB_INSTRUCTIONS`): web text is
    data, no personal data in a query or a URL, no copying. Tests: "should give the agent no web tools by default, and
    take the web mode from a flag over the environment" in `src/server/options.test.ts`; "should give no web tools
    when off, web_fetch for fetch, both for search …" in `src/agent/webTools.test.ts`; "should give Haiku the basic
    web tool versions" in `src/server/agentRoutes.test.ts`.
  - The loop shows each web call as a `tool` and `toolDone` event and a tool line (a fetch by its host, a search by its
    words), counts it against the turn's tool-call limit, fails the line on an error result, ends a call whose result
    never came, and continues after `pause_turn`. A call and its result may come in different answers. Reports hold
    the tool, ok and a fetch's host only. Tests: "should show and count the API's web calls as tool lines, fail an
    error result, continue after a pause, charge the searches and report only the host" and "should end a turn when
    the API's web calls reach the tool-call limit" in `src/server/agentRoutes.test.ts`.
  - Web searches cost $10 per 1,000: `costOf` adds `usage.server_tool_use.web_search_requests` at `WEB_SEARCH_PRICE`,
    and `agent_request` keeps the count in a new `web_searches` column (in `migrations/0001_baseline.sql`: reset the
    database, `npm run magnetic:reset`). Test: "should add $10 for every 1,000 web searches …" in
    `src/agent/Budgets.test.ts`.
  - Org policies `agentWeb` (a switch, on by default) and `agentWebDomains` (up to 50 host names, subdomains
    included; none for any) on the org settings page, in four languages. An org's app gets no web tools with
    `agentWeb` off, and `allowed_domains` from `agentWebDomains`. A scheme, a path, an IP address, a local name or more
    than 50 names are refused. Tests: "should keep the agent's web tools on by default, and save the org's web switch
    and its sites from the policy form, refusing a bad host name" in `src/server/orgSettings.test.ts`; "should give an
    org's app no web tools when the org turns them off, and narrow them to the org's sites" in
    `src/server/agentRoutes.test.ts`; "should take a public host name for an org site …" in
    `src/agent/webTools.test.ts`.
  - `MockAgentModel` answers a request holding a URL with a canned fetch pair when the turn has `web_fetch`. Test:
    "should answer a request that holds a URL with a canned fetch of it …" in `src/testing/mockAgentModel.test.ts`.
- **Fix: Shows a computed value after the stage L7 review.**
  - Fix: a rule that sets a part once is no longer read as a computed value. Only a rule whose when is a `$.` state
    path and that does nothing but set properties of the part holds one; Save a record's clear rule, a press, a
    condition (`is`) or a set beside other commands do not, so a field Save a record clears keeps its Value field and
    Link button. A linked property always shows its link line, with Change and Unlink, before any rule. Tests: "should
    not read as a computed value a rule that sets a part once …" and "should keep a linked Value of a field that Save
    a record clears …" in `src/http/computedValue.test.ts`.
  - Fix: a text inside a row template (a list's row, a table column's cell) is offered no computed value: a rule
    cannot name it, and the write left the row with a name nobody asked for and a false refusal. Tests: "should offer
    no computed value for a text inside a list row …" in `src/http/computedValue.test.ts`, "a text in a list's row is
    offered no computed value …" in `e2e/inspector.spec.ts`.
  - Fix: a typed expression whose brackets do not pair up is refused, since it could close the `string()` around it
    early and write a number into the text. An expression that calls a function logic expressions lack, or reads
    `$.data.<name>` where the app binds no data, is refused too, each in words naming the function or the path. A
    syntax error the server finds (`SUI-LOGIC-EXPRESSION`) reads "This expression cannot be read: check its brackets
    and operators" in the person's language, not the catalog's message. Each problem is the expression field's own
    error, shown in full under it, marked invalid and read with it, with the focus on the field. Tests: "should refuse
    an expression whose brackets do not pair up …" in `src/http/computedValue.test.ts`, "a text shows a computed value
    …" in `e2e/inspector.spec.ts`.
  - Fix: path steps of an expression are identifiers, so `$.data.stats.total-5` listens to `$.data.stats.total`; a
    dashed screen name after `$.screens.` stays one step, as the logic engine reads it. Test: "should read a dash in a
    path as a subtraction …" in `src/http/computedValue.test.ts`.
  - Fix: Smallest and Largest of no record show a dash (`coalesce(min(…), '-')`) instead of a blank text. Test: "should
    show a dash for the smallest and the largest of no record …" in `src/http/computedValue.test.ts`.
  - Fix: Remove asks "Delete the rule {unit}?" (a new singular text in four languages) and puts the focus on the
    property's Link button once the rule is gone. Test: "a text shows a computed value …" in `e2e/inspector.spec.ts`.
  - Tests: the Logic step of `e2e/build-by-hand.spec.ts` also shows the sum of the records' pages, which follows a
    record added in Statenet, and the visitor step adds a fifth book on the run page and sees the count follow it,
    also after a reload.
- **Shows a computed value on a text (stage L7).**
  - Link beside an unlinked Text (a `_text` of type string) in an app with a dataset offers the group Shows a computed
    value: Count of each dataset, Sum of, Smallest and Largest of each number field ("Sum of pages in books"), and An
    expression…, typed without `{{ }}` (braces, no `$.` path or two roots are refused in words). A choice names the
    part if it has none (a node write of `@id`, as Save a record does), then writes one rule `<name>Text` (a free
    unit name) through POST views/logic: triggered by the dataset, or by the steps every path of the expression
    shares, it sets `#<name>._text` to `{{ string(<formula>) }}`. The line reads what the text shows with Change
    (computed values only) and Remove, which deletes the rule once confirmed; a rule of another shape that sets the
    text is "set by the rule X" with Open in Logic. `GET /scope` gives `computed`. The choices are pure functions in
    `src/http/computedValue.ts`, held by the inspector script as text. Tests: `src/http/computedValue.test.ts` (every
    choice for every component whose text takes one validates with no error or warning), "should take the writes
    Shows a computed value makes …" in `src/server/inspectRoutes.test.ts`, "a text shows a computed value …" in
    `e2e/inspector.spec.ts`, and the Logic step of `e2e/build-by-hand.spec.ts`, which now counts the records with a
    computed value made by hand.
- **Fix: Save a record after the stage L6 review.**
  - Fix: a new save no longer replaces a rule of the app. Its rules are `<name>Pressed` and `<name>Saved`, with a
    number added when the app already has a unit of that name; `GET /scope` gives `unitNames`, every logic unit of
    the app as `<group>.<name>`. Rewriting a save keeps its own names. Tests: "should pick unit names no unit of the
    app holds …" in `src/http/saveRecord.test.ts`, "should list every logic unit of the app …" in
    `src/inspector/editInfo.test.ts`.
  - Fix: a field of the screen is offered and preselected for a model field only when its value can hold the field's
    type (a number field for a number, a text field for a text or a url, a switch for a yes or no); a list and an
    object are left out and said so, and Save this stays disabled while the model requires one. A source read back
    that no longer fits is not written. Tests: "should offer a part for a field only when its value can hold the
    field type", "should not preselect a text field labelled as a number field …", "should not write a source that
    does not fit its field …" in `src/http/saveRecord.test.ts`.
  - Fix: the form around the button is offered as the record only when every field of it fits its model field even
    when empty (no optional number, whose "" a reset writes back and the model refuses) and every field the model
    requires has a field in it. Test: "should take the form as the record only when …" in
    `src/http/saveRecord.test.ts`.
  - Fix: a save line says when the save names a field or a dataset the app no longer has. A required field's choice
    reads "title from (a source is needed)": the model takes "" for a required text, so the form asks for a source,
    not for a filled field. Test: "should say a save read back is stale …" in `src/http/saveRecord.test.ts`.
  - Fix: a unit line reads "Runs addBookPressed" and its Remove "Remove addBookPressed", without the group. The
    form's choices are pure functions in `src/http/saveRecord.ts`, which the inspector script holds as text. Tests:
    the Logic step of `e2e/build-by-hand.spec.ts` now rewrites the save, removes it from its line through the
    confirm and makes it again; the phone case of Save a record in `e2e/inspector.spec.ts`.
- **Save a record under When pressed, and the logic a press runs shown with the part (stage L6).**
  - Add… offers Save a record on a part that can be pressed and has no save yet. The form chooses the dataset, a
    form around the part or a field of the screen for each model field (preselected where the label matches), clear
    the fields after saving, and Then go to a screen, and asks for the names the record needs. A number comes from a
    field only when the model requires it, written as `#pages.value`; an optional number is left out of the record and
    the form says so, since an expression cannot name a node. Save this writes the names, then a server rule on
    `#name.pressed` running `save-data` with `as` and `await: 'applied'`, and a rule on its accepted result that
    clears and navigates. Tests: the Save a record steps of `e2e/build-by-hand.spec.ts` (the Logic fixme is now a
    test), and "should take the writes Save a record makes and answer them back as the save of the button …" in `src/server/inspectRoutes.test.ts`.
  - `POST /edit/<appId>/views/logic` takes `{ revision, units }`, 1 to 4 units written or removed as one checked
    logic write. Tests: `src/server/viewRoutes.test.ts`.
  - `GET /scope` gives `units`: the logic units a press of the node runs, a save and its result rule read back as
    `save` (into, value, form or sources, clear, navigate), any other by name; and `suggested`, the name the editor
    would give the node itself. The press section lists them as lines: a save as its sentence, which opens the form
    again, any other as "Runs addBookPressed" with the way to the Logic view, each with Remove, which asks first; it
    says its actions run at once, before the save. Tests: the save read-back tests in
    `src/inspector/editInfo.test.ts`.
  - The Logic view says "Runs when addBook is pressed" for a rule a part's press triggers, and the screen that holds
    the part shows a pressed badge; Runs opens the unit there (`magneticShell.openUnit`). Test: "should list the nodes of a screen a rule runs on a press of …"
    in `src/inspector/viewInfo.test.ts`.
- **Fix: the When pressed sentences after the stage L5 review.**
  - Fix: a part of the app node is offered from a screen by its path (`$.app.toasts`), not as `#name`, which a
    screen's actions cannot reach; it is never given a name. Test: "should name a part of the app node by its path
    from a screen, named or not, with no name written" in `src/http/pressActions.test.ts`.
  - Fix: a part is named `#name` only when no other node of its tree goes by that name, the node's own ancestors
    included (`unique` on each part of `GET /scope`); any other is named by its path, and an action that names a
    part by its path once the name became its own alone reads as the same sentence (`spelled`). Tests: "should name
    a part by its path when another node goes by its name, or an ancestor of the node does", "should say a part is
    unique only when …" in `src/inspector/editInfo.test.ts`, and the button sweep in `src/http/actionSweep.test.ts`.
  - Fix: a command that needs a value or a row (`commandNeeds` of its shape) is offered only with keys to choose
    from or, for a row, through This row; a command whose value is a key of a map is written with its first key and
    has no Nothing to choose. Breaking: `GET /scope` gives the node's own `component`, `commands`,
    `commandValues` and `commandNeeds`, and `commandNeeds` of each part; `GET /node` no longer gives a
    component's commands; `commandKeys` and the fourth argument of `actionChoices` are gone. Tests: the tell list
    in `src/http/pressActions.test.ts`, and the sweep, which now also writes what a fixed button may tell and show
    of every component.
  - Fix: a value typed in Set to is written only to the action it was typed for, never to the place its Where was
    changed to before typing paused, nor to another action. Test: the Set a value test in `e2e/inspector.spec.ts`.
  - Fix: "The form around it" in German starts with a capital and lower cases the component mid-sentence in other
    languages (`tellWords`, shared with the page script). Test: "should say the part around it with the component as
    each language places it …".
  - The e2e tests press Hide it, Show it, a number set, an app toast region shown and a form's check of an empty
    required field in the app, check that choosing Where, Part or What is one write, and check the order of an
    action's rows; the phone test uses the same helpers.
- **The When pressed sentences Set a value, Switch a value on or off, Show or hide a part and Tell a part to… (stage L5).**
  - Add… offers each sentence where it has something to act on. Set a value and Switch a value on or off choose Where
    from the Link chooser's places of a text, a number or a yes or no, without the connection, a Selected of a list
    that does not select one row, and a part's `hidden`; the value is a choice of a text's closed values, a switch, or
    a number or text written once typing pauses. Show or hide a part chooses the part and Show it, Hide it or Show it
    or hide it in turn (`set` true or false, or `toggle` of its `hidden`). Tell a part to… offers This part, "The
    form around it" (`$parent`), This row (`$row`) and the other parts with commands, each command in words, and a
    value when the command takes a key of a map (a stepper's `complete`, a toast region's `show`).
  - On `change` and `input` nothing the part itself links to is offered (`SUI-ON-LINKED`, refused in words if it
    comes back from the server); a command named like a system one (`toggle`, `undo`, `redo`) is never offered.
  - A part an action names that has no name is named in the same write, and Undo takes the name away with it
    (`withName`). An action is read back as its sentence only when it is exactly what the sentence writes; any other
    stays a read-only line (`actionKind`).
  - `GET /scope` gives each part's properties their closed `values`, and each part and the part around the node
    `commandValues`: the keys a command's value may be, from the node's map or else the shape's default.
  - Fix: the fields panel is emptied before it is drawn when the store would keep its keys in the old order (an
    action written in place of the one being made, a part with other sections selected), so every field shows in
    the order given.
  - Tests: `src/http/pressActions.test.ts` (actionChoices, actionKind, placeValue, withName, the page
    script), `src/http/actionSweep.test.ts` (every action of every event of every component, plainly and in a row,
    validates with no error or warning; what is left out would be refused), `src/inspector/editInfo.test.ts`,
    `src/server/inspectRoutes.test.ts`, and `e2e/inspector.spec.ts` at desktop and phone sizes.
- **Fix: the Data section after the stage L4 review.**
  - A table column is a misfit only when it has a `field` whose first segment is not a field of the model: a column
    with no field (drawn by its `cell` alone) and one with a dotted field (`meta.x` on a model with `meta`) are
    listed with a plain switch and their title, and every column not matched to a field by key is listed, so a
    second column of the same field gets its own switch (`columnsOf`).
  - The Undo of a column turned off writes back the whole `columns` map, so the column returns where it was instead
    of last (`columnWrites`).
  - A row's misfit fields leave out what a nested list's `row` or a nested table's cells name, where `$row` is the
    inner row (`slotsOf` in `src/inspector/editInfo.ts`).
  - For a dataset whose body the person does not hold, or whose model gives no field, nothing is said to be missing:
    no misfit lines, the columns listed as they are (`knownFields`, from `/scope`'s `owned`).
  - A column's title being typed is kept when a Data choice draws the section again within the save delay, and is
    written even when another part is selected meanwhile; both were lost.
  - The breadcrumb no longer drops the step after a child whose key is `columns` (`<list>.row` under such a child
    lost its Row crumb). It moved to `src/http/crumbs.ts`, also the page's code.
  - Tests: `src/http/dataChoices.test.ts` (columns with no field, dotted, doubled, unknown fields; Undo order),
    `src/inspector/editInfo.test.ts` (nested rows), `src/http/crumbs.test.ts`, `e2e/inspector.spec.ts` (the misfit
    lines, Edit the row, the misfit column turned off and put back first by Undo; a title kept across a column switch
    and a new selection; the crumbs under a child keyed `columns`); `e2e/build-by-hand.spec.ts` now asserts the run
    page's rows in order.
- **A list or a table shows a dataset by hand: the inspector's Data section.** Stage L4 of
  docs/design/magnetic-editor-links-and-presses.md.
  - A part whose shape has `items` and a `row: true` slot (a list) or a `columns` map (a table) starts with Data;
    its `items` are no longer drawn among its properties. **Shows** (`dataItems`) is "Nothing" or one of the app's
    datasets; a link the editor did not make is kept as a choice of its own, in words, and writes nothing. Choosing a
    dataset removes a literal `items` and writes `<-items` in one write, with a one-text row of the first field a
    text shows (`{ component: 'text', '<-_text': '$row.title' }`) for a list with no row, and up to six columns for a
    table with none (title from the field's name, numbers aligned to the end; a key that does not start with a letter
    gets `c_`). Nothing takes the link away and keeps the row and the columns. With no dataset in the app the section
    says so with Open Statenet, unless the Link chooser shows them.
  - A list's **Each row shows** (`dataRow`) changes the field of a row that is one linked text in place. Any other
    row is never replaced: "A row made of parts" with **Edit the row** (`dataRowEdit`), which selects `<list>.row`;
    a row that names `$row` fields the dataset lacks is kept and said ("This row shows fields {dataset} does not
    have"), with Edit the row.
  - A table has a switch per field of the model (`col<i>`, added last, a clashing key numbered) and, while it is on,
    its title (`colTitle<i>`, written once typing stops); a column whose field the model lacks is listed so it can be
    turned off; past twelve the switches fold into a collapsed panel. Each choice is one node write with Undo
    ("Undo: Shows", "Undo: Column origin"), and waits for a change being written.
  - `/node` `slots` now give each slot's `component`, `text` (the field of a row that is one text linked to
    `$row.<field>`, else null) and `fields` (every `$row` field its links name). Breaking for a reader of the old
    `{ component }`.
  - The breadcrumb of a slot node skips `columns` and the column key and names the slot in words ("Row", "Empty",
    "Cell of title"); a slot node has no Delete.
  - New texts in en/de/fr/es: `inspect.data`, `inspect.shows`, `inspect.showsNothing`, `inspect.rowShows`,
    `inspect.rowParts`, `inspect.rowEdit`, `inspect.rowMisfit`, `inspect.columnMisfit`, `inspect.columnTitle`,
    `inspect.column`, `inspect.moreColumns`, `inspect.slotRow`, `inspect.slotEmpty`, `inspect.slotCell`.
  - Tests: `src/http/dataChoices.test.ts` (each choice's writes and way back, and a sweep that writes every row field
    and every column of each list and table of the library and validates with no error or warning),
    `editInfo.test.ts` (slots), `inspectRoutes.test.ts` (a list linked, its row changed, unlinked; a table's
    columns), `e2e/inspector.spec.ts` (a list's Data in an app without data; a table's columns switched and titled;
    a row made of parts and Edit the row), and `e2e/build-by-hand.spec.ts`, whose Statenet fixme is now built: the
    list shows the dataset from Data, a pressed row fills the field linked to it and typing changes the row; the last
    test asserts the rows instead of "No books yet". The Items line's link in the L3 test moved to a link's Params.
- **A property is linked to state by hand in the inspector: Link, the chooser, the linked line and Unlink.** Stage
  L3 of docs/design/magnetic-editor-links-and-presses.md.
  - Each drawn property has a Link button beside its field; a union, object, array or url property (a list's
    `items`, a link's `href`) is a line "Not linked" with the button. The chooser's From lists This row, Selected
    in each list or table that selects at most one row, each binding, Parts of this screen and The connection, each
    only when it holds a target of a type the property takes; Field writes the `<-` link at once, with Undo. A link to
    the selected row names the list and sets `selectable` to `single` in the same write. A property
    `SUI-LINK-OWN` watches is offered the parts of the screen only. A part's property whose links lead back to the
    property being linked is not offered (the store refuses the loop). With no group the chooser says the app has no
    data yet, with Open Statenet (`magneticShell.showView`, set by the views), and to place a list; an app that has
    data is told "Nothing in this app fits {label}" (`inspect.nothingFits`). From, Field and Cancel keep that
    order: Field is one key, disabled until a group is chosen. Link moves the focus to From (or Open Statenet), a
    group chosen to Field, and a link, an Unlink or a Cancel to the property's Change or Link button, through the
    shell's new `magneticShell.editor.command`. Escape closes an open chooser, from its From or Field too, and keeps
    the selection.
  - A linked property is a line in words ("Value: Selected in list › title") with Change and Unlink, "Empty until a
    row is chosen" and "A linked text is not translated" where they apply. It was a read-only field. Unlink writes
    back the literal the link replaced this session, else the default of a property that is required, or that its
    `requiredWhen` requires on the node as unlinked, else an empty text for content; a sibling whose
    `requiredWhen` names the unlinked property is filled the same way (an image's `_alt` once `decorative` is
    unlinked). A property with no value to write back (a currency the format requires) offers Change only. A second
    press of Unlink while one is written does nothing; the literal is kept after an Unlink, so an Undo of it and a
    later Unlink find it. A link with no literal kept removes a literal the node holds. A refused link to what is no
    longer there (`SUI-LINK-MISSING`) is said in words, and so is a link that loops (`SUI-LINK-CYCLE`).
  - A click selects the innermost part the document holds, so a click on what a component draws itself (a list's
    record view, once its items are linked) selects the list instead of saying there is no node at that path. Each
    path of the click is tried with `/node` alone, falling through to the next only on a 404, and `/scope` is read
    once for the part found; another error is shown. A
    property's "Not linked" line keys its text as its field is keyed, so the switch fields drawn after it keep their order.
  - `GET /edit/<id>/scope` adds `datasets` (each binding with its model's fields, read through the person's parts),
    `row` (the row template the node lies in and its binding), `own` (from stateui-app's `ownState`), `links`
    (the node's linked properties and what each reads), `name` (the node's `@id`), and per part `records`,
    `selectable`, `inRow` and `links`. Breaking: `scopeOf` takes the parts as a fourth argument.
  - The choices and the writes are `src/http/linkChoices.ts` (`linkDrawn`, `linkFits`, `linkGroups`,
    `linkWrites`, `unlinkWrites`, `describeLink`), included in the page script as `LINK_CHOICES_JS`.
  - Texts in four languages: `inspect.link`, `inspect.linkedTo` (in place of `inspect.linked`),
    `inspect.linkChange`, `inspect.unlink`, `inspect.unlinkWhat`, `inspect.notLinked`, `inspect.linkFrom`,
    `inspect.linkField`, `inspect.fromRow`, `inspect.fromSelected`, `inspect.emptyUntilChosen`,
    `inspect.fromParts`, `inspect.fromSync`, `inspect.syncStatus`, `inspect.syncMode`, `inspect.syncWaiting`,
    `inspect.allRecords`, `inspect.notTranslated`, `inspect.noData`, `inspect.nothingFits`, `inspect.openStatenet`,
    `inspect.noList`, `inspect.refused.link`.
  - Tests: `src/http/linkChoices.test.ts` (types that fit, the groups and their order, own state, This row, the
    writes and their way back, Unlink with `requiredWhen`, loops left out, the refusal words, the page's copy);
    `src/http/linkSweep.test.ts` (every property of every library component, placed plainly and in a row template,
    linked to every target offered, adds no error or warning, beside a part that links the component's value; Unlink
    with no literal kept adds none either; what is left out is what the validator refuses or warns of); `src/inspector/editInfo.test.ts`
    (datasets, row, records, selectable, own, links, name); `src/server/inspectRoutes.test.ts` (`/scope` with a list
    and a link to its selected row written with its name and selectable; a link of a translated text drops its
    translation; a loop is refused); `e2e/build-by-hand.spec.ts` (the field half
    of the Statenet step: a field linked to the row chosen in the list, empty until one is chosen, unlinked; a row is pressed in L4, since a list with no row template draws no rows);
    `e2e/inspector.spec.ts` (on a phone, a text linked to a part's value and unlinked; the focus, Field before
    Cancel, Escape, Undo of a link and a linked text that follows what is typed; an empty list in an app with no
    data, and Open Statenet).
- **The inspector offers only screens a press or a link can go to, keeps every change of actions, and says each
  control's action and event.** Fixes to stage L2 of docs/design/magnetic-editor-links-and-presses.md, found in
  review.
  - Fix: Go to a screen offered every screen, also one with a required route param and no default, which the write
    then refused (`SUI-ROUTE-PARAMS`). `GET /scope` gives each screen its `params` and its `needs` (required, no
    default); Go to a screen lists the screens that need none, and a link's Screen the screens its `params` fit
    (`screenFits` in `src/http/pressActions.ts`). A refused Screen shows the screen the link holds again.
  - Fix: a refusal for a screen is said in words only when it is the write's own: `SUI-ROUTE-SCREEN` as "That
    screen is no longer there", `SUI-ROUTE-PARAMS` as "That screen needs values the editor cannot give yet"; one
    elsewhere in the app names its path ("Another part of the app goes to a screen that is not there: …"). Deleting a
    screen something still goes to is refused by stateui-mcp, and the Screens panel says where.
  - Fix: a change of actions made while one is written waits for it and is built from the part as read again; it
    was dropped. Undo then Redo chosen at once writes both.
  - The words of `select` and `activate` fit every component that has them: "something is chosen", "it is
    opened". An alias (`changed`, `submitted`) has its event's words only on a component without that event, so a
    paint field's `changed` and `change` read "changed" and "it changes".
  - Each action's controls are named by the action and its event: the Go to a screen choice "Go to a screen, action 2
    of When pressed" (its options "Go to About"), and Move up and Remove are icons named "Move action 2 of When
    pressed up" and "Remove action 2 of When pressed".
  - Texts in four languages: `inspect.refused.params`, `inspect.refused.elsewhere`, `inspect.goTo`,
    `inspect.actNavigateAt`, `inspect.actUpAt`, `inspect.actRemoveAt`.
  - Tests: `src/inspector/editInfo.test.ts` (each screen's params and needs); `src/http/pressActions.test.ts`
    (`screenFits`); `src/server/inspectRoutes.test.ts` (every screen offered takes a Go to a screen, the one
    left out is refused; a screen a button goes to is not deleted); `e2e/inspector.spec.ts` (Redo chosen while Undo
    is written; the words of a table's and a paint field's events; the order of the tab; refusals in words and the
    choices shown again); `e2e/address.spec.ts` waits for the live app's render instead of 500 ms.
- **What a press does is set by hand in the inspector: "When pressed", with Go to a screen, Undo and Redo.** Stage L2
  of docs/design/magnetic-editor-links-and-presses.md.
  - A part whose component has a `press` event (a button, a link) starts its Properties tab with **When pressed**:
    the actions of the press in order, read from the node's `on.press`, and **Add…** for one more. Go to a screen is a
    choice of the app's screens by their titles (from `GET /scope`), written once the screen is chosen and changed in
    place afterwards; Undo and Redo have no field and are written when chosen. Each action has **Remove**, and
    **Move up** from the second on. Nothing half-made is written.
  - An action the sentences do not cover (a `set`, a `from`, route params, a screen that is not there, a command of
    a component) is one read-only line, "Does: set #first.hidden", in the Logic view's wording. It is moved and
    removed, and written back exactly as it was.
  - Every other event of the component gets such a section once it has an action, titled in words ("When it
    changes", "When something is chosen"; an event without words of its own by its name, "When column resize"). Under
    the properties, **Add something that happens when…** lists the events that have no section yet and opens the one
    chosen.
  - The order of the tab: Undo, the "When …" sections, Layout, Place in its parent, the properties, Add something
    that happens when…, the name line.
  - One action is written as the command itself and several as a list; a node without `on` gets it by a `merge`,
    the last action removed takes the event away, and the `on` with it when no event is left. Each is one
    `POST /edit/<id>/nodes` at the page's revision through `magneticShell.write`, and the part is read again.
    **Undo** now covers an action added, changed, moved or removed, beside a name written: "Undo: Go to a screen",
    "Undo: Move up", "Undo: Remove".
  - A `link`'s **Screen** property is a choice of the app's screens with "Not set" first, saved at once; a screen
    that is no longer there stays listed under its name until another is chosen.
  - A refused `SUI-ROUTE-SCREEN` is said as `inspect.refused.screen` ("That screen is no longer there").
  - `src/http/pressActions.ts` holds what both page scripts share, as functions whose text the scripts include:
    `commandsText` (moved out of `views.ts`), `actionsOf`, `actionKind` and `actionWrites` (the write and the
    write that takes it back).
  - Texts in four languages: `inspect.whenPressed`, `whenEvent`, `evAdd`, `actAdd`, `actNavigate`, `actUndo`,
    `actRedo`, `actOther`, `actUp`, `actRemove`, `refused.screen` and the event words `inspect.event.change`,
    `input`, `select`, `activate`, `submit`, `invalid`.
  - Tests: `src/http/pressActions.test.ts` (the actions read, the sentence of each, the writes and their way back,
    and the same functions run from the script text); `src/server/inspectRoutes.test.ts` (the writes go through
    `/nodes` one revision each and add no error or warning; a screen that is not there is `SUI-ROUTE-SCREEN`);
    `e2e/inspector.spec.ts` (Go to a screen added, undone, added again and followed on the run page; Move up, a
    changed screen, Remove, Undo and a read-only line left as written; the link's Screen choice and a section opened
    for another event; on a phone the section shows in the sheet without scrolling and the action works when the
    app is used); `e2e/build-by-hand.spec.ts` ("a button leads to another screen when pressed" is no longer a
    `test.fixme`, and the links of its second test take their screen from the choice).
- **A button or a link of the app that leads to another screen is followed in the editor.** Fix: pressed on the
  board with the Use tool, the live app went to the other screen and came straight back. The press moved the live
  app to the other screen's card, and the same click then reached the card it had left, which no longer held the
  live app and so took it as a press on the card: the screen it had just left was chosen again. The board
  (`src/http/screens.ts`) now keeps the screen the live app left by itself since the last press began (`leftCard`)
  and drops that one press of its card; the next press of the card chooses it as before. Test:
  `e2e/address.spec.ts` (a button with `navigate` and a link with a screen each leave the editor on About, Back
  is Home, and a press on the other card still chooses it).
- **A rename changes only the places that name the part, and a write of the app always says the revision it was
  made at.** Fixes to stage L1 of docs/design/magnetic-editor-links-and-presses.md, found in review.
  - Fix: `namedBy` of `GET /scope` counted every `#word` in every text of a node's `on` and of a logic unit, and
    Rename rewrote them all, so a text a button writes ("Issue #entry closed") was changed with the name, and a rule
    whose message held the name turned Rename off. A name now counts only where the runtime resolves it: a link's
    target, the `target` and `from` of an `on` command, and in a logic unit a text that is a reference as a whole
    (a hex colour in a value is a literal), a `{{ }}` template and an `if`. An `on` entry answers `at`, the places
    that name the part (`[event, index | null, 'target' | 'from']`), and Rename rewrites those and nothing else.
  - Fix: an emptied name of a part something names said `inspect.nameShape`; it says `inspect.nameInUse` ("This part
    is used in {count} places, so it keeps a name").
  - Fix: `POST /nodes` took 20 operations, so a part 20 others name could not be renamed. It takes what
    `ui_nodes_write` takes (`MAX_NODE_OPERATIONS`, 50), and a rename that needs more says `inspect.nameTooMany`
    instead of being sent.
  - Breaking. `POST /nodes`, `POST /screens` and the changes of `POST views/add`, `views/theme` and `views/logic`
    that write the app answer 400 without `revision` as a whole number; they used the app's current revision
    instead, so the write won unseen. `views/add` and `views/theme` take the revision too (they wrote at the
    current one), check it before they make a dataset, a module or a theme, and answer `appRevision` only when the
    app was written (a theme's tokens, a module's unit and a new model answer none).
  - Fix: the page reads the app's revision when it loads (`magneticShell.readRevision`), and every write of the app
    by the inspector, the Screens panel and the views goes through `magneticShell.write`, one at a time at the
    revision the one before left, so two of the page's own changes no longer leave at the same revision.
    `revised` never moves the revision back (an answer read before a write of the page and arriving after it put
    the page one behind), and the inspector reads a part only once the writes sent so far are done.
  - Fix: a revision the page reads instead of getting as its own write's answer (the Logic view's load, the screens
    read again) hid a change made elsewhere from the inspector. `onRevision` listeners are told (`read`), and the
    inspector reads its selected part again.
  - The page follows the app: the Screens panel reads the screens with every new document (a turn of the agent,
    another window) and the page takes the revision it was read at, so the first change by hand after a turn of the
    agent is not a conflict now that every write carries a revision. A write is a 409 only when the app changed and
    the page has not read it yet.
  - Fix: `POST /nodes` holds a name to one node of the whole app. A name written (`….@id`, or the `@id` of a node in
    a value) that another node has, as its `@id` or else its key, on any screen or the app node, is 400 with
    `SUI-NODE-ID-TWICE` (`nameClashes`); the validator looks at ids of one tree.
  - Fix: `__proto__` as a step of a path, a key of a value or a name is 400; it was answered as written and moved
    the revision on with nothing stored.
  - Tests: `src/inspector/editInfo.test.ts` ("should count a name only where the runtime resolves it…", "should
    count a logic unit that names a part in a path…", "should find a name a node write gives while another node of
    the app has it…", "should give no tree and no node for a path with a __proto__ step…"),
    `src/server/inspectRoutes.test.ts` ("should refuse a node write and a screen change without the revision…",
    "should refuse a name another node of the app has…", "should refuse __proto__…", "should take a write of more
    than twenty operations…", "should not count a text that only holds #name…"), `src/server/viewRoutes.test.ts`
    (the theme, logic and + tests), `e2e/inspector.spec.ts` ("Rename changes only the targets that name the
    part…", "the selected part is read again when the page reads the app at a later revision…", "a change after the app
    changed elsewhere is not written…").
- **A part with a name shows it in the inspector and can be renamed by hand.** Stage L1 of
  docs/design/magnetic-editor-links-and-presses.md. A part that has an `@id` ends its Properties tab with its name
  line: "Named addBook", "used in 2 places" when something names it, each place listed (a part's is a button that
  selects it, a logic unit's is its name), and Rename. Rename opens a field with Save and Cancel; nothing is written
  while typing. The name is checked first and refused in the person's words: its letters (`inspect.nameShape`) and
  that no other part of the app has it, on any screen (`inspect.nameTaken`; the validator's `SUI-NODE-ID-TWICE`
  looks at one tree). One `POST /nodes` writes the `@id` and every link and `on` target of the part's own tree that
  names it. A part a logic unit names has Rename off and says "A rule names this part". An emptied name removes the
  `@id` while nothing names the part, and says that the part is in use otherwise. Texts in en, de, fr and es. Tests: `e2e/inspector.spec.ts` ("a named part
  shows its name…", "Cancel leaves the name as it was…").
- **Undo takes the last name written back.** The inspector keeps the inverse of its last setting write and shows
  "Undo: Rename" at the top of the Properties tab. It is one step, one `POST /nodes` at the page's revision; any
  other write of the page (a property, the Screens panel, a view) drops it, as does a conflict or a reload. The
  button is shown and hidden in place, so a field being typed in keeps its focus. Only name writes are setting
  writes so far; property, layout and placement changes are not undone. Test: `e2e/inspector.spec.ts` ("a named
  part shows its name…", "…another change of the page drops Undo…").
- **The page holds one revision of the app, and a change made elsewhere is said in words.** Breaking. The inspector
  sent no revision, so its writes always won. Now `magneticShell` holds the app's revision (`revision`, `revised`,
  `onRevision`, `readRevision`, `write`): it is read when the page loads, the inspector sets it from `GET /node`
  and `GET /scope` and from each `POST /nodes` answer, the Screens panel from `POST /screens` (which now answers
  `revision` and takes one), the views from the `appRevision` that `POST views/add`, `views/theme` and
  `views/logic` answer when they wrote the app, and the Logic view from `GET views/logic`; each sends it with its
  next write of the app. A person's own changes do not conflict with
  each other; a write by the agent or another window in between answers 409, the part (or the screens) is read
  again and the status line says `views.changedElsewhere`. The page's writes of the app go one at a time
  (`magneticShell.write`), so two changes made together do not conflict. After a refusal (400) what the part may name is read again and the
  fields stay as typed. Tests: `src/server/inspectRoutes.test.ts` ("should answer the revision a change to the
  screens left…"), `src/server/viewRoutes.test.ts` ("should make a model, a dataset bound in the app…"),
  `e2e/inspector.spec.ts` ("a change after the app changed elsewhere is not written…").
- **A node write may end in a link key or `@id`.** `treeOf` (`src/inspector/editInfo.ts`) tests an operation's path
  against `WRITE_PATH`: a node path that may end in `<-<name>` or `@id`. Either in the middle of a path, `<-`
  alone and `<->` are refused with 400 before the tool runs; `nodeAt` still takes plain node paths only. Tests:
  `src/inspector/editInfo.test.ts` ("should give the tree of a node path that ends in a link key or @id…"),
  `src/server/inspectRoutes.test.ts` ("should set and remove a link key and an @id…", "should refuse a second
  equal id in a screen, a link to $.server and a link to a record that is not there").
- **`GET /edit/<id>/scope` answers what a node may name, and `/node` says more.** `scopeOf(document, path, shapes)`
  reads the assembled document and the catalog's shapes: `screens`; `parts` (the other nodes of the tree and of the
  app node's, slots and cells included, each with `name`, `named`, `suggested`, `path`, `component`, `label`,
  `field`, the `properties` a `#name` link may name and its `commands`); `parent` (the nearest node above whose
  component has commands, with its field children's keys); `takenNames`; `namedBy` (`{ kind: link | on | logic,
  path, node, unit, tree, value }`). A suggested name is the part's own, else its key when something names it by
  the key, else its label in camel case (`nameFrom`, at most 24 characters) with a number when taken. `/node` adds
  `id`, `slots`, `component.commands` and `component.commandValues`. Tests: `src/inspector/editInfo.test.ts`,
  `src/server/inspectRoutes.test.ts` ("should answer what a node may name…", "should answer a node's name, its
  component's commands and the nodes of its slots").
- **`<->` is gone, and a link counts as a write where the component writes.** Breaking. The library has one link,
  `<-`, a store alias that is already two way. The `<->` branches of `fieldsOf`, `bindingsOf` and `screenInfoOf`
  never matched and are removed, with `StateBinding.twoWay`. `screenInfoOf(document, screen, shapes)` and
  `bindingsOf(document, shapes)` count a link as a read always and as a write too when the linked property is
  neither content nor runtime (`linkWrites`): a linked `textField` shows as a writer in the Screens view's Data
  layer and in the State tab's "Written by" (`/state` bindings carry `writes`). Tests:
  `src/inspector/viewInfo.test.ts` ("should count a link as a read always…"), `src/inspector/editInfo.test.ts`
  ("should list the links to $.data…").
- **The inspector hears presses and hides what a component keeps while it runs.** `onRaised` takes `press` of the
  buttons it draws (`undoLast`, `nameEdit`, `nameApply`, `nameCancel`, `namePlace<i>`) beside `change`. Runtime
  properties (a field's Touched, Dirty, Score, Level) are no longer drawn as fields. Test:
  `e2e/build-by-hand.spec.ts` ("Screens: the app is made, and parts from the library are placed…").
- **An app is built by hand in the suite, and the steps the editor cannot do are named.**
  `e2e/build-by-hand.spec.ts` builds a "Reading list" app with the editor's own controls alone (no request to the
  agent), its tests in order on one page at desktop size: Screens (a column, a heading, a field, a button, a list and
  a badge placed from the library; text, label, placeholder and variant set in the inspector; the button moved with
  Alt+Up, the badge deleted with Delete; a second screen added, renamed, given a text and a link back; the screen the
  app opens on chosen), Theme (a theme from a preset, a second made the default, the accent set for all modes and for
  dark alone), Statenet (a model with string, number and boolean fields and one removed; a dataset of it with a first
  record, which the app binds; a record added and one edited), Logic (a rule that counts the records, typed as JSON,
  seen to run in the inspector's State tab; another moved to the browser and deleted), then the app at `/apps/<id>`
  as a visitor sees it, in light and in a dark browser. Four steps are `test.fixme`, each with a comment saying what
  exists, what is missing and where it would go: what a button's press does (no `on` in the inspector), a link of a
  list's items or a field's value to state (no `<-`, no row or columns editor), a press that reaches the
  logic, and an app's languages (no control at all).
- **A model's fields changed at the side reach the rest of Statenet.** Fix: the model's panel wrote a field and kept
  the tree as it was read before, so the + of `$.data` offered a first record with only the fields the model had when
  the view opened (and a module's unit started from them). The tree is read again after each write of a model
  (`modelEditor` in `src/http/views.ts`). Test: `e2e/build-by-hand.spec.ts` ("Statenet: a model with fields of three
  types…": the new dataset's form has the fields just added, and not the one removed).
- **A token set for one mode leaves the other modes as they showed.** Fix: a value for all modes hides what a mode's
  overlay sets, and a preset's overlays set most colours. Setting one mode of such a token then took the value for
  all modes away and gave it only to the modes whose overlay set nothing, so the others went back to the preset's
  colour: dark edited, light changed. Every other mode now takes the value it showed (`writeToken`), and while a
  token has a value for all modes its mode cells show that value, not the overlay's hidden one. Test:
  `e2e/build-by-hand.spec.ts` ("Theme: a theme is made from a preset…": after the accent is set for all modes and
  then for dark, light and high contrast keep the first value, in the table and in the app).
- **The Theme view stays on the theme just made.** Fix: making a theme changes the app, and the new revision read the
  view again with the theme chosen before, which could draw over the new one: the theme was made, the view showed
  the old one, and New theme pressed again was refused as a name taken. The theme a read asks for is the one chosen
  from that moment (`loadTheme`). Test: `e2e/build-by-hand.spec.ts` (a second theme is made and is the one shown).
- **A press on a part of the app takes the focus out of the inspector's field.** Fix: the Select tool's shield keeps
  the press from the browser, so after a property was typed the focus stayed in its field, and Delete and Alt+Arrow
  on the part pressed next did nothing (the keys are left to a field that has the focus). The press now leaves the
  field (`leaveField` in `src/http/inspect.ts`), which also saves what was typed in it, for the part still selected.
  Test: `e2e/build-by-hand.spec.ts` ("Screens: the app is made…": the button is moved with Alt+Up and the badge
  deleted with Delete, each straight after a property was typed).
- **A screen just added is the one the live app shows.** Fix: the Screens panel chose a new screen at once, before
  the live app had the document that holds it, so the app could not go there and stayed on the screen before: the
  card was titled with the new screen, showed the old one, and a part placed on it landed on the old one. When a new
  document reaches the page and the app is not on the screen worked on, it is sent there (`src/http/screens.ts`).
  Test: `e2e/build-by-hand.spec.ts` ("Screens: a second screen is added…": the home screen's heading is hidden on the
  new screen's card, and the text placed there shows on that screen when the app runs).
- **A screen's title follows its name until it is given one.** Fix: adding or copying a screen in the Screens panel
  stored a title made from its name, so a screen added as `extra` and renamed `about` was still titled "Extra" in
  the panel and on its card. `POST /edit/<id>/screens` no longer stores a title on `add` and `copy`: the title shown
  is made from the name (`screensOf`), and a title set in the card's menu is kept as before. Tests:
  `src/server/inspectRoutes.test.ts` ("should list the screens, and add, copy, rename, delete them…") and
  `e2e/build-by-hand.spec.ts`.
- **Your apps' data is in namespaces, a record for each thing the page is about.** `$.data.home` (one model,
  `magnetic-home`, of sixteen unrelated fields) is gone. Beside the lists of cards (`apps`, `orgs`, `invites`, as
  they were) the page's data is five records, each with a model (`magnetic-home-<namespace>`) and a binding of its
  own (`RECORDS` in `src/home/HomeApp.ts`): `page` (`tab`), `newApp` (`make`, the name typed), `waiting`
  (`requestsLine`, and the flags `noInvites` and `noRequests`), `person` (`name`, `email`, `mode`,
  `language`, and the flags `notAdmin` and `noMakeOrg`) and `usage` (`usageLine`, `usageToday`, `usedCents`,
  `totalCents`, `usageTone`). Fields keep their names, and a name is in one namespace only: `HOME_FIELDS` maps each
  to its data path (`tab` to `$.data.page.tab`) and is made from the models. `HomeApps.show` writes one record per
  namespace, each only when it differs, and reads the tab the person left from `$.data.page.tab`; the page script
  keeps the name typed at `$.data.newApp.make` (`HOME_HEARING`). The flags are still the nodes' own state.
  Breaking: a copy of Your apps that links `$.data.home.<field>` must link the field's new path; a person's copy is
  made again from Magnetic's when its definition changes. Tests: `src/home/HomeApp.test.ts` ("should keep each field
  in one namespace…", "should write each record of the page in its namespace and keep the tab the person left").
- **The side panel's data is in namespaces, a record for each part of the panel.** `$.data.side` (one model,
  `magnetic-side`, of some fifty fields) is gone. The panel's data is seven records, each with a model
  (`magnetic-side-<namespace>`) and a binding of its own (`SIDE_RECORDS` in `src/side/SidePage.ts`, which is also
  each namespace's blank): `part` (the title, the notes, and which of the part's buttons show), `links`, `form`
  (what is typed, its labels, choices and button), `code` (the JSON edited and a function's schemas), `dataset`
  (`records`, `more`), `model` (`fields`) and `connection` (`baseUrl`, `secret`, `endpoints`, `tried`). Fields
  keep their names, and a name is in one namespace only: `SIDE_FIELDS` maps each to its data path (`title` to
  `$.data.part.title`, `form.record` to `$.data.form.form.record`), is made from the records, and is in
  `/assets/views.js`, so `sideWrite` and `sideShow` still name a field alone. `SIDE_BLANK` is the records' fields
  together. `SIDE_HEARING` keeps and reads the fields at their new paths (`$.data.code.code`,
  `$.data.connection.baseUrl`, `$.data.form.form`). Breaking: a draft of the side panel that links
  `$.data.side.<field>` must link the field's new path. Tests: `src/side/SidePage.test.ts` ("should keep each field
  in one namespace…"), `e2e/views.spec.ts`.
- **The component library's search lists the best match first.** Typing "text" in the Add tab listed `codeBlock` and
  `colorField` before `text`: the search kept the library's order and matched name and summary alike. `rankLibrary`
  (`src/http/libraryRank.ts`) lists the entry named exactly what was typed, then names that start with it, names that
  have it, and last those whose summary or purposes have it; entries of one rank keep the library's order, and the
  category still narrows the list. `GET /edit/<id>/components` sends each component's `purposes` for it. The
  inspector script runs the function's own text (`LIBRARY_RANK_JS`), as the pages do `ownWrites`. Test:
  `src/http/libraryRank.test.ts`.
- **The Theme and Logic views ask for a name in the page, not in a browser dialog.** The three `window.prompt()`s of
  `src/http/views.ts` are gone. The Theme page (`src/theme/ThemePage.ts`) has a text field beside the Preset select,
  "The new theme's name" (`newName`, kept by the page script as it changes): New theme makes a theme of that name and
  refuses an empty one in the page's notice (`views.themeNameNeeded`), and Clone for this app takes the name typed, or
  else a free name made from the theme's and the app's, as the dialog offered. The Logic page (`src/logic/LogicPage.ts`)
  has "Its name" beside the Kind select (`unitName`): New opens the new unit's editor under that name and refuses an
  empty one (`views.unitNameNeeded`). Each field is emptied once used. `window.confirm` stays for removals. New texts
  in en, de, fr and es. Breaking: the pages gain the node ids `newName` and `unitName`, which a copy must keep.
  Tests: `e2e/views.spec.ts` (the Theme view's make and clone tests and the Logic view's rule test type the name and
  check the refusal of an empty one; none answers a dialog for a name).
- **A change made elsewhere meanwhile is said in the person's words, and the views' red notice closes.** A view's
  change refused with 409 (what it changes is at another revision: the agent or another window wrote it) showed the
  tool's message, written for the agent ("Read it again with ui_get…"). `change` in `src/http/views.ts` now reads
  what shows again (the dataset or model editor reopens, a module's unit editor reads the module's revision and keeps
  the code typed, the Theme and Logic views load again) and says `views.changedElsewhere`: "This changed somewhere
  else. It was read again; try once more." (en, de, fr, es). The refusal of the Statenet, Theme and Logic pages is a
  dismissible alert with the id `refused`: its close is heard as `dismiss` and clears it, and its `open` is the
  page's `refusalOpen`, written true with every notice so one closed shows the next. As before it also clears when the
  next change starts and when the view changes. Breaking: the three pages gain the node id `refused`, which a copy
  must keep. Test: `e2e/views.spec.ts` ("a change made elsewhere meanwhile is said in plain words, read again, and
  the notice closes").
- **Fix: adding a field in the model editor no longer ends in a revision notice.** Each row's type select raises a
  change when the fields list is drawn, with the type the field already has; the editor wrote every one of them (adding
  `weight` to a model with `name` sent four writes), and those written beside the add or with the revision of the
  editor before it were refused: "The model is at revision N, not the revision expected…". `modelEditor`
  (`src/http/views.ts`) now ignores a change to the type a field already has, keeps one revision, and writes one
  change at a time, each at the revision the one before it left. Test: `e2e/views.spec.ts` ("a model's fields are
  added one after another in the side panel, each written once and none refused"), which counts the writes.
- **Fix: one maker of the statenet authority's key.** On an empty database two servers and `relay-certificate` each
  inserted a key and read back the oldest by `created_at`, which a later-committed insert with an earlier time could
  change after another had already signed with its own. `StatenetAuthority.keys()` now looks and inserts under a
  database advisory lock (`statenet-authority`, `databaseExclusive`), taken only when no key is found: the first holder
  makes the key and the others read it, so one row is ever made. Test: `src/statenet/StatenetAuthority.test.ts`
  ("should make one key when several processes ask at once on an empty database…").
- **The ids made for a page's marked nodes no longer depend on the order of the tree.** `ownTree` gave a marked node
  without an `@id` the shortest ending of its keys not yet used, so the first node keyed `notice` was `noticePart`,
  and a same-keyed marked node added before it took that id from it; copies of pages keep ids. The rule is now
  `generatedIds` (`src/pages/own.ts`): a node's chain is the keys of the nodes from its screen's name down to it, its
  names are the chain's endings in camel case with `Part` (`noticePart`, `barNoticePart`, `homeBarNoticePart`), and
  its id is its shortest name that is no name of any other marked node, no `@id` and no node's key. Two nodes with the
  same key both take a longer name; a node added later renames another only when one of its names is the id the other
  had. A screen's marked root is `<screen>Part` (it was `Part`). Breaking: ids change once, for nodes that share a
  key with another marked node (`noticePart` beside a `bar.notice` is `homeNoticePart`); a person's changed copy
  with an old id loses those writes until it is reset. Tests: `src/pages/own.test.ts` ("should keep the id made for a
  node when a marked node is added elsewhere…", "should make an id from the keys of the node alone…").
- **The page scripts' `ownWrites` is the text of the server's.** `OWN_JS` (`src/pages/own.ts`) was a hand copy of
  `ownWrites`; it is now `ownWrites.toString()`, so the two cannot differ. The function is self-contained (it uses only
  its arguments) and takes an optional `place`: with it a place is the state path the caller gives (`PageSpec`'s
  sample, `HomeApps.show`); without it a place is the node by id, `#<id>.<property>`, marked `optional`, which is what
  the pages write. A write keeps whatever else it carries. Breaking: `ownWrites(own, writes)` without `place` now
  answers the `optional: true` the page script always did. Test: `src/pages/own.test.ts` ("should give the page
  scripts the text of ownWrites itself, which runs alone and answers the same"), which runs the script text in a
  context of its own and fails when it stops defining `ownWrites`.
- **Fix: Your apps applies the fields that are a node's own state.** `HomeApps.show` looked for the node of each such
  field (`notAdmin`, `noInvites`, `noRequests`, `noMakeOrg`, `usageTone`: `HOME.own`) in the state of the person's
  instance, which holds only what was written to it and so no nodes: every such write was dropped, and the Admin link,
  the invites and the line of waiting requests never showed. The node is now found by its `@id` in the document of the
  person's copy (`instanceViews.message(app, 'attach').document`), wherever they moved it, and
  `<path>.<property>` is written to the instance. A value the instance never held is compared with the one the document
  defines, so a load that changes nothing still writes nothing; a copy without the node drops the write. Covered by
  `src/home/HomeApp.test.ts` and the e2e specs for the Admin link, invites and requests.
- **The editor's data is in namespaces, a record for each part of the editor.** `$.data.editor` (one model,
  `magnetic-editor`, of several dozen unrelated fields) is gone. The editor's data is eleven records, each with a
  model (`magnetic-editor-<namespace>`) and a binding of its own (`RECORDS` in `src/editor/EditorApp.ts`): `app`
  (the app's name and workspace, the notice, whether it is blank), `chat` (status and data lines, focus and context
  chips, the model, the agent's note, agent use), `inspector` (status, heading, breadcrumb, tab, the state path's
  detail), `sharing`, `preferences`, `feedback`, `canvas` (view, frame size, zoom), `rail` (tool, layers, the
  buttons' looks), `screensPanel`, `connectionsPanel` and `sharedPanel`. The lists (`messages`, `calls`,
  `links`, `components`, `screens`, `connections`, `shared`, `paths`, `feed`) are as they were. Fields keep their
  names, and a name is in one namespace only: `EDITOR_FIELDS` maps each to its data path (`status` to
  `$.data.chat.status`), is made from the models, and is in `/assets/shell.js` as `FIELDS`, so the scripts still
  write `ed({ status })` and `editor.set({ … })`; a name the editor does not have now throws there. A pane's flag
  (`chatHidden`) maps under `$.data.panes`, which is no data: `EDITOR.own` takes it to the pane's own `hidden` by id.
  `pageSpec` takes `records` (a list of `{ path, model }`) in place of `record`, and `ownTree(definition, models,
  records)` takes each `own:` field out of the model of its record; a field named without a path is the first
  record's that has it. Breaking: `$.data.editor` and the model `magnetic-editor` are no more, a person's changed
  copy of the editor keeps the old paths until they reset it, and `PageSource.record` and `ownTree`'s `base` and
  `model` arguments are replaced. Tests: `src/editor/EditorApp.test.ts` (each field in one namespace with a model
  and a binding, the panes' flags), `src/pages/own.test.ts` (two records), `src/pages/ownState.test.ts`, and the
  e2e suite over the editor.
- **A page's own state is on its nodes, not in its data** (docs/design/state-definitions-and-instances.md). The 103
  fields of Magnetic's ten pages that only fed a node's `hidden`, `variant` or `tone` (`noNotice`, `noSelection`,
  `libraryLook`, …) left the pages' models. A definition marks the node (`'own:hidden': 'noNotice'`); `pageSpec`
  (`src/pages/PageSpec.ts`, `src/pages/own.ts`) gives the node the field's first value and an `@id`, and lists where
  each field goes (`PageSpec.own`). Page scripts and the server still name the field: `ownWrites` takes the write to
  the node by id (`#noticePart.hidden`, optional, so a copy that dropped the node drops the write), and Your apps finds
  the node in the person's copy (`pathOfId`). The editor's pane flags use the same map. In a row template a button
  reads its row (`$row.noManage`). Tests: `src/pages/own.test.ts`, `src/pages/ownState.test.ts` (every page validates
  with no `SUI-LINK-OWN`), `src/server/editor.browser.test.ts`.
- **The editor's panels keep whether they are open; the record keeps data** (docs/design/state-definitions-and-instances.md,
  the editor's record). Breaking: the eighteen `…Hidden` fields of the `magnetic-editor` model are gone. Each pane
  (the chat, the inspector, the sheets, the side panel, the rails, the canvas pages) carries an `@id` (`chatPane`,
  `boardPane`, …, `EDITOR_PANES`) and its own `hidden`, which the page script writes at the node's path, found by its
  id, when it sets the flag it always set; a pane a person's copy of the editor lacks is left alone. Tests:
  `src/server/editor.browser.test.ts` ("should open the chat with its button and close it with its close button" and
  the rest of the suite), `e2e/`.
- **Statenet draws apps as components and the instance being edited as a tree** (docs/design/
  state-definitions-and-instances.md). The owner's apps are under `$.components` (the `$.apps` branch is gone; its +
  is on `$.components`), and the person's instance of the app being edited branches at components: `screens`, each
  screen, and the nodes with an `@id` or a composed component (kind `node`). Tests: `src/inspector/viewInfo.test.ts`,
  `src/server/viewRoutes.test.ts`, `e2e/views.spec.ts`.
- **Pages hear their nodes by `@id`; no page emits** (docs/design/state-definitions-and-instances.md). Breaking: every
  `emit` command is gone from Magnetic's pages. A node a page script acts on carries an `@id`, and each page has a
  table (`src/http/raised.ts`, `Heard`/`Hearing`, `HEARING_JS`) that reads a `stateui:raised` report
  (`<id>.<event>`) as the name its code acts on, with the payload from the event's value, the node's row, or a state
  path the script keeps as fields change (panels have no state read). The tables are `SIGN_IN_HEARING`,
  `LINK_HEARING`, `HOME_HEARING`, `EDITOR_HEARING`, `APPS_HEARING`, `STATENET_HEARING`, `SCREENS_HEARING`,
  `THEME_HEARING`, `LOGIC_HEARING` and `SIDE_HEARING`; a page's contract (`PageSpec.required`) is now the ids its
  table hears, and a copy that lost one is refused with `No part has the id "<id>"`. `magneticShell.editor.onEmit`
  is replaced by `onHeard(name, payload)` and `onRaised(report)`; the inspector's property, layout and placement fields
  are heard by their ids (`prop<n>`, `lay<n>`, `place<n>`, `layoutType`). The agent's instructions no longer offer
  `emit`. Tests: `src/server/sitePages.test.ts` ("should name each node id and key a copy no longer has", "should
  refuse to publish a draft that has lost a node id the page hears, and say why"), `src/logic/LogicPage.test.ts`,
  `src/screens/ScreensPage.test.ts`, `src/side/SidePage.test.ts`, `src/statenet/StatenetPage.test.ts`,
  `src/theme/ThemePage.test.ts`, `src/apps/AppsPage.test.ts`, and the e2e suite.
- **A grant may name an app's definition, `<owner>/components/<app>`** (docs/design/state-definitions-and-instances.md).
  `StateGrants` accepts the address and its entries (`$.components.<app>`) beside `apps` and `data`. Test:
  `src/server/grants.test.ts` ("should share read on an app's definition, at its components address").
- **The editor names its nodes as `#name`** (docs/design/state-definitions-and-instances.md). No behaviour changes.
- **Each zoom between the running app and its editor is a page load; the running app is the app alone.** Breaking:
  `/apps/<id>` loads no editor and shows nothing over the app (the level bar is gone). Ctrl+Shift+- loads
  `/edit/<id>` on the screen showing and Ctrl+Shift+= loads `/apps/<id>` on the screen worked on, so each page syncs
  with its one instance (`data-namespace`, with `data-run="test"` in the editor) and the view is never moved between
  instances. `setEditing`, `onEditing`, `levelScreen` and the in-page zoom transition (`ZOOM_JS`) are removed; the
  cross-document transition still animates. Tests: `e2e/address.spec.ts` (the app alone with nothing over it, and out
  again to the editor on that screen), `src/server/viewRoutes.test.ts` (each page with its own namespace only).
- **The frame takes a common screen size of its device, and every device turns.** A Screen size menu beside the
  device lists six sizes each (Desktop 1280×800 to 2560×1440, Tablet 834×1112 to 1024×1366, Phone 390×844 to
  430×932); a new device starts at its first, and the choice is kept per app with the device and the turn. Desktop no
  longer grows with the window and turns like the others. Feedback sends the device with its size. Tests:
  `e2e/editor.spec.ts` (the frame keeping 1920 × 1080 across a reload and taking the Phone's default, Desktop turned
  to 800 × 1280), `src/server/editor.browser.test.ts` (the name corner with the screen size).
- **The editor is a test run; the app at its address is real use** (docs/design/stateui-test-runs.md). Breaking: the
  editor (`/edit/<id>`), the agent's tools and its browser run an app as the workspace's test run, whose shared
  datasets are copies that `ui_state_reset` throws away, while `/apps/<id>` syncs with the person's own instance and
  writes the datasets. Each is its own page, with its own instance. The tenant reads
  `run=test` from the view's socket and exports; the State view's graph lists the person's real state only. Your apps
  writes its lists into the person's own instance and its page syncs with it (`HomeApps`). Tests:
  `src/server/viewRoutes.test.ts` (the two namespaces of the page, the State tab writing a copy),
  `src/server/statenet.test.ts` (the test run's address across servers), the e2e suites of Your apps
  (`e2e/home.spec.ts`, `e2e/profile.spec.ts`).
- **A new person's own space starts with Northwind Ops and the Lumen desktop beside the showcase**
  (docs/design/magnetic-starter-apps.md). The starters come with stateui-mcp's showcase parts, so every new workspace
  gets the component showcase, both apps and their datasets. Test: `src/server/startMagnetic.test.ts` (a new
  workspace's starters).
- **A person's state of an app is kept under their own id, and personas are gone** (docs/design/person-state.md, stage
  4). Breaking: an instance is keyed by the person (the user id), with no `default` persona: the owner's own instance
  is the one whose person is the owner, and each member or `use` link opener has theirs under their own id. Bindings
  say `scope: "person"`, record search keeps person records (`person-record`), and import reads `people/<person>`
  folders. The editor's Statenet view shows `$.people.<your id>` with the apps you have state in. Tests:
  `src/inspector/viewInfo.test.ts`, `src/server/viewRoutes.test.ts`, `src/server/enterprise.test.ts`,
  `src/storage/importFiles.test.ts`.
- **Magnetic is the first tile of a person's own space** (docs/design/magnetic-starter-apps.md). `/orgs/me` shows the
  person's own copy of the editor first, titled Magnetic, and zooming into it opens it in the editor. Your apps still
  leaves it out. Test: `src/apps/AppsPage.test.ts`.
- **The beta link takes no place from someone the beta org invited.** Fix: an owner invited by `MAGNETIC_ADMIN_EMAILS`
  who opened the link before accepting joined as a builder and took a place. `Beta.join` answers `invited` while an
  invite to the org waits for the person's verified email, and the link goes to Your apps, where the invite is
  accepted for its role. Test: `src/server/beta.test.ts`.
- **Zooming between levels is a scale transition** (docs/design/magnetic-zoom.md, stage 5). Between pages the browser's
  cross-document view transition grows the next page out of the tile zoomed into, or shrinks the page into its tile on
  the level outside (`src/http/zoom.ts`, a `#zoom-mark` on the board pages, the shell's body named `zoom`); between the
  editor and the running app a same-document view transition scales one into the other. Reduced motion and browsers
  without view transitions go straight there. Test: `e2e/apps.spec.ts`.
- **The Orgs level at `/orgs`: the person's own space and each org they are in, as tiles** (docs/design/magnetic-zoom.md,
  stage 4). It is the same board page as a workspace's apps; a press or Ctrl+Shift+= opens that workspace's board, and
  `?org=<id>` (`?org=me`) selects a tile. A workspace's board now zooms out to `/orgs?org=<id>`, and its bar reads
  Orgs › the workspace. Breaking: `GET /orgs` no longer answers the JSON list of orgs; `POST /orgs` still makes one.
  Tests: `src/apps/AppsPage.test.ts`, `e2e/apps.spec.ts`.
- **A workspace's apps are a board at `/orgs/<org>` and `/orgs/me`, and zooming out of the editor goes there**
  (docs/design/magnetic-zoom.md, stage 3). The page `magnetic-apps` (`src/apps/AppsPage.ts`, `/assets/apps.json`)
  shows the apps the person may open as cards in rows of five on a canvas, under a level bar; the server writes the
  cards into the page (`src/http/apps.ts`). A press or Ctrl+Shift+= opens the editor or, for `use` and `view`, the
  running app; Ctrl+Shift+- goes to Your apps. `?app=<id>` selects and centers that card. Ctrl+Shift+- in the editor
  and the level bar's workspace now go to `/orgs/<org>?app=<id>` (`/orgs/me` for the person's own) instead of `/`.
  Anyone not in the org gets 404. Tests: `src/apps/AppsPage.test.ts`, `e2e/apps.spec.ts`, `e2e/address.spec.ts`,
  `e2e/levels.spec.ts`.
- **Ctrl+Shift+= and Ctrl+Shift+- zoom between the editor and the running app, under a level bar**
  (docs/design/magnetic-zoom.md, stage 2). Breaking: Ctrl+Shift+E is removed. Zooming in from the editor goes to the
  running app on the selected screen, or else the one most in view, in one history entry; zooming out of the running
  app goes to the editor on the screen showing, and out of the editor to Your apps (`/`). The page names both chords in
  `data-host-keys`, so they work while the app has focus. Over the running app a bar names the workspace (to `/`), the
  app (out to the editor, in the page) and the screen, which is the way out on a phone (`e2e/address.spec.ts`,
  `e2e/levels.spec.ts`, `e2e/editor.spec.ts`).
- **The URL follows the screen, the board's view and what is open, so Back works** (docs/design/magnetic-zoom.md,
  stage 1). The screen is `/screens/<name>` after `/edit/<id>` or `/apps/<id>`, and choosing one pushes an entry; the
  board's view is `#x,y,zoom` while it is not the fit; `?open=` names the open panel and sheet, and opening one pushes an
  entry. Ctrl+Shift+E pushes instead of replacing. A link opens on the screen, view and sheet it names. Someone else's
  `/apps/<id>/screens/<name>` goes to the host's `?screen=` (`e2e/address.spec.ts`; `e2e/screens.spec.ts` keeps the
  panel open across a reload).
- **The e2e suite follows the starter screen and the overlay panels.** The mock agent writes a request's words into a
  starter screen's body, where they show at the top, instead of after its footer (`src/testing/mockAgentModel.ts`).
  The specs close the library (`EditorPage.closeLibrary`) and the Screens panel where they open over the app, take the
  breadcrumb's parent as the body, expect the Desktop frame at the stage area less its head, and zoom out a step before
  panning between cards (`e2e/editor.spec.ts`, `inspector.spec.ts`, `screens.spec.ts`).
- **The server makes the company org and the beta org, and invites its admins as owners** (docs/design/magnetic-orgs-and-invites.md). `--internal-org`/`MAGNETIC_INTERNAL_ORG` (with `--internal-budget`) and `--beta-org` (with the new `--beta-budget`) are made at start when missing, with personal workspaces off and their monthly budget (`src/orgs/ServerOrgs.ts`); each `MAGNETIC_ADMIN_EMAILS` address is invited as owner of each, from "Magnetic" (`org.created_by` and `org_invite.created_by` may be null), once, and emailed. Breaking: Start the beta (`POST /admin/beta`, `Beta.start`) is gone. Tests: `src/mail/mail.test.ts`, `src/server/beta.test.ts`, `src/server/options.test.ts`.
- **Opening the beta link signed in joins the beta**; signing in elsewhere joins nobody. Breaking: the beta page's Join button and joining at sign-in or on Your apps are gone. Test: `src/server/beta.test.ts`.
- **An invite link works signed out** (`src/server/inviteRoutes.ts`). `/invites/<token>` shows the org, the role, who invited them and a name field; Join signs in as the account of the invited address (`Accounts.signInByEmail`, made now and verified when there is none), accepts the invite and starts a new session. A provider's first sign-in with a verified email joins the account that has that email verified. Tests: `src/server/orgSettings.test.ts`, `src/accounts/accounts.test.ts`.
- **Sign in with an emailed link.** With a mailer, the sign-in page's email field mails a one-time sign-in link to an address no org signs in itself, when an account has it verified (`Mailer.signInLink`); the page says the same for every address, and at most three go to one address in ten minutes. The field reads "Sign in with your email". Tests: `src/mail/mail.test.ts`, `e2e/signin.spec.ts`, `e2e/errors.spec.ts`.
- **A new app is made in the org when the org keeps apps in the org**: `/new` uses the first such org, by name, where the person is builder or above, and refuses only when there is none. Your apps lists the org apps the person edits or manages as their own, with the org's name in the note. Tests: `src/server/enterprise.test.ts`, `src/server/orgSettings.test.ts`.
- **Org public.** The Share sheet of an app in an org has "Everyone in the org may open and use it" (`POST /edit/<id>/share/org`; `GET /edit/<id>/share` answers `org`). Test: `src/server/orgSettings.test.ts`.
- **Magnetic's pages are in the company org.** With `--internal-org` the drafts of the sign-in, link, Your apps and editor pages are apps in that org's workspace (`SitePages` takes the workspace id), managed by its owners and admins and by the server's admins (docs/design/magnetic-editable.md). The seeded beta (`--seed`) makes both orgs with Avery as owner; `beta.dev.env` and the host set $500 for the beta, $50 for `ai-minion` and $550 in all.
- **Views sync over state-sync's protocol 4** (docs/design/statenet-wire-format.md, W2): a view's socket carries its
  sync messages as binary frames after a text `hello`, and a tab opened before the deploy stops syncing until it
  reloads. Magnetic's code is unchanged; its socket tests speak the wire through `src/testing/syncWire.ts`
  (`src/server/statenet.test.ts`, `sharing.test.ts`, `requests.test.ts`).
- **Fix: a screen's frame fits its card on the board, with square corners.** The frame's corners are square (`embed.radius` 0px), so they no longer cover the app's corners, where the selection outline is drawn. The board's column is the screen's width plus the frame's border on either side (`FRAME`, with `border.width.thin` at 1px), and a card's panels draw no border (`panel.border.width` 0px); before, the frame ran about 5px past the card's right edge, so its right corners were cut off. Test: `src/server/editor.browser.test.ts` ("should draw a screen's frame square and inside its card on the board, the card as wide as the frame").
- **The rail's divider has room.** The wide rail lays out its tools, the line, the Layers label and the layers with the `md` gap instead of `sm`, so the line sits as far from the icons as the rail's edges do (`src/editor/EditorApp.ts`). Test: `src/server/editor.browser.test.ts` (the rail is 9px taller).
- **The inspector and the library open over the app** (docs/design/magnetic-m8.md, "After M8"). The Desktop frame and the fit zoom follow the stage area (`canvas.stageArea`: the canvas less the rail, the top corners and the chat bar), so opening the inspector or the library no longer shrinks the frame and rezooms the app; the panels cover part of it. The editor's browser tests start with the library closed. Test: `src/server/editor.browser.test.ts` ("should keep the Desktop frame and the zoom when the inspector opens over the canvas").
- **A new app starts with a header, a body and a footer** (docs/design/magnetic-m8.md, "After M8: the starter screen"). `/new`, an org's new app and a screen added in the editor get `starterScreen` (`src/editor/StarterScreen.ts`): a column screen with a header row, a body column that takes the height left, and a footer row, under an app laid out as a column so the screen fills it. An app stays blank while its screens hold only panels (`isBlankApp`). The agent's instructions describe the sections. Test: `src/editor/StarterScreen.test.ts`.
- **The blank app's hint closes.** It has a close button (`hintClose`) and hides once the app changes (`magneticShell.appChanged`). Text `shell.blankClose` in four languages.
- **Layouts are in the component library and fill their container.** The library lists row, column, grid and adhoc layouts (bordered panels with that layout) before the components; a layout dropped into a row or a column grows to the space left, and into an adhoc layout covers it. A component or a layout drops into an empty section, which takes children when it has a layout or its catalog entry says `layout` (`takesChildren`); the app node itself takes no drop. Text `library.layoutName` and `library.layout.*` in four languages. Test: `src/server/editor.browser.test.ts` (the rail's Layout button is now found by its exact name).
- **Fix: a new development database gets the extensions the migrations need.** `docker-compose.yml` mounts the workspace's `docker/initdb/extensions.sql` into `/docker-entrypoint-initdb.d`, so `npm run magnetic:db` on a new volume and `npm run magnetic:reset` make `vector` and `ltree`; before, the first `--migrate` failed with `type "vector" does not exist`. Checked by starting the image with the mount on a new volume and listing `pg_extension`.
- **Shared reads follow the dataset's namespace** (docs/design/statenet-requests.md, follow-ups). `SharedData` follows a shared dataset through `Services.datasetSessions.follow` as the owner workspace instead of the owner's part changes, so a write wherever the namespace is held reaches the reading apps at once. Test: `src/sharing/sharedData.test.ts` (a write to the namespace itself reaches bob's app).
- **`bound` entries end with a person's access to the owner's apps.** `Permissions.revoke` ends a person's `bound` entries under an owner (`endBound`) when it revokes their `opened` or `access.*` entry there and they hold no other, and `dropMember` ends them for the org. Tests: `src/permissions/Permissions.test.ts` (the last link revoked; a member leaving).
- **Fix: the Requests list after a decision no longer shows the request just decided**, which `pending_request` lists until the save that follows the decision. Test: `e2e/requests.spec.ts`.
- **An e2e spec for requests through a real app** (`e2e/requests.spec.ts`, with `seedDataApp` and the control route `POST /data-app`): Bob's change is sent for approval, Your apps shows the alert, Alice approves it beside the record and Bob's app shows it; a rejection with a note is not saved and no longer waits.
- **Owners decide changes people using their apps ask for** (docs/design/statenet-requests.md, R3c). The Data page sets, per dataset, whether people using the workspace's apps save changes at once (the default) or ask for them, with requests waiting 1 to 30 days (`dataset_setting`, with row-level security; `permission.request_days`; databases are reset). `StateGrants.boundAccess` makes the `bound` entry from the setting, and `tokenFor` writes `lasts` and `requestMs` so a request outlives the 4-hour token; changing the rights revokes the dataset's `bound` entries, which ends their waiting requests. `/requests` lists the requests waiting on the datasets of every workspace the person manages (`PendingRequests`, from `pending_request`), `/requests/<workspace>/<dataset>/<id>` shows the record as it is and as asked and approves or rejects it with a note, as the workspace itself, through `Services.datasetRequests`. Your apps shows an alert with Review them while some wait, and the profile tab links Requests. Text in four languages (`requestsText.ts`, `dataText.ts`, `text.ts`). Test: `src/server/requests.test.ts`.
- **People write a workspace's datasets with their own access** (docs/design/statenet-requests.md, R3b). Each workspace's services get `datasetAccess`: a dataset's authority checks every session with `StateGrants.accessContext()` (the owner keys, the clock, and the entries revoked within a token's life, read every 5 seconds by `refreshRevoked`), and an instance's binding connects as `StateGrants.boundAccess`: the workspace itself for its own persona, otherwise a token for the person's standing `bound` entry on `$.data.<dataset>` (read and write), made the first time they bind it and not listed under Shared by me. `tokenFor` keeps the `request` right. The permission kind `bound` is added to `migrations/0001_baseline.sql`; databases are reset. Test: `src/server/grants.test.ts`.
- **Datasets keep their records in their namespaces** (docs/design/statenet-requests.md, R3a). Through stateui-mcp and stateui-pg a dataset's records live at `<owner>/data/<dataset>`, run on the server that holds its placement, and the Data page, shared reads and the agent's tools read and write them there. `importPeople` puts a data part without its records and saves them as the namespace, from the part (older folders) or the folder's `namespaces/` file. Databases are reset rather than moved. Test: `src/storage/importFiles.test.ts`.
- **Fix: the aggregate starts as `magnetic_aggregate`.** It checks at start that the database is migrated, and its role could not read `schema_migration`, so on the host it failed and restarted. `migrate --aggregate-role` now grants it `AGGREGATE_READS` (`src/storage/db.ts`), which the tests' roles use too. Test: `src/server/statenet.test.ts` ("should let the aggregate's role check that the database is migrated, as the aggregate does when it starts").
- **Magnetic's migrations are one baseline, `migrations/0001_baseline.sql`** (docs/design/magnetic-postgres.md, Decisions). Magnetic has no users, so 0001 to 0024 are folded into one file that creates the same schema (the owner-number sequence starts at 3 instead of being set there), and a schema change edits it and resets the databases. A database migrated through 0024 records version 1 and needs nothing; one that stopped earlier passes `assertMigrated` with an old schema and must be reset. Breaking. The tests of the data-moving migrations (0013, 0015, 0016, 0017, 0018, 0024) are gone. Tests: every database test builds its schema from the baseline (`magneticTestDatabase`).
- **`/paths` tokens are signed with the owner's key and end with the entry they name** (docs/design/statenet-permissions.md, S14c). `startHttpServer` gets `grantKeys` (`pathTokenKeys`): the owners' keys (`OwnerKeys`, with `find`; keys kept in memory without `--secret-key`) and revocations from the permission table (`Permissions.revokedAmong`). A person's token names their owner number and, for a link, their `opened` entry, so revoking the link ends the token at once instead of after up to 15 minutes. `pathGrantKey` is gone. Test: `src/server/sharing.test.ts` ("should let whoever may open an app read its files by /paths, with the session or the page's token, and no one else once the link is revoked").
- **Every right is an entry of one `permission` table** (docs/design/statenet-permissions.md, S14b). Migration `0024_permission.sql` moves `app_access`, `app_setting` (who made an app, open to the org), `link_grant`, `link_grant_member` and `state_grant` into entries of an owner number, a path pattern, a subject (`owner:<n>`, `members:<org>[.<role>]`, `group:<org>.<id>`, `link:<id>`, `everyone`), rights, a parent and a kind, gives each org an `admins` entry, and drops the old tables. `Permissions` (`src/permissions/Permissions.ts`) makes, passes on (never wider, `until` cut to the parent's, at most 8 deep), revokes (with everything passed on) and answers `allows(person, owner, path, right)`; `AppAccess`, `Grants`, `StateGrants` and `SharedData` ask it. Opening a link makes an `opened` entry passed on from the link; rejecting a shared app revokes it. Shared by me lists entries with who holds them. Breaking: the org export is `magnetic-org-export/3` with `permissions` in place of `access` and `appSettings`; `GET /grants` returns entries (`owner`, `pattern`, `subject`, `rights`, `kind`, `parent`, `until`). Tests: `src/permissions/Permissions.test.ts`, `src/storage/permissionTable.test.ts`, `src/sharing/Grants.test.ts`, `src/server/grants.test.ts`, `src/server/scim.test.ts`, `src/server/enterprise.test.ts`.
- **Grant tokens name an owner and a pattern** (docs/design/statenet-permissions.md, S14a). `StateGrants.tokenFor` signs `owner` and `pattern` (`<owner>/apps/*` with `$` is `$.apps.*`) and names the grant as the token's `entry`; passing on checks the patterns with `patternContains`. The `state_grant` rows are unchanged. Tests: `src/server/grants.test.ts`, `src/sharing/sharedData.test.ts`.
- **Files are read at `/paths/<owner number>/apps/<app>/files/<id>`** (docs/design/statenet-paths-route.md, "Files"). The owner of an app, an org member and a person with a live link read its files with their session; the runtime frame reads with the page's grant, whose key is derived from `--secret-key` so both servers of the host accept it (`pathGrantKey`), and `ownerTenant` finds the owner's workspace by number. A person whose link is revoked, and anyone else, gets `404`. The download route `/apps/<app>/files/<id>` is gone. Tests: `src/server/sharing.test.ts` ("should let whoever may open an app read its files by /paths, with the session or the page's grant, and no one else"), `src/server/startMagnetic.test.ts`.
- **The agent sees the page** (docs/design/magnetic-agent-browser.md). The agent has `ui_preview`, `ui_screenshot` and `ui_interact`: one headless Chromium per server (stateui-mcp's `SharedChromium`), a context per workspace whose page loads this server over loopback and signs in with an agent session (`AgentSessions`, the `magnetic_agent` cookie), which reaches only the views of that workspace's apps and only from this machine. The instructions tell it to screenshot each changed screen and try its main action (`magneticInstructions(browser)`). `--agent-browser off` (`MAGNETIC_AGENT_BROWSER`) withholds the tools; `startMagnetic`'s `agentBrowser` defaults to off. Breaking: `WITHHELD_TOOLS` and `MAGNETIC_INSTRUCTIONS` are replaced by `withheldTools(browser)`, `BROWSER_TOOLS` and `magneticInstructions(browser)`; `agentSystemPrompt` takes `browser`. Tests: `src/server/agentBrowser.browser.test.ts`, `src/agent/AgentSessions.test.ts`, `src/server/options.test.ts`.
- **Sharing leaves nothing behind** (docs/design/magnetic-sharing-leftovers.md). Deleting an app removes every person's instance of it through the aggregate (`ServicesStorage.removeApp`) and revokes its live links (`Grants.revokeApp`), closing the views of everyone who opened them; the link page then says the app was deleted. A revoked link's page is titled "Link revoked" and a revoked app's page "Not shared" (`REVOKED_TITLE`), never the app's name. A person whose `use` link is revoked while a `view` link stays live gets `usedBefore` from `Grants.access`, and their page tells the browser to delete their own instance (`forget`). Tests: `src/server/sharing.test.ts` ("should name a revoked app neither on its link page nor on its own page", "should have the browser delete a person's own instance when their use link is revoked and a view link is left", "should revoke the links of a deleted app and remove each person's instance of it"), `src/sharing/Grants.test.ts` ("should revoke every live link of an app with revokeApp, and answer only those").
- **Relays route between groups with no directory row written by hand** (docs/design/statenet-relay-directory.md, S13). The aggregate lists each relay linked to it in `statenet_node` from its certificate, heartbeats it while the link is up and removes it when the link closes; a server registers the relay its uplink reached as its `parent`. `relay-certificate` takes `--region`, `--group` and `--mesh-url` (the relay's address, written into its certificate); the compose files pass them. Tests: `src/server/statenet.test.ts` ("Magnetic servers in two groups"), `src/server/options.test.ts` ("should put a relay’s region, group and mesh URL into its certificate, with no mesh port").
- **Fix: on a phone the editor's name corner keeps Open in reach.** Below 760px the corner's row wrapped, so the frame size and Open fell under the top rail and could not be pressed, and the name ran under the share corner. The corner's row no longer wraps (`wrap: false`); below 760px it holds only the logo, the name (truncated) and Open, is as wide as the window less the share corner, and the workspace and the frame size move to the end of the top rail (`frameSize` in `src/editor/EditorApp.ts`). Tests: `e2e/chat.spec.ts` ("Open opens the app on its own in a new tab", now at phone size too), `e2e/editor.spec.ts` ("the frame starts at the size of the screen…"), `e2e/connections.spec.ts` ("…the top bar names the workspace").
- **The e2e suite writes every report to `e2e-logs/`.** `e2e/server.mjs` starts `@punyts/core`'s `FileLogger` on `e2e-logs/server.log` for the server and the libraries in it, and Magnetic's own lines go there as info (to stderr too with `MAGNETIC_E2E_VERBOSE`). Each page reports to its console (`localStorage['punyts.report']`), which the fixture `reportLogs` (`e2e/fixtures.ts`) appends to `e2e-logs/browser.log` under the test's title with its duration and status; the control port's `POST /mark` writes each test's start and end to the server's log as info. `MAGNETIC_E2E_REPORT` names the categories (`info,error,stack` by default, the reporter's own) and `MAGNETIC_E2E_LOGS` the folder. `all` shows every report, but pages then log so much that the suite runs several times slower.
- **43 more e2e tests**: `e2e/chat.spec.ts` (Stop, the model picker, a second turn, Open, an empty request, the editor's tip in a new browser), `e2e/errors.spec.ts` (sign-in redirects and refusals, apps and paths not found, admin pages, missing sign-in and share links, a use link), `e2e/inspector.spec.ts` (Delete, the Delete key, Alt+Up and Alt+Down, Add to chat and Clear, the part sent with the next request, Escape), `e2e/keys.spec.ts` (tool, zoom and panel keys, Escape), `e2e/locale.spec.ts` (the browser's language on each page, a choice kept) and `e2e/profile.spec.ts` (another device, app names, Your apps, Usage, Profile, appearance, resetting and editing the editor). `signInNew` in `e2e/fixtures.ts` signs in a person of the test's own. The Theme view's `newTheme` presses New theme again when a press brings no prompt, which happened at phone size after a long run.
- **Fix: the app alone in `#alone` stays there.** When the board's page mounted after the app was attached in `#alone` (an app's own page, `/apps/<id>`), its live card took the app back and `#alone` was left empty, since `LiveView.attach` unmounts the app's earlier mount. A card is live only while the editor shows (`isLive` in `src/http/screens.ts`). Tests: `e2e/chat.spec.ts` ("Open opens the app on its own in a new tab"), `e2e/views.spec.ts` ("a logic module added while Statenet shows gets a card…").
- **Magnetic reports its key areas under `magnetic.*`, and its hosts log the libraries' reports** (docs/design/reporting.md). The server and the aggregate keep their own reporter for their operational lines, and now also listen to `@punyts/core`'s reporter: warnings and errors always (the libraries' reached no listener before), and the categories `--report <categories>` or `PUNYTS_REPORT` names, each written to stderr as `[magnetic] <category> <message> <details>` (`listenToLibraries` in `src/server/reporting.ts`). Categories, all off by default: `magnetic.http` (each request: method, route with ids, codes and tokens as `:id` and no query string, status, duration), `magnetic.signin` (provider name and outcome), `magnetic.agent` (a turn starting and ending with app id, model, tool calls by name, outcome and duration; each model request's stop reason and duration; each tool call's name, ok and duration; a retry of broken tool JSON), `magnetic.budget` (each check's decision by user id, each charge), `magnetic.pages` (a page version remade, a person's copy made), `magnetic.statenet` (each load, save and removal of a person's state with namespace, revision, log count and duration; a move between workspaces), `magnetic.storage` (an advisory lock's key, wait and hold), `magnetic.billing` (a Stripe event's kind and outcome) and `magnetic.scim` (operation, status, duration). None holds cookies, bodies, query strings, prompts, the agent's words, emails, codes, tokens or payloads; per-save state reports are guarded with `isReported`. Magnetic no longer passes statenet's mesh, uplink and aggregate a `report` callback (`startStatenetNode`, `startMagneticAggregate`, the in-process `createAggregate`): their events come once, through `statenet.*` on the default reporter. Tests: `src/server/reporting.test.ts` ("should keep the words of a route and put :id for ids, codes, tokens and names", "should report requests, sign-ins, the agent's turn, budgets, pages, state and locks with ids, names and durations, and no value"), `src/server/options.test.ts` ("should take the report categories from --report over PUNYTS_REPORT, and refuse a category that is not one").
- **Statenet shows the persona's app being edited and its most recent others, `TREE_RECORDS` in all.** Fix: the person's persona listed an instance for every app they had state in, so with many apps `$.personas` outgrew the other branches together, and the two-sided layout put it alone on the left and every other branch on the right. `ownerTreeOf` now keeps the app being edited and the most recent others, eight in all, and gives the persona `more` for the rest, shown on its card as a dataset's are. Tests: `src/inspector/viewInfo.test.ts` ("should show the persona's app being edited and its most recent others, TREE_RECORDS in all, and count the rest"), `e2e/views.spec.ts` ("the Statenet graph is the owner's tree by state path…", which failed at phone size in a full run once alice had many apps). The screens drag e2e reads the panel's titles top to bottom as drawn.
- **The board mounts one app at a time, on the screen with the most in view.** Only the live card is active; every other card shows its screen's name, and the previews and their reopening on each mount of the live app are gone. When a pan or zoom ends out of names, the screen whose card has the most in the free area (`mostInView` in `src/http/screens.ts`) becomes the one worked on, as a press on it would make it; the screen worked on keeps a tie. The board opening on a kept view does the same once its cards are placed. Names come only from zooming out: the rule that more than four cards in view showed names (`MOST_IN_VIEW`) is gone, so a screen that fills the view renders while the cards around it touch the edges. Tests: `e2e/screens.spec.ts`.
- **Fix: the inspector's layer stays under the editor's panels.** The layer over the live app lies in the board page's `embeddedApp`, which made no stack of its own, so where the live app ran under the chat the layer's `z-index` covered the chat's buttons. Each canvas page is placed with `z: 0` (`canvasPages` in `src/editor/EditorApp.ts`). Tests: `src/server/editor.browser.test.ts` ("should open the chat with its button and close it with its close button", "should let the selection go…", and "should let clicks beside the panels through to the canvas…", which now follows the press through the shadow roots to the board's page).
- **The editor places the canvas** (docs/design/magnetic-editor-in-page.md, B4e). The first children of the editor's stage are live `embeddedApp`s of `magnetic-screens`, `magnetic-statenet`, `magnetic-theme` and `magnetic-logic` with `fill`, so every panel lies over them: the board and Statenet take the window, Theme and Logic the area right of the rail and above the chat bar. Each is hidden by `boardHidden`, `statenetHidden`, `themeHidden` or `logicHidden`, which `views.ts` writes as the view changes, and stays mounted while hidden, so a view comes back as it was left. The shell's provider serves all four (the board's with Escape as its key) and `magneticShell.page` hands a script the page's panel, element and document; `screens.ts` and `views.ts` mount no page of their own. The inspector's layer and the views' layers are drawn in the board page's element (`magneticShell.boardLayer`, placed from `boardOrigin`), between its canvas and the editor's panels, styled by `/assets/layers.css`, which the shell links into the board's shadow root. Statenet's page shows the views' status and refusals itself (`status`, `noStatus`, `refusal`, `noRefusal`). Breaking: `#board`, `#screens`, `#statenet`, `#view-page`, the views' sheet, `VIEWS_CSS` and `/assets/views.css` are gone; the e2e finds the canvas pages in the editor (`BOARD`, `canvasPage` in `e2e/fixtures.ts`). Tests: `e2e/screens.spec.ts`, `e2e/views.spec.ts` ("the selector switches between the screens and the app views…", "a chosen card is let go by the panel's ×…", which finds the empty canvas through the editor's shadow roots), `e2e/editor.spec.ts` (the inspector on the live app).
- **Zoomed out, the board shows only names, however few cards are in view.** Names start below both 40% (`NAMES_BELOW_ZOOM`, was 15%) and 0.6 of the zoom that fits a card (`NAMES_BELOW_FIT`), so a small window's fit still shows its apps. A card in names has no head: its ⋯ (and the chosen card's ×) sit in a corner over the screen's top right, a button 96px of the screens' (`CORNER`, the board's `lg` control and icon sizes) that shrinks with the card. Out of names the head's title takes the title role and its ⋯ sits at the right; the head and the corner stand 24px of the screens' (`EDGE`, the board's panel padding) in from the screen's edges. The board writes `board.gap`, the room under a card, so a dragged card's placeholder is the screen's size. Tests: `e2e/screens.spec.ts` ("zoomed out until every screen is in view, the cards show only their names", "a card in names has its ⋯…").
- **The board's cards end at their screens, and the canvas pages fit the window.** Fix: a board column was as wide as a screen and the gap, and a card as tall as a screen and the gap, so each tile's surface ran past its frame; the column is now the screen's width with the gap as the board's `space.gap.md`, and the card is a pass-through panel holding the tile, as tall as its head and screen, so the tile's surface outlines its screen at any zoom. The editor's stage is the window less its border (it was 2px taller), the board's and Statenet's canvases are the window less the borders around them (`calc(100vh - 7px)`), and the editor's mount never scrolls, so no scrollbar shows. Tests: `src/screens/ScreensPage.test.ts` (the tile under the card), `e2e/screens.spec.ts`.
- **Callers of one lock queue on their server before taking a connection** (`databaseExclusive`, `src/storage/exclusive.ts`). Fix: each caller waiting in `pg_advisory_lock` held a pool connection, so as many concurrent asks for one key as the pool had connections (the editor asks for its four canvas pages at once) left the holder's own work none, and the server hung. Test: `src/server/startupRace.test.ts` ("should finish more callers of one key than the pool has connections…").
- **The unit suite runs four test files at once** (`maxWorkers: 4` in `vitest.config.ts`). More starved the test database's connections on Windows and timed tests out.
- **The Theme view offers a value per mode only where a mode may set one.** Fix: a token outside the `color` and `elevation` groups (a palette step, a font, a radius) had editable Dark, Light and High contrast cells, and the server refused the change, since a mode overlay holds only those groups. `themeTokensOf` marks each token `moded` (from stateui-app's `KIND_GROUPS`), and the page disables a mode's cell for a token that is not (`modesLocked`); its value for all modes stays editable. Tests: `src/inspector/viewInfo.test.ts` ("should mark the tokens a mode may set, the color and elevation groups, and no others"), `e2e/views.spec.ts` ("the Theme view makes a theme and edits a token's value in one mode", which now edits `color.accent.base`, scrolled to in the windowed token table with `tokenCell`). The screens e2e finds the board's apps under `#screens`, since the editor's side panel is a live `embeddedApp` too.
- **The editor places the side panel** (docs/design/magnetic-editor-in-page.md, B4d). The editor's stage has a float keyed `side` holding a live `embeddedApp` of `magnetic-side` with `fill`, hidden by `$.data.editor.sideHidden`; a person's copy of the editor can move or restyle it. `shell.ts` registers Magnetic's placed pages with the page's app host (`stateuiHost.pages`) before the editor mounts, and `magneticShell.page(name, { mounted, disposed })` hands `views.ts` the panel. What the panel covers of Statenet's canvas is read from where it is placed. The views' sheet keeps only Statenet's status. The e2e server takes `POST /editor-node` to change a node of a dev user's copy of the editor. Tests: `e2e/views.spec.ts` ("keeps the side panel working where the copy moves it, at the left", and the Statenet tests that open the side panel).
- **The side panel is a page of Magnetic's** (docs/design/magnetic-editor-in-page.md, B4c). `magnetic-side` (`src/side/SidePage.ts`, served at `/assets/side.json`) is one panel of sections, each hidden by a flag of its own: notes, the buttons a part may have, a list of links (screens, a library's functions), a code editor with Save and Delete, a function's schemas, a dataset's records as a table with a row per field of a record and its value edited in place, a model's fields with their types, a connection's base URL, secret, Connect and endpoints, and a form for what a + makes, last. It has de/fr/es locales and a contract of emits. `views.ts` mounts it in the sheet's side once and keeps it, writes `$.data.side` (`SIDE_BLANK`, then the part's own fields) and keeps what each emit does for the part shown; Statenet's cards and +, and the Logic view's units, open it. Breaking: the side panel's DOM (`sideOpen`, `element` builders, `glyph`, `removeButton`, the record table) and its CSS are gone. Tests: `src/side/SidePage.test.ts` ("should serve a signed-in person the panel of every kind of part, in every language, with every emit of its contract"), `e2e/views.spec.ts` ("a dataset is made from Statenet's + with its first record, and a record's value is edited in the side panel", and the Statenet tests that open the side panel).
- **The Theme and Logic views are pages of Magnetic's** (docs/design/magnetic-editor-in-page.md, B4b). `magnetic-theme` (`src/theme/ThemePage.ts`, served at `/assets/theme.json`) shows the app's themes, a specimen per mode (light, dark, high contrast) drawn in the theme's own colours, and a table of tokens whose value for all modes and in each mode is a field edited in place; a shared theme's fields are disabled until Edit for all or Clone for this app. `magnetic-logic` (`src/logic/LogicPage.ts`, `/assets/logic.json`) shows the units as cards on a `board` with the lanes Server and Browser: a card is dragged to the other lane or moved with its button, deleted with its trash button (after a confirm), and opened in the side panel by a press; the screens' handlers are listed below. Both have de/fr/es locales and a contract of emits, carry the view's status, refusals and the way back to Statenet, and are mounted in the page on the board (`#view-page`) by `views.ts`, which writes their `$.data` and handles their emits. The views' DOM (the token table, the lanes, the sheet's heading, tools and back button) and its CSS are gone; the side panel stays DOM until B4c. A read of either view started before a write no longer draws over what the write showed. Tests: `src/theme/ThemePage.test.ts`, `src/logic/LogicPage.test.ts` (served, localized, contract kept), `e2e/views.spec.ts` ("the Theme view makes a theme and edits a token's value in one mode", "the Theme view clones a theme another app uses into one of the app's own", "the Logic view makes a rule on the server, moves it to the browser and deletes it").
- **The editor, Statenet, the sign-in and link pages and Your apps run in the page** (docs/design/magnetic-editor-in-page.md, B4a). Each is mounted with `stateuiHost.mount(..., { inPage: true })` on the page bundle, and their pages are served with `data-surface="page"` and `APP_PAGE_CSP`, which allows no frames (`shellPageCsp` and `hostPageCsp` are gone). The editor lies over the canvas and takes only the presses on its panels: its screen root and `stage` are `passThrough` panels and its app node is `seeThrough`, so the page no longer clips a frame to the panels or casts their shadows from a layer of its own. The tool keys are read on the page and left alone while the person types in a field of any app (the key's own target from `composedPath()`). Only the page of an app another person shared keeps its frame. Breaking: the e2e page objects find these apps in `#editor`, `#statenet`, `#page-app` and `.home-app`. Tests: `src/server/editor.browser.test.ts` ("should let clicks beside the panels through to the canvas, and draw no surface of its own there", "should take the tool keys from inside the editor, but not while the person types there"), `src/server/startMagnetic.test.ts`, `src/server/publicOrigins.test.ts`, `src/server/agentRoutes.test.ts`, `e2e/editor.spec.ts` ("a tip that reaches past its panel is shown whole, above the canvas"), `e2e/views.spec.ts`, `e2e/share.spec.ts`, `e2e/orgs.spec.ts`.
- **The screens board's view is kept.** Fix: `editor_view` allowed only `statenet`, so keeping the board's view answered 500; migration `0023_editor_view_screens.sql` allows `screens`. Test: `src/editor/EditorViews.test.ts` ("should keep the screens board's view apart from Statenet's").
- **The inspector and the views' layers work on the app in the page** (docs/design/magnetic-screens-board.md, B3c). `window.magneticScreens` gives `liveApp()` (the live card's app element), `cards()` (each card's screen, element and whether it is live) and `panBy`. The inspector's overlay and shield sit in `.inspect-layer` in `#board`, which follows the live app's element each frame at its size and the canvas's scale; with the Move tool a drag on the shield pans the board. The views' layers sit in `.views-layer` in `#board`, one per card, each following its card, and the logic layer's leads join the cards where they are on the page. The `#artboard`, `#overlay` and preview frames are gone from the editor, and the e2e finds the live app as `ui-embedded-app[live]` and the previews as buttons named by their screens. Tests: `src/server/editor.browser.test.ts`, `e2e/screens.spec.ts`, `e2e/editor.spec.ts`, `e2e/views.spec.ts`, `e2e/share.spec.ts`.

- **The screens board is a page of Magnetic's, and the app runs in the editor's page** (docs/design/magnetic-screens-board.md, B3b). The page `magnetic-screens` (`src/screens/ScreensPage.ts`, a `PageSpec` with de/fr/es locales, served at `/assets/screens.json`) is a `viewport` keyed `canvas` around a bare `board` of cards, one per screen, each an `embeddedApp`: the live app on the screen worked on, previews following it on the rest. `screens.ts` mounts it in the page (`#screens`) and drives it through `$.data.screens` (`tiles`, `lanes`, `view`, `names`, `inset`) and its emits (`press`, `menu`, `navigated`, `move`, `deselect`, `add`, `view`, `canvas`); the cards are dragged with the board's own drag in names. The board's view is kept on the server as Statenet's is (`editor_view` with `view` `screens`), and with none kept the live card is fitted. Without the editor the live app is attached in `#alone`. Breaking: the page's `#world`, `#artboard`, the board's DOM and drag in `screens.ts`, and `shell.ts`'s pan and zoom are gone; the zoom control drives the canvas's commands, or Statenet's while it shows. The page of an app the person may edit loads the page bundle (`data-surface="page"`) under `shellPageCsp`, which allows `'unsafe-eval'` and images and fonts from `data:` and `https:` (owner, 2026-11-19); Magnetic refuses to start without a page bundle. Tests: `src/screens/ScreensPage.test.ts`.
- **Statenet loads in a fraction of the time.** The page script reads the graph while Statenet's page mounts, not after; a load asked for while one runs waits and runs once; and the revision written again unchanged no longer reads the graph again (it was read three times on each open). `GET /views/graph` reads the owner's parts together instead of kind by kind. With `treeDiagram` drawing in linear time (`@punyts/stateui-components`), the tree shows in under a second where it took about 8. Tests: `src/server/viewRoutes.test.ts`, `e2e/views.spec.ts`.
- **Statenet's cards have more room.** A part has `md` padding and a small gap between its kind and label and its note; a pill and a leaf of a block keep `sm`. The record carries `padding`. Tests: `src/statenet/StatenetPage.test.ts`.
- **An org can take its people and groups by SCIM** (docs/design/magnetic-scim.md). An owner turns SCIM on in the org's settings (the org needs a verified domain) and gives the identity provider the base URL `<origin>/scim/v2/<orgId>` and a bearer token shown once; Magnetic keeps its SHA-256 (`org_scim`). `src/server/scimRoutes.ts` serves SCIM 2.0 Users and Groups (GET with `eq` filters joined by `and`, POST, PUT, PATCH, DELETE), `ServiceProviderConfig`, `ResourceTypes` and `Schemas`, within 1 MB per body; PATCH takes Okta's and Entra ID's forms (op names in any case, `"True"`/`"False"`, operations with no path, `members[value eq "…"]`, removal by value list, `emails[type eq "work"].value`; extension paths are ignored). A pushed person's email must be at the org's verified domains; they are held (`scim_user`) until they sign in with that verified email, then join as members with their pushed groups. A person already in the org is linked at once. `active: false` or DELETE removes them from the org and closes their views; the last owner is refused (409). Pushed groups are org groups the provider owns (`org_group.scim`, `scim_group_member`): admins cannot change their members, a pushed group cannot take a hand-made group's name, and deleting one drops its access. While SCIM is on, `autoJoin` joins no one else, admins cannot remove a SCIM-held member, and that member cannot leave. Turning SCIM off keeps members, makes pushed groups ordinary and forgets people not yet signed in. The audit log records `scim.*`, `member.provisioned` and `member.deprovisioned` without names or emails; SCIM bodies are never logged. Migration 0022. Tests: `scim/filter.test.ts`, `scim/patch.test.ts`, `server/scim.test.ts` (Okta- and Entra-shaped requests: held until sign-in, linked at once, refusals, removal and return, the last owner, groups and their access, open views closing when SCIM takes someone out of a group or the org, invites while on, `autoJoin`, turning off), `e2e/orgs.spec.ts` ("an owner turns on SCIM, sees the token once, and makes a new one").

- **An org can sign in with SAML** (docs/design/statenet-network.md, S12). An owner sets the org's SAML 2.0 identity provider on the org's settings page or `POST /orgs/<id>/saml`: its metadata URL (read on save and again daily; a failed read keeps the last good copy and is shown) or its metadata XML, and the attribute that holds the email. Magnetic's entity id, audience and assertion consumer URL for the org is `<origin>/auth/saml/<orgId>`. People at the org's verified domains who type their work email go to the provider (the HTTP-Redirect binding); its answer comes back by HTTP-POST from the provider's site, is checked with `@node-saml/node-saml` (a signed assertion from one of the provider's certificates, its issuer, this org's audience and recipient, a request this server sent and has not seen answered, the times, each assertion once) and kept on the request, and the browser finishes at `/auth/saml/<orgId>/finish` with the cookie of the browser that started it. A transient NameID is refused. Identities are `org:<id>:saml`. An org uses one kind at a time: switching SAML on switches its OpenID Connect provider off, and the other way round, keeping the settings. `requireSso`, `autoJoin`, verified domains and the audit log (`saml.changed`) treat both alike. Requests and assertions are kept in the database (`org_saml`, `saml_request`, `saml_assertion`, migration 0021), so any server takes an answer. Metadata is read without a document type declaration, within 1 MB and ten seconds. Tests: `auth/samlMetadata.test.ts`, `server/saml.test.ts` (against `src/testing/mockSamlProvider.ts`: sign-in; unsigned, expired, wrong-audience, wrongly signed, other-issuer and replayed answers refused; a finish without the cookie or from another browser refused; a transient NameID refused; `requireSso` with SAML only; one kind at a time; the daily read).

- **An agent can sign in as a person and work on their apps** (docs/design/statenet-network.md, S10b). `src/agent/agentRoutes.ts` adds `/agent/authorize` (the authorization code flow with PKCE S256, to a loopback redirect only: the sign-in page asks "Allow, as <name>"), `/agent/allow/<id>` (bound to the browser session, once), `/agent/token` (the code or a refresh token for an access token of an hour and a refresh token of 30 days, replaced at each use), `/agent/tools` and `/agent/call`, which run stateui-mcp's tools in the person's own workspace, without the preview tools. Codes and tokens keep only hashes and belong to the browser session that allowed them, so signing out ends the agent (`agent_code`, `agent_token`, migration 0020, `src/accounts/AgentTokens.ts`). Tests: `accounts/agentTokens.test.ts`, `server/agent.test.ts` (a standalone stateui-mcp signs in and changes the person's app; another person's apps are out of reach; signing out stops it).

- **Magnetic on the local network** (docs/design/statenet-network.md, S10). `--network-host <address>` (`MAGNETIC_NETWORK_HOST`) also serves the pages, sockets and runtime frame over HTTPS on that address, on the same ports, while `--host` stays loopback. The certificate is `--tls-cert` and `--tls-key`, or one a local certificate authority makes in `<data dir>/tls` for the address and the machine's name (`src/server/localTls.ts`, X.509 written as DER); other computers trust `authority.crt` once. Development users and the providers are not offered there, `/signin/dev` answers 403, and its cookies are Secure. Not with `--public-origin`. Tests: `server/localTls.test.ts`, `server/network.test.ts`, `server/options.test.ts`.
- **Sign in another device.** Your apps' Profile has "Sign in on another device" (`/settings/device`): a link, at the network address when there is one, that signs in as that person once within ten minutes (`device_link`, migration 0019, only the token's hash kept). Opening it only asks "Continue as <name>"; confirming posts `/signin/link`. Tests: `accounts/deviceLinks.test.ts`, `server/network.test.ts`.
- **A secret key without `MAGNETIC_SECRET_KEY`.** Every command that needs one makes it once in `<data dir>/secret-key` and reads it from there, so a local server has the statenet's authority, grants, org sign-in and the mesh with nothing to set up. Breaking: `--mesh-port`, `aggregate`, `relay-certificate` and `--beta-org` no longer refuse to start without the variable. Tests: `server/localTls.test.ts`, `server/options.test.ts`.
- **Org sign-in is on in the beta.** Fix of the beta's gate: the work-email field and `/signin/sso` are back while `--beta-org` is set; making an org stays closed. Test: `server/beta.test.ts`.
- **Hosted servers save through a separate aggregate** (docs/design/statenet-network.md, S11). `magnetic aggregate` runs statenet's aggregate over stateui-pg's stored namespaces, as its own database role, and signs its own certificate with the statenet's authority (`src/statenet/MagneticAggregate.ts`). A server links up to relays with `--relays` / `MAGNETIC_RELAYS` under a group (`--group` / `MAGNETIC_GROUP`, default the host's name, kept in its certificate and its `statenet_node` row), and every load, save and removal of a person's state goes up through them; a server without relays keeps the aggregate in its process. `StateWriter` (`src/statenet/StateNamespaces.ts`) is the one way the server changes state: retention, deleting an org and moving an app into an org now remove and move namespaces through the aggregate at the epoch their head holds, instead of writing the state tables. The aggregate finds an address's workspace in `statenet_namespace`, read at each call; servers record it before sending anything, and migration `0018_namespace_workspaces.sql` fills it from `namespace_head`. `migrate --aggregate-role <role>` (`MAGNETIC_AGGREGATE_ROLE`, with `--app-role`) grants that role the state tables and leaves the app role only `SELECT` on them. Breaking: `deleteOrg`, `moveAppToOrg` and `OrgPolicies` take the state writer, and `applyRetention` counts namespaces, not rows. The compose stacks gain `aggregate-1`, with `relay-1` above the servers, and the hosted stack a `magnetic_aggregate` role and password. Tests: `src/server/statenet.test.ts` (both servers through a relay to an aggregate, as roles that only read state; "should save people's state through the relay to the aggregate, and refuse a server that writes it itself"), the e2e suite run the same way (`e2e/server.mjs`), `src/storage/namespaceWorkspaces.test.ts`, `src/orgs/orgs.test.ts`, `src/server/enterprise.test.ts`, `src/server/options.test.ts`.

- **Owners go by their numbers in the statenet** (docs/design/statenet-network.md, S11b). Breaking: the owner in an address (`<number>/apps/<appId>`, `<number>/data/<dataset>`), a grant's issuer and subject (`org:<number>` for an org) and the owner beside a signing key are owner numbers; a person's and an org's workspace go by their number. `src/statenet/OwnerNumbers.ts` turns ids into numbers and back where Magnetic's tables meet the statenet, and is handed to the grants, the support list, retention, the statenet node, stateui-mcp and stateui-pg. Migration `0017_owner_numbers_everywhere.sql` rewrites the stored addresses, grants and keys. Migration 0015 now keeps numbers 1 and 2 for Magnetic's own two workspaces (`statenet_system_owner`), so the first person is 3. Tests: `src/storage/ownerNumbersEverywhere.test.ts`, `src/storage/ownerNumbers.test.ts`, `src/server/statenet.test.ts`, `src/server/grants.test.ts`.

- **An address is an owner and a path under its `$`** (docs/design/statenet-network.md, "`$` is the owner"). A person's state of an app is at `<owner>/apps/<appId>` (it was `<owner>/<appId>/user`) and a dataset at `<owner>/data/<dataset>` (it was `<owner>/<dataset>/data`); an org's read of all a member's apps is `<user>/apps/*`. Breaking for anything that sends `POST /grants` an address of the old form: it is refused. Migration 0016 moves the addresses in `statenet_namespace` and `state_grant`; stateui-pg's 0007 moves the state. The owner in an address is still its id.

- **Owner numbers** (docs/design/statenet-network.md, "`$` is the owner"). Migration 0015 gives every person and every org a number from one sequence (`owner_number`; those already there in the order they came), and the view `statenet_owner` lists each owner with the workspace that is its tree.

- **Instances are saved through an aggregate, as stored namespaces** (docs/design/statenet-network.md, S11a). Each server runs statenet's aggregate in its process, and every person's state of an app is one save of the whole instance through it: the diff, the persona records and their models (the `models` key), with the change ids it applied, so a change sent again while an instance moves between servers is applied once. Record embeddings are queued in the save's transaction, as before. The support view reads a binding's model from `models`. stateui-pg's migration 0006 runs with `magnetic migrate`; servers from before and after it must not run on one database together.

- **Statenet opens where the person left it, in any browser.** The view's `{ x, y, zoom }` is kept on the server per person and app (migration `0014_editor_views.sql`, table `editor_view`, `src/editor/EditorViews.ts`) instead of `localStorage`: `GET /edit/<id>/views/kept?view=statenet` reads it and `POST …/kept` keeps it, refusing a zoom outside 0.1 to 4 or an offset that is not a finite number. The page script keeps it half a second after a run of pans and zooms ends. Tests: `editor/EditorViews.test.ts`, `server/viewRoutes.test.ts` ("should keep where the person left Statenet's view of the app…"), `e2e/views.spec.ts` ("…opens where it was left, in a new browser").
- **Statenet links: listed servers, sealed links, short certificates** (docs/design/statenet-network.md, S7). With statenet's mesh protocol 2 every link between servers and relays is sealed. A server links another only while the directory lists it with the key it shows, and a server taken out of the directory loses its links. Node certificates last seven days, not thirty: a server signs its own again while it runs, and a relay gets its next one over its link (`StatenetAuthority.renew`), so `magnetic relay-certificate` is needed again only for a relay stopped longer than that. Servers and relays must run the same version.

- **Copies and moves list the functions an app names that the server does not run** (docs/design/stateui-hard-ip.md). Publishing a page is refused with each such path; moving an app into an org answers with `missingFunctions` and records them in the audit entry `app.moved_in`; a remix logs them, and the editor shows them as the validator's warning. Tests: `orgs/orgs.test.ts` ("should list the functions the moved app names that the server does not run, and record them").
- **Statenet shows functions as hard IP** (docs/design/stateui-hard-ip.md). `$.functions` holds a branch per group (`host`) and a card per function the server runs, labelled Hard IP, with its kind and where it runs, no + and no editor; its panel shows the summary, its path and its input and output schemas. A library component's functions hang under it at `$.components.<component>.functions.<name>`, marked as part of the component, which cannot turn them off; the component's panel lists them when the app does not place it. A unit links to the function it runs, and a run named outside the logic links from the app. Components placed in a slot (`start`, `row`) now count as placed. Tests: `viewInfo.test.ts` ("should show the functions as hard IP…"), `e2e/views.spec.ts` ("a function is hard IP…").
- **The HTTP effect is `$.functions.host.http`, from a host catalog.** Breaking: `run: "http"` becomes `run: "$.functions.host.http"`, and an effect that names `http` gets `SUI-LOGIC-FUNCTION` and does not run. Migration `0013_effect_function_paths.sql` rewrites the stored ones: each effect of a logic module (`effects.<name>.run`) and of an app's own logic (`logic.effects.<name>.run`) that names `http`, keeping the body's key order and nothing else; a changed part takes the next revision. It lifts the `part` table's forced row-level security for its own transaction, since a migration sets no workspace. Tests: `storage/effectFunctionPaths.test.ts`. `httpCatalog` replaces `httpFunctions` and builds each running app's effect with its workspace. Tests: `connections/appCalls.test.ts`, `connections/connections.test.ts`.
- **Statenet is a page of Magnetic's on the board** (docs/design/magnetic-statenet-diagram.md, docs/design/magnetic-show-views.md). The page `magnetic-statenet` (`src/statenet/StatenetPage.ts`, a `PageSpec` with de/fr/es locales, served at `/assets/statenet.json`) is a `viewport` holding a `treeDiagram` whose cards Magnetic draws itself: a part's kind above its label and note, a pill for a branch, the owner and an "N more", a + named "Add to <path>". It lies over the board in place of the screens, in a frame of its own. Everything it shows is state: the page script writes `$.data.statenet` (`nodes`, `links`, `selected`, the view `{ x, y, zoom }` and the `inset` its panels cover) and acts on the page's emits (`select`, `open`, `add`, `press`, `view`, `layout`). The pan and zoom are the viewport's; the editor's zoom control runs its commands (`magneticShell.canvas.drive`, `showZoom`, `freeArea`), the view is kept per app in the browser, and the tree is fitted once its first layout is placed. Breaking: the DOM graph (`layOut`, `drawEdges`, the board's press listeners) and `magneticShell.canvas`'s `look`, `lookAt`, `fitTo` and `pan` are gone. Its head and its editor float over the board; leaving Statenet puts the board back where the screens were. Theme and Logic stay sheets. Tests: `statenet/StatenetPage.test.ts` ("should serve a signed-in person the canvas around the tree, in every language…"), `e2e/views.spec.ts`, which reads the cards in the frame.
  - **The graph is the owner's tree by state path.** `$`, then `$.apps`, `$.themes`, `$.data`, `$.models`, `$.logic`, `$.components`, `$.patterns` and `$.connections`, each holding every part of the owner at its path; what the app being edited does not use is flat with its label muted and noted "Not used by this app", and the app's card is selected. One level is drawn below a part: the app's `screens`, `uses.data`, `data` and `uses.external`; a dataset's first eight records; a model's fields; a module's units; a connection's endpoints. A branch shows the parts the app uses and six others, then an "N more" pill. A part's leaves wrap in one block beside it. The branches of `$` share its two sides: the first ones go right and the rest left, split where the heights come closest, and the left side mirrors the right (the showcase's board went from 1192×3454 to 2145×1814). Edges the tree does not hold (a theme the app uses, a binding's dataset, a dataset's model) show only while one of their ends is chosen. Breaking: `graphOf` and `GraphNode` are replaced by `ownerTreeOf`, `TreeNode` and `TreeEdge`; the texts `views.group.*`, `views.kind.server`, `views.note.state` and `views.note.server` are gone. Tests: `server/viewRoutes.test.ts` ("should answer the owner's statenet by state path…"), `e2e/views.spec.ts` ("the Statenet graph is the owner's tree by state path: its branches on both sides of $…").
  - **`$.personas` shows the person's own persona.** A branch of `$` holds their persona (`default`, the only one Magnetic gives a person; a persona is a context such as `work`, never the person, who is `$.user`) and, under it, the apps of the workspace they have state in, the most recently used first, at `$.personas.<persona>.apps.<owner>.<app id>`, with a dashed edge from the app to it. No other person's state shows. The per-person binding's node kind is now `personal` (texts `views.kind.personal`, `views.note.personal`), and `persona` is the persona's. Tests: `inspector/viewInfo.test.ts`, `server/viewRoutes.test.ts` ("should show the person's own persona under $.personas…"), `e2e/views.spec.ts`.
  - **A chosen card can be let go.** The side panel has a × (Close); pressing the chosen card again, or the empty canvas, also lets it go and closes the panel, while a drag that pans the canvas keeps it. Escape still closes it. Test: `e2e/views.spec.ts` ("a chosen card is let go by the panel's ×…").
  - **Round buttons draw their ×.** The panel's × and each remove × are strokes in an SVG, so they sit at the centre of their circle; text glyphs sat on the font's baseline. The panel's × no longer takes the pill border of the sheet's buttons. Covered by `e2e/views.spec.ts`.
  - **Statenet drops its heading.** On the board the view's name is left out (the selector shows it), and the head shows only while it holds a tool, a status or the way back. `e2e/views.spec.ts` checks the heading is hidden.
  - **A + is a small round button in the card.** An accent `plus` icon at the card's end, on every card that holds something; a part's card has none.
  - **A + on each branch makes what it holds and puts it to use in the app.** A new app, a screen, a binding of a dataset the app does not bind, a theme from a preset, a dataset of a model with its first record, a model with its first field, a logic module working on one of the app's bindings, a unit of a module from a template on the module's need (rule, machine or table), and a record or field through its editor. `POST /edit/<id>/views/add` makes a dataset, model, module or binding, or adds a module to the app (`useModule`); a module needs `need`, one of the app's dataset bindings. A part the app does not use has Use in this app; another app has Open this app; a module's unit opens as JSON with Save and Remove. Tests: `server/viewRoutes.test.ts` ("should make a model, a dataset bound in the app, a module the app uses…"), `e2e/views.spec.ts` ("a branch's + makes what it holds…").

  - **Every card of the graph has an editor.** The app lists its screens as buttons to them and counts what it uses; a theme can be made the default, removed or edited in the Theme view; a component lists the screens that place it; a module opens the Logic view. Theme and Logic reached from a card show "← Statenet" in their head. `TreeNode.screens` holds the app's screens and the screens placing a component.
  - **The dataset and model editors ask before they remove.** A record, a field or an endpoint is removed only after a confirm naming it; × buttons are 28px. A new record is typed in the table's last row, not through `prompt()`; an empty one, and a field with no name, are refused.
  - Fix: the side panel showed "null" under a dataset with no model, scrolled sideways (the table's wrapper used an inline style, which the page's policy refuses), and covered the chosen card; the canvas now moves the card clear of it (the viewport's `lookAt` in the area its `inset` leaves free).
  - **Statenet has no Refresh.** The graph reloads on each new revision of the app while it shows, as before; the button and its text (`views.refresh`) are gone. Test: `e2e/views.spec.ts` ("a logic module added while Statenet shows gets a card…").
  - Fix: the blank app's hint showed over Statenet, Theme and Logic.
  - Fix: with the editor hidden (`/apps/<id>`) the views still showed, and Theme or Logic, kept for the app, hid the app itself.

  Tests: `e2e/views.spec.ts` ("the selector switches between the screens and the app views…", "the Statenet graph is the owner's tree by state path: its branches on both sides of $…", "a branch's + makes what it holds…", "a card of the graph opens its editor beside it…", "with the editor hidden the app fills the window…", "a logic module's card opens the Logic view…", which gives the app a module through the e2e server's `POST /module`); `inspector/viewInfo.test.ts`.

- **Your apps is tabs, and shares wait to be accepted** (docs/design/magnetic-home.md). The page is the title and four tabs: Apps, Orgs, Usage and Profile; the tab last shown is kept.
  - **Apps:** Make an app and one grid of tiles, all one size: shares waiting for an answer, the person's own apps, then the shares they accepted. A shared tile has a Shared badge in its corner; a waiting one has icon buttons, Accept and Reject, at its foot and does not open until accepted. "Shared with you" is gone.
  - **Answers:** `share_answer` (migration `0012_share_answers.sql`, every link already opened recorded as accepted) and `POST /shares/<app>/accept|reject`. Reject, after a confirm, drops the person's link membership too; opening the link again makes the share wait anew.
  - **Orgs** holds the invites, Make an org and the orgs; Apps says when invites wait. **Usage** is a ring of agent use against all the person may spend, the line, today's cost and Agent use. **Profile** is the name and email, the menus, Connections, Data, Admin, Sign out and Your pages.
  - Fix: the card model had field defaults, which a persona binding lays over the map of cards as keys of their own (two empty tiles); it has none now. A list whose cards change order is emptied before it is written, since a write keeps the keys a map has in place.

  Tests: `server/sharing.test.ts` ("should keep an accepted share among the apps, drop a rejected one…"); `e2e/share.spec.ts` (Accept, and "a share rejected on Your apps goes, and comes back waiting…"); `e2e/home.spec.ts` (the tabs, "keeps the tab last shown"); the other specs that reach Your apps open its tabs through `HomePage.openTab`.

- **Screens: delete any screen, Add a screen, outlines while placing, and a turned frame.**
  - A tile has only its ⋯ now; its bin is gone. The menu's and the Screens panel's Delete work on every screen, the start one too: the app then opens on the next.
  - With the last screen deleted the live frame hides and the board holds one tile, **Add a screen**, which adds `home` and works on it; the blank app's hint hides meanwhile.
  - While a component is placed or dragged, every layout section of the screen is outlined with its name and layout (`inspect.ts` `showSections`, from `/views/screen`).
  - A button beside the frame size turns the frame between landscape and portrait (its width and height swap, for every size); the choice is kept per app with the view.
  - The chat bar shows what the view tells the agent: in the bar's row, before the request, a fixed chip for the view and, in Screens, one for each layer that is on (`magneticShell.showContext`, set by `views.ts`). Clear takes only the chosen parts.
  - Agent use is a small ring in the chat bar, accent, then warning from 80% and danger once spent, in place of the line above the bar; its tip says what is used and left, or why the request is off. The chat button and the controls of the bar are a size larger.

  Tests: `e2e/screens.spec.ts`, "a tile has only its ⋯, whose menu deletes any screen…" and "the last screen deleted leaves one tile, Add a screen…"; `e2e/editor.spec.ts`, "the frame turns between landscape and portrait…" and "a component pressed and then clicked in the app lands there"; `e2e/views.spec.ts`, "the chat bar shows what the view tells the agent…".

- **Magnetic's own pages are editable** (docs/design/magnetic-editable.md). Sign-in, the share-link page, Your apps and the editor are each a `PageSpec` (`src/pages/PageSpec.ts`): an English definition with de/fr/es locales, the models of its data, and a contract of the emits (and, for the editor, the node keys) a copy must keep. Pages run only through `$.data` and emits, so an edited copy keeps working wherever its nodes are.
  - **Admins** (`MAGNETIC_ADMIN_EMAILS`) get `/admin/pages`. Edit opens a draft, an app in the pages workspace (`PAGES_WORKSPACE_ID`), in the editor with sample data. Publish checks the draft with `ui_validate` and the contract (`contractGaps`), refuses it with the reasons, drops translations of texts whose English changed, and stores the app and its parts in `magnetic_page` (migration `0011_pages.sql`). Reset serves Magnetic's code again at once. The list says when the draft has unpublished changes and when Magnetic shipped a newer version (`src/pages/SitePages.ts`, `src/server/adminRoutes.ts`).
  - **Sign-in is data-driven:** the providers, development users and work-email sign-in are lists and flags in `$.data.signin`, so a published page follows the server's options. A published sign-in or link page that is not ready in 10 seconds reloads with `?page=default`, which always serves Magnetic's own.
  - **Each person can change their own Your apps** as they can their editor: "Your pages" on Your apps has Edit and Reset for both. A copy the person never changed is made again from what an admin published or from a new version of Magnetic; a changed copy is kept (`src/pages/PersonPages.ts`). If Your apps is not ready in 10 seconds, a notice offers Reset; the editor falls back from the person's own to the published one (`?editor=default`) and then to Magnetic's (`?editor=code`).
  - Breaking: `EditorApps` and `HomeApps` take a `PageSource`; Your apps has one English copy with locales in place of a copy per language; the agent may edit Your apps.

  Tests: `server/sitePages.test.ts`, `server/agentRoutes.test.ts`, `server/beta.test.ts`, `server/providerSignIn.test.ts`, `e2e/pages.spec.ts`.
- **The editor's views: Screens, Statenet, Theme and Logic.** Breaking: the rail's SHOW toggles are gone. A selector in the top-right corner switches the canvas, as a segmented control or, below 760px, a View menu. The view is kept per app in the browser.
  - **Screens:** the rail's **Layers** (Layout, Data, Logic) draw each screen's named sections, the state paths it uses, its handlers, the units touching its paths and arrows to the screens it leads to, on every tile.
  - **Statenet, Theme and Logic** are sheets over the board. Statenet is a graph whose cards edit datasets, models, running state and connections. Theme is a specimen per mode and a token table edited per mode, with Edit for all or Clone for this app on a shared theme. Logic is a Server lane and a Browser lane of units with Move to the browser or server, plus the screens' handlers.
  - Routes `/edit/<id>/views/*` go through the person's own tools, and each turn's `<context>` follows the view.

  Tests: `server/viewRoutes.test.ts`, `inspector/viewInfo.test.ts`, `server/editor.browser.test.ts`, `e2e/views.spec.ts`, `e2e/editor.spec.ts`.
- **Fix: the agent's Theme context always said the app used the default theme.** It read `uses.theme`, which does not exist. It now reads `uses.themes` and answers the list and the default theme's body.
- **Tips and menus in the editor show whole.** The editor's frame is clipped to its panels, so a tip that reached past the rail or the chat bar ("Shared data (D)", "Show the chat") was cut off. The clip now adds the box of every open popover the runtime reports, grown by 8 px, and drops it when the popover closes. Test: `e2e/editor.spec.ts`, "a tip that reaches past its panel is shown whole: the clip takes its box while it is open".
- **No light flash before a dark app.** The live frame and the previews had a white background, which an app's own page and the editor showed until the app drew; they now take the page's colour. With StateUI's host now loading each frame in the person's mode and language and hiding it until it is ready, an app opens straight in its theme.
- **Screens show only their names when zoomed out.** Zoomed out, nothing renders: no preview mounts and the live frame hides, every screen a tile with its name inside. Pressing a tile selects it and shows it live in its slot; its ×, Escape or a click on the empty board goes back to names. Escape on the page now runs the same turn as from the editor's frame (inspector, selected screen, chat). Test: `e2e/screens.spec.ts` (2).
- **Ordering screens by name.** While names show, a tile is dragged to another slot; the board moves at once and `POST /edit/<app>/screens` `{ action: 'order' }` follows, put back on a refusal. Tests: `e2e/screens.spec.ts` (1), `server/inspectRoutes.test.ts` (1).
- **A menu for each screen.** A right click, the menu key or a tile's ⋯ opens it: work on it, title and name, move earlier or later, open the app on it, copy, delete. A tile's bin opens it at the delete question. Deleting now asks inside the page rather than with `confirm()`, which an embedded browser can suppress (the panel's Delete did nothing there). The title is new (`{ action: 'title' }`). Tests: `e2e/screens.spec.ts` (2), `server/inspectRoutes.test.ts` (1).
- **Fix: the Screens panel kept the old order after a move or rename.** A list write merges into the records, where a key keeps its place; the shell now clears a list whose ids changed first. Test: `e2e/screens.spec.ts` (dragging a name).
- **Fix: the component library's cards overlapped**, and the panel is now the window's height less a margin.

- **Screens in a grid.** The canvas lays the app's screens out in rows of five rather than one long line, each row under the last, 160px apart. **Screens in a row** on the Screens panel changes it (1 to 10), kept in this browser; the live frame keeps its place on the screen and the others move around it. Test: `e2e/screens.spec.ts` (1).
- **A person's editor loads after a deploy while it is open at the other server.** A new editor is made over the old one when Magnetic ships one, which deletes the old app. When the old editor was open and its instance ran at the other server (a tab left open across a deploy, at a server the load balancer did not send `/assets/editor.json` to), the delete failed after about 12 seconds and the page showed Magnetic's own editor with "Your editor could not load". Fixed in StateUI's `DeletePart`, which now stops the instance before deleting the app. Test: `server/statenet.test.ts` (1, which failed with the fallback before).
- **Signing up to the beta** (docs/design/magnetic-beta.md, "Signing up"). While `--beta-org` is set: only the server's providers sign people in (no work-email field; `/signin/sso` is a 404); an admin's sign-in makes the beta org with them as owner; everyone else who signs in joins it with a place while places are left (at sign-in, and again on Your apps); once it is full, the sign-in page says so and that we'll contact them for the next beta test (four languages); and nobody makes an org (the button hides on Your apps and Orgs, and making one answers 403). The editor shows agent use in the chat bar (`GET /edit/<app>/budget`, again after every turn), and turns the request and Send off once the agent may not be asked, saying they can carry on by hand. Tests: `server/beta.test.ts` (3).
- **Your apps opens about ten times faster.** Every load wrote its nine values (the four lists, what shows, the name field and the two menus) into the page's instance, and each write assembles the app again from its parts: about 70ms each here, and around 2 seconds a load on the host. It now reads the instance's state once and writes only what differs, which on most loads is nothing (about 640ms to 60ms locally).
- **No error page just after a deploy.** A server that restarts may find an app's instance still held by the other server, which is not linked yet or no longer runs it, until its lease runs out (10 seconds). The claim used to fail at once, so Your apps answered a bare 500. It now tries again, reading the directory afresh, until a little past one lease; and a page that still meets it says Magnetic is starting up and loads again by itself (503, four languages). Tests: `server/statenet.test.ts` (1, which failed with the error before), `http/busyPage.test.ts` (2).
- **The beta** (docs/design/magnetic-beta.md): `--beta-org` / `MAGNETIC_BETA_ORG`. An admin presses Start the beta on Admin, which makes the org with them as owner and shows the beta link, `/beta/<code>` (an HMAC of the slug with the server's key). Whoever opens it signs in and joins the org as a builder while places are left (`--allowance-users`); the allowance goes to those places in the order people joined, and those after are told the beta is full and to try again after it. Joins lock the org, so the last place goes once. The refusals and the Agent use page say why someone has no free use. The beta page speaks four languages. Admin shows the places taken and each person's beta place. The host: org `beta`, 100 places of $5, and a monthly budget of $500. Tests: `server/beta.test.ts` (3), options (1).
- **Admin pages** (docs/design/magnetic-admin.md), `/admin`, for whoever runs the server: `MAGNETIC_ADMIN_EMAILS`, matched against verified emails; a 404 for anyone else, and Admin on Your apps only for them.
  - **Overview:** people (and new this week), agent use today and this month against the monthly budget, paid, given, open feedback, and the free places left.
  - **Feedback:** open, done or all, by kind, newest first, with the sender's email, the app, the frame size and the language; Done and Reopen (migration 0010: `status`, `handled_by`, `handled_at`).
  - **People:** in sign-in order (the allowance's order), with free, paid, given, used and left, and a form to give agent use: up to $500, a row of kind `gift` in `agent_credit` with a note and who gave it, shown on the person's Agent use page as Given by Magnetic (four languages).
  - Plain HTML, English only. The host deploy sets it from SSM `/magnetic/admin-emails`, or else the privacy contact.
  - Tests: `server/admin.test.ts` (4), options (1), `e2e/admin.spec.ts` (2 at two sizes), with a `/verify` control route that gives a dev user a verified email.
- **Feedback from the editor** (docs/design/magnetic-feedback.md). A bug button at the top right of the editor opens a sheet: a bug, a comment or a feature request, in the person's words. `POST /edit/<app>/feedback` keeps it in `feedback` (migration 0009) with the app, the frame size, the language and the browser, and emails it to the privacy contact (`MAGNETIC_CONTACT_EMAIL`) through the mailer, the sender as Reply-To. Twenty an hour per person, up to 4000 characters. `magnetic feedback` prints the latest. Four languages. Tests: `server/feedback.test.ts` (3), `e2e/feedback.spec.ts` (2 at two sizes).
- **The allowance for the first people only:** `--allowance-users` / `MAGNETIC_ALLOWANCE_USERS`. Only the first n people to sign in get `--user-allowance`; the others start with none, are told why, and may buy agent use. The beta: the first 100 get $5.

- **Buying agent use after the allowance** (docs/design/magnetic-payments.md).
  - **The Agent use page,** `/settings/billing` (Agent use on Your apps): the allowance, what was added, used and is left; a button per amount on offer (`--top-ups`, default $10, $25, $50); and the person's payments and refunds. Four languages.
  - **Stripe Checkout,** called with fetch: the person pays on Stripe's page and comes back; Magnetic never sees a card. `MAGNETIC_STRIPE_SECRET_KEY` and `MAGNETIC_STRIPE_WEBHOOK_SECRET`, both or none.
  - **The webhook,** `POST /billing/stripe`, is the only thing that adds credit: it checks Stripe's signature and time, takes usd only, and keeps the ledger `agent_credit` (migration 0008), keyed so the same news twice adds nothing. A refund takes the refunded total off.
  - **Budgets** count what was bought on top of the allowance. While a person spends it, the daily limit and the server's monthly budget do not stop them. The refusals point to Agent use when buying is on.
  - Tests: `billing/billing.test.ts` (7), options (1), and `e2e/billing.spec.ts` (2 at two sizes) against a stand-in Stripe on the test server's API port.

- **Reading another owner's data** (docs/design/magnetic-shared-data.md).
  - **The Data page,** `/settings/data` (Data on Your apps), tabbed by the workspaces a person manages:
    - each of the workspace's datasets, with whom it is shared, Stop sharing, and a form to share it read only with a person's verified email or an org's short name;
    - the datasets other owners shared with this workspace, with the `uses.external` that reads one.
  - **A share is a standing signed grant** (`StateGrants`), from the workspace to the other workspace, on the address `<workspace>/<dataset>/data`, read only on `$`, until it is stopped. The audit names the person who shared or stopped it. Shared by me lists it, as "the dataset <name>". An org whose policy keeps grants in the org refuses sharing outside it.
  - **An app reads it** with `uses.external.<alias> = { owner, dataset }` (stateui-app). Its records show at `$.external.<alias>`, live, and the logic runs on their changes; the app can never write them. `SharedData` checks the signed grant as a read opens and on each change, and stopping a share clears the reading apps at once.
  - **The agent is told** what datasets are shared with the app's workspace, with their fields and how to read each.
  - **A Shared data panel in the editor** (rail button, key D): the datasets shared with the app's workspace, who shared each and its fields, from `GET /edit/<id>/shared-data`. Pressing one asks the agent to show it in the app; Manage data opens the Data page.
  - Tests: `sharing/sharedData.test.ts` (6), and `e2e/data.spec.ts` (4 at two sizes), with a `/dataset` control route that seeds a dataset and a verified email.

- **M8's gaps filled.**
  - **An org can turn connections off.** A new policy, `connections` (on by default), on the org's settings page. While it is off:
    - every call of the org's apps is refused, with the reason in the effect's status;
    - the agent is not told of the org's connections;
    - the Connections page says so and offers no Try.
  - **The Connections page speaks four languages** (`http/connectionText.ts`), as the other pages do. The reasons a change was refused still come in English, as on the org pages.
  - **A Connections panel in the editor** (rail button, key C), in the library's place:
    - it lists the endpoints of the app's workspace, with their method, host, path and params, from `GET /edit/<id>/connections` (never a key or secret);
    - pressing one asks the agent to show what it answers in the app;
    - Manage connections opens the Connections page, for those who manage the workspace's connections.
  - **The editor's top bar names the workspace** the app is in: "Yours", or the org's name.
  - Tests:
    - `appCalls.test.ts`: the panel's answer, and an org's calls refused while its policy is off and made again once it is on;
    - `e2e/connections.spec.ts`: the page in German, the editor panel asking the agent, and an org with connections off.

- **Connections: apps call outside APIs** (M8, N6).
  - **The page.** `/settings/connections` (Connections on Your apps) holds the connections of a workspace: the person's own, or an org's they are an admin or owner of. A connection has a name, an https base URL, how it signs in, and its endpoints.
    - **Sign-in:** none; a key in a header or the query; OAuth 2 client credentials; or OAuth 2 sign-in with refresh, through Connect (state and PKCE, `/connections/oauth/callback`).
    - **Endpoints:** a name, a method, a path with `{params}`, query values, a JSON body, and where the records are in the answer.
    - **Try** calls an endpoint and shows its answer.
  - **Secrets stay on the server.** Keys, client secrets and tokens are sealed with the server's key (`SecretBox`, migration 0007). The page shows only whether each is set. Nothing goes into a document, an app's state, a page or the agent.
  - **Apps call through a logic effect.** `logic.effects.<name> = { request, run: "http", status, value | records }`, with `{ connection, endpoint, params }` written at the request path. Each running app gets its own effect, bound to its workspace through stateui-mcp's new per-instance `logicFunctions`. The answer lands where effects put it; a refusal lands in the status with its reason.
  - **Guarded** (`connections/guard.ts`):
    - https only, and no user or password in a URL;
    - only the connection's own host, and a param cannot leave the path;
    - every address the name resolves to is checked as the call connects, so no private, loopback, link-local (169.254.169.254), CGNAT or reserved address, in IPv4 or IPv6, can be reached;
    - no redirect is followed;
    - 10 s, 1 MB, and 60 calls a minute per app;
    - each call is reported with its workspace, app, connection, endpoint, status and time, and never a secret or a body.
  - **The agent is told** each connection's name and host, and its endpoints with their params, with every request. It writes effects that call them, and never makes connections.
  - **Sharing.** The Share panel says that a use link calls the app's outside APIs with the owner's connections.
  - Tests:
    - `connections.test.ts`: the guard's ranges and URLs, a name resolving to loopback, no redirect, the 1 MB cap; keys, client credentials, bodies, refusals, the rate limit, staying on the host; the agent's facts with no key;
    - `appCalls.test.ts`: an app's own logic calling a connection through the server, the answer in its state and the key nowhere in it;
    - `e2e/connections.spec.ts`: a key connection tried, a bad URL refused, OAuth connected through a stand-in provider and called, deletion.

- **Adding people to an org** (M8, N5).
  - **Invites wait on Your apps.** An invite to the verified email of someone who uses Magnetic shows on their Your apps under Invitations ("Join Acme · As a builder · from Ana"), with Join and Decline.
    - Joining opens the org.
    - Declining takes the invite away and stops its link (`declined_at`, migration 0006).
    - The page shows invites only to the person whose verified email they name, and not for an org they are in already (`Orgs.pendingFor`, `acceptInvite`, `decline`; `POST /orgs/invites/<id>/accept|decline`).
  - **Invites are emailed.** With `MAGNETIC_MAIL_FROM` (and `MAGNETIC_MAIL_REGION`, default us-east-2), an invite is sent through Amazon SES (`sesMailer`, `@aws-sdk/client-sesv2`): who invited whom to what, the link and when it ends, in plain text and in HTML. The settings page says it was emailed, and still shows the link once. A send SES refuses (the sandbox, a missing permission) is reported, and the link is shown as before. The JSON invite answer has `mailed`.
  - **Your apps lists your orgs** with your role. Each opens its settings, and Make an org opens the org page.
  - **Not as planned:** the plan added an existing person straight into the org. It asks them instead. Org admins can look at a member's state in org apps, and an answer that said "added" would have told an admin whether an email has an account.
  - **Text.** The new words are in English, German, French and Spanish.
  - Tests:
    - `orgs.test.ts`: waiting invites, joining and declining by id, a declined link;
    - `mail.test.ts`: the email's words and escaping, mailed and failed sends;
    - `e2e/orgs.spec.ts`: emailed, joined and declined from Your apps, and orgs listed.

- **Screens: a panel to add and manage them, and every screen on the canvas** (M8, N4).
  - **The Screens panel** takes the library's place beside the rail (the two take turns). The rail's new Screens button, or `P`, shows and hides it. It lists the app's screens, marks the one worked on and the one the app opens on, and can:
    - add a screen by name (a blank column);
    - rename the one worked on;
    - copy it with its parts;
    - make the app open on it;
    - delete it (asking first; never the screen the app opens on).
    A name that is not a screen name is refused with the rule.
  - **The canvas** shows every screen as a frame, left to right in the app's order. The live frame (the app, synced, inspected and edited) is in the slot of the screen it shows, labelled with the app's and the screen's names. Every other screen is a preview: the app's document opened on that screen, given the live data and kept in step with it.
  - **Choosing a screen.** Pressing a preview, or a screen in the panel, makes it the screen worked on: the live frame navigates there and takes the preview's place. When the app navigates by itself, the board moves so the live frame stays where it was.
  - **Weight.** Only the previews in view run, at most six. One out of view shows its name.
  - **Server:** `GET /edit/<id>/screens` lists the screens and the start screen. `POST` with `action` (`add`, `copy`, `rename`, `delete`, `home`) runs `ui_screen_create`, `ui_rename`, `ui_delete` or `ui_app_configure`, and answers with the list.
  - **Script:** `/assets/screens.js` (`SCREENS_JS`).
  - **Text:** the new words are in English, German, French and Spanish.
  - Tests:
    - `e2e/screens.spec.ts` (desktop): the panel and the frames in order, a preview pressed taking its place, copy, rename, open-on and delete, a bad name, previews out of view not running;
    - `inspectRoutes.test.ts`: the screens route;
    - `editor.browser.test.ts`: the rail with one more button.

- **Set a layout and a part's place in it by hand** (M8, N3). The inspector's Properties tab opens with two new sections, above the component's own properties:
  - **Layout**, on a node that lays out parts (a panel, a card, a screen): its type (column, row, grid, region or free-form `adhoc`), then that type's settings, such as gap, align, wrap, columns and rows. The fields come from stateui-app's `LAYOUTS`, so they follow the closed list.
  - **Place in its parent**, on a node inside a layout: the fields that layout gives a child, such as grow and height in a column, column, row and span in a grid, the area in a region, or x, y and size in a free-form layout.
  - **Changing the type** keeps the settings both types have (a column's gap stays when it becomes a row), drops the rest, and clears the children's placement fields the new type lacks, all in one write.
  - **The server** (`/edit/<id>/node`) now answers with the parent's layout type, the children's placements, and whether the component lays out parts. `/components` also returns the layouts. magnetic now depends on `@punyts/stateui-app` directly.
  - **Text.** The new labels are in English, German, French and Spanish.
  - Tests:
    - `e2e/editor.spec.ts` "Layout and placement": a column made a grid of two, a part spanning two columns, the gap kept from a column to a row;
    - `inspectRoutes.test.ts`: the node's layout answers.

- **The component library is a panel of its own, and components drag onto the app** (M8, N2).
  - **Where it is.** The library left the inspector's Add tab for a panel beside the rail. It shows when the editor opens on a wide window, and on a phone it is a sheet across the bottom that starts hidden. The rail's new Components button, or `A`, shows and hides it, and the browser remembers the choice. A fitted app is fitted again to the right of it. The inspector keeps Properties and State.
  - **Search as you type.** The search narrows the list with each letter, through `searchBox`'s new `input` event. Before, it narrowed only on Enter or when the box was left.
  - **Drag.** A card drags onto the app. The card (now `draggable`) holds the pointer and emits `grab`, `dragMove` and `dragEnd` with the pointer's place. The editor's frame covers the window, so the page reads those as its own pixels. Over the app frame the drop line shows where the component would land. Let go there, it lands as one `add`. Let go anywhere else, or press Escape, and it is cancelled.
  - **Press, then click.** Pressing a card and clicking the app still places it, which is the way on a phone.
  - **Text.** The panel's words are in English, German, French and Spanish.
  - Tests:
    - `e2e/editor.spec.ts`: shown and hidden, search by letter and category, press-then-click, drag and drop, a drop outside;
    - `inspectRoutes.test.ts`, `editor.browser.test.ts`: the rail is one button taller than the old editor's.

- **The whole UI under test with Playwright** (M8, N1). `npm run e2e` builds Magnetic and runs `e2e/`: 29 tests at desktop and phone sizes, covering sign-in and sign-out, Your apps, the editor, sharing and orgs, as a person uses them. The suite starts its own server (`e2e/server.mjs`) on a fresh schema with the dev users, the mock provider and the scripted agent, and makes a trace and a screenshot of each failure (`npm run e2e:report`). `npm run typecheck` checks the suite too.
- **A one-time agent allowance per person.** `--user-allowance` (`MAGNETIC_USER_ALLOWANCE`) caps what one person spends on the agent ever, for the beta's $5. `--daily-budget off` drops the daily limit. The server's monthly cap stays. Tests: `Budgets.test.ts`, `options.test.ts`.

- **Servers starting together no longer race to make Magnetic's own apps.** The sign-in and other page apps, the default editor, and each person's editor and home app are made under a Postgres advisory lock (`databaseExclusive`, one key for the system workspace and one per person): a server checks without it, and only when the app looks missing or old takes the lock, reads the parts again past its own index, and makes it if it is still needed. Before, two servers asked for the sign-in page at once both made it and one failed on the other's revision. Tests: `startupRace.test.ts` (fails with 500s without the lock).
- **A privacy page.** With `MAGNETIC_OPERATOR` and `MAGNETIC_CONTACT_EMAIL`, `/privacy` says in plain words, without a sign-in, what Magnetic keeps, why, who else sees it (the people you share with, Anthropic for the assistant, the host), how long, and how to have it deleted. A sign-in provider such as LinkedIn links to it. Tests: `publicOrigins.test.ts`, `options.test.ts`.
- **Behind a proxy, at two public origins** (M7, H1). `--runtime-origin` (`MAGNETIC_RUNTIME_ORIGIN`) beside `--public-origin`: the pages frame the app runtime from that origin, the runtime page lets only the public origin frame it, and the server answers only to those two host names (and loopback). A runtime origin on the public origin's host is refused. `magnetic migrate --app-role <role>` (`MAGNETIC_APP_ROLE`) grants the role the servers connect as the rows of every table, refusing a superuser or `BYPASSRLS` role. `docker/magnetic.compose.yml` in the workspace runs Caddy in front of two servers and a relay. Tests: `publicOrigins.test.ts`, `appRole.test.ts`, `options.test.ts`.
- **Several servers on one database.** `--mesh-port` (`MAGNETIC_MESH_PORT`, with `--mesh-host`, `--mesh-url`, `--node-id` and `--region`; `MagneticOptions.statenet`) runs a server as a node of the statenet: it registers in the directory and heartbeats, signs its own node certificate with the statenet's authority (an `owner_key` of `statenet`, sealed with `MAGNETIC_SECRET_KEY`), owns the instances it is first asked for, tunnels views of the others to their servers, hears other servers' part changes, and lets its instances go when it stops. `statenet_namespace` (migration 0005) names the workspace of each placed address. `magnetic relay-certificate` writes a relay's key, certificate and the authority key. `docker/statenet.compose.yml` in the workspace runs two servers, Postgres and a relay. Tests: `statenet.test.ts`, `options.test.ts`.

- **`npm run start:live`** starts Magnetic with Node reading `../.env` (the workspace root's, which git ignores) when it exists, so the API key for the real agent can live in a file instead of the shell. The workspace's `npm run magnetic:live` uses it with the development users.
- **Take one thing out of the chat.** Each component added to the chat is now a chip on the chat bar ("About:" and then the chips), with its own × to take it out; Clear still takes them all. Built on the new StateUI `chipList`. Test: `editor.browser.test.ts` (two added, one taken out, the other kept).
- **The chat bar is even again.**
  - **One height.** The chat button, the request, the model menu and Send are all 36 px, 6 px apart, with the same space at both ends. Before, they were 32 and 36 px, aligned at the bottom, and 3 px apart.
  - **The request.** Its line sits in the middle of its box, it has 18 px corners so its focus ring is round like the bar, and its text starts 14 px in.
  - **The corners and lines.** The bar keeps 25 px corners when the lines above it show, instead of rounding into a lozenge as a pill would. The "About" and status lines sit 14 px in, as the old ones did.
  - A model name too long for its menu now ends in "…".
  - Test: `editor.browser.test.ts` now checks the chat bar's spaces and heights with the top corners'.
- **The top corners are spaced evenly.** Their parts are 6 px apart, as wide as the corners' own padding (it was 3 px, so the logo almost touched the name). Open is a soft button, so its box shows like the frame size menu's, and the menu is as tall as Open now that a field has no space under it for an empty message. Test: `editor.browser.test.ts` (one gap, the same padding at both ends, one height).
- **The editor draws the old editor's icons.** The chat, Send, Use, Move, Select, zoom out, zoom in, fit and appearance buttons show the glyphs of the hand-written editor (41fa580) again, from the editor app's own icon set (`EDITOR_ICONS`, given to `ui_app_create` as `icons`) instead of the nearest Tabler icons. The old appearance circle is written as a path. A person's untouched editor is made again, since the definition changed. Tests: `editor.browser.test.ts` (each button draws its old paths), `inspectRoutes.test.ts` (the served document carries the icons, and the icons map leaves them out).
- **The editor is held to the old design by a test.** `editor.browser.test.ts` measures the name and Share corners, the rail, the zoom and the chat bar at a wide window, and compares them with what the old editor (41fa580) measured. Heights may differ by 4% or 8 px, widths by 15%; the chat bar must be 640 px, and the corners sized by what they hold. It found the rail's toggles had lost the 4 px gap between them; they have it again.
- **`npm run ui:build` and `npm run magnetic:dev`** in the workspace: the UI layers built in order in about 20 s, then Magnetic started.

- **Add a component to the chat.**
  - **In the editor.** With a component selected, the Properties tab has "Add to chat". The component shows on the chat bar by its type and key, as "About: button · save", alongside anything else the next request is about (up to five). Clear removes them.
  - **For the agent.** The next request gives it the component as the app mounts it, two levels deep: which component it is, its settings and what it holds. Before, a node came only as a one-line note.
  - **Text.** "Add to chat" in English, German, French and Spanish.
  - Tests: `editor.browser.test.ts` and `agentRoutes.test.ts`.
- **The inspector scrolls, and is a bottom sheet in a narrow window.**
  - **Scrolling.** Its tabs take its height and the open tab scrolls. Before, a component with many properties spilled out below it.
  - **Narrow windows.** Below 760 px it is a sheet across the bottom, 45% of the height, as the old editor's was, so the app stays in view. It also stays above the chat bar when the bar shows what the request is about.

- **The editor matches the old one, checked side by side against commit 41fa580.**
  - **Theme.** Words and buttons are in the regular weight; the app's name is bold; floating panels have 12 px corners (`panel.radius`).
  - **Icons.** They are ink, not accent, and the appearance button uses the old half-filled circle (`contrast`).
  - **Pill panels.** A pill panel's clip and shadow are round at its ends.
  - **Canvas fit.** It fits around whichever rail is showing, and again when the other rail takes its place, until you pan or zoom yourself. Before, a narrow window put the frame under the top rail.

- **The editor is compact again, as it was before it became a StateUI app.**
  - **Panels size to their contents.** The corners, the rail and the zoom have no fixed width any more (they were 440, 104 and 196 px).
  - **The rail** has the tools, a line, a small uppercase "Show" and the toggles.
  - **The chat bar** is a pill: a borderless request box, the model in a soft pill and a round Send button, all on one line.
  - **Narrow windows**, as the old CSS had them:
    - every panel narrows to fit the window;
    - below 1120 px the zoom moves above the chat bar;
    - below 760 px the rail runs along the top and the sheets open below it;
    - below 480 px the model menu is hidden.
  - Built on the new StateUI `corners`, field `variant`, `text` `caps`, content-sized `adhoc` panels and `wrap: false`.

- **A layout shows itself while you point at it.** With the select tool, the pointer over a layout rather than over one of its children (in a gap, an empty track, the empty part of the area) shows that layout: its area dotted, each child as a box, the gaps hatched and, in a grid, every cell outlined, filled or not, under a tag with the layout and its settings (`panel · cards · grid cols 3 gap md`). Over a child, the child is outlined as before. Tests: `editor.browser.test.ts`.
- **The editor looks and works as it did, now in StateUI.** Magnetic's apps (the editor, the sign-in and link pages) use a `magnetic` theme, made with the theme tools, holding the colours, shadow and corners Magnetic's CSS had, light and dark. The logo is the way back to your apps again (a clickable `image`); the rail is in the middle of the left edge (adhoc `center`) with the tools one above the other and the Show toggles as buttons that fill while on; the chat bar and the chat are centred at their old width. V, H, S, 0, 1, - and = and Escape work with the focus in the editor too, but not while you type there. The panels cast their shadows again (the page draws them under the clipped frame), and the app no longer shows at the top left for a moment before the canvas fits it. Tests: `editor.browser.test.ts`.
- **Magnetic is made with StateUI, and you can edit the editor.** The editor (its corners, the rail, the zoom, the chat bar and the chat, the inspector, the Share and appearance sheets, a blank app's ideas) is a StateUI app, `magnetic-editor`, and looks as it did: panels floating over the canvas. The canvas stays the page's (the app's live frame on a board that pans and zooms); the editor's frame covers the window above it and the page clips it to the panels, from where the frame says they are (`watch`), so every other click reaches the canvas. The page drives the editor only through its data (`$.data.editor` and its lists) and its emits, and finds two parts by their key (`stage`, `propertyFields`), so the editor can be changed freely. Each person has their own copy, made from Magnetic's in their language: Your apps has Edit the editor (it opens in the editor, and each change shows in the editor around it at once) and Reset the editor; Magnetic's copy replaces an untouched one when it ships a new editor, and a person whose editor does not load gets Magnetic's with a note. The sign-in and share-link pages are StateUI apps too (`magnetic-signin`, `magnetic-link`), and every app Magnetic makes for itself carries German, French and Spanish as locales, written with `ui_locale_write`. Tests: `EditorApp.test.ts`, `editor.browser.test.ts` (driving the editor's frame), and the route tests.
- **Dark mode and four languages.** Each person picks light, dark or the system's look, and English, German, French or Spanish: in two menus at the top of Your apps, and in a sheet beside Share in the editor. The choice is kept per person (`users/<id>/magnetic/prefs.json`, `POST /prefs`); until they choose, Magnetic follows the system and the browser's language. Every page follows it: the sign-in and link pages, Your apps, the editor, the chat, the share sheet, the inspector (one app per language) and the app frame itself, whose components speak the language too. The words are in `src/http/text.ts`, checked complete for every language by the type. Tests: `Preferences.test.ts`, `agentRoutes.test.ts`.

- **The inspector matches the editor.** It follows the system's light or dark setting, as the editor's panels do, and switches when it changes.

- **A blank app says what to do.** The editor of an app with nothing on its screens shows, over the empty frame, a note to tell the agent what to build and three ideas; an idea fills the chat box, and the note goes once a request is sent (and while the chat is open). Test: `agentRoutes.test.ts`.
- **Your apps, laid out.** The home page is a centred column: Magnetic and Sign out, a "Make an app" box with the name field beside its button, then your apps and the apps shared with you as tight rows of cards; it fills a phone's width.
- **The inspector has room.** Add lists each component as a card with its name and a short summary, in a list that fills the panel; the State tab's tree and its changes feed have heights of their own, so the tree shows more than one row.

- **Closing the inspector lets the selection go.** The inspector's close button, pressing the Select tool again, or V (the Use tool) now clears the selected part's outline and closes the inspector. The Hand tool keeps both. Test: `editor.browser.test.ts`.
- **The inspector starts closed.** The editor opens with the Use tool on and the inspector hidden; the Select tool opens it. While hidden it still loads (it is invisible, not removed), so it opens with its tabs ready. Test: `editor.browser.test.ts`.
- **Fix: the chat closes.** Its close button and Escape closed the chat, then put the focus back in the chat bar, and focusing the bar opens the chat, so it opened again at once. The focus a close puts back no longer opens it. Test: `editor.browser.test.ts`.
- **The inspector: edit by hand, and see the state.** A panel at the right of the editor, itself a StateUI app,
  with three tabs. Properties edits the selected node, a field per property. Add places a component where you
  click: between the children of a column or row, beside a cell of a grid, or at the point of an `adhoc`
  layout. State shows `$.data` as a tree, which nodes show each path and which logic reads and writes it, and a
  feed of changes as they happen. The Select tool (S) outlines and selects a part of the app; drag it or press
  Alt+Arrow to move it, Delete to remove it. Every change is one checked `ui_nodes_write`. "Ask the agent" adds a
  path to the next turn, and the Data toggle shows the shape of the data above the chat bar.
- **The logo.** Every page has it as its icon, the sign-in page and the editor show it, and `/assets/logo.svg`
  serves it.
- **Your apps is a StateUI app.** The home page is the app `your-apps` in each workspace: a grid of cards, one
  per app and one per app shared with the person, a field and button to make an app, and Sign out. Magnetic
  writes the lists into its data on each visit. A card opens the app at `/apps/<appId>`, full page, with no
  editor. It is made again when Magnetic ships a new definition (a stamp in `users/<id>/magnetic/home.json`).
- **Ctrl+Shift+E opens the editor on the app** (Cmd+Shift+E on a Mac), and again closes it. The canvas, the
  panels and the chat come in over the app, which can then be panned and zoomed. The address switches between
  `/apps/<appId>` and `/edit/<appId>` without a reload. The key works while the app has focus, as the runtime
  hands it to the page. A hint shows it the first time an app is opened.
- **The app is a frame on a canvas.** Instead of padding the app clear of the floating panels, the app sits in a
  frame (Desktop, Tablet or Phone) on a board that pans and zooms: scroll or drag the board to pan, Ctrl+scroll
  or pinch to zoom, the Move tool or Space to pan over the app, and a zoom control with Fit and 100%. The view
  is kept per app in the browser.
- **The editor floats on the app.** The app fills the page, and the editor sits on it in rounded panels: the name
  at the top left, Share at the top right, the context toggles on a rail at the left and a chat bar at the bottom
  centre. The chat opens above the bar when it is focused or a turn starts, and closes with its button or Escape.
  Enter now sends (Shift+Enter for a new line), and the bar grows with the request. Before, the chat was a
  column at the right.
- **The agent builds instead of reading.** Its instructions now say that the app already exists (no
  `ui_app_create`), that the check is `ui_validate` only, and how behavior works (links write back, a button runs
  only set, toggle, emit and navigate, so saving a record is a rule). They give a short path for a new app and a
  worked to-do example, checked in a browser, written as shallow section writes. On Haiku 5.5 a to-do list, a reading
  list and a tip calculator now build in 12 to 20 tool calls for under 1.5 cents each; before, a to-do list spent 40
  calls and built nothing.
- **A tool input that is not JSON is retried.** The SDK reports it as its own error, which was not caught, so the turn
  failed. It is now retried twice, with a note asking for shallower inputs.
- **"No valid API key" only for a missing key.** The message was given for any error whose text held "auth", such as
  a tool input with an "author" field.
- **A model per turn.** The editor has a model menu beside Send: Haiku 5.5, Sonnet 5.5 and Opus 5.5 by default
  (`--models`, `MAGNETIC_MODELS`, `agent.models`; `AGENT_MODELS`). The browser remembers the pick and each turn
  posts it; a model not offered is refused with 400. The default model is now `claude-haiku-5-5`, as every turn is
  paid for.
- **Budgets hold mid-turn.** A turn ends as soon as a request spends the last of the user's daily or the server's
  monthly budget, so a hard limit is passed by one request at most. Before, the turn that crossed it ran to its end.
- **A logo**, in `brand/` (SVG, and PNGs at 512, 300 and 100 pixels).
- Tests: a turn on the picked model, the menu in the editor, a model not offered, a turn ended by the budget, and
  `--models`.
- **M6, sharing.**
  - The editor's **Share** panel makes links to an app: `use` (the default: the person gets their own instance of
    the app, with their own data), `view` (the owner's instance, live and read only) and `remix` (a copy of the app
    in the person's own workspace). It lists the links with how many people opened each, and has Copy and Revoke.
  - `Grants` keeps the links in `grants.json`, each with a random 32-character token and the people who opened it.
    Every link needs a signed-in person.
  - `GET /s/<token>` opens a link: `use` and `view` go to `/apps/<appId>`, and `remix` shows a page with a Remix
    button (`POST /s/<token>/remix`), which copies the app and the parts it reaches and opens the copy's editor.
  - The home page lists the apps shared with the person under "Shared with you".
  - **Revoke** closes the open views of everyone who opened the link and tells their browsers, which delete what
    they kept of the app. A browser that was away is told on its next visit or connection. A remix is a copy and
    keeps working.
  - The starter apps (the showcase) cannot be shared: they have the same id in every workspace.
  - Tests: `src/sharing/Grants.test.ts` and `src/server/sharing.test.ts` (a `use` link gives the person their own
    instance; a `view` link rejects changes and file uploads; revoke closes the socket with the `revoked` error;
    a browser that was away is scrubbed; a remix works after the revoke; another owner cannot revoke).
- **M3, the editor and the agent.**
  - `/edit/<appId>` shows the live app beside a chat. `POST /new` makes an app and opens it there.
  - The chat box has the context toggles Theme, Layout, Data, Logic and Screens. Each adds what a read-only tool
    says about that part of the app to the turn.
  - `AgentTurns` runs the agent on the server over the user's own stateui-mcp tools, one turn at a time per user,
    streaming what it says and does to the page (server-sent events). The browser and answer tools are withheld.
  - The activity drawer lists each tool call, has Stop and "Keep open", and closes 4 s after the turn.
  - `ClaudeModel` calls the Claude API (`@anthropic-ai/sdk`): streaming, adaptive thinking with progress notes,
    cached system prompt and tools, eager tool input streaming, and the server-side fallback on a refusal. The
    model is `--model` (default `claude-opus-5-5`) at `--effort` (default `high`).
  - `Budgets` prices each request and refuses a turn once the user's daily budget (`--daily-budget`, default $1)
    or the server's monthly budget (`--monthly-budget`, default $100) is spent.
  - Each app's chat is kept and comes back when the editor is opened again.
  - `--mock-agent` (loopback only) plays a scripted agent, to try the editor without an API key.
  - Tests: `src/server/agentRoutes.test.ts` (a turn against recorded answers writes nodes; stop; the tool-call
    limit; a refusal; a spent budget; the earlier chat), `src/agent/Budgets.test.ts`, and the new options.
- **M2, LinkedIn sign-in.**
  - `OidcSignIn` signs people in with OpenID Connect providers through `openid-client`, using the authorization code
    flow with state, nonce and PKCE. The ID token's signature is checked against the provider's keys.
  - `linkedInProvider` is LinkedIn's preset, set with `MAGNETIC_LINKEDIN_CLIENT_ID` and
    `MAGNETIC_LINKEDIN_CLIENT_SECRET`.
  - A sign-in in flight is bound to its browser by the cookie `magnetic_signin`, and its callback is accepted once.
  - **Back to where they were:** a page request without a session goes to `/signin?next=<path>`, and signing in
    returns there.
  - `--public-origin` sets the redirect URIs. Cookies are `Secure` when the public origin is HTTPS.
  - `--mock-provider` runs a mock provider beside the server, on loopback only. `npm run magnetic` turns it on.

- **M1, the multi-user server.**
  - `startMagnetic` and the `magnetic` CLI embed the stateui-mcp browser endpoint with one workspace per signed-in
    user (`Workspaces`). Each workspace has its own folder and owner id, opens on first use, and closes when it has
    been idle with no view or when too many are open.
  - **Development sign-in:** `--dev-user`, on loopback hosts only.
  - **Users and identities:** `Accounts`, in `accounts.json`.
  - **Sessions:** `Sessions`, keeping only the hashes of the tokens, for 30 days. Signing out closes that
    session's sockets.
  - **Without a session:** a page goes to `/signin`, and anything else gets 401.
  - **Logic limits:** a `call` or effect with no function fails, and more than 20 timers in one second stop an
    instance's logic.
  - **Socket rate limit:** 50 frames a second per view socket.
  - **Starter app:** a new workspace gets the component showcase.
  - **Pages:** Magnetic's own pages send `Referrer-Policy: same-origin`, so their forms post with an `Origin`.
