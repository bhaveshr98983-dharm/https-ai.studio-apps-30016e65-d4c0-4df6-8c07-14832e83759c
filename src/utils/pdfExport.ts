import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { BrokerAccount, CashTransaction, Language, TradeEntry } from '../types';
import {
  computeClosingBalanceOnDate,
  computeCurrentBalance,
  computeOvertradeStats,
  formatInr,
  formatLot,
  formatUsd,
  round2,
} from './tradingMath';

export type PdfReportType = 'daily' | 'monthly' | 'all' | 'range' | 'combined';

function getCreatedSeconds(val: unknown): number {
  if (val && typeof val === 'object' && 'seconds' in val) {
    const s = (val as { seconds?: unknown }).seconds;
    return typeof s === 'number' ? s : 0;
  }
  return 0;
}

function formatInrDirect(amountInr: number, showPlus: boolean = false): string {
  const abs = Math.abs(amountInr);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amountInr < 0) return `-₹${formatted}`;
  if (showPlus && amountInr > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
}

interface PdfCanvasTable {
  title: string;
  headColor: string;
  columns: { label: string; width: number; align?: 'left' | 'right' | 'center' }[];
  rows: string[][];
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number = 2
): string[] {
  const clean = (text || '').trim();
  if (!clean) return ['—'];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        // Hard slice very long single token
        let clipped = word;
        while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(`${clipped}…`);
        current = '';
      }
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === 0) return ['—'];
  return lines.slice(0, maxLines);
}

async function renderGujaratiCanvasPdf(params: {
  title: string;
  subtitleLines: string[];
  tables: PdfCanvasTable[];
  filename: string;
}): Promise<void> {
  const { title, subtitleLines, tables, filename } = params;

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Ignore font-ready promise rejection
    }
  }

  // A4 portrait at ~192 DPI (210 x 297 mm aspect ratio)
  const PAGE_W = 1588;
  const PAGE_H = 2246;
  const MARGIN_X = 64;
  const MARGIN_TOP = 64;
  const MARGIN_BOTTOM = 84;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const GUJ_FONT = '"Noto Sans Gujarati", "Shruti", "Kohinoor Gujarati", system-ui, sans-serif';

  const pages: HTMLCanvasElement[] = [];

  const createPage = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; y: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    pages.push(canvas);
    return { canvas, ctx, y: MARGIN_TOP };
  };

  let page = createPage();

  // Header Banner on Page 1
  page.ctx.fillStyle = '#0f172a';
  page.ctx.fillRect(MARGIN_X, page.y, CONTENT_W, 138);
  page.ctx.fillStyle = '#f59e0b';
  page.ctx.fillRect(MARGIN_X, page.y + 132, CONTENT_W, 6);

  page.ctx.fillStyle = '#ffffff';
  page.ctx.font = `700 34px ${GUJ_FONT}`;
  page.ctx.textAlign = 'left';
  page.ctx.textBaseline = 'top';
  page.ctx.fillText(title, MARGIN_X + 26, page.y + 22);

  page.ctx.fillStyle = '#cbd5e1';
  page.ctx.font = `500 20px ${GUJ_FONT}`;
  subtitleLines.forEach((line, idx) => {
    page.ctx.fillText(line, MARGIN_X + 26, page.y + 72 + idx * 28, CONTENT_W - 52);
  });

  page.y += 168;

  const drawTableHeader = (ctx: CanvasRenderingContext2D, table: PdfCanvasTable, y: number) => {
    const headerH = 44;
    ctx.fillStyle = table.headColor;
    ctx.fillRect(MARGIN_X, y, CONTENT_W, headerH);

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 18px ${GUJ_FONT}`;
    ctx.textBaseline = 'middle';

    let x = MARGIN_X;
    for (const col of table.columns) {
      const pad = 10;
      ctx.textAlign = col.align || 'left';
      const tx =
        col.align === 'right'
          ? x + col.width - pad
          : col.align === 'center'
            ? x + col.width / 2
            : x + pad;
      ctx.fillText(col.label, tx, y + headerH / 2, col.width - pad * 2);
      x += col.width;
    }
    return y + headerH;
  };

  for (const table of tables) {
    // Ensure space for section title + header + at least 1 row
    if (page.y + 130 > PAGE_H - MARGIN_BOTTOM) {
      page = createPage();
    }

    page.ctx.fillStyle = '#0f172a';
    page.ctx.font = `700 24px ${GUJ_FONT}`;
    page.ctx.textAlign = 'left';
    page.ctx.textBaseline = 'top';
    page.ctx.fillText(table.title, MARGIN_X, page.y);
    page.y += 38;

    page.y = drawTableHeader(page.ctx, table, page.y);

    table.rows.forEach((row, rowIdx) => {
      page.ctx.font = `500 17px ${GUJ_FONT}`;
      // Measure required line count per cell
      const cellLines = table.columns.map((col, cIdx) =>
        wrapTextLines(page.ctx, row[cIdx] ?? '—', col.width - 20, 2)
      );
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines === 1 ? 38 : 56;

      if (page.y + rowH > PAGE_H - MARGIN_BOTTOM) {
        page = createPage();
        page.ctx.fillStyle = '#475569';
        page.ctx.font = `600 19px ${GUJ_FONT}`;
        page.ctx.textAlign = 'left';
        page.ctx.textBaseline = 'top';
        page.ctx.fillText(`${title} — ${table.title} (ચાલુ)`, MARGIN_X, page.y);
        page.y += 32;
        page.y = drawTableHeader(page.ctx, table, page.y);
      }

      // Row background
      page.ctx.fillStyle = rowIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
      page.ctx.fillRect(MARGIN_X, page.y, CONTENT_W, rowH);

      // Cell border
      page.ctx.strokeStyle = '#e2e8f0';
      page.ctx.lineWidth = 1;
      page.ctx.strokeRect(MARGIN_X, page.y, CONTENT_W, rowH);

      let x = MARGIN_X;
      table.columns.forEach((col, cIdx) => {
        const lines = cellLines[cIdx];
        const pad = 10;
        const valStr = row[cIdx] ?? '';
        // Semantic color tinting for profit/loss or risk badges
        if (valStr.startsWith('+') || valStr.includes('સુરક્ષિત')) {
          page.ctx.fillStyle = '#047857';
        } else if (
          valStr.startsWith('-') ||
          valStr.includes('હાઈ રિસ્ક') ||
          valStr.includes('ઓવરટ્રેડ') ||
          valStr.includes('હા (')
        ) {
          page.ctx.fillStyle = '#b91c1c';
        } else if (valStr.includes('રિસ્કી')) {
          page.ctx.fillStyle = '#b45309';
        } else {
          page.ctx.fillStyle = '#1e293b';
        }

        page.ctx.font = `500 17px ${GUJ_FONT}`;
        page.ctx.textAlign = col.align || 'left';
        page.ctx.textBaseline = 'top';
        const tx =
          col.align === 'right'
            ? x + col.width - pad
            : col.align === 'center'
              ? x + col.width / 2
              : x + pad;
        const startTextY = lines.length === 1 ? page.y + 10 : page.y + 7;
        lines.forEach((line, lIdx) => {
          page.ctx.fillText(line, tx, startTextY + lIdx * 22, col.width - pad * 2);
        });
        x += col.width;
      });

      page.y += rowH;
    });

    page.y += 32;
  }

  // Page footers
  const totalPages = pages.length;
  pages.forEach((canvas, idx) => {
    const ctx = canvas.getContext('2d')!;
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, PAGE_H - 54);
    ctx.lineTo(PAGE_W - MARGIN_X, PAGE_H - 54);
    ctx.stroke();

    ctx.fillStyle = '#64748b';
    ctx.font = `500 16px ${GUJ_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('Vaadon Trade AI · મલ્ટી-એસેટ ટ્રેડિંગ અને રિસ્ક સ્ટેટમેન્ટ', MARGIN_X, PAGE_H - 32);

    ctx.textAlign = 'right';
    ctx.fillText(`પાનું ${idx + 1} / ${totalPages}`, PAGE_W - MARGIN_X, PAGE_H - 32);
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pages.forEach((canvas, idx) => {
    if (idx > 0) doc.addPage();
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297);
  });
  doc.save(filename);
}

export async function exportAccountPdfStatement(params: {
  reportType: PdfReportType;
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
  usdToInrRate: number;
  language?: Language;
  selectedDate?: string; // YYYY-MM-DD
  selectedMonth?: string; // YYYY-MM
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}): Promise<void> {
  const {
    reportType,
    account,
    trades,
    cashTransactions,
    usdToInrRate,
    language = 'en',
    selectedDate,
    selectedMonth,
    startDate,
    endDate,
  } = params;

  const accTradesAll = [...trades]
    .filter((tr) => tr.accountId === account.id)
    .sort(
      (a, b) =>
        a.tradeDate.localeCompare(b.tradeDate) ||
        getCreatedSeconds(a.createdAt) - getCreatedSeconds(b.createdAt)
    );

  const accCashAll = [...cashTransactions]
    .filter((tx) => tx.accountId === account.id)
    .sort((a, b) => a.txDate.localeCompare(b.txDate));

  let effectiveStart = startDate || '';
  let effectiveEnd = endDate || '';

  if (reportType === 'daily' && selectedDate) {
    effectiveStart = selectedDate;
    effectiveEnd = selectedDate;
  } else if (reportType === 'monthly' && selectedMonth) {
    const [yStr, mStr] = selectedMonth.split('-');
    const y = parseInt(yStr, 10) || new Date().getFullYear();
    const m = parseInt(mStr, 10) || new Date().getMonth() + 1;
    const lastDay = new Date(y, m, 0).getDate();
    effectiveStart = `${selectedMonth}-01`;
    effectiveEnd = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;
  } else if (reportType === 'all' || reportType === 'combined') {
    const allDates = [
      ...accTradesAll.map((t) => t.tradeDate),
      ...accCashAll.map((c) => c.txDate),
    ].sort();
    effectiveStart = allDates[0] || selectedDate || new Date().toISOString().slice(0, 10);
    effectiveEnd =
      allDates[allDates.length - 1] || selectedDate || new Date().toISOString().slice(0, 10);
  } else {
    if (!effectiveStart) {
      effectiveStart =
        accTradesAll[0]?.tradeDate ||
        accCashAll[0]?.txDate ||
        selectedDate ||
        new Date().toISOString().slice(0, 10);
    }
    if (!effectiveEnd) {
      effectiveEnd =
        accTradesAll[accTradesAll.length - 1]?.tradeDate ||
        accCashAll[accCashAll.length - 1]?.txDate ||
        selectedDate ||
        new Date().toISOString().slice(0, 10);
    }
  }

  if (effectiveStart > effectiveEnd) {
    const swap = effectiveStart;
    effectiveStart = effectiveEnd;
    effectiveEnd = swap;
  }

  const rangeTrades = accTradesAll.filter(
    (tr) => tr.tradeDate >= effectiveStart && tr.tradeDate <= effectiveEnd
  );
  const rangeCash = accCashAll.filter(
    (tx) => tx.txDate >= effectiveStart && tx.txDate <= effectiveEnd
  );

  const dayEntryCounter = new Map<string, number>();
  const numberedTrades = rangeTrades.map((tr) => {
    const nextNum = (dayEntryCounter.get(tr.tradeDate) || 0) + 1;
    dayEntryCounter.set(tr.tradeDate, nextNum);
    return { trade: tr, dayEntryNum: nextNum };
  });

  const finalAccountBal = computeCurrentBalance(account.openingBalance, accTradesAll, accCashAll);
  const periodDeposits = round2(
    rangeCash.filter((c) => c.type === 'deposit').reduce((s, c) => s + c.amountUsd, 0)
  );
  const periodDepositsInr = round2(
    rangeCash
      .filter((c) => c.type === 'deposit')
      .reduce((s, c) => s + (c.amountInr && c.amountInr > 0 ? c.amountInr : c.amountUsd * usdToInrRate), 0)
  );
  const periodWithdrawals = round2(
    rangeCash.filter((c) => c.type === 'withdrawal').reduce((s, c) => s + c.amountUsd, 0)
  );
  const periodWithdrawalsInr = round2(
    rangeCash
      .filter((c) => c.type === 'withdrawal')
      .reduce((s, c) => s + (c.amountInr && c.amountInr > 0 ? c.amountInr : c.amountUsd * usdToInrRate), 0)
  );
  const periodTradingPnl = round2(rangeTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
  const closingAtEndDate = computeClosingBalanceOnDate(
    account.openingBalance,
    accTradesAll,
    effectiveEnd,
    accCashAll
  );
  const otStats = computeOvertradeStats(rangeTrades);

  const uniqueDates = Array.from(
    new Set([...rangeTrades.map((t) => t.tradeDate), ...rangeCash.map((c) => c.txDate)])
  ).sort((a, b) => a.localeCompare(b));

  const filename = `VaadonTradeAI_${language}_${reportType}_${effectiveStart}_to_${effectiveEnd}.pdf`;

  // ==================== GUJARATI UNICODE CANVAS PDF ====================
  if (language === 'gu') {
    const reportHeadingGu =
      reportType === 'daily'
        ? `૧-દિવસનું સ્ટેટમેન્ટ (${effectiveStart})`
        : reportType === 'monthly'
          ? `માસિક દિવસવાર એકત્રિત સ્ટેટમેન્ટ (${selectedMonth || effectiveStart.slice(0, 7)})`
          : reportType === 'all' || reportType === 'combined'
            ? `તમામ દિવસોનું સંપૂર્ણ સ્ટેટમેન્ટ (${effectiveStart} થી ${effectiveEnd})`
            : `તારીખ મુજબ કસ્ટમ સ્ટેટમેન્ટ (${effectiveStart} થી ${effectiveEnd})`;

    const riskGu = (status: TradeEntry['riskStatus']) =>
      status === 'high_risk' ? 'હાઈ રિસ્ક' : status === 'risky' ? 'રિસ્કી' : 'સુરક્ષિત';

    const tables: PdfCanvasTable[] = [
      {
        title: 'એકાઉન્ટ સારાંશ (Summary)',
        headColor: '#0f172a',
        columns: [
          { label: 'વિગત', width: 390, align: 'left' },
          { label: 'USD ($)', width: 220, align: 'right' },
          { label: 'INR (₹)', width: 250, align: 'right' },
          { label: 'વધારાની માહિતી', width: 600, align: 'left' },
        ],
        rows: [
          [
            'સમયગાળો (Start → End)',
            effectiveStart,
            effectiveEnd,
            `${rangeTrades.length} ટ્રેડ્સ · ${otStats.overtradeTradesCount} ઓવરટ્રેડ (${otStats.overtradeDaysCount} દિવસ)`,
          ],
          [
            'જમા કરેલ ફંડ (Add Fund)',
            formatUsd(periodDeposits, true),
            formatInrDirect(periodDepositsInr, true),
            `${rangeCash.filter((c) => c.type === 'deposit').length} ડિપોઝિટ એન્ટ્રી`,
          ],
          [
            'ઉપાડ (Withdrawals)',
            formatUsd(-periodWithdrawals),
            formatInrDirect(-periodWithdrawalsInr),
            `${rangeCash.filter((c) => c.type === 'withdrawal').length} ઉપાડ એન્ટ્રી`,
          ],
          [
            'ટ્રેડિંગ ચોખ્ખો નફો / નુકસાન',
            formatUsd(periodTradingPnl, true),
            formatInr(periodTradingPnl, usdToInrRate, true),
            `${rangeTrades.filter((t) => t.pnlUsd > 0).length} જીત / ${rangeTrades.filter((t) => t.pnlUsd < 0).length} નુકસાન`,
          ],
          [
            `ક્લોઝિંગ બેલેન્સ (${effectiveEnd})`,
            formatUsd(closingAtEndDate),
            formatInr(closingAtEndDate, usdToInrRate),
            `ચાલુ ફાઇનલ બેલેન્સ: ${formatUsd(finalAccountBal)}`,
          ],
        ],
      },
      {
        title:
          reportType === 'monthly'
            ? `માસિક દિવસવાર એકત્રિત નફો/નુકસાન (૧ દિવસ = ૧ લાઇન · ${effectiveStart} થી ${effectiveEnd})`
            : `દિવસ મુજબ સારાંશ (${effectiveStart} થી ${effectiveEnd})`,
        headColor: '#b45309',
        columns: [
          { label: 'તારીખ', width: 210, align: 'left' },
          { label: 'કુલ ટ્રેડ્સ', width: 190, align: 'center' },
          { label: 'ફંડ (+/- $)', width: 230, align: 'right' },
          { label: 'દિવસ P&L ($)', width: 260, align: 'right' },
          { label: 'દિવસ P&L (₹)', width: 290, align: 'right' },
          { label: 'ક્લોઝિંગ બેલેન્સ ($)', width: 280, align: 'right' },
        ],
        rows:
          uniqueDates.length > 0
            ? uniqueDates.map((d) => {
                const dTrades = rangeTrades.filter((t) => t.tradeDate === d);
                const dCash = rangeCash.filter((c) => c.txDate === d);
                const dNetCash = round2(
                  dCash.reduce((s, c) => s + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd), 0)
                );
                const dNetPnl = round2(dTrades.reduce((s, t) => s + t.pnlUsd, 0));
                const dCloseBal = computeClosingBalanceOnDate(
                  account.openingBalance,
                  accTradesAll,
                  d,
                  accCashAll
                );
                return [
                  d,
                  `${dTrades.length} ટ્રેડ`,
                  dNetCash !== 0 ? formatUsd(dNetCash, true) : '$0.00',
                  formatUsd(dNetPnl, true),
                  formatInr(dNetPnl, usdToInrRate, true),
                  formatUsd(dCloseBal),
                ];
              })
            : [['—', '0 ટ્રેડ', '$0.00', '$0.00', '₹0.00', formatUsd(closingAtEndDate)]],
      },
    ];

    if (reportType !== 'monthly') {
      tables.push({
        title: `તમામ ટ્રેડ્સની વિગતવાર યાદી (${numberedTrades.length} એન્ટ્રી · ${effectiveStart} થી ${effectiveEnd})`,
        headColor: '#0f172a',
        columns: [
          { label: 'ક્રમ', width: 70, align: 'center' },
          { label: 'તારીખ / સમય', width: 220, align: 'left' },
          { label: 'એન્ટ્રી', width: 85, align: 'center' },
          { label: 'પેર / ભાવ', width: 325, align: 'left' },
          { label: 'લોટ (નિયમ)', width: 175, align: 'right' },
          { label: 'રિસ્ક', width: 135, align: 'center' },
          { label: 'ઓવરટ્રેડ', width: 110, align: 'center' },
          { label: 'P&L ($)', width: 165, align: 'right' },
          { label: 'P&L (₹)', width: 175, align: 'right' },
        ],
        rows:
          numberedTrades.length > 0
            ? numberedTrades.map(({ trade, dayEntryNum }, idx) => {
                const dateTimeLabel = trade.tradeTime
                  ? `${trade.tradeDate} ${trade.tradeTime}`
                  : trade.tradeDate;
                const priceInfo =
                  trade.openPrice || trade.closePrice
                    ? `${trade.pair} ${trade.direction} (${trade.openPrice || '-'}→${trade.closePrice || '-'})`
                    : `${trade.pair} ${trade.direction}`;
                return [
                  String(idx + 1),
                  dateTimeLabel,
                  `#${dayEntryNum}`,
                  priceInfo,
                  `${formatLot(trade.lotSize)} (${formatLot(trade.allowedLotAtTrade)})`,
                  riskGu(trade.riskStatus),
                  trade.isOvertrade ? 'ઓવરટ્રેડ' : 'ના',
                  formatUsd(trade.pnlUsd, true),
                  formatInr(trade.pnlUsd, usdToInrRate, true),
                ];
              })
            : [['—', '—', '—', 'પસંદ કરેલ તારીખમાં કોઈ ટ્રેડ નથી', '—', '—', '—', '$0.00', '₹0.00']],
      });
    }

    if (rangeCash.length > 0) {
      tables.push({
        title: `ફંડ ઉમેરો અને ઉપાડ વિગત (${effectiveStart} થી ${effectiveEnd})`,
        headColor: '#059669',
        columns: [
          { label: 'તારીખ', width: 175, align: 'left' },
          { label: 'પ્રકાર', width: 175, align: 'left' },
          { label: 'માધ્યમ', width: 220, align: 'left' },
          { label: 'રકમ ($)', width: 195, align: 'right' },
          { label: 'રકમ (₹)', width: 220, align: 'right' },
          { label: 'દર ($1 = ₹)', width: 175, align: 'right' },
          { label: 'નોંધ', width: 300, align: 'left' },
        ],
        rows: rangeCash.map((tx) => {
          const signedUsd = tx.type === 'deposit' ? tx.amountUsd : -tx.amountUsd;
          const rawInr =
            tx.amountInr && tx.amountInr > 0 ? tx.amountInr : round2(tx.amountUsd * usdToInrRate);
          const signedInr = tx.type === 'deposit' ? rawInr : -rawInr;
          const rateUsed =
            tx.effectiveRate && tx.effectiveRate > 0 ? tx.effectiveRate : usdToInrRate;
          return [
            tx.txDate,
            tx.type === 'deposit' ? 'ફંડ જમા (+)' : 'ઉપાડ (-)',
            tx.method,
            formatUsd(signedUsd, true),
            formatInrDirect(signedInr, true),
            `₹${rateUsed.toFixed(2)}`,
            tx.notes || '—',
          ];
        }),
      });
    }

    await renderGujaratiCanvasPdf({
      title: 'Vaadon Trade AI — મલ્ટી-એસેટ ટ્રેડિંગ અને રિસ્ક સ્ટેટમેન્ટ',
      subtitleLines: [
        `રિપોર્ટ: ${reportHeadingGu}`,
        `બ્રોકર: ${account.brokerName} | એકાઉન્ટ: ${account.accountLabel} (ID: ${account.accountNumber}) | ચાલુ દર: $1 = ₹${usdToInrRate.toFixed(2)}`,
      ],
      tables,
      filename,
    });
    return;
  }

  // ==================== ENGLISH VECTOR PDF ====================
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const reportHeading =
    reportType === 'daily'
      ? `1-Day Statement (${effectiveStart})`
      : reportType === 'monthly'
        ? `Monthly Daily-Consolidated Statement (${selectedMonth || effectiveStart.slice(0, 7)})`
        : reportType === 'all' || reportType === 'combined'
          ? `All Days Full Statement (${effectiveStart} to ${effectiveEnd})`
          : `Custom Range Statement (${effectiveStart} to ${effectiveEnd})`;

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text('Vaadon Trade AI — Multi-Asset Trading & Risk Statement', 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Report: ${reportHeading}`, 14, 22);
  doc.text(
    `Broker: ${account.brokerName} | Account: ${account.accountLabel} (ID: ${account.accountNumber}) | Rate: $1 = Rs. ${usdToInrRate.toFixed(2)}`,
    14,
    27
  );

  autoTable(doc, {
    startY: 32,
    head: [['Summary Metric', 'USD ($)', 'INR (Rs.)', 'Details']],
    body: [
      [
        'Period Start / End Date',
        effectiveStart,
        effectiveEnd,
        `${rangeTrades.length} trades · ${otStats.overtradeTradesCount} overtrades (${otStats.overtradeDaysCount} days)`,
      ],
      [
        'Funds Added (Period)',
        formatUsd(periodDeposits, true),
        formatInrDirect(periodDepositsInr, true).replace('₹', 'Rs. '),
        `${rangeCash.filter((c) => c.type === 'deposit').length} deposit(s)`,
      ],
      [
        'Withdrawals (Period)',
        formatUsd(-periodWithdrawals),
        formatInrDirect(-periodWithdrawalsInr).replace('₹', 'Rs. '),
        `${rangeCash.filter((c) => c.type === 'withdrawal').length} withdrawal(s)`,
      ],
      [
        'Trading Net P&L (Period)',
        formatUsd(periodTradingPnl, true),
        formatInr(periodTradingPnl, usdToInrRate, true).replace('₹', 'Rs. '),
        `${rangeTrades.filter((t) => t.pnlUsd > 0).length} Wins / ${rangeTrades.filter((t) => t.pnlUsd < 0).length} Losses`,
      ],
      [
        `Closing Balance (${effectiveEnd})`,
        formatUsd(closingAtEndDate),
        formatInr(closingAtEndDate, usdToInrRate).replace('₹', 'Rs. '),
        `Final Current Balance: ${formatUsd(finalAccountBal)}`,
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42] },
    styles: { fontSize: 8.5 },
  });

  let cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 82;

  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(
    reportType === 'monthly'
      ? `Monthly Day-by-Day Consolidated P&L (1 Row / Day · ${effectiveStart} to ${effectiveEnd})`
      : `Day-by-Day Summary (${effectiveStart} to ${effectiveEnd})`,
    14,
    cursorY + 9
  );

  autoTable(doc, {
    startY: cursorY + 13,
    head: [['Date', 'Total Trades', 'Funds (+/-)', 'Day Net P&L ($)', 'Day Net P&L (Rs.)', 'Closing Bal ($)']],
    body:
      uniqueDates.length > 0
        ? uniqueDates.map((d) => {
            const dTrades = rangeTrades.filter((t) => t.tradeDate === d);
            const dCash = rangeCash.filter((c) => c.txDate === d);
            const dNetCash = round2(
              dCash.reduce((s, c) => s + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd), 0)
            );
            const dNetPnl = round2(dTrades.reduce((s, t) => s + t.pnlUsd, 0));
            const dCloseBal = computeClosingBalanceOnDate(
              account.openingBalance,
              accTradesAll,
              d,
              accCashAll
            );
            return [
              d,
              `${dTrades.length} trade(s)`,
              dNetCash !== 0 ? formatUsd(dNetCash, true) : '$0.00',
              formatUsd(dNetPnl, true),
              formatInr(dNetPnl, usdToInrRate, true).replace('₹', 'Rs. '),
              formatUsd(dCloseBal),
            ];
          })
        : [['—', '0', '$0.00', '$0.00', 'Rs. 0.00', formatUsd(closingAtEndDate)]],
    theme: 'striped',
    headStyles: { fillColor: [180, 83, 9] },
    styles: { fontSize: 8.2 },
  });

  cursorY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || cursorY + 35;

  if (reportType !== 'monthly') {
    if (cursorY > 225) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `All Trade Entries Detail (${numberedTrades.length} entries from ${effectiveStart} to ${effectiveEnd})`,
      14,
      cursorY + 10
    );

    autoTable(doc, {
      startY: cursorY + 14,
      head: [['No.', 'Date / Time', 'Entry #', 'Pair / Open->Close', 'Lot (Max)', 'Risk', 'Overtrade', 'P&L ($)', 'P&L (Rs.)']],
      body:
        numberedTrades.length > 0
          ? numberedTrades.map(({ trade, dayEntryNum }, idx) => {
              const dateTimeLabel = trade.tradeTime
                ? `${trade.tradeDate} ${trade.tradeTime}`
                : trade.tradeDate;
              const priceInfo =
                trade.openPrice || trade.closePrice
                  ? `${trade.pair} ${trade.direction} (${trade.openPrice || '-'} -> ${trade.closePrice || '-'})`
                  : `${trade.pair} ${trade.direction}`;
              return [
                String(idx + 1),
                dateTimeLabel,
                `#${dayEntryNum}`,
                priceInfo,
                `${formatLot(trade.lotSize)} (${formatLot(trade.allowedLotAtTrade)})`,
                trade.riskStatus.toUpperCase(),
                trade.isOvertrade ? 'YES' : 'NO',
                formatUsd(trade.pnlUsd, true),
                formatInr(trade.pnlUsd, usdToInrRate, true).replace('₹', 'Rs. '),
              ];
            })
          : [['—', '—', '—', 'No trades in selected date range', '—', '—', '—', '$0.00', 'Rs. 0.00']],
      theme: 'grid',
      headStyles: { fillColor: [15, 23, 42] },
      styles: { fontSize: 7.8 },
    });

    cursorY =
      (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ||
      cursorY + 35;
  }

  if (rangeCash.length > 0) {
    if (cursorY > 230) {
      doc.addPage();
      cursorY = 18;
    }
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(
      `Funds Added & Withdrawals (${effectiveStart} to ${effectiveEnd})`,
      14,
      cursorY + 10
    );

    autoTable(doc, {
      startY: cursorY + 14,
      head: [['Date', 'Type', 'Method', 'Amount ($)', 'Amount (Rs.)', 'Rate ($1=Rs.)', 'Notes']],
      body: rangeCash.map((tx) => {
        const signed = tx.type === 'deposit' ? tx.amountUsd : -tx.amountUsd;
        const rawInr =
          tx.amountInr && tx.amountInr > 0 ? tx.amountInr : round2(tx.amountUsd * usdToInrRate);
        const signedInr = tx.type === 'deposit' ? rawInr : -rawInr;
        const rateUsed = tx.effectiveRate && tx.effectiveRate > 0 ? tx.effectiveRate : usdToInrRate;
        return [
          tx.txDate,
          tx.type === 'deposit' ? 'ADD FUND (+)' : 'WITHDRAW (-)',
          tx.method,
          formatUsd(signed, true),
          formatInrDirect(signedInr, true).replace('₹', 'Rs. '),
          `Rs. ${rateUsed.toFixed(2)}`,
          tx.notes || '—',
        ];
      }),
      theme: 'grid',
      headStyles: { fillColor: [5, 150, 105] },
      styles: { fontSize: 8 },
    });
  }

  doc.save(filename);
}
