import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Source-level enforcement of the hard IP rule that library code reaches the network only through a primitive's
 * adapter (docs/design/stateui-hard-ip-catalog.md): outside the adapter folders (`hardip/`), tests and test helpers,
 * nothing calls `fetch` or makes a client of `node:http` or `node:https`. A provider's SDK is imported as a value, in
 * any folder, only by a file that makes its client and gives every client it makes the http primitive's transport:
 * `fetch: transportFetch(…)` for the Claude API's, `requestHandler: transportHandler(…)` for AWS's. Comments, string
 * and template literals and regex literals are blanked before code is matched, so a browser script the edge serves as
 * text is not a call; imports are matched on their module names
 */

const WORKSPACE = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
/** The libraries scanned, by their source folders */
const SOURCES = ['statenet/src', 'statenet-server/src', 'stateui-app/src', 'magnetic-agent/src'];
/** The SDKs and HTTP clients of providers: imported only where every client made is given the transport */
const SDKS = /^(@anthropic-ai\/sdk(\/.*)?|stripe|openai|@aws-sdk\/.+|nodemailer|undici|node-fetch|axios|web-push|got|ky)$/;
/** What a module of `node:http` or `node:https` makes a client with */
const CLIENT_NAMES = new Set(['request', 'get', 'Agent', 'globalAgent']);

/**
 * Known `fetch` calls outside an adapter folder, each with the reason it stays: none may be added without one. An SDK
 * import is never allowed here: it passes only by giving its clients the transport
 */
const ALLOWED: Readonly<Record<string, string>> = {
    // A live view's page reaching its own server (same origin, the person's cookies): the edge's own routes, not a provider
    'statenet/src/stateui/browser/viewChannel.ts': 'browser view to its own server'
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

/** The library source files held to the rule, not tests or test helpers; `adapter` for those in an adapter folder (`hardip/`) */
function sourceFiles(): Array<{ readonly path: string; readonly adapter: boolean }> {
    const files: Array<{ readonly path: string; readonly adapter: boolean }> = [];
    const walk = (folder: string, adapter: boolean): void => {
        for (const name of readdirSync(folder)) {
            const path = join(folder, name);
            if (statSync(path).isDirectory()) {
                if (name === 'testing' || name === 'node_modules') continue;
                walk(path, adapter || name === 'hardip');
            } else if (name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith('.test.ts')) files.push({ path, adapter });
        }
    };
    for (const source of SOURCES) walk(join(WORKSPACE, source), false);
    return files;
}

describe('Network calls go through the hard IP adapters', () => {
    it('should find no fetch or http client outside an adapter folder, and no SDK client without the transport anywhere', () => {
        // Arrange
        const files = sourceFiles();
        const violations: string[] = [];
        let sdkFiles = 0;

        // Act
        for (const file of files) {
            const name = relative(WORKSPACE, file.path).replace(/\\/g, '/');
            const source = readFileSync(file.path, 'utf8');
            const code = blankNonCode(source);
            const imports = importsOf(source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')));
            if (imports.some((each) => SDKS.test(each.module))) sdkFiles += 1;
            for (const problem of sdkProblems(code, imports)) violations.push(`${name}:${problem}`);
            if (file.adapter || ALLOWED[name] !== undefined) continue;
            code.split('\n').forEach((text, index) => {
                if (/(^|[^.\w$])fetch\s*\(|globalThis\.fetch\b/.test(text)) violations.push(`${name}:${index + 1} fetch`);
            });
            for (const each of imports) {
                if (/^(node:)?https?$/.test(each.module) && each.names.some((imported) => imported === '*' || CLIENT_NAMES.has(imported))) violations.push(`${name}:${each.line} ${each.module} client`);
            }
        }

        // Assert
        expect(files.length).toBeGreaterThan(100);
        expect(sdkFiles).toBeGreaterThanOrEqual(3);
        expect(violations).toEqual([]);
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

    it('should keep an allowed file only while it still has a reason to be allowed', () => {
        // Arrange
        const missing: string[] = [];

        // Act
        for (const name of Object.keys(ALLOWED)) {
            try {
                statSync(join(WORKSPACE, name));
            } catch {
                missing.push(name);
            }
        }

        // Assert
        expect(missing).toEqual([]);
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
