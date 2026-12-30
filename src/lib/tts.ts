// ============================================================================
// Leitura em áudio (Web Speech API) — preparação do texto do resumo.
// Converte markdown em trechos curtos e limpos para a síntese de voz do
// navegador: títulos viram frases, tabelas são lidas linha a linha com as
// células separadas por vírgula, blocos de código e imagens são pulados
// (não fazem sentido ouvidos) e marcações de formatação são removidas.
// ============================================================================

const MAX_TRECHO = 220;

function limparInline(texto: string): string {
  return texto
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '') // imagens: puladas
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links: só o texto
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function ehSeparadorTabela(linha: string): boolean {
  return /^\|?[\s:|-]+\|?$/.test(linha) && linha.includes('-');
}

function linhaTabelaParaFrase(linha: string): string {
  const celulas = linha
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => limparInline(c))
    .filter(Boolean);
  return celulas.join(', ');
}

/** Quebra um parágrafo longo em trechos de até ~220 caracteres, por frase. */
function quebrarParagrafo(texto: string, trechos: string[]): void {
  const frases = texto.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [texto];
  let atual = '';
  const empurrar = () => {
    if (atual.trim()) trechos.push(atual.trim());
    atual = '';
  };
  for (const fraseBruta of frases) {
    let frase = fraseBruta.trim();
    if (!frase) continue;
    // Frase única maior que o limite: corta por vírgulas/espaços.
    while (frase.length > MAX_TRECHO) {
      const corte = Math.max(
        frase.lastIndexOf(', ', MAX_TRECHO),
        frase.lastIndexOf(' ', MAX_TRECHO),
      );
      const fim = corte > 40 ? corte + 1 : MAX_TRECHO;
      empurrar();
      trechos.push(frase.slice(0, fim).trim());
      frase = frase.slice(fim).trim();
    }
    if (atual && atual.length + 1 + frase.length > MAX_TRECHO) empurrar();
    atual = atual ? `${atual} ${frase}` : frase;
  }
  empurrar();
}

/**
 * Converte o markdown de um resumo em trechos prontos para leitura em voz
 * alta, na ordem do documento. Retorna [] para texto vazio.
 */
export function markdownParaLeitura(markdown: string): string[] {
  const trechos: string[] = [];
  const linhas = markdown.replace(/\r\n/g, '\n').split('\n');
  let emCodigo = false;
  let paragrafo: string[] = [];

  const fecharParagrafo = () => {
    if (paragrafo.length === 0) return;
    const texto = limparInline(paragrafo.join(' '));
    paragrafo = [];
    if (texto) quebrarParagrafo(texto, trechos);
  };

  for (const linhaBruta of linhas) {
    const linha = linhaBruta.trim();

    if (/^```/.test(linha)) {
      fecharParagrafo();
      emCodigo = !emCodigo;
      continue;
    }
    if (emCodigo) continue; // bloco de código: pulado na leitura

    if (!linha) {
      fecharParagrafo();
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(linha)) {
      fecharParagrafo();
      continue;
    }

    const titulo = linha.match(/^#{1,6}\s+(.*)$/);
    if (titulo) {
      fecharParagrafo();
      const texto = limparInline(titulo[1].replace(/#+\s*$/, ''));
      if (texto) quebrarParagrafo(/[.!?…]$/.test(texto) ? texto : `${texto}.`, trechos);
      continue;
    }

    if (linha.includes('|') && (linha.startsWith('|') || linha.endsWith('|'))) {
      fecharParagrafo();
      if (ehSeparadorTabela(linha)) continue;
      const frase = linhaTabelaParaFrase(linha);
      if (frase) quebrarParagrafo(/[.!?…]$/.test(frase) ? frase : `${frase}.`, trechos);
      continue;
    }

    const item = linha.match(/^(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      fecharParagrafo();
      const texto = limparInline(item[1].replace(/^\[[ xX]\]\s*/, ''));
      if (texto) quebrarParagrafo(/[.!?…]$/.test(texto) ? texto : `${texto}.`, trechos);
      continue;
    }

    paragrafo.push(linha.replace(/^>\s?/, ''));
  }
  fecharParagrafo();
  return trechos;
}
