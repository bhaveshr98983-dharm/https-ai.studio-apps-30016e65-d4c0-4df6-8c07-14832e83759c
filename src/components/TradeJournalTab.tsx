import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  Pencil,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { BrokerAccount, CashTransaction, Language, TradeEntry } from '../types';
import { t } from '../utils/i18n';
import { exportAccountPdfStatement } from '../utils/pdfExport';
import { classifyPairCategory, loadCustomTradingPairs, PairCategory } from '../utils/tradingPairs';
import {
  computeFivePercentLossDateSet,
  computeOvertradeStats,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  round2,
} from '../utils/tradingMath';

interface TradeJournalTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  usdToInrRate: number;
  language: Language;
  onOpenLogTrade: () => void;
  onEditTrade: (trade: TradeEntry) => void;
  onDeleteTrade: (tradeId: string) => Promise<void>;
}

export const TradeJournalTab: React.FC<TradeJournalTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  usdToInrRate,
  language,
  onOpenLogTrade,
  onEditTrade,
  onDeleteTrade,
}) => {
  const copy = t(language);
  const todayStr = getLocalDateStr();
  const [searchQuery, setSearchQuery] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'safe' | 'risky' | 'high_risk' | 'overtrade'>(
    'all'
  );
  const [pairCategory, setPairCategory] = useState<PairCategory>('all');
  const [startDate, setStartDate] = useState(`${todayStr.slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(todayStr);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const customPairs = useMemo(() => loadCustomTradingPairs(), []);

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const fivePctLossDates = useMemo(
    () => computeFivePercentLossDateSet(account.openingBalance, accountTrades, accountCash),
    [account.openingBalance, accountTrades, accountCash]
  );

  // Per-date entry number mapping (#1, #2, ...)
  const entryIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    const byDate = new Map<string, TradeEntry[]>();
    [...accountTrades]
      .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate))
      .forEach((tr) => {
        const list = byDate.get(tr.tradeDate) || [];
        list.push(tr);
        byDate.set(tr.tradeDate, list);
        map.set(tr.id, list.length);
      });
    return map;
  }, [accountTrades]);

  const effectiveRange = useMemo(() => {
    let s = startDate.trim();
    let e = endDate.trim();
    if (s && e && s > e) {
      const tmp = s;
      s = e;
      e = tmp;
    }
    return { start: s, end: e };
  }, [startDate, endDate]);

  // Trades filtered by Start Date -> End Date & Asset Category
  const dateScopedTrades = useMemo(() => {
    return accountTrades.filter((tr) => {
      if (effectiveRange.start && tr.tradeDate < effectiveRange.start) return false;
      if (effectiveRange.end && tr.tradeDate > effectiveRange.end) return false;
      if (pairCategory !== 'all') {
        const cat = classifyPairCategory(tr.pair, customPairs);
        if (cat !== pairCategory) return false;
      }
      return true;
    });
  }, [accountTrades, effectiveRange, pairCategory, customPairs]);

  const filteredTrades = useMemo(() => {
    return dateScopedTrades.filter((tr) => {
      const is5PctDay = fivePctLossDates.has(tr.tradeDate);
      const effectiveRisk = is5PctDay && tr.riskStatus === 'safe' ? 'risky' : tr.riskStatus;

      if (riskFilter === 'safe' && (effectiveRisk !== 'safe' || tr.isOvertrade)) return false;
      if (riskFilter === 'risky' && effectiveRisk !== 'risky') return false;
      if (riskFilter === 'high_risk' && effectiveRisk !== 'high_risk') return false;
      if (riskFilter === 'overtrade' && !tr.isOvertrade) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          tr.pair.toLowerCase().includes(q) ||
          tr.tradeDate.includes(q) ||
          tr.direction.toLowerCase().includes(q) ||
          tr.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [dateScopedTrades, riskFilter, searchQuery, fivePctLossDates]);

  const totals = useMemo(() => {
    const netUsd = round2(filteredTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const safeCount = dateScopedTrades.filter((tr) => {
      const is5PctDay = fivePctLossDates.has(tr.tradeDate);
      return tr.riskStatus === 'safe' && !is5PctDay && !tr.isOvertrade;
    }).length;
    const riskyCount = dateScopedTrades.filter((tr) => {
      const is5PctDay = fivePctLossDates.has(tr.tradeDate);
      return tr.riskStatus === 'risky' || (is5PctDay && tr.riskStatus === 'safe');
    }).length;
    const highRiskCount = dateScopedTrades.filter((tr) => tr.riskStatus === 'high_risk').length;
    const { overtradeTradesCount, overtradeDaysCount } = computeOvertradeStats(dateScopedTrades);
    return {
      netUsd,
      safeCount,
      riskyCount,
      highRiskCount,
      overtradeTradesCount,
      overtradeDaysCount,
    };
  }, [filteredTrades, dateScopedTrades, fivePctLossDates]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteTrade(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Dynamic Color-Coded Discipline Summary Boxes */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === 'safe' ? 'all' : 'safe')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            totals.safeCount > 0
              ? 'border-emerald-300 bg-emerald-50/70'
              : 'border-slate-200 bg-white'
          } ${riskFilter === 'safe' ? 'ring-2 ring-emerald-500' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-900">Safe Trades</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-800">
            {totals.safeCount}
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">Rule followed · Green zone</div>
        </button>

        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === 'risky' ? 'all' : 'risky')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            totals.riskyCount > 0
              ? 'border-amber-400 bg-amber-50/80'
              : 'border-emerald-200 bg-emerald-50/40'
          } ${riskFilter === 'risky' ? 'ring-2 ring-amber-500' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                totals.riskyCount > 0 ? 'text-amber-900' : 'text-emerald-800'
              }`}
            >
              Risky Trades
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${totals.riskyCount > 0 ? 'text-amber-700' : 'text-emerald-600'}`}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              totals.riskyCount > 0 ? 'text-amber-800' : 'text-emerald-800'
            }`}
          >
            {totals.riskyCount}
          </div>
          <div
            className={`mt-0.5 text-[11px] ${
              totals.riskyCount > 0 ? 'text-amber-800' : 'text-emerald-700'
            }`}
          >
            {totals.riskyCount > 0
              ? `Oversized lot or 5%+ loss (${fivePctLossDates.size}d)`
              : 'Zero risky lot / 5% breaks'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === 'high_risk' ? 'all' : 'high_risk')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            totals.highRiskCount > 0
              ? 'border-red-400 bg-red-50/80'
              : 'border-emerald-200 bg-emerald-50/40'
          } ${riskFilter === 'high_risk' ? 'ring-2 ring-red-500' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                totals.highRiskCount > 0 ? 'text-red-900' : 'text-emerald-800'
              }`}
            >
              High-Risk Lots
            </span>
            <ShieldAlert
              className={`h-4 w-4 ${totals.highRiskCount > 0 ? 'text-red-700' : 'text-emerald-600'}`}
            />
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              totals.highRiskCount > 0 ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            {totals.highRiskCount}
          </div>
          <div
            className={`mt-0.5 text-[11px] ${
              totals.highRiskCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {totals.highRiskCount > 0 ? 'Critical lot violation' : 'No high-risk lots'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === 'overtrade' ? 'all' : 'overtrade')}
          className={`rounded-xl border p-4 text-left transition-colors ${
            totals.overtradeTradesCount > 0
              ? 'border-red-400 bg-red-50/80'
              : 'border-emerald-200 bg-emerald-50/40'
          } ${riskFilter === 'overtrade' ? 'ring-2 ring-red-500' : ''}`}
        >
          <div className="flex items-center justify-between">
            <span
              className={`text-xs font-semibold ${
                totals.overtradeTradesCount > 0 ? 'text-red-900' : 'text-emerald-800'
              }`}
            >
              Overtrading
            </span>
            <ShieldAlert
              className={`h-4 w-4 ${
                totals.overtradeTradesCount > 0 ? 'text-red-700' : 'text-emerald-600'
              }`}
            />
          </div>
          <div
            className={`mt-1.5 flex items-baseline gap-2 font-mono font-bold tabular-nums ${
              totals.overtradeTradesCount > 0 ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            <span className="text-2xl">{totals.overtradeTradesCount}</span>
            <span className="text-xs font-semibold">Trades</span>
            <span className="text-xs opacity-60">·</span>
            <span className="text-2xl">{totals.overtradeDaysCount}</span>
            <span className="text-xs font-semibold">Days</span>
          </div>
          <div
            className={`mt-0.5 text-[11px] ${
              totals.overtradeTradesCount > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {totals.overtradeTradesCount > 0
              ? `${totals.overtradeTradesCount} trades after goal on ${totals.overtradeDaysCount} day(s)`
              : 'Zero overtrades & 0 overtrade days'}
          </div>
        </button>
      </div>

      {/* Header + Filters + PDF Exports */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              {copy.navJournal} — {account.accountLabel}
            </h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums">
              Showing {filteredTrades.length} of {dateScopedTrades.length} in range ({accountTrades.length} total) · Net:{' '}
              <span
                className={
                  totals.netUsd >= 0 ? 'text-emerald-700 font-semibold' : 'text-red-600 font-semibold'
                }
              >
                {formatUsd(totals.netUsd, true)} ({formatInr(totals.netUsd, usdToInrRate, true)})
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
              <span className="text-[11px] font-medium text-slate-600">{copy.pdfStartDate}:</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                aria-label="Start date"
                className="bg-transparent font-mono text-xs tabular-nums text-slate-900 focus:outline-none"
              />
              <span className="text-[11px] text-slate-400">→</span>
              <span className="text-[11px] font-medium text-slate-600">{copy.pdfEndDate}:</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                aria-label="End date"
                className="bg-transparent font-mono text-xs tabular-nums text-slate-900 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setStartDate(todayStr);
                  setEndDate(todayStr);
                }}
                className="ml-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartDate(`${todayStr.slice(0, 7)}-01`);
                  setEndDate(todayStr);
                }}
                className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
              >
                Month
              </button>
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  !startDate && !endDate
                    ? 'border-amber-500 bg-amber-50 text-amber-800'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                }`}
              >
                {copy.allDatesBtn}
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'daily',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                  selectedDate: effectiveRange.end || todayStr,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfDailyBtn}
            </button>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'monthly',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                  selectedMonth: (effectiveRange.end || todayStr).slice(0, 7),
                })
              }
              title="1 summed row per day across the month"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfMonthlyBtn}
            </button>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'all',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              {copy.pdfAllDaysBtn}
            </button>
            <button
              type="button"
              onClick={() =>
                void exportAccountPdfStatement({
                  reportType: 'range',
                  account,
                  trades,
                  cashTransactions,
                  usdToInrRate,
                  language,
                  startDate: effectiveRange.start,
                  endDate: effectiveRange.end,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              Start → End PDF
            </button>
            <button
              type="button"
              onClick={onOpenLogTrade}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {copy.logTrade}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: `All (${dateScopedTrades.length})` },
                  { id: 'safe', label: `Safe (${totals.safeCount})` },
                  { id: 'risky', label: `Risky (${totals.riskyCount})` },
                  { id: 'high_risk', label: `High Risk (${totals.highRiskCount})` },
                  {
                    id: 'overtrade',
                    label: `Overtrade (${totals.overtradeTradesCount}T / ${totals.overtradeDaysCount}D)`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRiskFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    riskFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: copy.pairCatAll },
                  { id: 'metals', label: copy.pairCatMetals },
                  { id: 'forex', label: copy.pairCatForex },
                  { id: 'crypto', label: copy.pairCatCrypto },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setPairCategory(c.id)}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    pairCategory === c.id
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search pair, date or notes..."
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Automatic Color-Coded Trade Rows Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        {filteredTrades.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
            <p className="text-sm font-semibold text-slate-900">{copy.noTradesYet}</p>
            <p className="mt-1 max-w-md text-xs text-slate-500">{copy.noTradesDesc}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">{copy.date}</th>
                  <th className="px-4 py-3">Pair / Type</th>
                  <th className="px-4 py-3 text-right">Bal Before</th>
                  <th className="px-4 py-3 text-right">Lot (Max Rule)</th>
                  <th className="px-4 py-3">Risk &amp; Overtrade Box</th>
                  <th className="px-4 py-3">{copy.notes}</th>
                  <th className="px-4 py-3 text-right">{copy.pnlUsd}</th>
                  <th className="px-6 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrades.map((trade) => {
                  const is5PctDay = fivePctLossDates.has(trade.tradeDate);
                  const displayRisk =
                    is5PctDay && trade.riskStatus === 'safe' ? 'risky' : trade.riskStatus;
                  const isRedRow = displayRisk === 'high_risk' || trade.isOvertrade;
                  const isAmberRow = !isRedRow && displayRisk === 'risky';
                  const rowColorClass = isRedRow
                    ? 'bg-red-50/70 hover:bg-red-50'
                    : isAmberRow
                      ? 'bg-amber-50/60 hover:bg-amber-50'
                      : 'bg-emerald-50/30 hover:bg-emerald-50/60';
                  const entryNum = entryIndexMap.get(trade.id) || 1;

                  return (
                    <tr key={trade.id} className={`transition-colors ${rowColorClass}`}>
                      <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        <div>
                          {trade.tradeDate}{' '}
                          <span className="ml-1 text-[11px] font-semibold text-slate-500">
                            #{entryNum}
                          </span>
                        </div>
                        {trade.tradeTime && (
                          <div className="text-[11px] text-slate-500">{trade.tradeTime}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold text-slate-900 whitespace-nowrap">
                        <div>
                          {trade.pair}{' '}
                          <span
                            className={
                              trade.direction === 'BUY' ? 'text-emerald-700' : 'text-red-600'
                            }
                          >
                            {trade.direction}
                          </span>
                        </div>
                        {(trade.openPrice || trade.closePrice) && (
                          <div className="font-mono text-[11px] font-normal tabular-nums text-slate-500">
                            {trade.openPrice || '—'} → {trade.closePrice || '—'}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {formatUsd(trade.balanceBeforeTrade)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-900 whitespace-nowrap">
                        {formatLot(trade.lotSize)}{' '}
                        <span className="text-slate-400">
                          ({formatLot(trade.allowedLotAtTrade)})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {displayRisk === 'safe' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800">
                              <CheckCircle2 className="h-3.5 w-3.5" /> Safe
                            </span>
                          )}
                          {displayRisk === 'risky' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900">
                              <AlertTriangle className="h-3.5 w-3.5" />{' '}
                              {is5PctDay && trade.riskStatus === 'safe'
                                ? 'Risky (5%+ Day Loss)'
                                : 'Risky Trade'}
                            </span>
                          )}
                          {displayRisk === 'high_risk' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-red-400 bg-red-50 px-2.5 py-1 font-semibold text-red-800">
                              <ShieldAlert className="h-3.5 w-3.5" /> High Risk
                            </span>
                          )}
                          {is5PctDay && trade.riskStatus !== 'safe' && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              5%+ Loss Day
                            </span>
                          )}
                          {trade.isOvertrade && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-red-400 bg-red-50 px-2.5 py-1 font-semibold text-red-800">
                              <ShieldAlert className="h-3.5 w-3.5" /> Overtrade
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-3 text-xs text-slate-600">
                        {trade.notes || '—'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div
                          className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                            trade.pnlUsd >= 0 ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {trade.pnlUsd >= 0 ? (
                            <TrendingUp className="h-3.5 w-3.5" />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5" />
                          )}
                          {formatUsd(trade.pnlUsd, true)}
                        </div>
                        <div className="font-mono text-[11px] tabular-nums text-slate-500">
                          {formatInr(trade.pnlUsd, usdToInrRate, true)}
                        </div>
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditTrade(trade)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-amber-100 hover:text-amber-800"
                            aria-label="Edit trade"
                            title={copy.editTrade}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === trade.id}
                            onClick={() => void handleDelete(trade.id)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-700 disabled:opacity-40"
                            aria-label="Delete trade"
                            title={copy.delete}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
