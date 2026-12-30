import { describe, it, expect } from 'vitest';
import pkg from '../../../package.json';
import { APP_VERSION, APP_VERSION_LABEL, APP_VERSION_TITLE } from '../appVersion';

describe('Versão da aplicação ATLAS', () => {
  it('mantém a versão sincronizada com package.json e formatada com prefixo v', () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    expect(APP_VERSION_LABEL).toBe(`v${pkg.version}`);
    expect(APP_VERSION_TITLE).toContain(APP_VERSION_LABEL);
  });
});
