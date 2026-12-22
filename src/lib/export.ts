import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateBR } from './dates';

/**
 * Exporta dados tabulares reais para CSV compatível com Excel (UTF-8 BOM + separador ';').
 */
export function exportToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const csvLines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((row) => row.map(escapeCell).join(';')),
  ];

  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Gera e baixa relatório real em PDF com cabeçalho ATLAS, KPIs e tabelas.
 */
export function exportReportToPdf(params: {
  title: string;
  periodStart: string;
  periodEnd: string;
  userName: string;
  kpis: Array<{ label: string; value: string }>;
  tables: Array<{
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  }>;
  filename: string;
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(9, 13, 22);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('ATLAS', 14, 13);

  doc.setTextColor(248, 250, 252);
  doc.setFontSize(12);
  doc.text(params.title, 14, 21);

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(
    `Conta: ${params.userName} • Período: ${formatDateBR(params.periodStart)} a ${formatDateBR(params.periodEnd)}`,
    196,
    21,
    { align: 'right' },
  );

  let cursorY = 36;

  // Bloco de indicadores
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Resumo de Indicadores Reais', 14, cursorY);
  cursorY += 4;

  autoTable(doc, {
    startY: cursorY,
    head: [['Indicador', 'Resultado']],
    body: params.kpis.map((k) => [k.label, k.value]),
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [248, 250, 252] },
    styles: { fontSize: 9, cellPadding: 2.5 },
    margin: { left: 14, right: 14 },
  });

  cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 30;
  cursorY += 8;

  for (const tbl of params.tables) {
    if (cursorY > 250) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(tbl.title, 14, cursorY);
    cursorY += 3;

    autoTable(doc, {
      startY: cursorY,
      head: [tbl.headers],
      body: tbl.rows.length > 0 ? tbl.rows : [['Sem registros no período', ...tbl.headers.slice(1).map(() => '—')]],
      theme: 'striped',
      headStyles: { fillColor: [2, 132, 199], textColor: [255, 255, 255] },
      styles: { fontSize: 8.5, cellPadding: 2.2 },
      margin: { left: 14, right: 14 },
    });

    cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? cursorY + 25;
    cursorY += 8;
  }

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}
