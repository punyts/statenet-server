/** One sheet of an image PDF: a JPEG drawn on a page of a size in points (1/72 inch) */
export interface ImageSheet {
    readonly jpeg: Uint8Array;
    readonly width: number;
    readonly height: number;
}

/** The pixel size and color components of a JPEG, read from its frame header (SOF0 to SOF15, but DHT, JPG and DAC); undefined when it is none */
export function jpegSize(jpeg: Uint8Array): { readonly width: number; readonly height: number; readonly components: number } | undefined {
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return undefined;
    let at = 2;
    while (at + 9 < jpeg.length) {
        if (jpeg[at] !== 0xff) return undefined;
        const marker = jpeg[at + 1] as number;
        // fill bytes before a marker
        if (marker === 0xff) {
            at++;
            continue;
        }
        const length = ((jpeg[at + 2] as number) << 8) | (jpeg[at + 3] as number);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            const height = ((jpeg[at + 5] as number) << 8) | (jpeg[at + 6] as number);
            const width = ((jpeg[at + 7] as number) << 8) | (jpeg[at + 8] as number);
            const components = jpeg[at + 9] as number;
            return width > 0 && height > 0 && (components === 1 || components === 3 || components === 4) ? { width, height, components } : undefined;
        }
        at += 2 + length;
    }
    return undefined;
}

/** The PDF color space of a JPEG by its components */
const COLOR_SPACES: Readonly<Record<number, string>> = { 1: 'DeviceGray', 3: 'DeviceRGB', 4: 'DeviceCMYK' };

const number = (value: number): string => (Math.round(value * 100) / 100).toString();

/**
 * A PDF of JPEG sheets, one on each page: each image fitted inside its page with its aspect kept and centered. The
 * images are embedded as they are (`DCTDecode`), so the PDF is as sharp as the pictures. Throws when a sheet is no JPEG
 */
export function imagePdf(sheets: readonly ImageSheet[]): Uint8Array {
    if (sheets.length === 0) throw new Error('A PDF has at least one sheet');
    const encoder = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let length = 0;
    const push = (chunk: Uint8Array | string): void => {
        const bytes = typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
        chunks.push(bytes);
        length += bytes.byteLength;
    };
    // objects: 1 the catalog, 2 the page tree, then a page, its content and its image for each sheet
    const object = (id: number, body: () => void): void => {
        offsets[id] = length;
        push(`${id} 0 obj\n`);
        body();
        push('\nendobj\n');
    };
    push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
    const pageIds = sheets.map((_, index) => 3 + index * 3);
    object(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    object(2, () => push(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${sheets.length} >>`));
    sheets.forEach((sheet, index) => {
        const size = jpegSize(sheet.jpeg);
        if (size === undefined) throw new Error('A sheet is not a JPEG');
        const pageId = pageIds[index] as number;
        const scale = Math.min(sheet.width / size.width, sheet.height / size.height);
        const drawnWidth = size.width * scale;
        const drawnHeight = size.height * scale;
        const content = `q ${number(drawnWidth)} 0 0 ${number(drawnHeight)} ${number((sheet.width - drawnWidth) / 2)} ${number((sheet.height - drawnHeight) / 2)} cm /I Do Q`;
        object(pageId, () =>
            push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(sheet.width)} ${number(sheet.height)}] /Resources << /XObject << /I ${pageId + 2} 0 R >> >> /Contents ${pageId + 1} 0 R >>`)
        );
        object(pageId + 1, () => push(`<< /Length ${encoder.encode(content).byteLength} >>\nstream\n${content}\nendstream`));
        object(pageId + 2, () => {
            push(`<< /Type /XObject /Subtype /Image /Width ${size.width} /Height ${size.height} /ColorSpace /${COLOR_SPACES[size.components]} /BitsPerComponent 8 /Filter /DCTDecode /Length ${sheet.jpeg.byteLength} >>\nstream\n`);
            push(sheet.jpeg);
            push('\nendstream');
        });
    });
    const count = 3 + sheets.length * 3;
    const xref = length;
    push(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const pdf = new Uint8Array(length);
    let at = 0;
    for (const chunk of chunks) {
        pdf.set(chunk, at);
        at += chunk.byteLength;
    }
    return pdf;
}
