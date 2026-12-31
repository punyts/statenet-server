import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * Source-level enforcement of the hard IP rule that library code reaches the network only through a primitive's
 * adapter (docs/design/stateui-hard-ip-catalog.md): outside the adapter folders (`hardip/`), tests and test helpers,
 * nothing calls `fetch`, makes a client of `node:http` or `node:https`, or imports a provider's SDK. Comments, string
 * and template literals and regex literals are blanked before `fetch` is matched, so a browser script the edge serves
 * as text is not a call; imports are matched on their module names
 */

const WORKSPACE = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..');
/** The libraries scanned, by their source folders */
const SOURCES = ['statenet/src', 'statenet-server/src', 'stateui-app/src', 'magnetic-agent/src'];
/** The SDKs and HTTP clients of providers: imported only by an adapter */
const SDKS = /^(@anthropic-ai\/sdk(\/.*)?|stripe|openai|@aws-sdk\/.+|nodemailer|undici|node-fetch|axios|web-push|got|ky)$/;
/** What a module of `node:http` or `node:https` makes a client with */
const CLIENT_NAMES = new Set(['request', 'get', 'Agent', 'globalAgent']);

/**
 * Known calls outside an adapter folder, each with the reason it stays: none may be added without one. The work that
 * moves each into its primitive belongs to another piece of the hard IP catalog
 */
const ALLOWED: Readonly<Record<string, string>> = {
    // The Claude API's SDK: its requests go through `transportFetch(pinnedTransport())`; the SDK's types and errors stay
    'magnetic-agent/src/AgentModel.ts': 'Claude SDK over the http transport',
    'magnetic-agent/src/AgentTurns.ts': 'Claude SDK error classes',
    // A live view's page reaching its own server (same origin, the person's cookies): the edge's own routes, not a provider
    'statenet/src/stateui/browser/viewChannel.ts': 'browser view to its own server',
    // The media store's S3 client: the media primitive's adapter
    'statenet/src/media/S3ObjectStore.ts': 'media primitive'
};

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

/** The value imports of a file: module name and the names imported (`*` for a namespace or default import) */
function importsOf(source: string): Array<{ readonly module: string; readonly names: readonly string[]; readonly line: number }> {
    const found: Array<{ readonly module: string; readonly names: readonly string[]; readonly line: number }> = [];
    const line = (at: number): number => source.slice(0, at).split('\n').length;
    for (const match of source.matchAll(/(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
        if (match[1] !== undefined) continue;
        const clause = match[2] as string;
        const names: string[] = [];
        const braces = /\{([^}]*)\}/.exec(clause);
        for (const part of (braces?.[1] ?? '').split(',')) {
            const name = part.trim();
            if (name !== '' && !name.startsWith('type ')) names.push(name.split(/\s+as\s+/)[0] as string);
        }
        if (/^\s*[A-Za-z_$*]/.test(clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim()) && clause.replace(/\{[^}]*\}/, '').trim() !== '') names.push('*');
        found.push({ module: match[3] as string, names, line: line(match.index ?? 0) });
    }
    for (const match of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push({ module: match[1] as string, names: ['*'], line: line(match.index ?? 0) });
    return found;
}

/** The library source files held to the rule: not tests, test helpers or adapter folders */
function sourceFiles(): string[] {
    const files: string[] = [];
    const walk = (folder: string): void => {
        for (const name of readdirSync(folder)) {
            const path = join(folder, name);
            if (statSync(path).isDirectory()) {
                if (name === 'hardip' || name === 'testing' || name === 'node_modules') continue;
                walk(path);
            } else if (name.endsWith('.ts') && !name.endsWith('.d.ts') && !name.endsWith('.test.ts')) files.push(path);
        }
    };
    for (const source of SOURCES) walk(join(WORKSPACE, source));
    return files;
}

describe('Network calls go through the hard IP adapters', () => {
    it('should find no fetch, http client or provider SDK outside an adapter folder', () => {
        // Arrange
        const files = sourceFiles();
        const violations: string[] = [];

        // Act
        for (const file of files) {
            const name = relative(WORKSPACE, file).replace(/\\/g, '/');
            if (ALLOWED[name] !== undefined) continue;
            const source = readFileSync(file, 'utf8');
            const code = blankNonCode(source);
            code.split('\n').forEach((text, index) => {
                if (/(^|[^.\w$])fetch\s*\(|globalThis\.fetch\b/.test(text)) violations.push(`${name}:${index + 1} fetch`);
            });
            for (const each of importsOf(source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' ')))) {
                if (SDKS.test(each.module)) violations.push(`${name}:${each.line} ${each.module}`);
                if (/^(node:)?https?$/.test(each.module) && each.names.some((imported) => imported === '*' || CLIENT_NAMES.has(imported))) violations.push(`${name}:${each.line} ${each.module} client`);
            }
        }

        // Assert
        expect(files.length).toBeGreaterThan(100);
        expect(violations).toEqual([]);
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
