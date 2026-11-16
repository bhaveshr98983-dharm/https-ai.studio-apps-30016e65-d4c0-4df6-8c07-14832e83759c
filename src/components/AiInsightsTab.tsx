import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDown,
  Filter,
  Pencil,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import aiAdvisorImg from '../assets/images/ai_advisor_graphic_1794831487751.jpg';
import {
  AiAccountRiskLevel,
  BrokerAccount,
  CashTransaction,
  Language,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import { exportAccountPdfStatement } from '../utils/pdfExport';
import {
  classifyPairCategory,
  loadCustomTradingPairs,
  PairCategory,
} from '../utils/tradingPairs';
import {
  computeFivePercentLossDateSet,
  computeOvertradeStats,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  round2,
} from '../utils/tradingMath';

interface AiInsightsTabProps {
  account: BrokerAccount;
  accounts: BrokerAccount[];
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
  usdToInrRate: number;
  language: Language;
  onEditTrade?: (trade: TradeEntry) => void;
}

interface FilteredAiResult {
  status: AiAccountRiskLevel;
  headline: string;
  summary: string;
  patternsDetected: string[];
  recommendations: string[];
  source: 'ai' | 'local';
}

type TimeframeMode = '1day' | 'monthly' | 'all' | 'range';
type OutcomeFilter = 'all' | 'profit' | 'loss';
type DisciplineFilter = 'all' | 'safe' | 'risky' | 'high_risk' | 'overtrade';

export const AiInsightsTab: React.FC<AiInsightsTabProps> = ({
  account,
  accounts,
  trades,
  cashTransactions,
  usdToInrRate,
  language,
  onEditTrade,
}) => {
  const copy = t(language);
  const todayStr = getLocalDateStr();
  const currentMonthStr = todayStr.slice(0, 7);

  const [scope, setScope] = useState<'active' | 'all'>('active');
  const [timeframe, setTimeframe] = useState<TimeframeMode>('monthly');
  const [singleDate, setSingleDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [fromDate, setFromDate] = useState(`${currentMonthStr}-01`);
  const [toDate, setToDate] = useState(todayStr);
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [disciplineFilter, setDisciplineFilter] = useState<DisciplineFilter>('all');
  const [pairCategory, setPairCategory] = useState<PairCategory>('all');
  const [pairSearch, setPairSearch] = useState('');
  const customPairs = useMemo(() => loadCustomTradingPairs(), []);

  const [aiResult, setAiResult] = useState<FilteredAiResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiBannerFailed, setAiBannerFailed] = useState(false);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    accounts.forEach((a) => map.set(a.id, a.accountLabel));
    return map;
  }, [accounts]);

  const fivePctLossKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const acc of accounts) {
      const accTr = trades.filter((tr) => tr.accountId === acc.id);
      const accTx = cashTransactions.filter((tx) => tx.accountId === acc.id);
      const set = computeFivePercentLossDateSet(acc.openingBalance, accTr, accTx);
      set.forEach((d) => keys.add(`${acc.id}:${d}`));
    }
    return keys;
  }, [accounts, trades, cashTransactions]);

  const filteredTrades = useMemo(() => {
    return trades.filter((tr) => {
      if (scope === 'active' && tr.accountId !== account.id) return false;

      if (timeframe === '1day' && tr.tradeDate !== singleDate) return false;
      if (timeframe === 'monthly' && !tr.tradeDate.startsWith(selectedMonth)) return false;
      if (timeframe === 'range') {
        if (fromDate && tr.tradeDate < fromDate) return false;
        if (toDate && tr.tradeDate > toDate) return false;
      }

      if (outcomeFilter === 'profit' && tr.pnlUsd <= 0) return false;
      if (outcomeFilter === 'loss' && tr.pnlUsd >= 0) return false;

      const is5PctDay = fivePctLossKeys.has(`${tr.accountId}:${tr.tradeDate}`);
      const effRisk = is5PctDay && tr.riskStatus === 'safe' ? 'risky' : tr.riskStatus;

      if (disciplineFilter === 'safe' && (effRisk !== 'safe' || tr.isOvertrade)) return false;
      if (disciplineFilter === 'risky' && effRisk !== 'risky') return false;
      if (disciplineFilter === 'high_risk' && effRisk !== 'high_risk') return false;
      if (disciplineFilter === 'overtrade' && !tr.isOvertrade) return false;

      if (pairCategory !== 'all' && classifyPairCategory(tr.pair, customPairs) !== pairCategory) {
        return false;
      }
      if (pairSearch.trim()) {
        const q = pairSearch.trim().toUpperCase();
        if (!(tr.pair || 'XAUUSD').toUpperCase().includes(q)) return false;
      }

      return true;
    });
  }, [
    trades,
    scope,
    account.id,
    timeframe,
    singleDate,
    selectedMonth,
    fromDate,
    toDate,
    outcomeFilter,
    disciplineFilter,
    pairCategory,
    pairSearch,
    customPairs,
    fivePctLossKeys,
  ]);

  const stats = useMemo(() => {
    const count = filteredTrades.length;
    const netPnlUsd = round2(filteredTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const grossProfitUsd = round2(
      filteredTrades.filter((tr) => tr.pnlUsd > 0).reduce((s, tr) => s + tr.pnlUsd, 0)
    );
    const grossLossUsd = round2(
      filteredTrades.filter((tr) => tr.pnlUsd < 0).reduce((s, tr) => s + tr.pnlUsd, 0)
    );
    const wins = filteredTrades.filter((tr) => tr.pnlUsd > 0).length;
    const winRate = count > 0 ? round2((wins / count) * 100) : 0;
    const safeCount = filteredTrades.filter((tr) => {
      const is5Pct = fivePctLossKeys.has(`${tr.accountId}:${tr.tradeDate}`);
      return tr.riskStatus === 'safe' && !is5Pct;
    }).length;
    const riskyCount = filteredTrades.filter((tr) => {
      const is5Pct = fivePctLossKeys.has(`${tr.accountId}:${tr.tradeDate}`);
      return tr.riskStatus === 'risky' || (is5Pct && tr.riskStatus === 'safe');
    }).length;
    const highRiskCount = filteredTrades.filter((tr) => tr.riskStatus === 'high_risk').length;
    const { overtradeTradesCount, overtradeDaysCount } = computeOvertradeStats(filteredTrades);
    return {
      count,
      netPnlUsd,
      grossProfitUsd,
      grossLossUsd,
      winRate,
      safeCount,
      riskyCount,
      highRiskCount,
      overtradeCount: overtradeTradesCount,
      overtradeDaysCount,
    };
  }, [filteredTrades, fivePctLossKeys]);

  const timeframeLabel = useMemo(() => {
    if (timeframe === '1day') return `1 Day (${singleDate})`;
    if (timeframe === 'monthly') return `Month (${selectedMonth})`;
    if (timeframe === 'range') return `Range (${fromDate || '...'} to ${toDate || '...'})`;
    return 'All Days';
  }, [timeframe, singleDate, selectedMonth, fromDate, toDate]);

  const localFallbackResult = useMemo<FilteredAiResult>(() => {
    let status: AiAccountRiskLevel = 'SAFE';
    if (stats.highRiskCount > 0 || stats.overtradeCount >= 2 || stats.netPnlUsd < -50) {
      status = 'RISKY';
    } else if (stats.riskyCount > 0 || stats.overtradeCount > 0 || stats.netPnlUsd < 0) {
      status = 'NEAR_RISKY';
    }

    if (language === 'gu') {
      return {
        status,
        headline:
          stats.count === 0
            ? 'પસંદ કરેલા ફિલ્ટરમાં કોઈ ટ્રેડ મળ્યો નથી'
            : status === 'SAFE'
              ? 'ફિલ્ટર કરેલા ટ્રેડ્સ શિસ્તબદ્ધ અને સુરક્ષિત છે'
              : status === 'NEAR_RISKY'
                ? 'કેટલાક રિસ્કી / ઓવર-ટ્રેડ સંકેતો જોવા મળ્યા'
                : 'ફિલ્ટર સ્લાઇસમાં હાઈ-રિસ્ક / ઓવર-ટ્રેડિંગ ચેતવણી',
        summary:
          stats.count === 0
            ? 'ફિલ્ટર શરતો બદલીને ફરી પ્રયાસ કરો.'
            : `${timeframeLabel} માં કુલ ${stats.count} ટ્રેડ્સ, ચોખ્ખો નફો/નુકસાન ${formatUsd(stats.netPnlUsd, true)} અને વિન રેટ ${stats.winRate}% છે.`,
        patternsDetected: [
          `સેફ ટ્રેડ: ${stats.safeCount} · રિસ્કી ટ્રેડ: ${stats.riskyCount}`,
          `હાઈ-રિસ્ક: ${stats.highRiskCount} · ઓવર-ટ્રેડ: ${stats.overtradeCount} (${stats.overtradeDaysCount} દિવસ)`,
        ],
        recommendations: [
          'દરેક ટ્રેડમાં બેલેન્સ મુજબ માન્ય XAUUSD લોટ સાઇઝ જાળવો અને ૫%+ દૈનિક નુકસાન ટાળો.',
          'દૈનિક ટાર્ગેટ પૂરો થતા ઓવર-ટ્રેડિંગ ટાળો.',
        ],
        source: 'local',
      };
    }

    return {
      status,
      headline:
        stats.count === 0
          ? 'No Trades Found in Current Filter Slice'
          : status === 'SAFE'
            ? 'Filtered Trading Slice is Disciplined & Safe'
            : status === 'NEAR_RISKY'
              ? 'Warning Signals Detected in Filtered Trades'
              : 'High-Risk Lot or Overtrade Pattern Detected',
      summary:
        stats.count === 0
          ? 'Adjust date range, outcome, or discipline filters to analyze trades.'
          : `Across ${stats.count} filtered trades (${timeframeLabel}), net P&L is ${formatUsd(stats.netPnlUsd, true)} with a ${stats.winRate}% win rate.`,
      patternsDetected: [
        `Safe: ${stats.safeCount} · Risky: ${stats.riskyCount} · High-Risk: ${stats.highRiskCount}`,
        `Overtrades: ${stats.overtradeCount} trades across ${stats.overtradeDaysCount} day(s) · Gross Profit: ${formatUsd(stats.grossProfitUsd)} / Loss: ${formatUsd(stats.grossLossUsd)}`,
      ],
      recommendations: [
        status === 'SAFE'
          ? 'Maintain strict XAUUSD lot discipline and daily target stop rules.'
          : 'Eliminate oversized lot entries, cap daily loss below 5%, and halt after daily profit goal.',
        'Compare profitable safe trades against loss/overtrade sessions before next entry.',
      ],
      source: 'local',
    };
  }, [stats, timeframeLabel, language]);

  const handleRunFilteredAi = async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/analyze-filtered', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filterSummary: `Scope: ${scope}, Outcome: ${outcomeFilter}, Discipline: ${disciplineFilter}, PairCategory: ${pairCategory}${pairSearch.trim() ? ` (${pairSearch.trim().toUpperCase()})` : ''}`,
          timeframeLabel,
          tradeCount: stats.count,
          netPnlUsd: stats.netPnlUsd,
          grossProfitUsd: stats.grossProfitUsd,
          grossLossUsd: stats.grossLossUsd,
          winRate: stats.winRate,
          safeCount: stats.safeCount,
          riskyCount: stats.riskyCount,
          highRiskCount: stats.highRiskCount,
          overtradeCount: stats.overtradeCount,
          sampleTrades: filteredTrades.slice(0, 20).map((tr) => ({
            date: tr.tradeDate,
            direction: tr.direction,
            lot: tr.lotSize,
            allowedLot: tr.allowedLotAtTrade,
            pnlUsd: tr.pnlUsd,
            riskStatus: tr.riskStatus,
            isOvertrade: tr.isOvertrade,
          })),
          language,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'AI analysis failed');
      }
      const data = (await res.json()) as FilteredAiResult;
      setAiResult(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach Gemini AI service');
    } finally {
      setAiLoading(false);
    }
  };

  const handleExportMatchingPdf = () => {
    if (timeframe === '1day') {
      void exportAccountPdfStatement({
        reportType: 'daily',
        account,
        trades,
        cashTransactions,
        usdToInrRate,
        selectedDate: singleDate,
        language,
      });
    } else if (timeframe === 'monthly') {
      // Monthly PDF sums all trades per date into 1 consolidated entry per day
      void exportAccountPdfStatement({
        reportType: 'monthly',
        account,
        trades,
        cashTransactions,
        usdToInrRate,
        selectedMonth,
        language,
      });
    } else if (timeframe === 'all') {
      // All Days PDF exports all individual trade entries across all dates
      void exportAccountPdfStatement({
        reportType: 'all',
        account,
        trades,
        cashTransactions,
        usdToInrRate,
        language,
      });
    } else {
      void exportAccountPdfStatement({
        reportType: 'range',
        account,
        trades,
        cashTransactions,
        usdToInrRate,
        startDate: fromDate,
        endDate: toDate,
        language,
      });
    }
  };

  const pdfButtonLabel =
    timeframe === '1day'
      ? 'PDF (1 Day)'
      : timeframe === 'monthly'
        ? 'PDF (Monthly · 1 Row/Day)'
        : timeframe === 'all'
          ? 'PDF (All Days · Full Trades)'
          : 'PDF (From → To)';

  const activeAi = aiResult || localFallbackResult;
  const aiBoxTheme =
    activeAi.status === 'SAFE'
      ? 'border-emerald-300 bg-emerald-50/70'
      : activeAi.status === 'NEAR_RISKY'
        ? 'border-amber-300 bg-amber-50/70'
        : 'border-red-300 bg-red-50/70';

  return (
    <div className="space-y-6">
      {/* Multi-Filter Hub Control Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3.5">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-indigo-200 bg-gradient-to-br from-indigo-900 to-amber-800">
              {!aiBannerFailed ? (
                <img
                  src={aiAdvisorImg}
                  alt="AI insights visual"
                  referrerPolicy="no-referrer"
                  onError={() => setAiBannerFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-amber-300">
                  <Sparkles className="h-5 w-5" />
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-indigo-700" />
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {language === 'gu'
                    ? 'AI એનાલિસિસ અને ઓલ-ઇન-વન ફિલ્ટર હબ'
                    : 'AI Insights & Comprehensive Trade Filter Hub'}
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {language === 'gu'
                  ? 'Monthly PDF માં ૧ દિવસના બધા ટ્રેડ્સનો સરવાળો ૧ જ લાઇનમાં આવશે; All Days, 1 Day અને From→To માં તમામ ટ્રેડ્સ આવશે.'
                  : 'Monthly PDF sums each day’s trades into 1 row per day; All Days, 1 Day, and From → To export every individual trade entry.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportMatchingPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <FileDown className="h-3.5 w-3.5" />
              {pdfButtonLabel}
            </button>

            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleRunFilteredAi()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {aiLoading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {aiLoading ? copy.analyzingAi : copy.analyzeWithAi}
            </button>
          </div>
        </div>

        {/* Filter Controls Grid */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Timeframe Mode */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {language === 'gu' ? 'સમયગાળો (Timeframe)' : 'Timeframe Filter'}
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: '1day', label: '1 Day' },
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'all', label: 'All Days' },
                  { id: 'range', label: 'From → To' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTimeframe(item.id);
                    setAiResult(null);
                  }}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    timeframe === item.id
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Dynamic Date / Month / Range Inputs */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {timeframe === '1day'
                ? 'Select Date'
                : timeframe === 'monthly'
                  ? 'Select Month'
                  : timeframe === 'range'
                    ? 'Custom Date Range (From – To)'
                    : 'Account Scope'}
            </label>

            {timeframe === '1day' && (
              <input
                type="date"
                value={singleDate}
                onChange={(e) => {
                  setSingleDate(e.target.value);
                  setAiResult(null);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            )}

            {timeframe === 'monthly' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  setSelectedMonth(e.target.value);
                  setAiResult(null);
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            )}

            {timeframe === 'range' && (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setAiResult(null);
                  }}
                  aria-label="From date"
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setToDate(e.target.value);
                    setAiResult(null);
                  }}
                  aria-label="To date"
                  className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>
            )}

            {timeframe === 'all' && (
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    { id: 'active', label: 'Active Acc' },
                    { id: 'all', label: 'All Accounts' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setScope(s.id);
                      setAiResult(null);
                    }}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                      scope === s.id
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {timeframe !== 'all' && (
              <div className="mt-2 flex items-center gap-2 text-xs">
                <span className="text-slate-500">Scope:</span>
                <button
                  type="button"
                  onClick={() => setScope(scope === 'active' ? 'all' : 'active')}
                  className="font-semibold text-amber-700 hover:underline"
                >
                  {scope === 'active' ? `${account.accountLabel} only` : 'All Broker Accounts'}
                </button>
              </div>
            )}
          </div>

          {/* Profit & Loss Filter */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {language === 'gu' ? 'નફો / નુકસાન ફિલ્ટર' : 'Profit & Loss Filter'}
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'profit', label: 'Profit (+)' },
                  { id: 'loss', label: 'Loss (-)' },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => {
                    setOutcomeFilter(o.id);
                    setAiResult(null);
                  }}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    outcomeFilter === o.id
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Discipline / Risky / Overtrading Filter */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              {language === 'gu' ? 'રિસ્ક અને ઓવર-ટ્રેડિંગ' : 'Risk & Overtrade Filter'}
            </label>
            <select
              value={disciplineFilter}
              onChange={(e) => {
                setDisciplineFilter(e.target.value as DisciplineFilter);
                setAiResult(null);
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-amber-600 focus:outline-none"
            >
              <option value="all">All Trades (Safe + Risky + Overtrade)</option>
              <option value="safe">Safe Trades Only</option>
              <option value="risky">Risky Trades Only (Lot / 5% Loss)</option>
              <option value="high_risk">High-Risk Lot Trades Only</option>
              <option value="overtrade">Overtrading Trades Only</option>
            </select>
          </div>
        </div>

        {/* Multi-Asset Pair Category & Symbol Filter */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-semibold text-slate-600">{copy.pairLabel}:</span>
            {(
              [
                { id: 'all', label: copy.pairCatAll },
                { id: 'metals', label: copy.pairCatMetals },
                { id: 'forex', label: copy.pairCatForex },
                { id: 'crypto', label: copy.pairCatCrypto },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setPairCategory(cat.id);
                  setAiResult(null);
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  pairCategory === cat.id
                    ? 'bg-slate-900 text-white font-semibold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={pairSearch}
            onChange={(e) => {
              setPairSearch(e.target.value);
              setAiResult(null);
            }}
            placeholder={
              language === 'gu'
                ? 'પેર શોધો (દા.ત. XAUUSD, EURUSD, BTCUSD)'
                : 'Filter pair (e.g. XAUUSD, EURUSD, BTCUSD)'
            }
            className="w-full sm:w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Filtered Summary Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Filtered Trades</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900">
            {stats.count}
          </div>
          <div className="mt-0.5 text-[11px] font-mono text-slate-500">
            Win Rate: {stats.winRate}%
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Filtered Net P&amp;L</div>
          <div
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              stats.netPnlUsd >= 0 ? 'text-emerald-700' : 'text-red-600'
            }`}
          >
            {formatUsd(stats.netPnlUsd, true)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            {formatInr(stats.netPnlUsd, usdToInrRate, true)}
          </div>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
          <div className="text-xs text-emerald-800">Gross Profit</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700">
            {formatUsd(stats.grossProfitUsd, true)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-emerald-700">
            Safe: {stats.safeCount}
          </div>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
          <div className="text-xs text-red-800">Gross Loss</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-red-600">
            {formatUsd(stats.grossLossUsd)}
          </div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-red-700">
            {formatInr(stats.grossLossUsd, usdToInrRate)}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="text-xs text-amber-900">Risky / Overtrades</div>
          <div className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-800">
            {stats.riskyCount + stats.highRiskCount} Risk · {stats.overtradeCount}T /{' '}
            {stats.overtradeDaysCount}D
          </div>
          <div className="mt-0.5 text-[11px] text-amber-800">
            High Risk: {stats.highRiskCount} · Overtrade Days: {stats.overtradeDaysCount}
          </div>
        </div>
      </div>

      {/* Gemini AI Filtered Insights Card */}
      <div className={`rounded-xl border p-6 ${aiBoxTheme}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {activeAi.status === 'SAFE' && (
              <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
            )}
            {activeAi.status === 'NEAR_RISKY' && (
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" />
            )}
            {activeAi.status === 'RISKY' && (
              <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-red-700" />
            )}
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <span>AI Filtered Audit · {timeframeLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{activeAi.source === 'ai' ? 'Gemini AI' : 'Instant Metrics'}</span>
              </div>
              <h3 className="mt-1 text-base font-bold text-slate-900">{activeAi.headline}</h3>
            </div>
          </div>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">{activeAi.summary}</p>
        {aiError && <p className="mt-2 text-xs font-medium text-red-700">{aiError}</p>}

        <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200/70 pt-4 sm:grid-cols-2">
          <div>
            <h4 className="text-xs font-semibold text-slate-700">Patterns Observed</h4>
            <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
              {activeAi.patternsDetected.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-semibold text-slate-700">Recommendations</h4>
            <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
              {activeAi.recommendations.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Color-Coded Filtered Trades Table */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">
            Filtered Trades ({filteredTrades.length})
          </h3>
        </div>
        {filteredTrades.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            No trades match the selected filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">{copy.date}</th>
                  {scope === 'all' && <th className="px-4 py-3">Account</th>}
                  <th className="px-4 py-3">Pair / Type</th>
                  <th className="px-4 py-3 text-right">Lot (Max)</th>
                  <th className="px-4 py-3">Discipline Status</th>
                  <th className="px-4 py-3">{copy.notes}</th>
                  <th className="px-4 py-3 text-right">{copy.pnlUsd}</th>
                  {onEditTrade && <th className="px-6 py-3 text-right">Edit</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTrades.map((trade) => {
                  const is5PctDay = fivePctLossKeys.has(`${trade.accountId}:${trade.tradeDate}`);
                  const effRisk =
                    is5PctDay && trade.riskStatus === 'safe' ? 'risky' : trade.riskStatus;
                  const isRedRow = effRisk === 'high_risk' || trade.isOvertrade;
                  const isAmberRow = !isRedRow && effRisk === 'risky';
                  const rowBg = isRedRow
                    ? 'bg-red-50/70 hover:bg-red-50'
                    : isAmberRow
                      ? 'bg-amber-50/60 hover:bg-amber-50'
                      : 'bg-emerald-50/30 hover:bg-emerald-50/60';
                  return (
                    <tr key={trade.id} className={rowBg}>
                      <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{trade.tradeDate}</div>
                        {trade.tradeTime && (
                          <div className="text-[11px] text-slate-500">{trade.tradeTime}</div>
                        )}
                      </td>
                      {scope === 'all' && (
                        <td className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {accountNameMap.get(trade.accountId) || 'Account'}
                        </td>
                      )}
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
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-900 whitespace-nowrap">
                        {formatLot(trade.lotSize)}{' '}
                        <span className="text-slate-400">
                          ({formatLot(trade.allowedLotAtTrade)})
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {effRisk === 'safe' && !trade.isOvertrade && (
                            <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" /> Safe
                            </span>
                          )}
                          {effRisk === 'risky' && (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800">
                              <AlertTriangle className="h-3 w-3" />{' '}
                              {is5PctDay && trade.riskStatus === 'safe' ? 'Risky (5%+ Loss)' : 'Risky'}
                            </span>
                          )}
                          {effRisk === 'high_risk' && (
                            <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                              <ShieldAlert className="h-3 w-3" /> High Risk
                            </span>
                          )}
                          {trade.isOvertrade && (
                            <span className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2 py-0.5 font-semibold text-red-700">
                              <ShieldAlert className="h-3 w-3" /> Overtrade
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[200px] truncate px-4 py-3 text-xs text-slate-600">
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
                      {onEditTrade && (
                        <td className="px-6 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onEditTrade(trade)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-amber-100 hover:text-amber-800"
                            aria-label="Edit trade"
                            title={copy.editTrade}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        </td>
                      )}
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
