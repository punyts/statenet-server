import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The product the tests serve: Magnetic's system seed, `seed/` of the magnetic repo cloned beside this package in the
 * workspace (`npm run clone:magnetic`), or of the product folder `PUNYTS_TEST_PRODUCT` names. The path is the same from
 * `src/testing` and `dist/testing`.
 */
export const TEST_SYSTEM_SEED = join(productFolder(), 'seed');

function productFolder(): string {
    const named = process.env.PUNYTS_TEST_PRODUCT;
    const folder = named === undefined || named === ''
        ? resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'magnetic')
        : resolve(named);
    if (!existsSync(join(folder, 'seed'))) {
        throw new Error('The tests serve Magnetic: clone it beside statenet-server (npm run clone:magnetic), or name a product folder in PUNYTS_TEST_PRODUCT');
    }
    return folder;
}
