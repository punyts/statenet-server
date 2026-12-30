import type { Frame, Page } from 'playwright';
import { PAPER_POINTS, PrintFailed } from '@punyts/statenet/edge';
import type { EdgePrinter, PrintRequest, PrintSignIn } from '@punyts/statenet/edge';
import type { SharedChromium } from '@punyts/stateui-mcp';
import { imagePdf } from './imagePdf.js';
import type { ImageSheet } from './imagePdf.js';

/** How long a page may take to load and draw the node */
const LOAD_TIMEOUT_MS = 30_000;
/** The pixels of a CSS pixel in the pictures: twice, so text stays sharp printed */
const SCALE = 2;
/** The most sheets one PDF prints */
export const MAX_PRINT_SHEETS = 200;
/** The JPEG quality of a sheet */
const QUALITY = 90;

/** An element of the app's page, as the page functions below reach it (the server has no DOM types) */
interface PageElement extends PageRoot {
    readonly localName: string;
    readonly shadowRoot: PageRoot | null;
    readonly scope?: { readonly basePath?: string };
    getAttribute(name: string): string | null;
    setAttribute(name: string, value: string): void;
}

/** A document or a shadow root of the app's page */
interface PageRoot {
    querySelectorAll(selectors: string): ArrayLike<PageElement>;
    querySelector(selectors: string): PageElement | null;
}

/** The page's document; a page function reads it from `globalThis` itself, as it runs in the page and reaches nothing of this module */
type PageDocument = PageRoot & { readonly fonts: { readonly ready: Promise<unknown> } };

/** The element a node draws: a `ui-*` element whose scope is the node's state path, in the frame's shadow roots too */
const findNode = (wanted: string): boolean => {
    const find = (root: PageRoot): PageElement | undefined => {
        for (const element of Array.from(root.querySelectorAll('*')) ) {
            if (element.scope?.basePath === wanted && element.localName.startsWith('ui-')) return element;
            if (element.shadowRoot) {
                const inner = find(element.shadowRoot);
                if (inner) return inner;
            }
        }
        return undefined;
    };
    const found = find((globalThis as unknown as { document: PageDocument }).document);
    if (found === undefined) return false;
    // drawn once nothing under it is still pending
    const pending = (root: PageRoot): boolean =>
        Array.from(root.querySelectorAll('*')).some((element) => element.getAttribute('data-render') === 'pending' || (element.shadowRoot !== null && pending(element.shadowRoot)));
    return !pending(found) && !(found.shadowRoot !== null && pending(found.shadowRoot));
};

/**
 * Marks the sheets of the node at `wanted` with `data-sui-sheet` (in order) and answers how many: a document's pages
 * (`ui-page`), else a slide deck's slides (`ui-slide`), else the node itself
 */
const markSheets = (wanted: string): number => {
    const all = (root: PageRoot, out: PageElement[] = []): PageElement[] => {
        for (const element of Array.from(root.querySelectorAll('*'))) {
            out.push(element);
            if (element.shadowRoot) all(element.shadowRoot, out);
        }
        return out;
    };
    const found = all((globalThis as unknown as { document: PageDocument }).document).find((element) => element.scope?.basePath === wanted && element.localName.startsWith('ui-'));
    if (found === undefined) return 0;
    const under = [...(found.shadowRoot === null ? [] : all(found.shadowRoot)), ...all(found)];
    const pages = under.filter((element) => element.localName === 'ui-page');
    const slides = under.filter((element) => element.localName === 'ui-slide');
    const sheets = pages.length > 0 ? pages : slides.length > 0 ? slides : [found];
    sheets.forEach((sheet, index) => sheet.setAttribute('data-sui-sheet', String(index)));
    return sheets.length;
};

/** The frame the app runs in, once it is attached */
async function runtimeFrame(page: Page): Promise<Frame> {
    const deadline = Date.now() + LOAD_TIMEOUT_MS;
    for (;;) {
        const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
        if (frame !== undefined) return frame;
        if (Date.now() > deadline) throw new PrintFailed('The app did not load.');
        await page.waitForTimeout(100);
    }
}

/** A sheet's element in a frame, searching open shadow roots */
async function sheetAt(frame: Frame, index: number) {
    const handle = await frame.evaluateHandle((at: string) => {
        const find = (root: PageRoot): PageElement | undefined => {
            const own = root.querySelector(`[data-sui-sheet="${at}"]`);
            if (own) return own;
            for (const element of Array.from(root.querySelectorAll('*'))) {
                if (!element.shadowRoot) continue;
                const inner = find(element.shadowRoot);
                if (inner) return inner;
            }
            return undefined;
        };
        return find((globalThis as unknown as { document: PageDocument }).document) ?? null;
    }, String(index));
    const element = handle.asElement();
    if (element === null) throw new PrintFailed('A page of the node is gone.');
    return element;
}

/**
 * The printer of the agent's headless Chromium (docs/design/stateui-hard-ip-gaps.md, G9): a page of the workspace's
 * signed-in context opens the app's screen with print styles, waits until the node drew, and takes each of its sheets
 * (a document's pages, a slide deck's slides) as a picture at twice the CSS pixels, joined into a PDF one sheet a page
 * (`imagePdf`). The app runs in a frame of its own origin, which Chromium's own PDF cuts at one page, hence the
 * pictures. The page closes after the print
 */
export function chromiumPrinter(chromium: SharedChromium): EdgePrinter {
    return {
        print: async (workspaceId: string, request: PrintRequest, signIn: () => PrintSignIn, signal?: AbortSignal): Promise<Uint8Array> => {
            const portrait = PAPER_POINTS[request.paper];
            const paper = request.landscape ? { width: portrait.height, height: portrait.width } : portrait;
            const source = chromium.source(workspaceId, async (context) => {
                await context.addCookies([{ ...signIn(), httpOnly: true, sameSite: 'Strict' }]);
            });
            // the paper's width in CSS pixels (96 a inch), so the node lays out as on paper
            const page = await source.newPage({ width: Math.round((paper.width * 96) / 72), height: Math.round((paper.height * 96) / 72) });
            const abort = (): void => void page.close().catch(() => undefined);
            signal?.addEventListener('abort', abort, { once: true });
            try {
                const session = await page.context().newCDPSession(page);
                await session.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: SCALE, mobile: false });
                await page.emulateMedia({ media: 'print' });
                await page.goto(request.url, { waitUntil: 'domcontentloaded', timeout: LOAD_TIMEOUT_MS });
                const frame = await runtimeFrame(page);
                await frame.waitForFunction(findNode, request.node, { timeout: LOAD_TIMEOUT_MS, polling: 250 }).catch(() => {
                    throw new PrintFailed(`Nothing drew ${request.node} on its screen.`);
                });
                await frame.evaluate(() => (globalThis as unknown as { document: PageDocument }).document.fonts.ready.then(() => undefined));
                const count = await frame.evaluate(markSheets, request.node);
                if (count === 0) throw new PrintFailed(`Nothing drew ${request.node} on its screen.`);
                if (count > MAX_PRINT_SHEETS) throw new PrintFailed(`${request.node} has more than ${MAX_PRINT_SHEETS} pages.`);
                const sheets: ImageSheet[] = [];
                for (let index = 0; index < count; index++) {
                    if (signal?.aborted === true) throw new PrintFailed('The print was stopped.');
                    const element = await sheetAt(frame, index);
                    const jpeg = await element.screenshot({ type: 'jpeg', quality: QUALITY, scale: 'device', timeout: LOAD_TIMEOUT_MS });
                    sheets.push({ jpeg: new Uint8Array(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength), width: paper.width, height: paper.height });
                }
                return imagePdf(sheets);
            } catch (error) {
                if (error instanceof PrintFailed) throw error;
                throw new PrintFailed(signal?.aborted === true ? 'The print was stopped.' : 'The page could not be printed.');
            } finally {
                signal?.removeEventListener('abort', abort);
                await page.close().catch(() => undefined);
            }
        }
    };
}
