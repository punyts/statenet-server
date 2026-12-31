#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { CHAT_SOURCE, localSecretKey, localTls, seedSettings, type ServerOrg } from '@punyts/statenet/edge';
import { ServerMail, sesDelivery } from '@punyts/statenet/edge';
import { edgeCrypto } from '@punyts/statenet/edge';
import { generateVapidKeys } from '@punyts/stateui-app/core';
import { join, resolve } from 'node:path';
import { generateKeyPair } from '@punyts/statenet';
import { SecretBox } from '@punyts/statenet/edge';
import { startStatenetAggregate, StatenetAuthority } from '@punyts/statenet/node';
import { createReporter } from '@punyts/core';
import { HELP_TEXT, parseOptions, UsageError } from './options.js';
import { listenToLibraries } from '@punyts/statenet/edge';
import { linkedInProvider } from '@punyts/statenet/edge';
import { bucketObjects, startPgEdge } from './backend.js';
import { runHostTask } from './hostTasks.js';
import { embeddingSources, EmbeddingIndex, exportKnownEmbeddings, grantAggregateEmbeddings, hashEmbedder, loadKnownEmbeddings, localEmbedder, PART_SOURCE, queueAllRecords, moveStateUiToRecord, readKnowledgeCorpus, workspaceSaves } from '@punyts/stateui-pg';
import type { KnownEmbeddingsFile } from '@punyts/stateui-pg';
import { SEED_OWNERS, seedEmbeddingsFileOf } from '@punyts/statenet';
import { assertMigrated, createDatabase, grantAggregateRole, grantAppRole, grantKeys, migrate, moveStreamsToObjects, moveToRecord, indexRecord, PgAuthorityKeys, recordReader, recordWriter } from '@punyts/statenet-pg';
import type { NamespaceReader } from '@punyts/statenet-pg';
import { createFileObjectStore } from '@punyts/statenet/edge';
import type { Embedder } from '@punyts/stateui-pg';
import { Feedback, StateEdgeRecords } from '@punyts/statenet/edge';
import { MockModelProvider } from '@punyts/stateui-app/core';
import { OwnerNumbers } from '@punyts/statenet/node';
import { PgEdgeRecordStorage, PgOwnerStore } from '@punyts/statenet-pg';
import { AGGREGATE_READS, ALL_MIGRATIONS } from './storage/db.js';
import type { OidcProvider } from '@punyts/statenet/edge';
import { ClaudeAskModel, magneticAgent } from '@punyts/magnetic-agent';
import { MockAgentModel } from '@punyts/magnetic-agent/testing';
import { startMockOidcProvider } from '@punyts/statenet/edge/testing';

/** The embedder the options name; the local model only when its package is installed, as it never falls back to another */
async function embedderOf(kind: 'local' | 'hash' | 'off', modelCache: string | undefined): Promise<Embedder | undefined> {
    if (kind === 'off') return undefined;
    if (kind === 'hash') return hashEmbedder();
    const name = '@huggingface/transformers';
    const installed = await import(name).then(
        () => true,
        () => false
    );
    if (!installed) {
        process.stderr.write('statenet-server: semantic search is off: the local model needs @huggingface/transformers (npm install @huggingface/transformers -w @punyts/stateui-pg), or start with --embedding hash\n');
        return undefined;
    }
    return localEmbedder(modelCache === undefined ? {} : { cacheDir: modelCache });
}

/**
 * The network listener's address and TLS: the operator's files, or a certificate for the address and this machine's
 * name from the local authority in `<dataDir>/tls` (docs/design/statenet-network.md, S10)
 */
async function networkOf(network: { host: string; tlsCert?: string; tlsKey?: string }, dataDir: string): Promise<{ host: string; key: string; cert: string }> {
    if (network.tlsCert !== undefined && network.tlsKey !== undefined) return { host: network.host, key: await readFile(network.tlsKey, 'utf8'), cert: await readFile(network.tlsCert, 'utf8') };
    const machine = hostname().toLowerCase();
    const names = [...new Set([network.host.toLowerCase(), machine, `${machine}.local`])].filter((name) => /^[a-z0-9.:-]+$/.test(name));
    const tls = await localTls(join(dataDir, 'tls'), machine, names);
    if (tls.made) process.stderr.write(`statenet-server: made a certificate for ${names.join(', ')}; other computers trust ${tls.authorityFile} once\n`);
    return { host: network.host, key: tls.key, cert: tls.cert };
}

async function main(): Promise<void> {
    let options;
    try {
        options = parseOptions(process.argv.slice(2), process.env);
    } catch (error) {
        if (error instanceof UsageError) {
            process.stderr.write(`${error.message}\n\n${HELP_TEXT}`);
            process.exitCode = 2;
            return;
        }
        throw error;
    }
    if (options.help) {
        process.stdout.write(HELP_TEXT);
        return;
    }
    if (options.command === 'vapid-keys') {
        const keys = await generateVapidKeys(edgeCrypto());
        process.stdout.write(`EDGE_VAPID_PUBLIC_KEY=${keys.publicKey}\nEDGE_VAPID_PRIVATE_KEY=${keys.privateKey}\n`);
        return;
    }
    if (options.databaseUrl === undefined) {
        process.stderr.write(`statenet-server: a database is needed: --database-url or EDGE_DATABASE_URL (postgres://...)\n\n${HELP_TEXT}`);
        process.exitCode = 2;
        return;
    }
    const database = createDatabase({ url: options.databaseUrl });
    /** The product's system seed (owner 1) and the file of its vectors */
    const product = options.product === undefined ? undefined : { seed: join(resolve(options.product), 'seed'), embeddings: join(resolve(options.product), 'seed.embeddings.json'), knowledge: join(resolve(options.product), 'knowledge') };
    /** The record (docs/design/statenet-persistence.md): the bucket hosted, a folder on one machine */
    const record = options.recordBucket !== undefined ? bucketObjects(options.recordBucket, options.recordRegion) : createFileObjectStore(options.recordDir);
    /**
     * Applies the migrations. The state Postgres keeps from before the record is written to it first, read from the
     * tables as they are, since the migrations drop them; the index of the record is built after
     * (docs/design/statenet-persistence.md, "The move"). On a database moved already both do nothing
     */
    const migrateAll = async (print: (line: string) => void) => {
        const ui = await moveStateUiToRecord(database, record);
        const moved = await moveToRecord(database, record);
        if (moved.namespaces + moved.keys + moved.owners + ui.releases + ui.settings > 0)
            print(`statenet-server: moved ${moved.namespaces} namespaces, ${moved.keys} keys, ${moved.owners} owners, ${ui.releases} released bodies and ${ui.settings} dataset settings to the record\n`);
        const applied = await migrate(database, ALL_MIGRATIONS);
        const indexed = await indexRecord(database, record);
        if (indexed > 0) print(`statenet-server: indexed ${indexed} namespaces of the record\n`);
        return applied;
    };
    const bucketOptions = { record };
    /** Each seed's file of vectors: beside its seed (`seedEmbeddingsFileOf`), the product's system seed's in the product */
    const embeddingsFileOf = (owner: string): string | undefined => (owner !== SEED_OWNERS.system ? seedEmbeddingsFileOf(owner) : product?.embeddings);
    /** EDGE_SECRET_KEY, or the one this data directory keeps, made on first use */
    const secretKey = async (): Promise<string> => {
        if (options.secretKey !== undefined) return options.secretKey;
        const local = await localSecretKey(options.dataDir);
        if (local.made) process.stderr.write(`statenet-server: made a secret key in ${join(options.dataDir, 'secret-key')}; keep it, or set EDGE_SECRET_KEY\n`);
        return local.key;
    };
    if (options.command === 'migrate') {
        try {
            const applied = await migrateAll((line) => process.stdout.write(line));
            process.stdout.write(applied.length === 0 ? 'statenet-server: the database is up to date\n' : applied.map((migration) => `statenet-server: applied ${migration.owner} ${String(migration.version).padStart(4, '0')} ${migration.name}\n`).join(''));
            if (options.appRole !== undefined) {
                await grantAppRole(database, options.appRole, { readOnlyState: options.aggregateRole !== undefined });
                process.stdout.write(`statenet-server: ${options.appRole} may read and write the tables${options.aggregateRole === undefined ? '' : ", and only read people's state"}\n`);
            }
            if (options.aggregateRole !== undefined) {
                await grantAggregateRole(database, options.aggregateRole, AGGREGATE_READS);
                await grantAggregateEmbeddings(database, options.aggregateRole);
                process.stdout.write(`statenet-server: ${options.aggregateRole} may write people's state\n`);
            }
            // The search index of the configured model is the owner's to make; the servers may not own the table
            const embedder = await embedderOf(options.embedding, options.modelCache);
            if (embedder !== undefined) {
                await new EmbeddingIndex(database, embedder, embeddingSources(recordReader(database, record))).ensureIndex();
                process.stdout.write(`statenet-server: the search index of ${embedder.model} is ready\n`);
                // The vectors the seeds ship for this model (seed-embeddings), so a server does not embed them again
                for (const owner of Object.values(SEED_OWNERS)) {
                    const path = embeddingsFileOf(owner);
                    const text = path === undefined ? undefined : await readFile(path, 'utf8').catch(() => undefined);
                    if (text === undefined) continue;
                    const file = JSON.parse(text) as KnownEmbeddingsFile;
                    if (file.model !== embedder.model || file.dimensions !== embedder.dimensions) continue;
                    process.stdout.write(`statenet-server: seed ${owner} has ${await loadKnownEmbeddings(database, file)} vectors of ${embedder.model}\n`);
                }
            }
        } finally {
            await database.close();
        }
        return;
    }
    if (options.command === 'feedback') {
        try {
            await assertMigrated(database, ALL_MIGRATIONS);
            // Read from storage only: the feedback is the system owner's edge records, and reading takes no authority
            const numbers = new OwnerNumbers(new PgOwnerStore(database));
            await numbers.load();
            const entries = await new Feedback(new StateEdgeRecords(new PgEdgeRecordStorage(database, recordReader(database, record), record), numbers, async () => undefined)).latest(100);
            if (entries.length === 0) process.stdout.write('statenet-server: no feedback yet\n');
            // The oldest first, so the newest ends the output
            for (const entry of entries.reverse()) {
                process.stdout.write(`\n${entry.at.toISOString()}  ${entry.kind}  ${entry.userName}${entry.email === null ? '' : ` <${entry.email}>`}${entry.appName === null ? '' : `  in ${entry.appName} (${entry.appId})`}\n${entry.text}\n`);
            }
        } finally {
            await database.close();
        }
        return;
    }
    if (options.command === 'relay-certificate') {
        try {
            if (options.nodeId === undefined) throw new Error('relay-certificate needs the relay\'s --node-id');
            await assertMigrated(database, ALL_MIGRATIONS);
            const keys = generateKeyPair();
            const issued = await new StatenetAuthority(new PgAuthorityKeys(database, new SecretBox(await secretKey()), record)).issue(options.nodeId, 'relay', keys.publicKey, options.relay.region ?? '', options.relay.group, options.relay.endpoint);
            await mkdir(options.out, { recursive: true });
            const keyFile = join(options.out, `${options.nodeId}.key.json`);
            const certificateFile = join(options.out, `${options.nodeId}.certificate`);
            await writeFile(keyFile, JSON.stringify(keys), { mode: 0o600 });
            await writeFile(certificateFile, `${issued.certificate}\n`);
            await writeFile(join(options.out, `${options.nodeId}.authority`), `${issued.authorityPublicKey}\n`);
            process.stdout.write(`STATENET_NODE_ID=${options.nodeId}\nSTATENET_NODE_KEY_FILE=${keyFile}\nSTATENET_NODE_CERTIFICATE_FILE=${certificateFile}\nSTATENET_AUTHORITY_PUBLIC_KEY=${issued.authorityPublicKey}\n`);
        } finally {
            await database.close();
        }
        return;
    }
    if (options.command === 'aggregate') {
        const statenet = options.statenet;
        if (statenet === undefined) throw new Error('The aggregate needs --mesh-port');
        await assertMigrated(database, ALL_MIGRATIONS);
        const reporter = createReporter({ categories: ['info', 'warning', 'error'] });
        reporter.addListener((_timestamp, category, message, details) => {
            process.stderr.write(`[statenet-server-aggregate] ${category} ${message}${details === undefined ? '' : ` ${JSON.stringify(details)}`}\n`);
        });
        // The libraries' and the edge's areas report to @punyts/core's reporter
        listenToLibraries('statenet-server-aggregate', options.report, (line) => process.stderr.write(line));
        const nodeId = statenet.nodeId ?? 'aggregate-1';
        const embed = options.embedding !== 'off';
        // it writes the record and its role only the index tables; each save keeps the parts' read model, announces
        // their changes and, with search on, queues the embeddings. Saves the index missed are taken first
        const reads: NamespaceReader = { load: (address) => writer.storage.load(address) };
        const writer = recordWriter(database, record, { node: nodeId, readModels: workspaceSaves({ embedParts: embed, embedRecords: embed, announceAs: nodeId, record: reads }) });
        const caught = await writer.catchUp();
        if (caught > 0) process.stderr.write(`statenet-server: the index took ${caught} saves it missed\n`);
        // and every minute, for a save the index missed while running (Postgres unreachable for a moment)
        const catching = setInterval(() => {
            void writer.catchUp().catch((error: unknown) => process.stderr.write(`statenet-server: the index could not catch up: ${error instanceof Error ? error.message : 'error'}\n`));
        }, 60_000);
        catching.unref();
        const aggregate = await startStatenetAggregate({
            nodeId,
            authority: new StatenetAuthority(new PgAuthorityKeys(database, new SecretBox(await secretKey()), record)),
            storage: writer.storage,
            grantKeys: () => grantKeys(database),
            // it may restart beside running servers: it learns their leases before it gives any out (a lease is 10 seconds)
            recoverMs: 12_000,
            ...(statenet.meshHost === undefined ? {} : { host: statenet.meshHost }),
            port: statenet.meshPort,
            ...(statenet.region === undefined ? {} : { region: statenet.region }),
            report: (message, fields) => reporter.report.info(message, fields)
        });
        process.stderr.write(`statenet-server: the statenet's aggregate ${aggregate.nodeId} listens on ${aggregate.url}\n`);
        let stopping = false;
        const stop = (): void => {
            if (stopping) return;
            stopping = true;
            clearInterval(catching);
            void aggregate
                .close()
                .then(() => database.close())
                .finally(() => process.exit(0));
        };
        process.on('SIGINT', stop);
        process.on('SIGTERM', stop);
        return;
    }
    const embedder = await embedderOf(options.embedding, options.modelCache);
    if (options.command === 'reindex') {
        try {
            if (embedder === undefined) throw new Error('reindex needs an embedder: --embedding local or hash');
            await migrateAll((line) => process.stderr.write(line));
            // Every part, chat entry and embedded record field of every workspace: the migration owner role sees past row-level security
            await database.query("INSERT INTO embedding_job (workspace_id, source_kind, source_id) SELECT workspace_id, $1, kind || '/' || id FROM part", [PART_SOURCE]);
            await database.query('INSERT INTO embedding_job (workspace_id, source_kind, source_id) SELECT workspace_id, $1, id::text FROM chat_entry', [CHAT_SOURCE]);
            await queueAllRecords(database, recordReader(database, record));
            const index = new EmbeddingIndex(database, embedder, embeddingSources(recordReader(database, record)));
            await index.drain();
            process.stdout.write(`statenet-server: everything is embedded with ${embedder.model}\n`);
        } finally {
            await database.close();
        }
        return;
    }
    if (options.command === 'seed-embeddings') {
        try {
            if (embedder === undefined) throw new Error('seed-embeddings needs an embedder: --embedding local or hash');
            await migrateAll((line) => process.stderr.write(line));
            const index = new EmbeddingIndex(database, embedder, embeddingSources(recordReader(database, record)));
            // The record fields models mark `embed: true`; the export keeps the seeds' only
            await queueAllRecords(database, recordReader(database, record));
            for (const owner of Object.values(SEED_OWNERS)) {
                const path = embeddingsFileOf(owner);
                if (path === undefined) continue;
                // The seed's workspace, from the addresses its namespaces were installed at
                const workspaceIds = (await database.query<{ workspace_id: string }>('SELECT DISTINCT workspace_id FROM statenet_namespace WHERE address LIKE $1', [`${owner}/%`])).rows.map((row) => row.workspace_id);
                if (workspaceIds.length === 0) throw new Error(`seed ${owner} is not installed in this database: start a server on it first`);
                // The migration owner role sees past row-level security
                await database.query("INSERT INTO embedding_job (workspace_id, source_kind, source_id) SELECT workspace_id, $1, kind || '/' || id FROM part WHERE workspace_id = ANY($2::uuid[])", [PART_SOURCE, workspaceIds]);
                await index.drain();
                const file = await exportKnownEmbeddings(database, embedder.model, embedder.dimensions, workspaceIds);
                await writeFile(path, `${JSON.stringify(file)}\n`);
                process.stdout.write(`statenet-server: wrote ${Object.keys(file.vectors).length} vectors of seed ${owner}\n`);
            }
        } finally {
            await database.close();
        }
        return;
    }
    if (product === undefined) {
        process.stderr.write(`statenet-server: a product is needed to serve: --product or EDGE_PRODUCT (a folder with seed/)\n\n${HELP_TEXT}`);
        process.exitCode = 2;
        await database.close();
        return;
    }
    if (options.migrate) {
        for (const migration of await migrateAll((line) => process.stderr.write(line))) process.stderr.write(`statenet-server: applied ${migration.owner} ${String(migration.version).padStart(4, '0')} ${migration.name}\n`);
    }
    const reporter = createReporter({ categories: ['info', 'warning', 'error'] });
    reporter.addListener((_timestamp, category, message, details) => {
        process.stderr.write(`[statenet-server] ${category} ${message}${details === undefined ? '' : ` ${JSON.stringify(details)}`}\n`);
    });
    // The libraries' and the edge's areas report to @punyts/core's reporter
    listenToLibraries('statenet-server', options.report, (line) => process.stderr.write(line));
    if (options.task?.kind === 'bytes-move') {
        try {
            const moved = await moveStreamsToObjects(database, record, {
                drop: options.task.drop,
                print: (line) => process.stdout.write(`statenet-server: ${line}\n`)
            });
            process.stdout.write(
                `statenet-server: copied ${moved.copied} values (${(moved.bytes / 1024 ** 3).toFixed(2)} GiB), dropped ${moved.dropped} from Postgres, ${moved.mismatched} not matching their hash\n`
            );
            if (moved.mismatched > 0) process.exitCode = 1;
        } finally {
            await database.close();
        }
        return;
    }
    if (options.task !== undefined) {
        // An edge on a free loopback port, with no listener anyone uses, for the stores and workspaces the task needs. On
        // a mesh (hosted) it joins as its own node, so its saves reach the aggregate, the one writer of people's state
        const server = await startPgEdge({
            ...(options.statenet !== undefined && { statenet: options.statenet }),
            ...bucketOptions,
            database,
            systemSeed: product.seed,
            host: '127.0.0.1',
            port: 0,
            report: reporter.report,
            devUsers: [],
            starter: 'none',
            installSeeds: false,
            // the servers sweep the bytes: a sweep here read every namespace of the org it loads into
            byteSweeps: false,
            agentBrowser: false,
            secretKey: await secretKey(),
            agent: { make: magneticAgent({ model: new MockAgentModel() }), budgets: { monthly: 0 } }
        });
        try {
            await runHostTask(server, options.task, (line) => process.stdout.write(`statenet-server: ${line}\n`));
        } finally {
            await server.stop();
            await database.close();
        }
        return;
    }
    if (options.mockAgent && !['127.0.0.1', '::1', 'localhost'].includes(options.host.toLowerCase())) {
        process.stderr.write('statenet-server: --mock-agent is only allowed on a loopback host\n');
        process.exitCode = 2;
        return;
    }
    const providers: OidcProvider[] = options.linkedIn === undefined ? [] : [linkedInProvider(options.linkedIn.clientId, options.linkedIn.clientSecret, { pkce: options.linkedIn.pkce })];
    const mock = options.mockProvider ? await startMockOidcProvider() : undefined;
    if (mock !== undefined) providers.push({ name: 'mock', label: 'Sign in with the mock provider', issuer: mock.issuer, clientId: mock.clientId, clientSecret: mock.clientSecret });
    // The company org, made at start with its admins invited (docs/design/magnetic-orgs-and-invites.md)
    const serverOrgs: ServerOrg[] = [
        ...(options.internalOrg !== undefined ? [{ slug: options.internalOrg, pages: true as const, ...(options.internalBudget !== undefined && { monthlyBudget: options.internalBudget }) }] : []),
    ];
    const network = options.network === undefined ? undefined : await networkOf(options.network, options.dataDir);
    // The product's knowledge corpus, which the agent searches with knowledge_search when there is an embedder
    const knowledge = embedder === undefined ? undefined : await readKnowledgeCorpus(product.knowledge);
    const server = await startPgEdge({
        database,
        systemSeed: product.seed,
        ...(embedder !== undefined && { embedder }),
        ...(knowledge !== undefined && { knowledge }),
        ...(options.coldBytes !== undefined && { coldBytesDir: options.coldBytes }),
        ...bucketOptions,
        host: options.host,
        ...(network !== undefined && { network }),
        port: options.port,
        ...(options.runtimePort !== undefined && { runtimePort: options.runtimePort }),
        report: reporter.report,
        devUsers: options.devUsers,
        starter: options.starter,
        installSeeds: options.seeds,
        agentBrowser: options.agentBrowser,
        ...(options.runtimeDir !== undefined && { runtimeDir: options.runtimeDir }),
        ...(options.publicOrigin !== undefined && { publicOrigin: options.publicOrigin }),
        ...(options.runtimeOrigin !== undefined && { runtimeOrigin: options.runtimeOrigin }),
        providers,
        allowHttpProviders: mock !== undefined,
        secretKey: await secretKey(),
        ...(options.mail !== undefined && { mailer: new ServerMail({ delivery: sesDelivery({ region: options.mail.region }), from: options.mail.from, service: options.mail.service }) }),
        ...(options.vapid !== undefined && { vapid: options.vapid }),
        ...(options.statenet !== undefined && { statenet: options.statenet }),
        ...(options.stripe !== undefined && { payments: { stripe: options.stripe } }),
        ...(options.admins.length > 0 && { admins: options.admins }),
        ...(serverOrgs.length > 0 && { serverOrgs }),
        // The model apps ask (`$.functions.host.ask`): Claude, or with the mock agent an empty answer and no API call
        model: options.mockAgent ? new MockModelProvider(() => ({})) : new ClaudeAskModel(),
        agent: { make: magneticAgent({ ...(options.mockAgent && { model: new MockAgentModel() }), modelName: options.model, ...(options.models !== undefined && { models: options.models }), effort: options.effort }), web: options.agentWeb, budgets: { dailyPerUser: options.dailyBudget, monthly: options.monthlyBudget } }
    });
    for (const provider of server.signIn.providers) process.stderr.write(`statenet-server: ${provider.name} redirect URI ${server.signIn.redirectUri(provider.name)}\n`);
    if (options.mockAgent) process.stderr.write('statenet-server: agent is the scripted mock agent; no API calls\n');
    else process.stderr.write(`statenet-server: agent ${options.model} by default (${options.effort}), budget ${[options.dailyBudget !== undefined && `$${options.dailyBudget} per user per day`, `$${options.monthlyBudget} per month`].filter(Boolean).join(', ')}${process.env['ANTHROPIC_API_KEY'] === undefined ? '; ANTHROPIC_API_KEY is not set, so agent turns will fail' : ''}\n`);
    if (options.stripe !== undefined) process.stderr.write(`statenet-server: agent use can be bought through Stripe; its webhook is ${server.origin}/billing/stripe\n`);
    process.stderr.write(`statenet-server: ${server.origin}\n`);
    if (server.networkOrigin !== undefined) process.stderr.write(`statenet-server: on the local network at ${server.networkOrigin}\n`);

    let stopping = false;
    const stop = (): void => {
        if (stopping) return;
        stopping = true;
        void server
            .stop()
            .then(() => mock?.stop())
            .then(() => database.close())
            .finally(() => process.exit(0));
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
}

main().catch((error: unknown) => {
    process.stderr.write(`statenet-server: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
});
