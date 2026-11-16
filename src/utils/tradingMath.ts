import {
  AiAccountAnalysis,
  AiAccountRiskLevel,
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  LotResolution,
  LotRuleTier,
  MonthlyDayRow,
  RiskStatus,
  TradeEntry,
} from '../types';

export interface DefaultTierSeed {
  id: string;
  minBalance: number;
  maxBalance: number;
  lotSize: number;
  sortOrder: number;
}

export const DEFAULT_LOT_TIER_SEEDS: DefaultTierSeed[] = [
  { id: 'tier_1', minBalance: 1, maxBalance: 399, lotSize: 0.01, sortOrder: 1 },
  { id: 'tier_2', minBalance: 400, maxBalance: 599, lotSize: 0.02, sortOrder: 2 },
  { id: 'tier_3', minBalance: 600, maxBalance: 999, lotSize: 0.03, sortOrder: 3 },
  { id: 'tier_4', minBalance: 1000, maxBalance: 1299, lotSize: 0.04, sortOrder: 4 },
];

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

export function round4(val: number): number {
  return Math.round((val + Number.EPSILON) * 10000) / 10000;
}

export function getLocalDateStr(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveAllowedLot(
  balance: number,
  rules: LotRuleTier[],
  stepAmount: number = 300,
  stepIncrement: number = 0.01
): LotResolution {
  const safeStepAmount = stepAmount > 0 ? stepAmount : 300;
  const safeStepIncrement = stepIncrement > 0 ? stepIncrement : 0.01;

  if (!rules || rules.length === 0) {
    const steps = Math.max(0, Math.floor((Math.max(0, balance) - 1) / safeStepAmount));
    const lot = round2(0.01 + steps * safeStepIncrement);
    const rangeStart = steps * safeStepAmount + 1;
    const rangeEnd = (steps + 1) * safeStepAmount;
    return {
      allowedLot: lot,
      matchedRangeLabel: `$${rangeStart} – $${rangeEnd}`,
      isAutoScaled: true,
      nextTierMinBalance: rangeEnd + 1,
      nextTierLot: round2(lot + safeStepIncrement),
    };
  }

  const sorted = [...rules].sort((a, b) => a.minBalance - b.minBalance);
  const effectiveBalance = Math.max(0, balance);

  if (effectiveBalance < sorted[0].minBalance) {
    return {
      allowedLot: round2(sorted[0].lotSize),
      matchedRangeLabel: `$${sorted[0].minBalance} – $${sorted[0].maxBalance}`,
      isAutoScaled: false,
      nextTierMinBalance: sorted.length > 1 ? sorted[1].minBalance : sorted[0].maxBalance + 1,
      nextTierLot:
        sorted.length > 1
          ? round2(sorted[1].lotSize)
          : round2(sorted[0].lotSize + safeStepIncrement),
    };
  }

  let matchedIndex = -1;
  for (let i = 0; i < sorted.length; i++) {
    if (effectiveBalance >= sorted[i].minBalance && effectiveBalance <= sorted[i].maxBalance) {
      matchedIndex = i;
    }
  }

  if (matchedIndex !== -1) {
    const tier = sorted[matchedIndex];
    const hasNext = matchedIndex + 1 < sorted.length;
    return {
      allowedLot: round2(tier.lotSize),
      matchedRangeLabel: `$${tier.minBalance} – $${tier.maxBalance}`,
      isAutoScaled: false,
      nextTierMinBalance: hasNext ? sorted[matchedIndex + 1].minBalance : tier.maxBalance + 1,
      nextTierLot: hasNext
        ? round2(sorted[matchedIndex + 1].lotSize)
        : round2(tier.lotSize + safeStepIncrement),
    };
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    if (effectiveBalance > sorted[i].maxBalance && effectiveBalance < sorted[i + 1].minBalance) {
      return {
        allowedLot: round2(sorted[i].lotSize),
        matchedRangeLabel: `$${sorted[i].minBalance} – $${sorted[i].maxBalance}`,
        isAutoScaled: false,
        nextTierMinBalance: sorted[i + 1].minBalance,
        nextTierLot: round2(sorted[i + 1].lotSize),
      };
    }
  }

  const topTier = sorted[sorted.length - 1];
  const excess = effectiveBalance - topTier.maxBalance;
  const stepIndex = Math.max(1, Math.ceil(excess / safeStepAmount));
  const scaledLot = round2(topTier.lotSize + stepIndex * safeStepIncrement);
  const bucketStart = topTier.maxBalance + (stepIndex - 1) * safeStepAmount + 1;
  const bucketEnd = topTier.maxBalance + stepIndex * safeStepAmount;

  return {
    allowedLot: scaledLot,
    matchedRangeLabel: `$${bucketStart} – $${bucketEnd}`,
    isAutoScaled: true,
    nextTierMinBalance: bucketEnd + 1,
    nextTierLot: round2(scaledLot + safeStepIncrement),
  };
}

export function classifyTradeRisk(lotSize: number, allowedLot: number): RiskStatus {
  const diff = round2(lotSize - allowedLot);
  if (diff <= 0) {
    return 'safe';
  }
  if (diff < 0.02) {
    return 'risky';
  }
  return 'high_risk';
}

export function isFivePercentDailyLoss(startOfDayBalance: number, dayNetPnl: number): boolean {
  if (startOfDayBalance <= 0) return false;
  const threshold = round2(startOfDayBalance * 0.05);
  return dayNetPnl <= -threshold;
}

export function computeFivePercentLossDateSet(
  openingBalance: number,
  accountTrades: TradeEntry[],
  accountCash: CashTransaction[] = []
): Set<string> {
  const dates = Array.from(new Set(accountTrades.map((t) => t.tradeDate)));
  const result = new Set<string>();
  for (const d of dates) {
    const startBal = computeBalanceBeforeDate(openingBalance, accountTrades, d, accountCash);
    const dayNet = round2(
      accountTrades.filter((t) => t.tradeDate === d).reduce((s, t) => s + t.pnlUsd, 0)
    );
    if (isFivePercentDailyLoss(startBal, dayNet)) {
      result.add(d);
    }
  }
  return result;
}

export function computeOvertradeStats(trades: TradeEntry[]): {
  overtradeTradesCount: number;
  overtradeDaysCount: number;
} {
  const overtraded = trades.filter((tr) => tr.isOvertrade);
  const uniqueDays = new Set(overtraded.map((tr) => tr.tradeDate));
  return {
    overtradeTradesCount: overtraded.length,
    overtradeDaysCount: uniqueDays.size,
  };
}

export function countMonthTradingDays(
  year: number,
  monthZeroIndexed: number,
  includeWeekends: boolean
): number {
  const daysInMonth = new Date(year, monthZeroIndexed + 1, 0).getDate();
  if (includeWeekends) return daysInMonth;
  let weekdays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(year, monthZeroIndexed, d).getDay();
    if (dow !== 0 && dow !== 6) weekdays += 1;
  }
  return weekdays;
}

export function getEffectiveTradingDays(
  year: number,
  monthZeroIndexed: number,
  account: BrokerAccount
): number {
  if (account.autoTradingDays !== false) {
    return countMonthTradingDays(year, monthZeroIndexed, Boolean(account.includeWeekends));
  }
  return Math.min(31, Math.max(1, account.monthlyTradingDays || 22));
}

export function getDailyTargetRange(account: BrokerAccount): { minPct: number; maxPct: number } {
  const baseMin =
    typeof account.dailyTargetMinPercent === 'number' &&
    Number.isFinite(account.dailyTargetMinPercent) &&
    account.dailyTargetMinPercent > 0
      ? round2(account.dailyTargetMinPercent)
      : round2(Math.max(0.01, account.dailyTargetPercent || 0.5));
  const rawMax =
    typeof account.dailyTargetMaxPercent === 'number' &&
    Number.isFinite(account.dailyTargetMaxPercent) &&
    account.dailyTargetMaxPercent > 0
      ? round2(account.dailyTargetMaxPercent)
      : round2(Math.max(baseMin, account.dailyTargetPercent || baseMin));
  return {
    minPct: baseMin,
    maxPct: Math.max(baseMin, rawMax),
  };
}

export function getMonthlyTargetRange(account: BrokerAccount): { minPct: number; maxPct: number } {
  const baseMin =
    typeof account.monthlyTargetMinPercent === 'number' &&
    Number.isFinite(account.monthlyTargetMinPercent) &&
    account.monthlyTargetMinPercent > 0
      ? round2(account.monthlyTargetMinPercent)
      : typeof account.monthlyTargetPercent === 'number' &&
          Number.isFinite(account.monthlyTargetPercent) &&
          account.monthlyTargetPercent > 0
        ? round2(account.monthlyTargetPercent)
        : 10;
  const rawMax =
    typeof account.monthlyTargetMaxPercent === 'number' &&
    Number.isFinite(account.monthlyTargetMaxPercent) &&
    account.monthlyTargetMaxPercent > 0
      ? round2(account.monthlyTargetMaxPercent)
      : typeof account.monthlyTargetPercent === 'number' &&
          Number.isFinite(account.monthlyTargetPercent) &&
          account.monthlyTargetPercent > 0
        ? round2(Math.max(baseMin, account.monthlyTargetPercent))
        : Math.max(baseMin, 25);
  return {
    minPct: baseMin,
    maxPct: Math.max(baseMin, rawMax),
  };
}

export function computeMonthlyGoalTarget(params: {
  monthlyBaseCapital: number;
  account: BrokerAccount;
  simulatedTotalProfit: number;
}): {
  goalUsd: number;
  minGoalUsd: number;
  maxGoalUsd: number;
  goalEndBalance: number;
  effectiveMonthlyPct: number;
  minPct: number;
  maxPct: number;
  isCustomMonthlyPct: boolean;
} {
  const { monthlyBaseCapital, account, simulatedTotalProfit } = params;
  const range = getMonthlyTargetRange(account);
  const hasExplicitMonthly =
    (typeof account.monthlyTargetMinPercent === 'number' && account.monthlyTargetMinPercent > 0) ||
    (typeof account.monthlyTargetMaxPercent === 'number' && account.monthlyTargetMaxPercent > 0) ||
    (typeof account.monthlyTargetPercent === 'number' && account.monthlyTargetPercent > 0);

  if (hasExplicitMonthly) {
    const minGoalUsd = round2(monthlyBaseCapital * (range.minPct / 100));
    const maxGoalUsd = round2(monthlyBaseCapital * (range.maxPct / 100));
    return {
      goalUsd: minGoalUsd,
      minGoalUsd,
      maxGoalUsd,
      goalEndBalance: round2(monthlyBaseCapital + minGoalUsd),
      effectiveMonthlyPct: range.minPct,
      minPct: range.minPct,
      maxPct: range.maxPct,
      isCustomMonthlyPct: true,
    };
  }
  const effectiveMonthlyPct =
    monthlyBaseCapital > 0 ? round2((simulatedTotalProfit / monthlyBaseCapital) * 100) : 0;
  return {
    goalUsd: simulatedTotalProfit,
    minGoalUsd: simulatedTotalProfit,
    maxGoalUsd: simulatedTotalProfit,
    goalEndBalance: round2(monthlyBaseCapital + simulatedTotalProfit),
    effectiveMonthlyPct,
    minPct: effectiveMonthlyPct,
    maxPct: effectiveMonthlyPct,
    isCustomMonthlyPct: false,
  };
}

export function calculateDailyTarget(
  openingBalance: number,
  balanceAtStartOfDay: number,
  dailyTargetPercent: number,
  mode: InterestMode
): number {
  const base =
    mode === 'compounding' ? Math.max(0, balanceAtStartOfDay) : Math.max(0, openingBalance);
  return round2(base * (dailyTargetPercent / 100));
}

export function computeBalanceBeforeDate(
  openingBalance: number,
  trades: TradeEntry[],
  targetDate: string,
  cashTransactions: CashTransaction[] = []
): number {
  const priorPnl = trades
    .filter((t) => t.tradeDate < targetDate)
    .reduce((sum, t) => sum + t.pnlUsd, 0);
  const priorCash = cashTransactions
    .filter((c) => c.txDate <= targetDate)
    .reduce((sum, c) => sum + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd), 0);
  return round2(openingBalance + priorCash + priorPnl);
}

export function computeClosingBalanceOnDate(
  openingBalance: number,
  trades: TradeEntry[],
  targetDate: string,
  cashTransactions: CashTransaction[] = []
): number {
  const upToPnl = trades
    .filter((t) => t.tradeDate <= targetDate)
    .reduce((sum, t) => sum + t.pnlUsd, 0);
  const upToCash = cashTransactions
    .filter((c) => c.txDate <= targetDate)
    .reduce((sum, c) => sum + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd), 0);
  return round2(openingBalance + upToCash + upToPnl);
}

export function computeCurrentBalance(
  openingBalance: number,
  trades: TradeEntry[],
  cashTransactions: CashTransaction[] = []
): number {
  const totalPnl = trades.reduce((sum, t) => sum + t.pnlUsd, 0);
  const netCash = cashTransactions.reduce(
    (sum, c) => sum + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd),
    0
  );
  return round2(openingBalance + netCash + totalPnl);
}

export interface DailyCarryoverEvaluation {
  targetDate: string;
  startOfDayBalance: number;
  closingBalanceOnDate: number;
  minPct: number;
  maxPct: number;
  minTargetUsd: number;
  maxTargetUsd: number;
  baseTargetUsd: number;
  carryoverCreditInUsd: number;
  adjustedMinTargetUsd: number;
  adjustedTargetUsd: number;
  dayNetPnlUsd: number;
  dayTradeCount: number;
  remainingToMinGoalUsd: number;
  remainingToAdjustedGoalUsd: number;
  surplusGeneratedTodayUsd: number;
  nextDayBaseTargetUsd: number;
  nextDayAdjustedTargetUsd: number;
}

export function evaluateDailyTargetWithCarryover(
  account: BrokerAccount,
  accountTrades: TradeEntry[],
  targetDate: string,
  accountCash: CashTransaction[] = []
): DailyCarryoverEvaluation {
  const { minPct, maxPct } = getDailyTargetRange(account);
  const priorDates = Array.from(
    new Set(accountTrades.filter((tr) => tr.tradeDate < targetDate).map((tr) => tr.tradeDate))
  ).sort((a, b) => a.localeCompare(b));

  let carryover = 0;
  for (const d of priorDates) {
    const dayTrades = accountTrades.filter((tr) => tr.tradeDate === d);
    const dayNet = round2(dayTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    const startBal = computeBalanceBeforeDate(
      account.openingBalance,
      accountTrades,
      d,
      accountCash
    );
    const baseMax = calculateDailyTarget(
      account.openingBalance,
      startBal,
      maxPct,
      account.dailyInterestMode
    );
    const effMax = round2(Math.max(0, baseMax - carryover));
    carryover = dayNet > effMax ? round2(dayNet - effMax) : 0;
  }

  const startOfDayBalance = computeBalanceBeforeDate(
    account.openingBalance,
    accountTrades,
    targetDate,
    accountCash
  );
  const minTargetUsd = calculateDailyTarget(
    account.openingBalance,
    startOfDayBalance,
    minPct,
    account.dailyInterestMode
  );
  const maxTargetUsd = calculateDailyTarget(
    account.openingBalance,
    startOfDayBalance,
    maxPct,
    account.dailyInterestMode
  );
  const baseTargetUsd = maxTargetUsd;
  const carryoverCreditInUsd = carryover;
  const adjustedMinTargetUsd = round2(Math.max(0, minTargetUsd - carryoverCreditInUsd));
  const adjustedTargetUsd = round2(Math.max(0, maxTargetUsd - carryoverCreditInUsd));

  const targetDateTrades = accountTrades.filter((tr) => tr.tradeDate === targetDate);
  const dayNetPnlUsd = round2(targetDateTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
  const closingBalanceOnDate = computeClosingBalanceOnDate(
    account.openingBalance,
    accountTrades,
    targetDate,
    accountCash
  );

  const remainingToMinGoalUsd = round2(adjustedMinTargetUsd - dayNetPnlUsd);
  const remainingToAdjustedGoalUsd = round2(adjustedTargetUsd - dayNetPnlUsd);
  const surplusGeneratedTodayUsd =
    dayNetPnlUsd > adjustedTargetUsd ? round2(dayNetPnlUsd - adjustedTargetUsd) : 0;

  const nextDayBaseTargetUsd = calculateDailyTarget(
    account.openingBalance,
    closingBalanceOnDate,
    maxPct,
    account.dailyInterestMode
  );
  const carryForwardToNext =
    targetDateTrades.length > 0 ? surplusGeneratedTodayUsd : carryoverCreditInUsd;
  const nextDayAdjustedTargetUsd = round2(Math.max(0, nextDayBaseTargetUsd - carryForwardToNext));

  return {
    targetDate,
    startOfDayBalance,
    closingBalanceOnDate,
    minPct,
    maxPct,
    minTargetUsd,
    maxTargetUsd,
    baseTargetUsd,
    carryoverCreditInUsd,
    adjustedMinTargetUsd,
    adjustedTargetUsd,
    dayNetPnlUsd,
    dayTradeCount: targetDateTrades.length,
    remainingToMinGoalUsd,
    remainingToAdjustedGoalUsd,
    surplusGeneratedTodayUsd,
    nextDayBaseTargetUsd,
    nextDayAdjustedTargetUsd,
  };
}

export function generateMonthCalendarRows(params: {
  year: number;
  monthZeroIndexed: number;
  startCapital: number;
  dailyTargetPercent: number;
  mode: InterestMode;
  tradingDaysTarget: number;
  includeWeekends: boolean;
  rules: LotRuleTier[];
  stepAmount: number;
  stepIncrement: number;
  trades: TradeEntry[];
}): {
  rows: MonthlyDayRow[];
  projectedEndBalance: number;
  projectedTotalProfit: number;
  projectedGrowthPercent: number;
} {
  const {
    year,
    monthZeroIndexed,
    startCapital,
    dailyTargetPercent,
    mode,
    tradingDaysTarget,
    includeWeekends,
    rules,
    stepAmount,
    stepIncrement,
    trades,
  } = params;

  const daysInMonth = new Date(year, monthZeroIndexed + 1, 0).getDate();
  const rows: MonthlyDayRow[] = [];
  let runningBalance = Math.max(0, startCapital);
  let countedTradingDays = 0;

  const tradesByDate = new Map<string, TradeEntry[]>();
  for (const t of trades) {
    const arr = tradesByDate.get(t.tradeDate) || [];
    arr.push(t);
    tradesByDate.set(t.tradeDate, arr);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, monthZeroIndexed, d);
    const dayOfWeek = dateObj.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const dateStr = getLocalDateStr(dateObj);
    const weekdayLabel = dateObj.toLocaleDateString('en-US', { weekday: 'short' });

    const canTradeToday = (includeWeekends || !isWeekend) && countedTradingDays < tradingDaysTarget;
    if (canTradeToday) {
      countedTradingDays += 1;
    }

    const dayTrades = tradesByDate.get(dateStr) || [];
    const actualPnl = round2(dayTrades.reduce((sum, t) => sum + t.pnlUsd, 0));
    const hasRiskyTrade = dayTrades.some((t) => t.riskStatus === 'risky');
    const hasHighRiskTrade = dayTrades.some((t) => t.riskStatus === 'high_risk');
    const hasOvertrade = dayTrades.some((t) => t.isOvertrade);

    const dayStartBal = runningBalance;
    let targetProfit = 0;
    if (canTradeToday) {
      if (mode === 'compounding') {
        targetProfit = round2(dayStartBal * (dailyTargetPercent / 100));
      } else {
        targetProfit = round2(startCapital * (dailyTargetPercent / 100));
      }
      runningBalance = round2(dayStartBal + targetProfit);
    }

    const lotInfo = resolveAllowedLot(dayStartBal, rules, stepAmount, stepIncrement);

    rows.push({
      dayIndex: countedTradingDays,
      dateStr,
      dayOfMonth: d,
      weekdayLabel,
      isTradingDay: canTradeToday,
      startBalance: dayStartBal,
      targetProfit,
      endBalance: runningBalance,
      allowedLot: lotInfo.allowedLot,
      actualPnl,
      actualTradeCount: dayTrades.length,
      hasRiskyTrade,
      hasHighRiskTrade,
      hasOvertrade,
    });
  }

  const projectedTotalProfit = round2(runningBalance - startCapital);
  const projectedGrowthPercent =
    startCapital > 0 ? round2((projectedTotalProfit / startCapital) * 100) : 0;

  return {
    rows,
    projectedEndBalance: runningBalance,
    projectedTotalProfit,
    projectedGrowthPercent,
  };
}

export function simulateFixedDays(
  startCapital: number,
  dailyTargetPercent: number,
  days: number,
  mode: InterestMode
): { endBalance: number; totalProfit: number; growthPercent: number } {
  let balance = Math.max(0, startCapital);
  for (let i = 0; i < days; i++) {
    const profit =
      mode === 'compounding'
        ? balance * (dailyTargetPercent / 100)
        : startCapital * (dailyTargetPercent / 100);
    balance += profit;
  }
  const endBalance = round2(balance);
  const totalProfit = round2(endBalance - startCapital);
  const growthPercent = startCapital > 0 ? round2((totalProfit / startCapital) * 100) : 0;
  return { endBalance, totalProfit, growthPercent };
}

export interface DailyChartPoint {
  dateStr: string;
  shortLabel: string;
  pnlUsd: number;
  cumPnlUsd: number;
  tradeCount: number;
  targetUsd: number;
  hasWarning: boolean;
  hasFivePctLoss: boolean;
  hasOvertrade: boolean;
}

export function parseLocalDateStr(dateStr?: string): Date {
  if (dateStr && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    if (y && m && d) return new Date(y, m - 1, d);
  }
  return new Date();
}

export function buildDailyPnlSeries(
  account: BrokerAccount,
  accountTrades: TradeEntry[],
  daysCount: number = 14,
  cashTransactions: CashTransaction[] = [],
  endDateStr?: string
): DailyChartPoint[] {
  const anchorDate = parseLocalDateStr(endDateStr);
  const byDate = new Map<string, TradeEntry[]>();
  for (const tr of accountTrades) {
    const list = byDate.get(tr.tradeDate) || [];
    list.push(tr);
    byDate.set(tr.tradeDate, list);
  }

  const points: DailyChartPoint[] = [];
  let runningCum = 0;
  for (let offset = daysCount - 1; offset >= 0; offset--) {
    const d = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate() - offset);
    const dateStr = getLocalDateStr(d);
    const dayTrades = byDate.get(dateStr) || [];
    const pnlUsd = round2(dayTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
    runningCum = round2(runningCum + pnlUsd);

    const startBal = computeBalanceBeforeDate(
      account.openingBalance,
      accountTrades,
      dateStr,
      cashTransactions
    );
    const targetUsd = calculateDailyTarget(
      account.openingBalance,
      startBal,
      account.dailyTargetPercent,
      account.dailyInterestMode
    );
    const hasFivePctLoss = isFivePercentDailyLoss(startBal, pnlUsd);
    const hasOvertrade = dayTrades.some((tr) => tr.isOvertrade);
    const hasWarning =
      hasFivePctLoss || dayTrades.some((tr) => tr.riskStatus !== 'safe' || tr.isOvertrade);

    points.push({
      dateStr,
      shortLabel: `${d.getDate()}/${d.getMonth() + 1}`,
      pnlUsd,
      cumPnlUsd: runningCum,
      tradeCount: dayTrades.length,
      targetUsd,
      hasWarning,
      hasFivePctLoss,
      hasOvertrade,
    });
  }
  return points;
}

export interface MonthlyChartPoint {
  dayOfMonth: number;
  dateStr: string;
  plannedBalance: number;
  actualBalance: number | null;
  dayPnlUsd: number;
  varianceUsd: number | null;
}

export function buildMonthlyComparisonSeries(
  account: BrokerAccount,
  accountTrades: TradeEntry[],
  year: number,
  monthZeroIndexed: number,
  rules: LotRuleTier[],
  stepAmount: number,
  stepIncrement: number,
  cashTransactions: CashTransaction[] = [],
  upToDateStr?: string
): MonthlyChartPoint[] {
  const monthPrefix = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}`;
  const startOfMonthDate = `${monthPrefix}-01`;
  const monthStartBalance = computeBalanceBeforeDate(
    account.openingBalance,
    accountTrades,
    startOfMonthDate,
    cashTransactions
  );

  const planBaseCapital =
    account.monthlyInterestMode === 'compounding'
      ? Math.max(0, monthStartBalance)
      : Math.max(0, account.openingBalance);

  const effectiveDays = getEffectiveTradingDays(year, monthZeroIndexed, account);
  const dailyRange = getDailyTargetRange(account);

  const calendar = generateMonthCalendarRows({
    year,
    monthZeroIndexed,
    startCapital: planBaseCapital,
    dailyTargetPercent: dailyRange.minPct,
    mode: account.monthlyInterestMode,
    tradingDaysTarget: effectiveDays,
    includeWeekends: Boolean(account.includeWeekends),
    rules,
    stepAmount,
    stepIncrement,
    trades: accountTrades,
  });

  const customMonthlyGoal = computeMonthlyGoalTarget({
    monthlyBaseCapital: planBaseCapital,
    account,
    simulatedTotalProfit: calendar.projectedTotalProfit,
  });

  // If custom monthlyTargetPercent is set, scale planned daily balance milestones cleanly toward monthly goal
  const simProfit = calendar.projectedTotalProfit;
  const scaleFactor =
    customMonthlyGoal.isCustomMonthlyPct && simProfit > 0
      ? customMonthlyGoal.goalUsd / simProfit
      : 1;

  const anchorCutoff =
    upToDateStr && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(upToDateStr)
      ? upToDateStr
      : getLocalDateStr();
  let runningActual = monthStartBalance;

  return calendar.rows.map((row) => {
    // Also factor in cash deposits/withdrawals occurring on this date so Monthly Balance chart reflects real equity
    const dayCashNet = round2(
      cashTransactions
        .filter((c) => c.txDate === row.dateStr && row.dateStr !== startOfMonthDate)
        .reduce((s, c) => s + (c.type === 'deposit' ? c.amountUsd : -c.amountUsd), 0)
    );
    runningActual = round2(runningActual + dayCashNet + row.actualPnl);
    const isUpToViewingDate = row.dateStr <= anchorCutoff;
    const plannedBalance = customMonthlyGoal.isCustomMonthlyPct
      ? round2(planBaseCapital + (row.endBalance - planBaseCapital) * scaleFactor)
      : row.endBalance;
    const actualBalance = isUpToViewingDate ? runningActual : null;
    const varianceUsd = actualBalance !== null ? round2(actualBalance - plannedBalance) : null;
    return {
      dayOfMonth: row.dayOfMonth,
      dateStr: row.dateStr,
      plannedBalance,
      actualBalance,
      dayPnlUsd: row.actualPnl,
      varianceUsd,
    };
  });
}

export function evaluateLocalAccountRisk(params: {
  openingBalance: number;
  currentBalance: number;
  riskyCount: number;
  highRiskCount: number;
  overtradeCount: number;
  totalTrades: number;
  dailyTargetPercent: number;
  language: Language;
}): AiAccountAnalysis {
  const {
    openingBalance,
    currentBalance,
    riskyCount,
    highRiskCount,
    overtradeCount,
    totalTrades,
    dailyTargetPercent,
    language,
  } = params;

  const drawdownPct =
    openingBalance > 0
      ? round2(((openingBalance - currentBalance) / openingBalance) * 100)
      : 0;

  let status: AiAccountRiskLevel = 'SAFE';
  if (
    highRiskCount > 0 ||
    drawdownPct >= 15 ||
    overtradeCount >= 3 ||
    dailyTargetPercent > 15
  ) {
    status = 'RISKY';
  } else if (
    riskyCount > 0 ||
    overtradeCount > 0 ||
    drawdownPct >= 5 ||
    dailyTargetPercent > 5
  ) {
    status = 'NEAR_RISKY';
  }

  if (language === 'gu') {
    const headlines: Record<AiAccountRiskLevel, string> = {
      SAFE: 'એકાઉન્ટ સુરક્ષિત (Safe) સ્થિતિમાં છે',
      NEAR_RISKY: 'એકાઉન્ટ રિસ્કની આસપાસ (Near Risky) છે',
      RISKY: 'એકાઉન્ટ હાઈ રિસ્ક (Risky) સ્થિતિમાં છે',
    };
    const summaries: Record<AiAccountRiskLevel, string> = {
      SAFE: `તમારા ${totalTrades} ટ્રેડ્સમાં લોટ સાઇઝ અને ઓવર-ટ્રેડિંગ શિસ્ત સારી જળવાઈ છે. ચાલુ બેલેન્સ ${formatUsd(currentBalance)} નિયમ પ્રમાણે સુરક્ષિત છે.`,
      NEAR_RISKY: `તમારા એકાઉન્ટમાં ${riskyCount} રિસ્કી ટ્રેડ અથવા ${overtradeCount} ઓવર-ટ્રેડ નોંધાયા છે. જો આગળ લોટ સાઇઝ નિયંત્રણમાં નહીં રહે તો મૂડી જોખમમાં આવી શકે છે.`,
      RISKY: `હાઈ-રિસ્ક લોટ (${highRiskCount}), ઓવર-ટ્રેડ (${overtradeCount}) અથવા ${drawdownPct}% ડ્રોડાઉનને કારણે એકાઉન્ટ જોખમમાં છે. તાત્કાલિક લોટ સાઇઝ નિયમ મુજબ ઘટાડો.`,
    };
    return {
      status,
      headline: headlines[status],
      summary: summaries[status],
      riskFactors: [
        `રિસ્કી ટ્રેડ: ${riskyCount} · હાઈ-રિસ્ક ટ્રેડ: ${highRiskCount}`,
        `ઓવર-ટ્રેડિંગ: ${overtradeCount} · ડ્રોડાઉન: ${Math.max(0, drawdownPct)}%`,
      ],
      actionItems: [
        status === 'SAFE'
          ? 'આજનો ટાર્ગેટ પૂરો થતા ટ્રેડિંગ બંધ રાખો.'
          : 'આગામી XAUUSD ટ્રેડમાં ફક્ત માન્ય લોટ સાઇઝ જ વાપરો.',
        'રોજનો ટાર્ગેટ પૂરો થયા પછી ઓવર-ટ્રેડ ટાળો.',
      ],
      source: 'local',
    };
  }

  const headlines: Record<AiAccountRiskLevel, string> = {
    SAFE: 'Account Discipline is Safe & Healthy',
    NEAR_RISKY: 'Account is Near Risky Territory (Borderline)',
    RISKY: 'Account is in High-Risk Zone — Action Needed',
  };
  const summaries: Record<AiAccountRiskLevel, string> = {
    SAFE: `Across ${totalTrades} logged trades, your XAUUSD lot sizing and daily target discipline remain controlled. Current capital (${formatUsd(currentBalance)}) sits comfortably within your risk limits.`,
    NEAR_RISKY: `Your account shows early warning signs (${riskyCount} risky trades, ${overtradeCount} overtrades, ${Math.max(0, drawdownPct)}% drawdown). Tighten lot sizing now before entering high-risk drawdown.`,
    RISKY: `Detected ${highRiskCount} high-risk lot violations, ${overtradeCount} overtrades, or ${Math.max(0, drawdownPct)}% drawdown below opening capital. Immediately cap lot size to your allowed rule.`,
  };

  return {
    status,
    headline: headlines[status],
    summary: summaries[status],
    riskFactors: [
      `Lot violations: ${riskyCount} risky, ${highRiskCount} high-risk`,
      `Overtrades: ${overtradeCount} · Net drawdown: ${Math.max(0, drawdownPct)}%`,
    ],
    actionItems: [
      status === 'SAFE'
        ? 'Stop trading as soon as today’s profit target hits 100%.'
        : 'Strictly restrict next XAUUSD order to your allowed lot size.',
      'Avoid trading after daily goal completion to protect equity.',
    ],
    source: 'local',
  };
}

export function formatUsd(amount: number, showPlus: boolean = false): string {
  const abs = Math.abs(amount);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (amount < 0) return `-$${formatted}`;
  if (showPlus && amount > 0) return `+$${formatted}`;
  return `$${formatted}`;
}

export function formatInr(usdAmount: number, rate: number, showPlus: boolean = false): string {
  const inr = usdAmount * rate;
  const abs = Math.abs(inr);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (inr < 0) return `-₹${formatted}`;
  if (showPlus && inr > 0) return `+₹${formatted}`;
  return `₹${formatted}`;
}

export function formatLot(lot: number): string {
  return lot.toFixed(2);
}
