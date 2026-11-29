import JSZip from 'jszip';

export interface WorkbookSheetColors {
  sheetName: string;
  /** Map of 0-based rowIndex -> { rowColorHex, cellColorsByColIndex } */
  rows: Record<number, { rowColorHex: string | null; cells: Record<number, string> }>;
  uniqueColors: string[];
}

// Standard Office default theme colors fallback (Office 2013-2021)
const DEFAULT_THEME_COLORS: string[] = [
  'FFFFFF', // 0: lt1
  '000000', // 1: dk1
  'E7E6E6', // 2: lt2
  '44546A', // 3: dk2
  '4472C4', // 4: accent1
  'ED7D31', // 5: accent2
  'A5A5A5', // 6: accent3
  'FFC000', // 7: accent4
  '5B9BD5', // 8: accent5
  '70AD47', // 9: accent6
];

// Legacy BIFF indexed colors (subset of common Excel highlights)
const INDEXED_COLORS: Record<number, string> = {
  8: '000000',
  9: 'FFFFFF',
  10: 'FF0000',
  11: '00FF00',
  12: '0000FF',
  13: 'FFFF00',
  14: 'FF00FF',
  15: '00FFFF',
  16: '800000',
  17: '008000',
  18: '000080',
  19: '808000',
  20: '800080',
  21: '008080',
  22: 'C0C0C0',
  23: '808080',
  40: '00CCFF',
  41: 'CCFFFF',
  42: 'CCFFCC',
  43: 'FFFF99',
  44: '99CCFF',
  45: 'FF99CC',
  46: 'CC99FF',
  47: 'FFCC99',
  48: '3366FF',
  49: '33CCCC',
  50: '99CC00',
  51: 'FFCC00',
  52: 'FF9900',
  53: 'FF6600',
};

function applyTint(hex: string, tint: number): string {
  if (!tint || Math.abs(tint) < 0.001) return hex;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);

  const adjust = (c: number) => {
    if (tint < 0) return Math.round(c * (1 + tint));
    return Math.round(c + (255 - c) * tint);
  };

  const nr = Math.max(0, Math.min(255, adjust(r)));
  const ng = Math.max(0, Math.min(255, adjust(g)));
  const nb = Math.max(0, Math.min(255, adjust(b)));

  return [nr, ng, nb].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function colLettersToIndex(letters: string): number {
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

function normalizeHex(raw: string): string | null {
  let clean = raw.replace('#', '').trim().toUpperCase();
  if (clean.length === 8) {
    // ARGB -> strip alpha
    const alpha = clean.slice(0, 2);
    if (alpha === '00') return null;
    clean = clean.slice(2);
  }
  if (clean.length !== 6 || !/^[0-9A-F]{6}$/.test(clean)) return null;
  // Ignore pure white / transparent-like background or pure black auto
  if (clean === 'FFFFFF' || clean === '000000') return null;
  return `#${clean}`;
}

/**
 * Extracts actual Excel cell background fill colors directly from an .xlsx archive.
 * Works with Microsoft Excel and Google Sheets ".xlsx" exports.
 */
export async function extractXlsxColors(
  arrayBuffer: ArrayBuffer
): Promise<WorkbookSheetColors[]> {
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const parser = new DOMParser();

    // 1. Parse theme colors if available
    const themeColors = [...DEFAULT_THEME_COLORS];
    const themeFile = zip.file('xl/theme/theme1.xml');
    if (themeFile) {
      const themeXml = await themeFile.async('string');
      const themeDoc = parser.parseFromString(themeXml, 'application/xml');
      const clrScheme = themeDoc.getElementsByTagName('a:clrScheme')[0];
      if (clrScheme) {
        const order = [
          'a:lt1',
          'a:dk1',
          'a:lt2',
          'a:dk2',
          'a:accent1',
          'a:accent2',
          'a:accent3',
          'a:accent4',
          'a:accent5',
          'a:accent6',
        ];
        order.forEach((tag, idx) => {
          const el = clrScheme.getElementsByTagName(tag)[0];
          if (!el) return;
          const srgb = el.getElementsByTagName('a:srgbClr')[0];
          const sys = el.getElementsByTagName('a:sysClr')[0];
          const val = srgb?.getAttribute('val') || sys?.getAttribute('lastClr');
          if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
            themeColors[idx] = val.toUpperCase();
          }
        });
      }
    }

    // 2. Parse xl/styles.xml to build fills[] and cellXfs[] -> hex
    const stylesFile = zip.file('xl/styles.xml');
    if (!stylesFile) return [];
    const stylesXml = await stylesFile.async('string');
    const stylesDoc = parser.parseFromString(stylesXml, 'application/xml');

    const fillElements = Array.from(stylesDoc.getElementsByTagName('fill'));
    const fillHexList: (string | null)[] = fillElements.map((fillEl) => {
      const patternFill = fillEl.getElementsByTagName('patternFill')[0];
      if (!patternFill) return null;
      const patternType = patternFill.getAttribute('patternType');
      if (!patternType || patternType === 'none') return null;

      const colorEl =
        patternFill.getElementsByTagName('fgColor')[0] ||
        patternFill.getElementsByTagName('bgColor')[0];
      if (!colorEl) return null;

      const rgb = colorEl.getAttribute('rgb');
      if (rgb) return normalizeHex(rgb);

      const themeAttr = colorEl.getAttribute('theme');
      if (themeAttr !== null) {
        const themeIdx = parseInt(themeAttr, 10);
        const baseHex = themeColors[themeIdx];
        if (baseHex) {
          const tintAttr = colorEl.getAttribute('tint');
          const tinted = tintAttr ? applyTint(baseHex, parseFloat(tintAttr)) : baseHex;
          return normalizeHex(tinted);
        }
      }

      const indexedAttr = colorEl.getAttribute('indexed');
      if (indexedAttr !== null) {
        const idx = parseInt(indexedAttr, 10);
        if (INDEXED_COLORS[idx]) {
          return normalizeHex(INDEXED_COLORS[idx]);
        }
      }
      return null;
    });

    const cellXfsEl = stylesDoc.getElementsByTagName('cellXfs')[0];
    const xfElements = cellXfsEl ? Array.from(cellXfsEl.getElementsByTagName('xf')) : [];
    const styleIndexToHex: (string | null)[] = xfElements.map((xf) => {
      const fillIdAttr = xf.getAttribute('fillId');
      if (fillIdAttr === null) return null;
      const fillId = parseInt(fillIdAttr, 10);
      return fillHexList[fillId] ?? null;
    });

    // 3. Read workbook.xml to map sheet names to files
    const wbFile = zip.file('xl/workbook.xml');
    const relsFile = zip.file('xl/_rels/workbook.xml.rels');
    const sheetMeta: { name: string; target: string }[] = [];

    if (wbFile && relsFile) {
      const wbDoc = parser.parseFromString(await wbFile.async('string'), 'application/xml');
      const relsDoc = parser.parseFromString(await relsFile.async('string'), 'application/xml');
      const relMap: Record<string, string> = {};
      Array.from(relsDoc.getElementsByTagName('Relationship')).forEach((rel) => {
        const id = rel.getAttribute('Id');
        const target = rel.getAttribute('Target');
        if (id && target) {
          relMap[id] = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^xl\//, '')}`;
        }
      });

      Array.from(wbDoc.getElementsByTagName('sheet')).forEach((sheetEl) => {
        const name = sheetEl.getAttribute('name') || 'Planilha';
        const rId = sheetEl.getAttribute('r:id') || sheetEl.getAttribute('id');
        if (rId && relMap[rId]) {
          sheetMeta.push({ name, target: relMap[rId] });
        }
      });
    }

    if (sheetMeta.length === 0) {
      // Fallback: find xl/worksheets/sheet*.xml
      Object.keys(zip.files)
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
        .sort()
        .forEach((k, idx) => sheetMeta.push({ name: `Aba ${idx + 1}`, target: k }));
    }

    // 4. Parse each worksheet XML for cell `s` (style index) attributes
    const results: WorkbookSheetColors[] = [];
    for (const meta of sheetMeta) {
      const sheetZipFile = zip.file(meta.target);
      if (!sheetZipFile) continue;
      const sheetXml = await sheetZipFile.async('string');
      const sheetDoc = parser.parseFromString(sheetXml, 'application/xml');

      const rows: Record<number, { rowColorHex: string | null; cells: Record<number, string> }> = {};
      const colorSet = new Set<string>();

      const rowEls = Array.from(sheetDoc.getElementsByTagName('row'));
      for (const rowEl of rowEls) {
        const rAttr = rowEl.getAttribute('r');
        const rowIdx = rAttr ? parseInt(rAttr, 10) - 1 : -1;
        if (rowIdx < 0) continue;

        const rowStyleAttr = rowEl.getAttribute('s');
        const rowBaseColor =
          rowStyleAttr !== null ? styleIndexToHex[parseInt(rowStyleAttr, 10)] ?? null : null;

        const cells: Record<number, string> = {};
        const colorCounts: Record<string, number> = {};

        const cellEls = Array.from(rowEl.getElementsByTagName('c'));
        for (const cEl of cellEls) {
          const sAttr = cEl.getAttribute('s');
          if (sAttr === null) continue;
          const hex = styleIndexToHex[parseInt(sAttr, 10)];
          if (!hex) continue;
          const ref = cEl.getAttribute('r') || '';
          const match = ref.match(/^([A-Z]+)/i);
          if (!match) continue;
          const colIdx = colLettersToIndex(match[1].toUpperCase());
          cells[colIdx] = hex;
          colorSet.add(hex);
          colorCounts[hex] = (colorCounts[hex] || 0) + 1;
        }

        // Determine dominant row color if cells share highlights or row has fill
        let dominantColor = rowBaseColor;
        if (!dominantColor && Object.keys(colorCounts).length > 0) {
          const sorted = Object.entries(colorCounts).sort((a, b) => b[1] - a[1]);
          dominantColor = sorted[0][0];
        }
        if (dominantColor) {
          colorSet.add(dominantColor);
        }

        if (dominantColor || Object.keys(cells).length > 0) {
          rows[rowIdx] = { rowColorHex: dominantColor, cells };
        }
      }

      results.push({
        sheetName: meta.name,
        rows,
        uniqueColors: Array.from(colorSet),
      });
    }

    return results;
  } catch (err) {
    console.warn('Não foi possível extrair cores de estilo do arquivo XLSX:', err);
    return [];
  }
}
