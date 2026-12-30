import { describe, expect, it } from 'vitest';
import { markdownParaLeitura } from '../tts';

describe('markdownParaLeitura', () => {
  it('título vira frase e formatação inline é removida', () => {
    const trechos = markdownParaLeitura(
      '# Princípios da LGPD\n\nA **finalidade** é um princípio. Veja [a lei](https://exemplo.com) e `art. 6º`.',
    );
    expect(trechos[0]).toBe('Princípios da LGPD.');
    expect(trechos.join(' ')).toContain('A finalidade é um princípio.');
    expect(trechos.join(' ')).toContain('Veja a lei e art. 6º.');
    expect(trechos.join(' ')).not.toContain('**');
    expect(trechos.join(' ')).not.toContain('https://');
  });

  it('tabela é lida linha a linha, sem a linha separadora', () => {
    const trechos = markdownParaLeitura(
      '| Conceito | Prazo |\n| --- | --- |\n| Incidente | 3 dias úteis |',
    );
    expect(trechos).toEqual(['Conceito, Prazo.', 'Incidente, 3 dias úteis.']);
  });

  it('bloco de código e imagem são pulados; lista vira frases', () => {
    const trechos = markdownParaLeitura(
      'Antes.\n\n```sql\nSELECT * FROM t;\n```\n\n![diagrama](img.png)\n\n- primeiro item\n- segundo item\n\nDepois.',
    );
    const tudo = trechos.join(' ');
    expect(tudo).toContain('Antes.');
    expect(tudo).toContain('primeiro item.');
    expect(tudo).toContain('segundo item.');
    expect(tudo).toContain('Depois.');
    expect(tudo).not.toContain('SELECT');
    expect(tudo).not.toContain('diagrama');
  });

  it('parágrafo longo é quebrado em trechos curtos sem perder texto', () => {
    const frase = 'Esta é uma frase de teste sobre proteção de dados pessoais. ';
    const trechos = markdownParaLeitura(frase.repeat(30));
    expect(trechos.length).toBeGreaterThan(1);
    expect(trechos.every((t) => t.length <= 240)).toBe(true);
    expect(trechos.join(' ').replace(/\s+/g, ' ')).toContain(
      'proteção de dados pessoais.',
    );
  });

  it('texto vazio retorna lista vazia', () => {
    expect(markdownParaLeitura('')).toEqual([]);
    expect(markdownParaLeitura('\n\n  \n')).toEqual([]);
  });
});
