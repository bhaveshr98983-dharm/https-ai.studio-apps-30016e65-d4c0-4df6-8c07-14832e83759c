import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  AiAccountAnalysis,
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  buildDailyPnlSeries,
  buildMonthlyComparisonSeries,
  computeBalanceBeforeDate,
  computeClosingBalanceOnDate,
  computeCurrentBalance,
  computeFivePercentLossDateSet,
  computeMonthlyGoalTarget,
  computeOvertradeStats,
  evaluateDailyTargetWithCarryover,
  evaluateLocalAccountRisk,
  formatInr,
  formatLot,
  formatUsd,
  getDailyTargetRange,
  getEffectiveTradingDays,
  getLocalDateStr,
  resolveAllowedLot,
  round2,
  simulateFixedDays,
} from '../utils/tradingMath';

interface OverviewTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onOpenLogTrade: (date?: string) => void;
  onEditTrade: (trade: TradeEntry) => void;
  onUpdateAccount?: (
    accountId: string,
    patch: Partial<{
      openingBalance: number;
      dailyTargetPercent: number;
      monthlyTargetPercent: number;
      dailyInterestMode: InterestMode;
      monthlyInterestMode: InterestMode;
    }>
  ) => Promise<void>;
  onNavigateCalendar: () => void;
  onNavigateRules: () => void;
  onNavigateJourney: () => void;
  selectedDate?: string;
  onSelectedDateChange?: (dateStr: string) => void;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onOpenLogTrade,
  onEditTrade,
  onNavigateCalendar,
  onNavigateRules,
  onNavigateJourney,
  selectedDate: controlledSelectedDate,
  onSelectedDateChange,
}) => {
  const copy = t(language);
  const todayStr = getLocalDateStr();
  const [internalSelectedDate, setInternalSelectedDate] = useState(todayStr);
  const selectedDate = controlledSelectedDate || internalSelectedDate;
  const setSelectedDate = useCallback(
    (nextDate: string) => {
      setInternalSelectedDate(nextDate);
      onSelectedDateChange?.(nextDate);
    },
    [onSelectedDateChange]
  );
  const [dailyRangeDays, setDailyRangeDays] = useState<7 | 14 | 30>(14);

  const selectedDateObj = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return new Date();
    return new Date(y, m - 1, d);
  }, [selectedDate]);

  const currentYear = selectedDateObj.getFullYear();
  const currentMonthIdx = selectedDateObj.getMonth();
  const monthPrefix = `${currentYear}-${String(currentMonthIdx + 1).padStart(2, '0')}`;

  const shiftSelectedDate = (deltaDays: number) => {
    const next = new Date(
      selectedDateObj.getFullYear(),
      selectedDateObj.getMonth(),
      selectedDateObj.getDate() + deltaDays
    );
    setSelectedDate(getLocalDateStr(next));
  };

  const [hoveredDailyIdx, setHoveredDailyIdx] = useState<number | null>(null);
  const [hoveredMonthlyIdx, setHoveredMonthlyIdx] = useState<number | null>(null);

  const [aiAnalysis, setAiAnalysis] = useState<AiAccountAnalysis | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const upToViewingTrades = useMemo(
    () => accountTrades.filter((tr) => tr.tradeDate <= selectedDate),
    [accountTrades, selectedDate]
  );

  const upToViewingCash = useMemo(
    () => accountCash.filter((tx) => tx.txDate <= selectedDate),
    [accountCash, selectedDate]
  );

  const metrics = useMemo(() => {
    const currentBalance = computeCurrentBalance(account.openingBalance, accountTrades, accountCash);
    const closingBalanceOnSelectedDate = computeClosingBalanceOnDate(
      account.openingBalance,
      accountTrades,
      selectedDate,
      accountCash
    );
    const totalDeposits = round2(
      upToViewingCash.filter((c) => c.type === 'deposit').reduce((s, c) => s + c.amountUsd, 0)
    );
    const totalWithdrawals = round2(
      upToViewingCash.filter((c) => c.type === 'withdrawal').reduce((s, c) => s + c.amountUsd, 0)
    );
    const totalNetPnl = round2(upToViewingTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const lotInfo = resolveAllowedLot(
      closingBalanceOnSelectedDate,
      lotRules,
      lotStepAmount,
      lotStepIncrement
    );

    const dailyRange = getDailyTargetRange(account);
    const effectiveMonthDays = getEffectiveTradingDays(currentYear, currentMonthIdx, account);

    const carryoverEval = evaluateDailyTargetWithCarryover(
      account,
      accountTrades,
      selectedDate,
      accountCash
    );

    const todayMinTargetUsd = carryoverEval.adjustedMinTargetUsd;
    const todayMaxTargetUsd = carryoverEval.adjustedTargetUsd;
    const todayNetPnl = carryoverEval.dayNetPnlUsd;
    const todayTradeCount = carryoverEval.dayTradeCount;
    const dailyRemainingMinUsd = carryoverEval.remainingToMinGoalUsd;
    const dailyRemainingMaxUsd = carryoverEval.remainingToAdjustedGoalUsd;
    const todayProgressPct =
      todayMaxTargetUsd > 0
        ? Math.min(100, Math.max(0, (todayNetPnl / todayMaxTargetUsd) * 100))
        : carryoverEval.carryoverCreditInUsd > 0 || todayNetPnl > 0
          ? 100
          : 0;
    const dailyMinMarkerPct =
      todayMaxTargetUsd > 0
        ? Math.min(100, Math.max(0, (todayMinTargetUsd / todayMaxTargetUsd) * 100))
        : 100;
    const isDailyMinReached =
      todayMinTargetUsd === 0
        ? carryoverEval.carryoverCreditInUsd > 0 || todayNetPnl > 0
        : todayNetPnl >= todayMinTargetUsd;
    const isDailyMaxReached =
      todayMaxTargetUsd === 0
        ? carryoverEval.carryoverCreditInUsd > 0
        : todayNetPnl >= todayMaxTargetUsd;

    const startOfMonthBalance = computeBalanceBeforeDate(
      account.openingBalance,
      accountTrades,
      `${monthPrefix}-01`,
      accountCash
    );
    const monthlyBaseCapital =
      account.monthlyInterestMode === 'compounding'
        ? Math.max(0, startOfMonthBalance)
        : Math.max(0, account.openingBalance);

    const monthlyPlan = simulateFixedDays(
      monthlyBaseCapital,
      dailyRange.minPct,
      effectiveMonthDays,
      account.monthlyInterestMode
    );
    const monthlyGoal = computeMonthlyGoalTarget({
      monthlyBaseCapital,
      account,
      simulatedTotalProfit: monthlyPlan.totalProfit,
    });
    const monthlyTrades = upToViewingTrades.filter((tr) => tr.tradeDate.startsWith(monthPrefix));
    const monthlyNetPnl = round2(monthlyTrades.reduce((sum, tr) => sum + tr.pnlUsd, 0));
    const monthlyRemainingMinUsd = round2(monthlyGoal.minGoalUsd - monthlyNetPnl);
    const monthlyRemainingMaxUsd = round2(monthlyGoal.maxGoalUsd - monthlyNetPnl);
    const monthlyProgressPct =
      monthlyGoal.maxGoalUsd > 0
        ? Math.min(100, Math.max(0, (monthlyNetPnl / monthlyGoal.maxGoalUsd) * 100))
        : 0;
    const monthlyMinMarkerPct =
      monthlyGoal.maxGoalUsd > 0
        ? Math.min(100, Math.max(0, (monthlyGoal.minGoalUsd / monthlyGoal.maxGoalUsd) * 100))
        : 100;
    const isMonthlyMinReached =
      monthlyGoal.minGoalUsd > 0 && monthlyNetPnl >= monthlyGoal.minGoalUsd;
    const isMonthlyMaxReached =
      monthlyGoal.maxGoalUsd > 0 && monthlyNetPnl >= monthlyGoal.maxGoalUsd;

    const fivePctLossDates = computeFivePercentLossDateSet(
      account.openingBalance,
      upToViewingTrades,
      upToViewingCash
    );
    const overtradeStats = computeOvertradeStats(upToViewingTrades);

    const wins = upToViewingTrades.filter((tr) => tr.pnlUsd > 0).length;
    const winRate =
      upToViewingTrades.length > 0 ? round2((wins / upToViewingTrades.length) * 100) : 0;
    const safeTrades = upToViewingTrades.filter(
      (tr) => tr.riskStatus === 'safe' && !fivePctLossDates.has(tr.tradeDate)
    ).length;
    const riskyTrades = upToViewingTrades.filter((tr) => tr.riskStatus === 'risky').length;
    const highRiskTrades = upToViewingTrades.filter((tr) => tr.riskStatus === 'high_risk').length;
    const disciplineScore =
      upToViewingTrades.length > 0 ? round2((safeTrades / upToViewingTrades.length) * 100) : 100;

    return {
      currentBalance,
      closingBalanceOnSelectedDate,
      totalDeposits,
      totalWithdrawals,
      totalNetPnl,
      lotInfo,
      dailyRange,
      effectiveMonthDays,
      carryoverEval,
      todayTradeCount,
      todayNetPnl,
      todayMinTargetUsd,
      todayMaxTargetUsd,
      dailyRemainingMinUsd,
      dailyRemainingMaxUsd,
      todayProgressPct,
      dailyMinMarkerPct,
      isDailyMinReached,
      isDailyMaxReached,
      monthlyGoal,
      monthlyNetPnl,
      monthlyRemainingMinUsd,
      monthlyRemainingMaxUsd,
      monthlyProgressPct,
      monthlyMinMarkerPct,
      isMonthlyMinReached,
      isMonthlyMaxReached,
      fivePctLossDates,
      fivePctLossDays: fivePctLossDates.size,
      overtradeTradesCount: overtradeStats.overtradeTradesCount,
      overtradeDaysCount: overtradeStats.overtradeDaysCount,
      winRate,
      riskyTrades,
      highRiskTrades,
      overtrades: overtradeStats.overtradeTradesCount,
      disciplineScore,
    };
  }, [
    account,
    accountTrades,
    accountCash,
    upToViewingTrades,
    upToViewingCash,
    lotRules,
    lotStepAmount,
    lotStepIncrement,
    selectedDate,
    currentYear,
    currentMonthIdx,
    monthPrefix,
  ]);

  const localBaselineAnalysis = useMemo(
    () =>
      evaluateLocalAccountRisk({
        openingBalance: account.openingBalance,
        currentBalance: metrics.closingBalanceOnSelectedDate,
        riskyCount: metrics.riskyTrades,
        highRiskCount: metrics.highRiskTrades,
        overtradeCount: metrics.overtrades,
        totalTrades: upToViewingTrades.length,
        dailyTargetPercent: metrics.dailyRange.maxPct,
        language,
      }),
    [
      account.openingBalance,
      metrics.dailyRange.maxPct,
      metrics.closingBalanceOnSelectedDate,
      metrics.riskyTrades,
      metrics.highRiskTrades,
      metrics.overtrades,
      upToViewingTrades.length,
      language,
    ]
  );

  useEffect(() => {
    setAiAnalysis(null);
    setAiError('');
  }, [account.id, language]);

  useEffect(() => {
    setHoveredDailyIdx(null);
    setHoveredMonthlyIdx(null);
  }, [selectedDate]);

  const runAiAnalysis = useCallback(async () => {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/analyze-account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountLabel: account.accountLabel,
          openingBalance: account.openingBalance,
          currentBalance: metrics.currentBalance,
          dailyTargetPercent: metrics.dailyRange.maxPct,
          dailyInterestMode: account.dailyInterestMode,
          monthlyInterestMode: account.monthlyInterestMode,
          allowedLot: metrics.lotInfo.allowedLot,
          matchedRangeLabel: metrics.lotInfo.matchedRangeLabel,
          totalTrades: accountTrades.length,
          todayTradesCount: metrics.todayTradeCount,
          todayNetPnl: metrics.todayNetPnl,
          todayTargetUsd: metrics.todayMaxTargetUsd,
          riskyCount: metrics.riskyTrades,
          highRiskCount: metrics.highRiskTrades,
          overtradeCount: metrics.overtrades,
          winRate: metrics.winRate,
          monthlyNetPnl: metrics.monthlyNetPnl,
          monthlyTargetUsd: metrics.monthlyGoal.maxGoalUsd,
          language,
        }),
      });
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || 'AI service unavailable');
      }
      const data = (await res.json()) as AiAccountAnalysis;
      setAiAnalysis(data);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI analyzer');
    } finally {
      setAiLoading(false);
    }
  }, [account, accountTrades.length, metrics, language]);

  const dailySeries = useMemo(
    () => buildDailyPnlSeries(account, accountTrades, dailyRangeDays, accountCash, selectedDate),
    [account, accountTrades, accountCash, dailyRangeDays, selectedDate]
  );

  const dailyChart = useMemo(() => {
    const width = 600;
    const height = 210;
    const padLeft = 52;
    const padRight = 16;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const vals = dailySeries.flatMap((d) => [d.pnlUsd, d.cumPnlUsd, d.targetUsd, 0]);
    const minVal = Math.min(...vals);
    const maxVal = Math.max(...vals, 1);
    const span = maxVal - minVal || 10;

    const toY = (v: number) => padTop + ((maxVal - v) / span) * plotH;
    const zeroY = toY(0);
    const targetY = toY(metrics.todayMaxTargetUsd);
    const colWidth = plotW / Math.max(1, dailySeries.length);
    const barW = Math.max(6, Math.min(22, colWidth * 0.58));

    const bars = dailySeries.map((pt, idx) => {
      const cx = padLeft + idx * colWidth + colWidth / 2;
      const valY = toY(pt.pnlUsd);
      const cumY = toY(pt.cumPnlUsd);
      const y = pt.pnlUsd >= 0 ? valY : zeroY;
      const h = Math.max(2, Math.abs(valY - zeroY));
      return { ...pt, cx, x: cx - barW / 2, y, h, barW, cumY };
    });

    const cumPath = bars
      .map((b, i) => `${i === 0 ? 'M' : 'L'} ${b.cx.toFixed(1)} ${b.cumY.toFixed(1)}`)
      .join(' ');

    const gridTicks = [maxVal, round2((maxVal + minVal) / 2), minVal];
    const labelStep = dailySeries.length > 20 ? 5 : dailySeries.length > 10 ? 2 : 1;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      zeroY,
      targetY,
      bars,
      cumPath,
      gridTicks,
      toY,
      labelStep,
      periodCumPnl: dailySeries.length > 0 ? dailySeries[dailySeries.length - 1].cumPnlUsd : 0,
    };
  }, [dailySeries, metrics.todayMaxTargetUsd]);

  const monthlySeries = useMemo(
    () =>
      buildMonthlyComparisonSeries(
        account,
        accountTrades,
        currentYear,
        currentMonthIdx,
        lotRules,
        lotStepAmount,
        lotStepIncrement,
        accountCash,
        selectedDate
      ),
    [
      account,
      accountTrades,
      accountCash,
      currentYear,
      currentMonthIdx,
      lotRules,
      lotStepAmount,
      lotStepIncrement,
      selectedDate,
    ]
  );

  const monthlyChart = useMemo(() => {
    const width = 600;
    const height = 210;
    const padLeft = 58;
    const padRight = 16;
    const padTop = 18;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const allVals = monthlySeries.flatMap((p) =>
      p.actualBalance !== null
        ? [p.plannedBalance, p.actualBalance, metrics.monthlyGoal.goalEndBalance]
        : [p.plannedBalance, metrics.monthlyGoal.goalEndBalance]
    );
    const minVal = Math.min(...allVals);
    const maxVal = Math.max(...allVals);
    const span = maxVal - minVal || Math.max(10, account.openingBalance * 0.1 || 10);
    const toY = (v: number) => padTop + ((maxVal - v) / span) * plotH;

    const coords = monthlySeries.map((p, idx) => {
      const x =
        monthlySeries.length <= 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (monthlySeries.length - 1)) * plotW;
      const planY = toY(p.plannedBalance);
      const actualY = p.actualBalance !== null ? toY(p.actualBalance) : null;
      return { ...p, x, planY, actualY };
    });

    const planPath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.planY.toFixed(1)}`)
      .join(' ');

    const actualPts = coords.filter((c) => c.actualY !== null);
    const actualPath = actualPts
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${(c.actualY as number).toFixed(1)}`)
      .join(' ');
    const actualAreaPath =
      actualPts.length > 1
        ? `${actualPath} L ${actualPts[actualPts.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${actualPts[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`
        : '';

    const goalY = toY(metrics.monthlyGoal.goalEndBalance);
    const gridTicks = [maxVal, round2((maxVal + minVal) / 2), minVal];
    const latestActualPt = actualPts.length > 0 ? actualPts[actualPts.length - 1] : null;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      coords,
      planPath,
      actualPath,
      actualAreaPath,
      goalY,
      gridTicks,
      toY,
      minVal,
      maxVal,
      latestActualPt,
    };
  }, [monthlySeries, account.openingBalance, metrics.monthlyGoal.goalEndBalance]);

  const activeAnalysis = aiAnalysis || localBaselineAnalysis;

  const dailyBoxStyle = metrics.isDailyMaxReached
    ? 'border-emerald-400 bg-emerald-50/70'
    : metrics.isDailyMinReached
      ? 'border-sky-400 bg-sky-50/60'
      : metrics.todayNetPnl < 0
        ? 'border-rose-300 bg-rose-50/70'
        : 'border-amber-300 bg-amber-50/60';

  const monthlyBoxStyle = metrics.isMonthlyMaxReached
    ? 'border-emerald-400 bg-emerald-50/70'
    : metrics.isMonthlyMinReached
      ? 'border-sky-400 bg-sky-50/60'
      : metrics.monthlyNetPnl < 0
        ? 'border-rose-300 bg-rose-50/70'
        : 'border-sky-200 bg-sky-50/40';

  const analysisBoxStyle =
    activeAnalysis.status === 'SAFE'
      ? 'border-emerald-300 bg-emerald-50/60'
      : activeAnalysis.status === 'NEAR_RISKY'
        ? 'border-amber-300 bg-amber-50/60'
        : 'border-rose-300 bg-rose-50/60';

  const hoveredDaily = hoveredDailyIdx !== null ? dailyChart.bars[hoveredDailyIdx] : null;
  const hoveredMonthly =
    hoveredMonthlyIdx !== null ? monthlyChart.coords[hoveredMonthlyIdx] : null;

  return (
    <div className="space-y-6">
      {/* Simple Viewing Date Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Calendar className="h-4 w-4 text-amber-700" />
            <span>{copy.activeDateLabel}:</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => shiftSelectedDate(-1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              aria-label="Previous date"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => shiftSelectedDate(1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              aria-label="Next date"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            {selectedDate !== todayStr && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayStr)}
                className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                Today
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenLogTrade(selectedDate)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" />
          {copy.logTrade}
        </button>
      </div>

      {/* Compact Risk / Goal Alerts */}
      {metrics.fivePctLossDates.has(selectedDate) && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-400 bg-rose-50 px-5 py-3">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 shrink-0 text-rose-700" />
            <div className="text-xs">
              <strong className="text-rose-950">{copy.dailyLoss5Title}:</strong>{' '}
              <span className="text-rose-800">{copy.dailyLoss5Body}</span>
            </div>
          </div>
          <span className="font-mono text-xs font-bold text-rose-800 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.todayNetPnl)}
          </span>
        </div>
      )}

      {metrics.isDailyMaxReached && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-400 bg-emerald-50 px-5 py-3">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700" />
            <div className="text-xs">
              <strong className="text-emerald-950">{copy.maxGoalAchieved}!</strong>{' '}
              <span className="text-emerald-800">{copy.dailyTargetAchieved}</span>
            </div>
          </div>
          <span className="font-mono text-xs font-bold text-emerald-800 tabular-nums whitespace-nowrap">
            {formatUsd(metrics.todayNetPnl, true)}
          </span>
        </div>
      )}

      {/* Simple & Colorful 4-Card Executive Strip */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Closing / Final Balance */}
        <div className="flex flex-col justify-between rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-indigo-900">{copy.closingBalance}</span>
              <span className="font-mono text-[11px] font-semibold text-indigo-700">
                {account.leverage || '1:500'}
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {formatUsd(metrics.closingBalanceOnSelectedDate)}
            </div>
            <div className="mt-0.5 font-mono text-xs font-medium tabular-nums text-slate-600">
              {formatInr(metrics.closingBalanceOnSelectedDate, usdToInrRate)}
            </div>
          </div>

          <div className="mt-4 space-y-1 border-t border-indigo-200/70 pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">{copy.netPnl}</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  metrics.totalNetPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {formatUsd(metrics.totalNetPnl, true)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Funds (+ / -)</span>
              <span className="font-mono text-[11px] font-medium tabular-nums text-slate-700">
                {formatUsd(metrics.totalDeposits, true)} / {formatUsd(-metrics.totalWithdrawals)}
              </span>
            </div>
          </div>
        </div>

        {/* Card 2: Daily Target Range (Min–Max Progress Bar + Today Trades) */}
        <div className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${dailyBoxStyle}`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">{copy.dailyTarget}</span>
              <span
                className={`text-[11px] font-bold whitespace-nowrap ${
                  metrics.isDailyMaxReached
                    ? 'text-emerald-800'
                    : metrics.isDailyMinReached
                      ? 'text-sky-800'
                      : metrics.todayNetPnl < 0
                        ? 'text-rose-700'
                        : 'text-amber-800'
                }`}
              >
                {metrics.isDailyMaxReached
                  ? copy.maxGoalAchieved
                  : metrics.isDailyMinReached
                    ? copy.minGoalReached
                    : metrics.todayNetPnl < 0
                      ? copy.targetDrawdownLabel
                      : copy.targetPendingLabel}
              </span>
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {formatUsd(metrics.todayMinTargetUsd)} – {formatUsd(metrics.todayMaxTargetUsd)}
              </div>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                {metrics.dailyRange.minPct}%–{metrics.dailyRange.maxPct}%
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              {formatInr(metrics.todayMinTargetUsd, usdToInrRate)} –{' '}
              {formatInr(metrics.todayMaxTargetUsd, usdToInrRate)}
            </div>

            {/* Dual-Threshold Progress Bar */}
            <div className="mt-3">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-700">
                <span>
                  Net:{' '}
                  <strong className={metrics.todayNetPnl >= 0 ? 'text-emerald-800' : 'text-rose-700'}>
                    {formatUsd(metrics.todayNetPnl, true)}
                  </strong>
                </span>
                <span className="font-bold">{Math.round(metrics.todayProgressPct)}%</span>
              </div>

              <div
                className="relative mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-white/85 ring-1 ring-slate-200/80"
                role="progressbar"
                aria-valuenow={Math.round(metrics.todayProgressPct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`h-full transition-all duration-300 ${
                    metrics.isDailyMaxReached
                      ? 'bg-emerald-600'
                      : metrics.isDailyMinReached
                        ? 'bg-sky-600'
                        : metrics.todayNetPnl < 0
                          ? 'bg-rose-500'
                          : 'bg-amber-500'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, metrics.todayProgressPct))}%` }}
                />
                {metrics.dailyMinMarkerPct < 99 && (
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60"
                    style={{ left: `${metrics.dailyMinMarkerPct}%` }}
                    title={`Min Goal: ${formatUsd(metrics.todayMinTargetUsd)}`}
                  />
                )}
              </div>

              <div className="mt-2 rounded-md bg-white/75 px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
                {!metrics.isDailyMinReached ? (
                  <span className="font-semibold text-amber-900">
                    To Min: {formatUsd(metrics.dailyRemainingMinUsd)} (
                    {formatInr(metrics.dailyRemainingMinUsd, usdToInrRate)})
                  </span>
                ) : !metrics.isDailyMaxReached ? (
                  <span className="font-semibold text-sky-900">
                    Min Reached · To Max: {formatUsd(metrics.dailyRemainingMaxUsd)}
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-800">
                    {copy.surplusAboveGoal}: {formatUsd(Math.abs(metrics.dailyRemainingMaxUsd), true)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-xs">
            <span className="text-slate-700">
              {copy.todayTradesLabel}:{' '}
              <strong className="font-mono text-slate-900">{metrics.todayTradeCount}</strong>
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-700">
              Next Max: {formatUsd(metrics.carryoverEval.nextDayAdjustedTargetUsd)}
            </span>
          </div>
        </div>

        {/* Card 3: Monthly Target Range (Auto Month Days + Dual Progress) */}
        <div className={`flex flex-col justify-between rounded-2xl border p-5 transition-colors ${monthlyBoxStyle}`}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">{copy.monthlyTarget}</span>
              <span
                className={`text-[11px] font-bold whitespace-nowrap ${
                  metrics.isMonthlyMaxReached
                    ? 'text-emerald-800'
                    : metrics.isMonthlyMinReached
                      ? 'text-sky-800'
                      : 'text-amber-800'
                }`}
              >
                {metrics.isMonthlyMaxReached
                  ? copy.maxGoalAchieved
                  : metrics.isMonthlyMinReached
                    ? copy.minGoalReached
                    : `${metrics.effectiveMonthDays}d Auto`}
              </span>
            </div>

            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="font-mono text-xl font-bold tabular-nums text-slate-900">
                {formatUsd(metrics.monthlyGoal.minGoalUsd)} – {formatUsd(metrics.monthlyGoal.maxGoalUsd)}
              </div>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-slate-700">
                {metrics.monthlyGoal.minPct}%–{metrics.monthlyGoal.maxPct}%
              </span>
            </div>
            <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-600">
              {formatInr(metrics.monthlyGoal.minGoalUsd, usdToInrRate)} –{' '}
              {formatInr(metrics.monthlyGoal.maxGoalUsd, usdToInrRate)}
            </div>

            <div className="mt-3">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-700">
                <span>
                  MTD:{' '}
                  <strong className={metrics.monthlyNetPnl >= 0 ? 'text-emerald-800' : 'text-rose-700'}>
                    {formatUsd(metrics.monthlyNetPnl, true)}
                  </strong>
                </span>
                <span className="font-bold">{Math.round(metrics.monthlyProgressPct)}%</span>
              </div>

              <div className="relative mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-white/85 ring-1 ring-slate-200/80">
                <div
                  className={`h-full transition-all duration-300 ${
                    metrics.isMonthlyMaxReached
                      ? 'bg-emerald-600'
                      : metrics.isMonthlyMinReached
                        ? 'bg-sky-600'
                        : metrics.monthlyNetPnl < 0
                          ? 'bg-rose-500'
                          : 'bg-sky-500'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, metrics.monthlyProgressPct))}%` }}
                />
                {metrics.monthlyMinMarkerPct < 99 && (
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-slate-900/60"
                    style={{ left: `${metrics.monthlyMinMarkerPct}%` }}
                  />
                )}
              </div>

              <div className="mt-2 rounded-md bg-white/75 px-2.5 py-1.5 font-mono text-[11px] tabular-nums">
                {!metrics.isMonthlyMinReached ? (
                  <span className="font-semibold text-amber-900">
                    To Min: {formatUsd(metrics.monthlyRemainingMinUsd)}
                  </span>
                ) : !metrics.isMonthlyMaxReached ? (
                  <span className="font-semibold text-sky-900">
                    To Max: {formatUsd(metrics.monthlyRemainingMaxUsd)}
                  </span>
                ) : (
                  <span className="font-semibold text-emerald-800">
                    {copy.surplusAboveGoal}: {formatUsd(Math.abs(metrics.monthlyRemainingMaxUsd), true)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-slate-200/70 pt-2.5 text-xs">
            <span className="font-mono text-[11px] text-slate-600">
              {account.monthlyInterestMode === 'compounding' ? copy.compounding : copy.simpleInterest}
            </span>
            <button
              type="button"
              onClick={onNavigateCalendar}
              className="inline-flex items-center gap-0.5 font-semibold text-sky-800 hover:text-sky-900 whitespace-nowrap"
            >
              {copy.navCalendar} <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Card 4: Allowed Lot & Risk Counters */}
        <div className="flex flex-col justify-between rounded-2xl border border-amber-200 bg-amber-50/40 p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-900">{copy.allowedLot}</span>
              <button
                type="button"
                onClick={onNavigateRules}
                className="inline-flex items-center gap-0.5 text-xs font-semibold text-amber-800 hover:text-amber-900 whitespace-nowrap"
              >
                {copy.navRules} <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
              {formatLot(metrics.lotInfo.allowedLot)}{' '}
              <span className="text-base font-medium text-slate-500">Lot</span>
            </div>
            <div className="mt-0.5 font-mono text-xs text-slate-600">
              {metrics.lotInfo.matchedRangeLabel} → Next {formatLot(metrics.lotInfo.nextTierLot)}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-amber-200/70 pt-3 text-center text-xs">
            <div>
              <div className="text-[10px] text-slate-500">{copy.disciplineScore}</div>
              <div className="font-mono font-bold tabular-nums text-emerald-700">
                {metrics.disciplineScore}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">{copy.winRate}</div>
              <div className="font-mono font-bold tabular-nums text-slate-900">
                {metrics.winRate}%
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-500">Risk/Over</div>
              <div className="font-mono font-bold tabular-nums text-rose-700">
                {metrics.riskyTrades + metrics.highRiskTrades}/{metrics.overtradeTradesCount}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Dual Charts Row: Daily P&L & Monthly Capital Curve */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Daily P&L Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {copy.dailyGraphTitle}
              </h3>
              <p className="text-xs text-slate-500">
                Max Goal: {formatUsd(metrics.todayMaxTargetUsd)} · Click any bar to jump date
              </p>
            </div>
            <div className="flex items-center rounded-lg bg-slate-100 p-0.5 text-xs">
              {([7, 14, 30] as const).map((daysOpt) => (
                <button
                  key={daysOpt}
                  type="button"
                  onClick={() => {
                    setDailyRangeDays(daysOpt);
                    setHoveredDailyIdx(null);
                  }}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                    dailyRangeDays === daysOpt
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {daysOpt}D
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-4">
            <svg
              viewBox={`0 0 ${dailyChart.width} ${dailyChart.height}`}
              className="h-52 w-full overflow-visible"
              role="img"
              aria-label="Daily profit and loss chart"
            >
              <defs>
                <linearGradient id="dailyProfitGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#059669" stopOpacity="0.72" />
                </linearGradient>
                <linearGradient id="dailyLossGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f87171" stopOpacity="0.82" />
                  <stop offset="100%" stopColor="#dc2626" stopOpacity="0.98" />
                </linearGradient>
              </defs>

              {dailyChart.gridTicks.map((tick, idx) => {
                const y = dailyChart.toY(tick);
                return (
                  <g key={`dg-${idx}`}>
                    <line
                      x1={dailyChart.padLeft}
                      y1={y}
                      x2={dailyChart.width - dailyChart.padRight}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={dailyChart.padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {formatUsd(tick)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={dailyChart.padLeft}
                y1={dailyChart.zeroY}
                x2={dailyChart.width - dailyChart.padRight}
                y2={dailyChart.zeroY}
                stroke="#94a3b8"
                strokeWidth="1.25"
              />
              <line
                x1={dailyChart.padLeft}
                y1={dailyChart.targetY}
                x2={dailyChart.width - dailyChart.padRight}
                y2={dailyChart.targetY}
                stroke="#d97706"
                strokeWidth="1.4"
                strokeDasharray="4 4"
              />

              {dailyChart.bars.map((bar, idx) => {
                const fill =
                  bar.tradeCount === 0
                    ? '#e2e8f0'
                    : bar.pnlUsd >= 0
                      ? 'url(#dailyProfitGrad)'
                      : 'url(#dailyLossGrad)';
                return (
                  <g
                    key={bar.dateStr}
                    onMouseEnter={() => setHoveredDailyIdx(idx)}
                    onMouseLeave={() => setHoveredDailyIdx(null)}
                    onClick={() => setSelectedDate(bar.dateStr)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={bar.cx - Math.max(bar.barW, 12) / 2}
                      y={dailyChart.padTop}
                      width={Math.max(bar.barW, 12)}
                      height={dailyChart.height - dailyChart.padTop - dailyChart.padBottom}
                      fill="transparent"
                    />
                    <rect
                      x={bar.x}
                      y={bar.y}
                      width={bar.barW}
                      height={bar.h}
                      rx="3"
                      fill={fill}
                      opacity={hoveredDailyIdx === idx ? 1 : 0.88}
                    />
                    {idx % dailyChart.labelStep === 0 && (
                      <text
                        x={bar.cx}
                        y={dailyChart.height - 8}
                        textAnchor="middle"
                        className="fill-slate-400 font-mono text-[9px]"
                      >
                        {bar.shortLabel}
                      </text>
                    )}
                  </g>
                );
              })}

              {dailyChart.cumPath && (
                <path
                  d={dailyChart.cumPath}
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              )}
            </svg>

            {hoveredDaily && (
              <div className="pointer-events-none absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
                <div className="font-bold text-slate-900">
                  {hoveredDaily.dateStr} ({hoveredDaily.tradeCount}x)
                </div>
                <div className={hoveredDaily.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                  Day: {formatUsd(hoveredDaily.pnlUsd, true)}
                </div>
                <div className="text-indigo-700">
                  Cum: {formatUsd(hoveredDaily.cumPnlUsd, true)}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Monthly Growth Chart */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {copy.monthlyGraphTitle}
              </h3>
              <p className="text-xs text-slate-500">
                {metrics.effectiveMonthDays}d Auto Plan vs Actual ({selectedDate})
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateCalendar}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              {copy.navCalendar} <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="relative mt-4">
            <svg
              viewBox={`0 0 ${monthlyChart.width} ${monthlyChart.height}`}
              className="h-52 w-full overflow-visible"
              role="img"
              aria-label="Monthly capital comparison chart"
            >
              <defs>
                <linearGradient id="actualAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0284c7" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#0284c7" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {monthlyChart.gridTicks.map((tick, idx) => {
                const y = monthlyChart.toY(tick);
                return (
                  <g key={`mg-${idx}`}>
                    <line
                      x1={monthlyChart.padLeft}
                      y1={y}
                      x2={monthlyChart.width - monthlyChart.padRight}
                      y2={y}
                      stroke="#e2e8f0"
                      strokeDasharray="3 3"
                    />
                    <text
                      x={monthlyChart.padLeft - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {formatUsd(tick)}
                    </text>
                  </g>
                );
              })}

              <line
                x1={monthlyChart.padLeft}
                y1={monthlyChart.goalY}
                x2={monthlyChart.width - monthlyChart.padRight}
                y2={monthlyChart.goalY}
                stroke="#059669"
                strokeWidth="1.25"
                strokeDasharray="4 3"
              />

              {monthlyChart.actualAreaPath && (
                <path d={monthlyChart.actualAreaPath} fill="url(#actualAreaGrad)" />
              )}

              {monthlyChart.planPath && (
                <path
                  d={monthlyChart.planPath}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="1.75"
                  strokeDasharray="5 4"
                />
              )}

              {monthlyChart.actualPath && (
                <path
                  d={monthlyChart.actualPath}
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {monthlyChart.coords.map((pt, idx) => (
                <g
                  key={pt.dateStr}
                  onMouseEnter={() => setHoveredMonthlyIdx(idx)}
                  onMouseLeave={() => setHoveredMonthlyIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={pt.x - 7}
                    y={monthlyChart.padTop}
                    width={14}
                    height={monthlyChart.height - monthlyChart.padTop - monthlyChart.padBottom}
                    fill="transparent"
                  />
                  {pt.actualY !== null && (
                    <circle
                      cx={pt.x}
                      cy={pt.actualY}
                      r={hoveredMonthlyIdx === idx ? '5' : '2.5'}
                      fill={
                        monthlyChart.latestActualPt?.dateStr === pt.dateStr ? '#0284c7' : '#ffffff'
                      }
                      stroke="#0284c7"
                      strokeWidth="2"
                    />
                  )}
                  {(pt.dayOfMonth === 1 || pt.dayOfMonth % 5 === 0) && (
                    <text
                      x={pt.x}
                      y={monthlyChart.height - 8}
                      textAnchor="middle"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      D{pt.dayOfMonth}
                    </text>
                  )}
                </g>
              ))}
            </svg>

            {hoveredMonthly && (
              <div className="pointer-events-none absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
                <div className="font-bold text-slate-900">{hoveredMonthly.dateStr}</div>
                <div className="text-slate-600">Plan: {formatUsd(hoveredMonthly.plannedBalance)}</div>
                {hoveredMonthly.actualBalance !== null && (
                  <div className="font-semibold text-sky-800">
                    Actual: {formatUsd(hoveredMonthly.actualBalance)}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact AI Safety Card with Quick Link to Full Trade Journey */}
      <div className={`rounded-2xl border p-5 ${analysisBoxStyle}`}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            {activeAnalysis.status === 'SAFE' ? (
              <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" />
            ) : activeAnalysis.status === 'NEAR_RISKY' ? (
              <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" />
            ) : (
              <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-rose-700" />
            )}
            <div>
              <div className="text-xs font-bold text-slate-800">
                {copy.aiAnalysisTitle} ·{' '}
                <span>
                  {activeAnalysis.status === 'SAFE'
                    ? copy.statusSafe
                    : activeAnalysis.status === 'NEAR_RISKY'
                      ? copy.statusNearRisky
                      : copy.statusRisky}
                </span>
              </div>
              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                {activeAnalysis.headline}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {activeAnalysis.summary}
              </p>
              {aiError && <p className="mt-1 text-xs text-rose-700">{aiError}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void runAiAnalysis()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
              {aiLoading ? copy.analyzingAi : copy.analyzeWithAi}
            </button>
            <button
              type="button"
              onClick={onNavigateJourney}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <Compass className="h-3.5 w-3.5" />
              {copy.navJourney} <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Concise Recent Trades Table (Latest 5) */}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h3 className="font-display text-base font-bold text-slate-900">{copy.recentTrades}</h3>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            Showing latest 5 of {upToViewingTrades.length}
          </span>
        </div>

        {upToViewingTrades.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
            <p className="text-sm font-semibold text-slate-900">{copy.noTradesYet}</p>
            <p className="mt-1 max-w-md text-xs text-slate-500">{copy.noTradesDesc}</p>
            <button
              type="button"
              onClick={() => onOpenLogTrade(selectedDate)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {copy.logTrade}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">{copy.date}</th>
                  <th className="px-4 py-3">Pair / Type</th>
                  <th className="px-4 py-3 text-right">Lot</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">{copy.pnlUsd}</th>
                  <th className="px-6 py-3 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {upToViewingTrades.slice(0, 5).map((trade) => {
                  const isFivePctDay = metrics.fivePctLossDates.has(trade.tradeDate);
                  return (
                    <tr key={trade.id} className="hover:bg-slate-50/80">
                      <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {trade.tradeDate}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-900 whitespace-nowrap">
                        {trade.pair} ·{' '}
                        <span className={trade.direction === 'BUY' ? 'text-emerald-700' : 'text-rose-600'}>
                          {trade.direction}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-800 whitespace-nowrap">
                        {formatLot(trade.lotSize)}
                      </td>
                      <td className="px-4 py-3 text-xs whitespace-nowrap">
                        {trade.riskStatus === 'high_risk' ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-rose-700">
                            <ShieldAlert className="h-3.5 w-3.5" /> High Risk
                          </span>
                        ) : trade.riskStatus === 'risky' || isFivePctDay ? (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                            <AlertTriangle className="h-3.5 w-3.5" /> Risky
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Safe
                          </span>
                        )}
                        {trade.isOvertrade && (
                          <span className="ml-1.5 font-semibold text-rose-600">· Overtrade</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums ${
                            trade.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {trade.pnlUsd >= 0 ? (
                            <TrendingUp className="h-3.5 w-3.5" />
                          ) : (
                            <TrendingDown className="h-3.5 w-3.5" />
                          )}
                          {formatUsd(trade.pnlUsd, true)}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEditTrade(trade)}
                          aria-label={copy.editTrade}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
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
