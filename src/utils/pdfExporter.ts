import { jsPDF } from 'jspdf';
import autoTable, { type CellHookData, type Styles } from 'jspdf-autotable';
import type { CellColorRule, CorrelatedAsset } from '../types/inventory';
import { formatBRLCurrency } from './spreadsheetParser';

export interface PdfExportOptions {
  assets: CorrelatedAsset[];
  totalBaseCount: number;
  colorRules: CellColorRule[];
  fileName: string;
  visibleColumnIds?: string[];
  isFiltered?: boolean;
  filterLabels?: string[];
  tintRows?: boolean;
}

interface PdfColSpec {
  id: string;
  header: string;
  align: 'left' | 'right';
  weight: number;
  minWidth: number;
}

const STANDARD_PDF_COLS: Record<string, PdfColSpec> = {
  item_order: { id: 'item_order', header: 'Item (Ord.)', align: 'right', weight: 1.0, minWidth: 16 },
  location: { id: 'location', header: 'Localização Física', align: 'left', weight: 2.0, minWidth: 26 },
  description: { id: 'description', header: 'Descrição do Bem', align: 'left', weight: 4.5, minWidth: 48 },
  aapat_sei: { id: 'aapat_sei', header: 'AAPat / Processo SEI', align: 'left', weight: 2.6, minWidth: 28 },
  status_color: { id: 'status_color', header: 'Situação / Cor', align: 'left', weight: 2.0, minWidth: 26 },
  observations: { id: 'observations', header: 'Observações', align: 'left', weight: 3.0, minWidth: 32 },
  conservation_functional: {
    id: 'conservation_functional',
    header: 'Conservação / Uso',
    align: 'left',
    weight: 1.8,
    minWidth: 22,
  },
  book_value: { id: 'book_value', header: 'Valor de Entrada', align: 'right', weight: 1.7, minWidth: 24 },
  acquisition_date: {
    id: 'acquisition_date',
    header: 'Data Aquisição',
    align: 'left',
    weight: 1.4,
    minWidth: 20,
  },
  account: { id: 'account', header: 'Conta Contábil', align: 'left', weight: 2.4, minWidth: 28 },
};

const DEFAULT_PDF_COLUMN_IDS = [
  'item_order',
  'location',
  'description',
  'aapat_sei',
  'status_color',
  'observations',
  'conservation_functional',
  'book_value',
];

function hexToRgb(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function blendWithWhite(rgb: [number, number, number], alpha: number): [number, number, number] {
  return [
    Math.round(rgb[0] * alpha + 255 * (1 - alpha)),
    Math.round(rgb[1] * alpha + 255 * (1 - alpha)),
    Math.round(rgb[2] * alpha + 255 * (1 - alpha)),
  ];
}

function getStatusInfo(
  asset: CorrelatedAsset,
  ruleByHex: Map<string, CellColorRule>
): { text: string; color: [number, number, number]; bold: boolean; swatchRgb: [number, number, number] | null } {
  const parts: string[] = [];
  let primaryColor: [number, number, number] = [100, 116, 139]; // slate-500
  let bold = false;

  if (asset.isMissing) {
    parts.push('Em falta');
    primaryColor = [185, 28, 28]; // red-700
    bold = true;
  }
  if (asset.isWriteOffProcess) {
    parts.push('Processo de baixa');
    if (!bold) {
      primaryColor = [126, 34, 206]; // purple-700
      bold = true;
    }
  }
  if (asset.isInoperative) {
    parts.push('Inoperante');
    if (!bold) {
      primaryColor = [180, 83, 9]; // amber-700
      bold = true;
    }
  }
  if (asset.isLoaned) {
    parts.push('Acautelado');
    if (!bold) {
      primaryColor = [29, 78, 216]; // blue-700
      bold = true;
    }
  }
  if (asset.manualOverride?.checkedAt) {
    parts.push('Conferido');
    if (!bold) {
      primaryColor = [4, 120, 87]; // emerald-700
      bold = true;
    }
  }

  let swatchRgb: [number, number, number] | null = null;
  if (asset.cellColorHex) {
    swatchRgb = hexToRgb(asset.cellColorHex);
    const rule = ruleByHex.get(asset.cellColorHex.toUpperCase());
    if (rule) {
      parts.push(rule.name);
    } else {
      parts.push(asset.cellColorHex.toUpperCase());
    }
  }

  if (parts.length === 0) {
    parts.push(asset.statusFlag || 'Regular');
  }

  return {
    text: parts.join('\n'),
    color: primaryColor,
    bold,
    swatchRgb,
  };
}

export function exportCorrelatedToPdf(options: PdfExportOptions): void {
  const {
    assets,
    totalBaseCount,
    colorRules,
    fileName,
    visibleColumnIds,
    isFiltered = false,
    filterLabels = [],
    tintRows = true,
  } = options;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 10;
  const contentWidth = pageWidth - marginX * 2; // 277mm

  const ruleByHex = new Map<string, CellColorRule>();
  colorRules.forEach((r) => ruleByHex.set(r.hex.toUpperCase(), r));

  // Compute KPI metrics matching the screen exactly
  let totalValue = 0;
  let locatedCount = 0;
  let alertCount = 0;
  let coloredCount = 0;
  let aapatCount = 0;
  for (const a of assets) {
    if (a.bookValue !== null) totalValue += a.bookValue;
    if (!a.isLocationUnknown) locatedCount += 1;
    if (a.isMissing || a.isInoperative || a.hasSerialMismatch) alertCount += 1;
    if (a.cellColorHex) coloredCount += 1;
    if (a.aapatSei) aapatCount += 1;
  }
  const locatedPct = assets.length > 0 ? Math.round((locatedCount / assets.length) * 100) : 0;

  // --- Institutional Page 1 Header ---
  const nowStr = new Date().toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  // Red institutional accent bar
  doc.setFillColor(185, 28, 28); // red-700
  doc.roundedRect(marginX, 10, 2.5, 11.5, 0.8, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42); // slate-900
  doc.text('Patrimônio 10º GBM — Relação de Bens Patrimoniais', marginX + 5.5, 14.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139); // slate-500
  const subtitleParts = ['UA 160.12.178 · Angra dos Reis'];
  if (isFiltered && filterLabels.length > 0) {
    subtitleParts.push(`Filtros: ${filterLabels.join(' · ')}`);
  } else if (isFiltered) {
    subtitleParts.push('Relação filtrada');
  } else {
    subtitleParts.push('Base completa correlacionada');
  }
  const subtitleText = doc.splitTextToSize(subtitleParts.join('  |  '), contentWidth - 55)[0] || '';
  doc.text(subtitleText, marginX + 5.5, 19.8);

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Emitido em ${nowStr}`, pageWidth - marginX, 14.8, { align: 'right' });

  // --- 4-Card KPI Summary Strip (matching screenshot layout) ---
  const kpiY = 24.5;
  const kpiH = 16.5;
  const cardW = contentWidth / 4;

  // Card strip outer container
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, kpiY, contentWidth, kpiH, 2, 2, 'FD');

  // Vertical card dividers
  for (let i = 1; i < 4; i++) {
    const divX = marginX + cardW * i;
    doc.line(divX, kpiY, divX, kpiY + kpiH);
  }

  const drawKpiCard = (
    idx: number,
    label: string,
    mainValue: string,
    subText: string,
    mainColor: [number, number, number] = [15, 23, 42]
  ) => {
    const x = marginX + cardW * idx + 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x, kpiY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(mainColor[0], mainColor[1], mainColor[2]);
    doc.text(mainValue, x, kpiY + 12.6);

    if (subText) {
      const mainWidth = doc.getTextWidth(mainValue);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(subText, x + mainWidth + 2, kpiY + 12.4);
    }
  };

  drawKpiCard(
    0,
    'Bens na Consulta',
    assets.length.toLocaleString('pt-BR'),
    `/ ${totalBaseCount.toLocaleString('pt-BR')} · ${aapatCount.toLocaleString('pt-BR')} com AAPat`
  );
  drawKpiCard(
    1,
    isFiltered ? 'Valor de Entrada Filtrado' : 'Valor de Entrada Total',
    formatBRLCurrency(totalValue),
    ''
  );
  drawKpiCard(
    2,
    'Com Localização Física',
    locatedCount.toLocaleString('pt-BR'),
    `(${locatedPct}%)`
  );
  drawKpiCard(
    3,
    'Alertas / Em Falta',
    alertCount.toLocaleString('pt-BR'),
    `· ${coloredCount.toLocaleString('pt-BR')} com cor`,
    alertCount > 0 ? [185, 28, 28] : [15, 23, 42]
  );

  // --- Resolve Columns Matching Visible Table Columns ---
  const requestedIds =
    visibleColumnIds && visibleColumnIds.length > 0 ? visibleColumnIds : DEFAULT_PDF_COLUMN_IDS;

  const activeSpecs: PdfColSpec[] = [
    { id: '__inventory__', header: 'Nº Invent.', align: 'left', weight: 1.5, minWidth: 20 },
  ];

  for (const colId of requestedIds) {
    if (STANDARD_PDF_COLS[colId]) {
      activeSpecs.push(STANDARD_PDF_COLS[colId]);
    } else if (colId.startsWith('extra:')) {
      const colName = colId.slice('extra:'.length);
      activeSpecs.push({
        id: colId,
        header: colName,
        align: 'left',
        weight: 1.8,
        minWidth: 20,
      });
    }
  }

  // Compute proportional column widths fitting contentWidth cleanly
  const totalWeight = activeSpecs.reduce((sum, c) => sum + c.weight, 0);
  const colWidths = activeSpecs.map((c) => Math.max(c.minWidth, (c.weight / totalWeight) * contentWidth));
  const sumWidths = colWidths.reduce((s, w) => s + w, 0);
  const scale = contentWidth / sumWidths;
  const finalColWidths = colWidths.map((w) => w * scale);

  const columnStyles: Record<number, Partial<Styles>> = {};
  activeSpecs.forEach((spec, idx) => {
    columnStyles[idx] = {
      cellWidth: finalColWidths[idx],
      halign: spec.align,
    };
  });

  // Build rows & status metadata per row
  const rowStatuses = assets.map((a) => getStatusInfo(a, ruleByHex));

  const body: string[][] = assets.map((a, rowIdx) => {
    return activeSpecs.map((spec) => {
      switch (spec.id) {
        case '__inventory__': {
          const sourcesLabel = `${a.sourceIds.length} ${a.sourceIds.length === 1 ? 'fonte' : 'fontes'}`;
          return `${a.inventoryNumber}\n${sourcesLabel}`;
        }
        case 'item_order':
          return a.itemOrder < 99999 ? String(a.itemOrder) : '—';
        case 'location':
          return a.locationNormalized || '—';
        case 'description':
          return a.description || '—';
        case 'aapat_sei':
          return a.aapatSei || '—';
        case 'status_color':
          return rowStatuses[rowIdx].text;
        case 'observations':
          return a.observations || '—';
        case 'conservation_functional': {
          const parts = [a.conservationState, a.functionalCondition].filter(Boolean);
          return parts.length > 0 ? parts.join(' / ') : '—';
        }
        case 'book_value':
          return a.bookValueFormatted || '—';
        case 'acquisition_date':
          return a.acquisitionDate || '—';
        case 'account':
          return a.accountCode
            ? `${a.accountCode}${a.accountName ? ` — ${a.accountName}` : ''}`
            : a.classificationCodeRaw || '—';
        default:
          if (spec.id.startsWith('extra:')) {
            return a.extraFields[spec.id.slice('extra:'.length)] || '—';
          }
          return '—';
      }
    });
  });

  const statusColIndex = activeSpecs.findIndex((s) => s.id === 'status_color');
  const locationColIndex = activeSpecs.findIndex((s) => s.id === 'location');
  const bookValueColIndex = activeSpecs.findIndex((s) => s.id === 'book_value');
  const itemOrderColIndex = activeSpecs.findIndex((s) => s.id === 'item_order');

  // Dynamic font sizing so wide tables with many columns remain super legible
  const bodyFontSize = activeSpecs.length > 9 ? 6.5 : 7.5;
  const headFontSize = activeSpecs.length > 9 ? 6.8 : 7.5;

  autoTable(doc, {
    startY: kpiY + kpiH + 4,
    margin: { left: marginX, right: marginX, top: 12, bottom: 14 },
    head: [activeSpecs.map((s) => s.header)],
    body,
    theme: 'plain',
    showHead: 'everyPage',
    columnStyles,
    styles: {
      font: 'helvetica',
      fontSize: bodyFontSize,
      textColor: [30, 41, 59], // slate-800
      cellPadding: { top: 2.6, right: 2.2, bottom: 2.6, left: 2.2 },
      lineColor: [226, 232, 240], // slate-200
      lineWidth: { bottom: 0.2, top: 0, left: 0, right: 0 },
      valign: 'top',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [248, 250, 252], // slate-50
      textColor: [71, 85, 105], // slate-600
      fontStyle: 'bold',
      fontSize: headFontSize,
      cellPadding: { top: 3, right: 2.2, bottom: 3, left: 2.2 },
      lineColor: [203, 213, 225], // slate-300
      lineWidth: { top: 0.3, bottom: 0.4, left: 0, right: 0 },
    },
    didParseCell: (data: CellHookData) => {
      if (data.section !== 'body') return;
      const asset = assets[data.row.index];
      if (!asset) return;

      // Subtle row tint matching on-screen cell highlight color
      if (tintRows && asset.cellColorHex) {
        const rgb = hexToRgb(asset.cellColorHex);
        if (rgb) {
          data.cell.styles.fillColor = blendWithWhite(rgb, 0.35);
        }
      }

      if (data.column.index === 0) {
        // Nº Invent. column (bold primary number, rendered cleanly in didDrawCell)
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [15, 23, 42];
      } else if (data.column.index === itemOrderColIndex) {
        data.cell.styles.textColor = [100, 116, 139];
      } else if (data.column.index === locationColIndex) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = asset.isLocationUnknown ? [180, 83, 9] : [30, 41, 59];
      } else if (data.column.index === bookValueColIndex) {
        data.cell.styles.fontStyle = 'bold';
        data.cell.styles.textColor = [15, 23, 42];
      } else if (data.column.index === statusColIndex) {
        const st = rowStatuses[data.row.index];
        data.cell.styles.textColor = st.color;
        data.cell.styles.fontStyle = st.bold ? 'bold' : 'normal';
        if (st.swatchRgb) {
          data.cell.styles.cellPadding = { top: 2.6, right: 2.2, bottom: 2.6, left: 5.5 };
        }
      }
    },
    willDrawCell: (data: CellHookData) => {
      // Custom two-tone rendering for Nº Invent. (bold number + muted "X fontes" sub-label)
      if (data.section === 'body' && data.column.index === 0) {
        data.cell.text = [];
      }
    },
    didDrawCell: (data: CellHookData) => {
      if (data.section !== 'body') return;
      const asset = assets[data.row.index];
      if (!asset) return;

      if (data.column.index === 0) {
        const x = data.cell.x + 2.2;
        const y = data.cell.y + 4.8;
        doc.setFont('courier', 'bold');
        doc.setFontSize(bodyFontSize + 0.5);
        doc.setTextColor(15, 23, 42);
        doc.text(asset.inventoryNumber, x, y);

        const sourcesLabel = `${asset.sourceIds.length} ${asset.sourceIds.length === 1 ? 'fonte' : 'fontes'}`;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(bodyFontSize - 1.2);
        doc.setTextColor(148, 163, 184); // slate-400
        doc.text(sourcesLabel, x, y + 3.4);
      }

      if (data.column.index === statusColIndex) {
        const st = rowStatuses[data.row.index];
        if (st.swatchRgb) {
          doc.setFillColor(st.swatchRgb[0], st.swatchRgb[1], st.swatchRgb[2]);
          doc.setDrawColor(148, 163, 184);
          doc.setLineWidth(0.2);
          doc.roundedRect(data.cell.x + 2.0, data.cell.y + 2.8, 2.4, 2.4, 0.4, 0.4, 'FD');
        }
      }
    },
  });

  // Add subtle institutional footer + page numbering across all pages
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 10.5, pageWidth - marginX, pageHeight - 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Patrimônio 10º GBM · UA 160.12.178 · Angra dos Reis', marginX, pageHeight - 6.5);
    doc.text(
      `Página ${p} de ${totalPages}  ·  ${assets.length.toLocaleString('pt-BR')} ${assets.length === 1 ? 'bem' : 'bens'}`,
      pageWidth - marginX,
      pageHeight - 6.5,
      { align: 'right' }
    );
  }

  doc.save(fileName);
}
