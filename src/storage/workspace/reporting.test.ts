import { randomUUID } from 'node:crypto';
import { addListener, clearListeners, setCategories } from '@punyts/core';
import { createTestDatabase } from '@punyts/statenet-pg/testing';
import type { TestDatabase } from '@punyts/statenet-pg/testing';
import { lockKey } from './WorkspaceDb.js';

let test: TestDatabase;
let lines: Array<{ category: string; message: string; details: Record<string, unknown> }>;

beforeEach(async () => {
    test = await createTestDatabase();
    lines = [];
    setCategories(['statenet-server.lock']);
    addListener((_timestamp, category, message, details) => lines.push({ category, message, details: details as Record<string, unknown> }), ['statenet-server.lock']);
});

afterEach(async () => {
    setCategories(['info', 'error', 'stack']);
    clearListeners();
    await test.drop();
});

describe('reporting', () => {
    it('should report a held lock under statenet-server.lock by its kind and wait, and none of its ids', async () => {
        // Arrange
        const workspaceId = randomUUID();

        // Act
        await test.db.transaction(async (tx) => lockKey(tx, `files:${workspaceId}:app`));

        // Assert
        expect(lines).toContainEqual({ category: 'statenet-server.lock', message: 'Lock held', details: { lock: 'files', ms: expect.any(Number) } });
        expect(JSON.stringify(lines)).not.toContain(workspaceId);
    });
});
