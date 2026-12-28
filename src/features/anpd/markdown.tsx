import React from 'react';

// Renderizador de markdown enxuto para os resumos ANPD (sem dependência nova):
// títulos, parágrafos, listas (aninhadas por indentação), tabelas, citações,
// negrito/itálico/código inline e links. Gera nós React — sem HTML cru.

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    const key = `${keyPrefix}-${i}`;
    i += 1;
    if (tok.startsWith('**')) {
      parts.push(
        <strong key={key} className="font-semibold text-[var(--text-primary)]">
          {renderInline(tok.slice(2, -2), key)}
        </strong>,
      );
    } else if (tok.startsWith('`')) {
      parts.push(
        <code
          key={key}
          className="font-mono-num text-[0.85em] px-1 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border)]"
        >
          {tok.slice(1, -1)}
        </code>,
      );
    } else if (tok.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      parts.push(
        <a
          key={key}
          href={link?.[2]}
          target="_blank"
          rel="noreferrer"
          className="text-[var(--accent)] underline underline-offset-2"
        >
          {link?.[1]}
        </a>,
      );
    } else {
      parts.push(<em key={key}>{renderInline(tok.slice(1, -1), key)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

interface ListItem {
  indent: number;
  ordered: boolean;
  text: string;
}

function renderList(items: ListItem[], keyPrefix: string): React.ReactNode {
  // Agrupa por nível de indentação de forma recursiva e simples.
  const build = (start: number, indent: number): { node: React.ReactNode; next: number } => {
    const lis: React.ReactNode[] = [];
    let i = start;
    const ordered = items[start]?.ordered ?? false;
    while (i < items.length && items[i].indent >= indent) {
      if (items[i].indent > indent) break;
      const item = items[i];
      i += 1;
      let children: React.ReactNode = null;
      if (i < items.length && items[i].indent > indent) {
        const sub = build(i, items[i].indent);
        children = sub.node;
        i = sub.next;
      }
      lis.push(
        <li key={`${keyPrefix}-li-${lis.length}`} className="leading-relaxed">
          {renderInline(item.text, `${keyPrefix}-li-${lis.length}`)}
          {children}
        </li>,
      );
    }
    const cls = ordered
      ? 'list-decimal pl-6 space-y-1.5 my-2'
      : 'list-disc pl-6 space-y-1.5 my-2 marker:text-[var(--accent)]';
    return {
      node: ordered ? (
        <ol key={keyPrefix} className={cls}>
          {lis}
        </ol>
      ) : (
        <ul key={keyPrefix} className={cls}>
          {lis}
        </ul>
      ),
      next: i,
    };
  };
  return build(0, items[0]?.indent ?? 0).node;
}

export function Markdown({ source }: { source: string }) {
  const blocks = React.useMemo(() => {
    const lines = source.split('\n');
    const out: React.ReactNode[] = [];
    let i = 0;
    let key = 0;
    const nextKey = () => `md-${key++}`;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }

      // Tabela: | a | b | seguida de |---|---|
      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|?$/.test(lines[i + 1].trim()) && lines[i + 1].includes('-')) {
        const splitRow = (row: string) =>
          row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        const header = splitRow(trimmed);
        i += 2;
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(splitRow(lines[i]));
          i += 1;
        }
        const k = nextKey();
        out.push(
          <div key={k} className="overflow-x-auto my-3 rounded-xl border border-[var(--border)]">
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="bg-[var(--bg-elevated)]">
                  {header.map((h, hi) => (
                    <th
                      key={hi}
                      className="text-left font-semibold text-[var(--text-primary)] px-3 py-2 border-b border-[var(--border)]"
                    >
                      {renderInline(h, `${k}-h${hi}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri} className="border-b border-[var(--border)] last:border-0">
                    {row.map((cell, ci) => (
                      <td key={ci} className="px-3 py-2 align-top text-[var(--text-secondary)]">
                        {renderInline(cell, `${k}-r${ri}c${ci}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // Título
      const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
      if (heading) {
        const level = heading[1].length;
        const k = nextKey();
        const cls =
          level === 1
            ? 'font-display text-xl font-extrabold mt-2 mb-3'
            : level === 2
              ? 'font-display text-base font-bold mt-6 mb-2 text-[var(--accent)]'
              : 'font-display text-sm font-bold mt-4 mb-1.5';
        const Tag = (`h${Math.min(level + 1, 5)}`) as 'h2' | 'h3' | 'h4' | 'h5';
        out.push(
          <Tag key={k} className={`${cls} text-[var(--text-primary)]`}>
            {renderInline(heading[2], k)}
          </Tag>,
        );
        i += 1;
        continue;
      }

      if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
        out.push(<hr key={nextKey()} className="border-[var(--border)] my-5" />);
        i += 1;
        continue;
      }

      // Citação
      if (trimmed.startsWith('>')) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        const k = nextKey();
        out.push(
          <blockquote
            key={k}
            className="border-l-[3px] border-[var(--accent)] bg-[var(--accent-soft)] rounded-r-xl px-4 py-3 my-3 text-[13px] text-[var(--text-secondary)] leading-relaxed"
          >
            {renderInline(quoteLines.join(' '), k)}
          </blockquote>,
        );
        continue;
      }

      // Lista
      if (/^(\s*)([-*]|\d+\.)\s+/.test(line)) {
        const items: ListItem[] = [];
        while (i < lines.length) {
          const m = /^(\s*)([-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
          if (!m) break;
          items.push({
            indent: m[1].length,
            ordered: /\d+\./.test(m[2]),
            text: m[3].trim(),
          });
          i += 1;
          // Continuação indentada do item anterior
          while (
            i < lines.length &&
            lines[i].trim() &&
            /^\s{2,}\S/.test(lines[i]) &&
            !/^(\s*)([-*]|\d+\.)\s+/.test(lines[i])
          ) {
            items[items.length - 1].text += ` ${lines[i].trim()}`;
            i += 1;
          }
        }
        out.push(renderList(items, nextKey()));
        continue;
      }

      // Parágrafo (junta linhas até linha em branco ou bloco especial)
      const para: string[] = [trimmed];
      i += 1;
      while (i < lines.length) {
        const t = lines[i].trim();
        if (!t || /^(#{1,4}\s|>|[-*]\s|\d+\.\s|\|)/.test(t)) break;
        para.push(t);
        i += 1;
      }
      const k = nextKey();
      out.push(
        <p key={k} className="my-2.5 leading-relaxed text-[var(--text-secondary)]">
          {renderInline(para.join(' '), k)}
        </p>,
      );
    }
    return out;
  }, [source]);

  return <div className="text-sm">{blocks}</div>;
}
