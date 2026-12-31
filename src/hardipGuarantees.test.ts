import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Source-level enforcement of the hard IP rule that library code reaches the network only through a primitive's
 * adapter (docs/design/stateui-hard-ip-catalog.md): outside the transport files (`TRANSPORTS`), tests and test helpers,
 * nothing names `fetch` (called, aliased, `window.fetch`, `fetch.call`) or `XMLHttpRequest`, makes a `WebSocket`, or
 * makes a client of `node:http`, `node:https`, `node:net` or `node:tls`, unless `ALLOWED` names the file and the kind
 * with a reason. A provider's SDK is imported as a value, in
 * any folder, only by a file that makes its client and gives every client it makes the http primitive's transport:
 * `fetch: transportFetch(…)` for the Claude API's, `requestHandler: transportHandler(…)` for AWS's. Comments, string
 * and template literals and regex literals are blanked before code is matched, so a browser script the edge serves as
 * text is not a call; imports are matched on their module names
 */

const WORKSPACE = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
/** The libraries scanned, by their source folders */
const SOURCES = ['statenet/src', 'statenet-server/src', 'stateui-app/src', 'magnetic-agent/src', 'stateui-mcp/src', 'statenet-pg/src', 'stateui-pg/src'];
/** The transports of the http primitive: the only files that reach the network themselves */
const TRANSPORTS = new Set([
    'statenet/src/edge/hardip/http/transport.ts',
    'statenet/src/edge/hardip/http/fetch.ts',
    'statenet/src/edge/hardip/http/sdkHandler.ts',
    'stateui-app/src/dom/hardip/http/fetchTransport.ts'
]);
/** The SDKs and HTTP clients of providers: imported only where every client made is given the transport */
const SDKS = /^(@anthropic-ai\/sdk(\/.*)?|stripe|openai|@aws-sdk\/.+|nodemailer|undici|node-fetch|axios|web-push|got|ky)$/;
/** What a module of `node:http` or `node:https` makes a client with */
const CLIENT_NAMES = new Set(['request', 'get', 'Agent', 'globalAgent']);
/** What a module of `node:net` or `node:tls` makes a client socket with */
const SOCKET_NAMES = new Set(['connect', 'createConnection', 'Socket', 'TLSSocket']);

/** The kinds of network use the scan finds */
type NetworkKind = 'fetch' | 'XMLHttpRequest' | 'WebSocket' | 'http client' | 'socket client';

/**
 * Known network uses outside the transports, by file and kind, each with the reason it stays: none may be added
 * without one, and an entry the file no longer needs fails the scan. An SDK import is never allowed here: it passes
 * only by giving its clients the transport
 */
const ALLOWED: Readonly<Record<string, Partial<Record<NetworkKind, string>>>> = {
    // The statenet sync protocol between nodes: a mesh node's socket to its upstream, not a provider
    'statenet/src/mesh/MeshUpstream.ts': { WebSocket: 'sync client of the mesh upstream' },
    // The browser's sync client to its own edge (same origin): the edge's sync socket, not a provider
    'statenet/src/stateui/browser/statenetChannel.ts': { WebSocket: 'browser sync client to its own edge' },
    'statenet/src/stateui/browser/statenetView.ts': { WebSocket: 'browser sync client to its own edge' },
    // A live view's page reaching its own server (same origin, the person's cookies): the edge's own routes and socket
    'statenet/src/stateui/browser/viewChannel.ts': { fetch: 'browser view to its own server', XMLHttpRequest: 'browser view uploads to its own server', WebSocket: 'browser view sync to its own server' },
    // A page's request adapter to its own edge (same origin, the person's cookies), which the browser's relay rides
    'stateui-app/src/dom/hardip/relay.ts': { fetch: 'page to its own edge' },
    // The MCP server's own processes on this machine: the shared server's health on loopback
    'stateui-mcp/src/config/sharedServer.ts': { fetch: 'health check of the shared server on loopback' },
    // The MCP server's client of the statenet node it builds for (the person's own server), not a provider
    'stateui-mcp/src/infrastructure/statenet/NodeClient.ts': { 'http client': 'client of the statenet node and its sign-in' },
    'stateui-mcp/src/infrastructure/statenet/StatenetLink.ts': { WebSocket: 'sync client of the statenet node' },
    // The preview's development proxy to Vite on loopback
    'stateui-mcp/src/infrastructure/view/viteViewPlugin.ts': { 'http client': 'proxy to the Vite dev server on loopback' }
};

/** The option that gives a client of an SDK the transport, matched in the client's constructor arguments */
const TRANSPORT_OPTIONS: ReadonlyArray<readonly [RegExp, RegExp]> = [
    [/^@anthropic-ai\/sdk$/, /\bfetch\s*:\s*transportFetch\s*\(/],
    [/^@aws-sdk\/client-/, /\brequestHandler\s*:\s*transportHandler\s*\(/]
];

/** The text of a call's arguments, from just after its opening parenthesis to the one that closes it */
function argumentsAt(code: string, start: number): string {
    let depth = 1;
    let at = start;
    while (at < code.length && depth > 0) {
        if (code[at] === '(') depth += 1;
        else if (code[at] === ')') depth -= 1;
        at += 1;
    }
    return code.slice(start, at - 1);
}

/**
 * Why a file's SDK imports break the rule, from its code with strings and comments blanked: an SDK imported as a value
 * where no client of it is made, or a client made without the transport. A client is the local name of an SDK's default
 * or namespace import, or of an imported `…Client`. Empty when the file keeps the rule
 */
function sdkProblems(code: string, imports: ReturnType<typeof importsOf>): string[] {
    const sdks = imports.filter((found) => SDKS.test(found.module));
    const problems: string[] = [];
    let made = 0;
    for (const each of sdks) {
        const option = TRANSPORT_OPTIONS.find(([module]) => module.test(each.module))?.[1];
        for (const local of each.locals.filter((found) => found.whole || /Client$/.test(found.imported))) {
            for (const match of code.matchAll(new RegExp(`\\bnew\\s+${local.name.replace(/\$/g, '\\$')}\\s*\\(`, 'g'))) {
                made += 1;
                if (option === undefined || !option.test(argumentsAt(code, (match.index ?? 0) + match[0].length))) problems.push(`${each.line} ${each.module} client without the transport`);
            }
        }
    }
    // a helper of an SDK (`@aws-sdk/lib-storage`) is imported beside the client it is given
    if (sdks.length > 0 && made === 0) problems.push(`${sdks[0]?.line} ${sdks.map((each) => each.module).join(', ')} imported where no client is made`);
    return problems;
}

/** A source file's text with comments, string, template and regex literals blanked, newlines kept */
function blankNonCode(source: string): string {
    const out: string[] = [];
    const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
    let index = 0;
    let previous = '';
    // The brace depth each open template expression returns to its template at
    const templates: number[] = [];
    let depth = 0;
    while (index < source.length) {
        const char = source[index] as string;
        const next = source[index + 1];
        if (char === '/' && next === '/') {
            const end = source.indexOf('\n', index);
            const stop = end === -1 ? source.length : end;
            out.push(blank(source.slice(index, stop)));
            index = stop;
            continue;
        }
        if (char === '/' && next === '*') {
            const end = source.indexOf('*/', index + 2);
            const stop = end === -1 ? source.length : end + 2;
            out.push(blank(source.slice(index, stop)));
            index = stop;
            continue;
        }
        if (char === "'" || char === '"' || char === '`' || (char === '}' && templates.length > 0 && templates[templates.length - 1] === depth)) {
            // A string, a template, or the rest of a template after an expression
            const quote = char === '}' ? '`' : char;
            if (char === '}') templates.pop();
            let at = index + 1;
            while (at < source.length) {
                const each = source[at];
                if (each === '\\') {
                    at += 2;
                    continue;
                }
                if (each === quote) break;
                if (quote === '`' && each === '$' && source[at + 1] === '{') break;
                if (quote !== '`' && each === '\n') break;
                at += 1;
            }
            if (quote === '`' && source[at] === '$') {
                templates.push(depth);
                out.push(blank(source.slice(index, at + 2)));
                index = at + 2;
                previous = '{';
                continue;
            }
            out.push(blank(source.slice(index, at + 1)));
            index = at + 1;
            previous = 'a';
            continue;
        }
        if (char === '/' && /[(,=:[!&|?{};+\-*%<>~^]|^$/.test(previous)) {
            // A regex literal: up to its closing slash outside a class, then its flags
            let at = index + 1;
            let inClass = false;
            while (at < source.length && source[at] !== '\n') {
                const each = source[at];
                if (each === '\\') {
                    at += 2;
                    continue;
                }
                if (each === '[') inClass = true;
                else if (each === ']') inClass = false;
                else if (each === '/' && !inClass) break;
                at += 1;
            }
            at += 1;
            while (at < source.length && /[a-z]/i.test(source[at] as string)) at += 1;
            out.push(blank(source.slice(index, at)));
            index = at;
            previous = 'a';
            continue;
        }
        if (char === '{') depth += 1;
        if (char === '}') depth -= 1;
        if (!/\s/.test(char)) previous = /[A-Za-z0-9_$)\]]/.test(char) ? 'a' : char;
        out.push(char);
        index += 1;
    }
    return out.join('');
}

/** A name a file imports: the exported name and the local one; `whole` for a default or namespace import */
interface ImportedName {
    readonly imported: string;
    readonly name: string;
    readonly whole: boolean;
}

/** The value imports of a file: module name, the names imported (`*` for a namespace or default import) and their local names */
function importsOf(source: string): Array<{ readonly module: string; readonly names: readonly string[]; readonly locals: readonly ImportedName[]; readonly line: number }> {
    const found: Array<{ readonly module: string; readonly names: readonly string[]; readonly locals: readonly ImportedName[]; readonly line: number }> = [];
    const line = (at: number): number => source.slice(0, at).split('\n').length;
    for (const match of source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
        if (match[1] !== undefined) continue;
        const clause = match[2] as string;
        const names: string[] = [];
        const locals: ImportedName[] = [];
        const braces = /\{([^}]*)\}/.exec(clause);
        for (const part of (braces?.[1] ?? '').split(',')) {
            const name = part.trim();
            if (name === '' || name.startsWith('type ')) continue;
            const [imported, local] = name.split(/\s+as\s+/) as [string, string | undefined];
            names.push(imported);
            locals.push({ imported, name: local ?? imported, whole: false });
        }
        const outside = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
        if (/^[A-Za-z_$*]/.test(outside)) {
            names.push('*');
            const local = /([A-Za-z_$][\w$]*)$/.exec(outside)?.[1];
            if (local !== undefined) locals.push({ imported: '*', name: local, whole: true });
        }
        found.push({ module: match[3] as string, names, locals, line: line(match.index ?? 0) });
    }
    for (const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push({ module: match[1] as string, names: ['*'], locals: [], line: line(match.index ?? 0) });
    return found;
}

/** The library source files held to the rule, not tests or test helpers */
function sourceFiles(): string[] {
    const files: string[] = [];
    const walk = (folder: string): void => {
        for (const name of readdirSync(folder)) {
            const path = join(folder, name);
            if (statSync(path).isDirectory()) {
                if (name === 'testing' || name === 'node_modules') continue;
                walk(path);
            } else if (name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith('.test.ts')) files.push(path);
        }
    };
    for (const source of SOURCES) walk(join(WORKSPACE, source));
    return files;
}

/**
 * The network uses of a file, by kind and line, from its code with strings and comments blanked: `fetch` named as an
 * identifier or as a member of a global (`window.fetch`, `self.fetch`, `globalThis.fetch`; an object key `fetch:` and
 * a member of another object are not), `XMLHttpRequest`, `new WebSocket(`, and a client of `node:http(s)` or a client
 * socket of `node:net` or `node:tls`, imported by name or used through a namespace import
 */
function networkUses(code: string, imports: ReturnType<typeof importsOf>): Array<{ readonly kind: NetworkKind; readonly line: number }> {
    const uses: Array<{ readonly kind: NetworkKind; readonly line: number }> = [];
    code.split('\n').forEach((text, index) => {
        const line = index + 1;
        const bare = /(?<![\w$.])fetch(?![\w$])(?!\s*\??:(?!:))/.test(text);
        const global = /(?<![\w$.])(?:window|self|globalThis|global|top|parent)\s*\??\.\s*fetch(?![\w$])/.test(text);
        if (bare || global) uses.push({ kind: 'fetch', line });
        if (/(?<![\w$])XMLHttpRequest(?![\w$])/.test(text)) uses.push({ kind: 'XMLHttpRequest', line });
        if (/\bnew\s+(?:[\w$]+\.)*WebSocket\s*\(/.test(text)) uses.push({ kind: 'WebSocket', line });
    });
    for (const each of imports) {
        const http = /^(node:)?https?$/.test(each.module);
        const socket = /^(node:)?(net|tls)$/.test(each.module);
        if (!http && !socket) continue;
        const names = http ? CLIENT_NAMES : SOCKET_NAMES;
        const kind: NetworkKind = http ? 'http client' : 'socket client';
        const named = each.locals.some((local) => !local.whole && names.has(local.imported));
        const throughWhole = each.locals.some((local) => local.whole && [...names].some((name) => code.includes(`${local.name}.${name}`)));
        if (named || throughWhole || (each.locals.length === 0 && each.names.includes('*'))) uses.push({ kind, line: each.line });
    }
    return uses;
}

describe('Network calls go through the hard IP adapters', () => {
    it('should find no network use outside the transports but the allowed, and no SDK client without the transport anywhere', () => {
        // Arrange
        const files = sourceFiles();
        const violations: string[] = [];
        const used = new Set<string>();
        let sdkFiles = 0;

        // Act
        for (const file of files) {
            const name = relative(WORKSPACE, file).replace(/\\/g, '/');
            const source = readFileSync(file, 'utf8');
            const code = blankNonCode(source);
            const imports = importsOf(source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')));
            if (imports.some((each) => SDKS.test(each.module))) sdkFiles += 1;
            for (const problem of sdkProblems(code, imports)) violations.push(`${name}:${problem}`);
            if (TRANSPORTS.has(name)) continue;
            for (const use of networkUses(code, imports)) {
                if (ALLOWED[name]?.[use.kind] !== undefined) used.add(`${name} ${use.kind}`);
                else violations.push(`${name}:${use.line} ${use.kind}`);
            }
        }
        const stale = Object.entries(ALLOWED).flatMap(([name, kinds]) => Object.keys(kinds).map((kind) => `${name} ${kind}`)).filter((entry) => !used.has(entry));

        // Assert
        expect(files.length).toBeGreaterThan(100);
        expect(sdkFiles).toBeGreaterThanOrEqual(3);
        expect(violations).toEqual([]);
        expect(stale).toEqual([]);
    });

    it('should refuse an SDK client made without the transport, and an SDK imported where no client is made', () => {
        // Arrange
        const check = (source: string): string[] => sdkProblems(blankNonCode(source), importsOf(source));

        // Act
        const given = check("import Anthropic from '@anthropic-ai/sdk';\nconst client = new Anthropic({ fetch: transportFetch(pinnedTransport()) });");
        const bare = check("import Anthropic from '@anthropic-ai/sdk';\nconst client = new Anthropic({ apiKey });");
        const errorsOnly = check("import Anthropic from '@anthropic-ai/sdk';\nconst failed = (error: unknown) => error instanceof Anthropic.APIError;");
        const aws = check("import { S3Client as Bucket } from '@aws-sdk/client-s3';\nimport { Upload } from '@aws-sdk/lib-storage';\nconst client = new Bucket({ region, requestHandler: transportHandler(pinnedTransport()) });");
        const awsBare = check("import { SESv2Client } from '@aws-sdk/client-sesv2';\nconst client = new SESv2Client({ region });");

        // Assert
        expect(given).toEqual([]);
        expect(bare).toEqual(['1 @anthropic-ai/sdk client without the transport']);
        expect(errorsOnly).toEqual(['1 @anthropic-ai/sdk imported where no client is made']);
        expect(aws).toEqual([]);
        expect(awsBare).toEqual(['1 @aws-sdk/client-sesv2 client without the transport']);
    });

    it('should find fetch however it is named, XMLHttpRequest, WebSocket clients and socket clients, and not an object key', () => {
        // Arrange
        const check = (source: string): string[] => networkUses(blankNonCode(source), importsOf(source)).map((use) => `${use.line} ${use.kind}`);

        // Act
        const found = check(
            [
                'const a = window.fetch;',
                'const b = self.fetch(url);',
                'const go = fetch;',
                'fetch.call(undefined, url);',
                'const x = new XMLHttpRequest();',
                'const socket = new WebSocket(url);',
                "import { connect } from 'node:tls';",
                "import net from 'node:net'; net.createConnection(1);"
            ].join('\n')
        );
        const quiet = check("const client = new Anthropic({ fetch: transportFetch(t) });\nconst fetchMetadata = 1;\nimport { isIP } from 'node:net';");

        // Assert
        expect(found).toEqual(['1 fetch', '2 fetch', '3 fetch', '4 fetch', '5 XMLHttpRequest', '6 WebSocket', '6 socket client', '7 socket client']);
        expect(quiet).toEqual([]);
    });

    it('should blank strings, templates and comments before matching a call', () => {
        // Arrange
        const source = "const page = `<script>fetch('/x')</script>${fetch}`; // fetch(a)\nconst text = 'fetch(b)'; const pattern = /fetch\\(/g;\nfetch(c);";

        // Act
        const code = blankNonCode(source).split('\n');

        // Assert
        expect(code[0]).not.toMatch(/fetch\s*\(/);
        expect(code[1]).not.toMatch(/fetch\s*\(/);
        expect(code[2]).toMatch(/fetch\(c\)/);
    });
});
