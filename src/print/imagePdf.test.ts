import { describe, expect, it } from 'vitest';
import { imagePdf, jpegSize } from './imagePdf.js';

/** The smallest JPEG header with a frame of `width` x `height` and three components; its picture data is not needed here */
const jpeg = (width: number, height: number): Uint8Array =>
    new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]);

describe('jpegSize', () => {
    it('should read the size and components from the frame header, past other segments', () => {
        // Act
        const sizes = [jpegSize(jpeg(1632, 2112)), jpegSize(new TextEncoder().encode('%PDF-1.4'))];

        // Assert
        expect(sizes).toEqual([{ width: 1632, height: 2112, components: 3 }, undefined]);
    });
});

describe('imagePdf', () => {
    it('should write one page a sheet, each image fitted and centered, with an xref that points at every object', () => {
        // Arrange
        const sheets = [
            { jpeg: jpeg(1632, 2112), width: 612, height: 792 },
            { jpeg: jpeg(2000, 1000), width: 612, height: 792 }
        ];

        // Act
        const pdf = imagePdf(sheets);

        // Assert
        const text = new TextDecoder('latin1').decode(pdf);
        expect(text.startsWith('%PDF-1.4')).toBe(true);
        expect(text).toContain('/Count 2');
        expect(text).toContain('q 612 0 0 792 0 0 cm /I Do Q');
        expect(text).toContain('q 612 0 0 306 0 243 cm /I Do Q');
        const xref = Number(/startxref\n(\d+)/.exec(text)?.[1]);
        expect(text.slice(xref, xref + 4)).toBe('xref');
        const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
        expect(offsets).toHaveLength(8);
        offsets.forEach((offset, index) => expect(text.slice(offset).startsWith(`${index + 1} 0 obj`)).toBe(true));
    });

    it('should refuse a sheet that is no JPEG', () => {
        // Act
        const make = () => imagePdf([{ jpeg: new Uint8Array([1, 2, 3]), width: 612, height: 792 }]);

        // Assert
        expect(make).toThrow('not a JPEG');
    });
});
