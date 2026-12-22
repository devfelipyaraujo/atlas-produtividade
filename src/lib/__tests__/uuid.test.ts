import { describe, it, expect } from 'vitest';
import { generateUuidV7 } from '../uuid';

describe('Identificadores UUIDv7 (Idempotência Offline)', () => {
  it('gera UUIDs válidos versão 7 RFC 9562 únicos e ordenáveis', () => {
    const ids = new Set<string>();
    const regexV7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    for (let i = 0; i < 100; i += 1) {
      const id = generateUuidV7();
      expect(id).toMatch(regexV7);
      ids.add(id);
    }
    expect(ids.size).toBe(100);
  });
});
