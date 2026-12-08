import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

/** The product the tests serve: Magnetic's system seed (`@punyts/magnetic`'s `seed/`), a dev dependency */
export const TEST_SYSTEM_SEED = join(dirname(createRequire(import.meta.url).resolve('@punyts/magnetic/package.json')), 'seed');
