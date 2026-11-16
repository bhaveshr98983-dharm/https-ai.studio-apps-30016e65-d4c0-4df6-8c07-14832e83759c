import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  ShieldAlert,
  Table2,
} from 'lucide-react';
import {
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  computeCurrentBalance,
  countMonthTradingDays,
  formatInr,
  formatLot,
  formatUsd,
  generateMonthCalendarRows,
  getDailyTargetRange,
  getMonthlyTargetRange,
  round2,
  simulateFixedDays,
} from '../utils/tradingMath';

interface MonthlyCalendarTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onUpdateAccount: (
    accountId: string,
    patch: Partial<{
      dailyTargetPercent: number;
      dailyTargetMinPercent: number;
      dailyTargetMaxPercent: number;
      monthlyTargetPercent: number;
      monthlyTargetMinPercent: number;
      monthlyTargetMaxPercent: number;
      dailyInterestMode: InterestMode;
      monthlyInterestMode: InterestMode;
      monthlyTradingDays: number;
      autoTradingDays: boolean;
      includeWeekends: boolean;
    }>
  ) => Promise<void>;
  onOpenLogTrade: (dateStr: string) => void;
}

export const MonthlyCalendarTab: React.FC<MonthlyCalendarTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onUpdateAccount,
  onOpenLogTrade,
}) => {
  const copy = t(language);
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [monthIdx, setMonthIdx] = useState(now.getMonth());
  const [viewMode, setViewMode] = useState<'calendar' | 'table'>('calendar');
  const [capitalBasis, setCapitalBasis] = useState<'opening' | 'current' | 'custom'>('opening');
  const [customCapitalStr, setCustomCapitalStr] = useState(String(account.openingBalance));

  const dRange = getDailyTargetRange(account);
  const mRange = getMonthlyTargetRange(account);

  const [dailyMinInput, setDailyMinInput] = useState(String(dRange.minPct));
  const [dailyMaxInput, setDailyMaxInput] = useState(String(dRange.maxPct));
  const [monthlyMinInput, setMonthlyMinInput] = useState(String(mRange.minPct));
  const [monthlyMaxInput, setMonthlyMaxInput] = useState(String(mRange.maxPct));
  const [tradingDaysInput, setTradingDaysInput] = useState(String(account.monthlyTradingDays));

  const includeWeekends = Boolean(account.includeWeekends);
  const isAutoTradingDays = account.autoTradingDays !== false;

  React.useEffect(() => {
    const dr = getDailyTargetRange(account);
    const mr = getMonthlyTargetRange(account);
    setDailyMinInput(String(dr.minPct));
    setDailyMaxInput(String(dr.maxPct));
    setMonthlyMinInput(String(mr.minPct));
    setMonthlyMaxInput(String(mr.maxPct));
    setTradingDaysInput(String(account.monthlyTradingDays));
  }, [
    account.id,
    account.dailyTargetPercent,
    account.dailyTargetMinPercent,
    account.dailyTargetMaxPercent,
    account.monthlyTargetPercent,
    account.monthlyTargetMinPercent,
    account.monthlyTargetMaxPercent,
    account.monthlyTradingDays,
  ]);

  const autoDaysForViewedMonth = useMemo(
    () => countMonthTradingDays(year, monthIdx, includeWeekends),
    [year, monthIdx, includeWeekends]
  );

  const effectiveTradingDays = isAutoTradingDays
    ? autoDaysForViewedMonth
    : Math.min(31, Math.max(1, parseInt(tradingDaysInput, 10) || account.monthlyTradingDays || 22));

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const currentBalance = useMemo(
    () => computeCurrentBalance(account.openingBalance, accountTrades, accountCash),
    [account.openingBalance, accountTrades, accountCash]
  );

  const startCapital = useMemo(() => {
    if (capitalBasis === 'current') return Math.max(0, currentBalance);
    if (capitalBasis === 'custom') return Math.max(0, parseFloat(customCapitalStr) || 0);
    return Math.max(0, account.openingBalance);
  }, [capitalBasis, currentBalance, customCapitalStr, account.openingBalance]);

  const parsedDailyMin = Math.min(100, Math.max(0.01, parseFloat(dailyMinInput) || 0.5));
  const parsedDailyMax = Math.min(
    100,
    Math.max(parsedDailyMin, parseFloat(dailyMaxInput) || parsedDailyMin)
  );
  const parsedMonthlyMin = Math.min(10000, Math.max(0.01, parseFloat(monthlyMinInput) || 10));
  const parsedMonthlyMax = Math.min(
    10000,
    Math.max(parsedMonthlyMin, parseFloat(monthlyMaxInput) || parsedMonthlyMin)
  );

  const calendarData = useMemo(
    () =>
      generateMonthCalendarRows({
        year,
        monthZeroIndexed: monthIdx,
        startCapital,
        dailyTargetPercent: parsedDailyMin,
        mode: account.monthlyInterestMode,
        tradingDaysTarget: effectiveTradingDays,
        includeWeekends,
        rules: lotRules,
        stepAmount: lotStepAmount,
        stepIncrement: lotStepIncrement,
        trades: accountTrades,
      }),
    [
      year,
      monthIdx,
      startCapital,
      parsedDailyMin,
      account.monthlyInterestMode,
      effectiveTradingDays,
      includeWeekends,
      lotRules,
      lotStepAmount,
      lotStepIncrement,
      accountTrades,
    ]
  );

  const comparison = useMemo(() => {
    const activeDays = calendarData.rows.filter((r) => r.isTradingDay).length;
    const comp = simulateFixedDays(startCapital, parsedDailyMin, activeDays, 'compounding');
    const simp = simulateFixedDays(startCapital, parsedDailyMin, activeDays, 'simple');
    const compMax = simulateFixedDays(startCapital, parsedDailyMax, activeDays, 'compounding');
    const day1Min = round2(startCapital * (parsedDailyMin / 100));
    const day1Max = round2(startCapital * (parsedDailyMax / 100));
    return {
      activeDays,
      comp,
      simp,
      compMax,
      advantage: round2(comp.totalProfit - simp.totalProfit),
      day1Min,
      day1Max,
    };
  }, [calendarData.rows, startCapital, parsedDailyMin, parsedDailyMax]);

  const monthTitle = new Date(year, monthIdx, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const firstWeekdayOffset = useMemo(() => {
    const day = new Date(year, monthIdx, 1).getDay();
    return day === 0 ? 6 : day - 1;
  }, [year, monthIdx]);

  const shiftMonth = (delta: number) => {
    const next = new Date(year, monthIdx + delta, 1);
    setYear(next.getFullYear());
    setMonthIdx(next.getMonth());
  };

  const commitDailyRange = async (nextMin: number, nextMax: number) => {
    const minC = round2(Math.min(100, Math.max(0.01, nextMin)));
    const maxC = round2(Math.min(100, Math.max(minC, nextMax)));
    setDailyMinInput(String(minC));
    setDailyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      dailyTargetPercent: minC,
      dailyTargetMinPercent: minC,
      dailyTargetMaxPercent: maxC,
    });
  };

  const commitMonthlyRange = async (nextMin: number, nextMax: number) => {
    const minC = round2(Math.min(10000, Math.max(0.01, nextMin)));
    const maxC = round2(Math.min(10000, Math.max(minC, nextMax)));
    setMonthlyMinInput(String(minC));
    setMonthlyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      monthlyTargetPercent: minC,
      monthlyTargetMinPercent: minC,
      monthlyTargetMaxPercent: maxC,
    });
  };

  const commitTradingDays = async (val: number) => {
    const clamped = Math.round(Math.min(31, Math.max(1, val)));
    setTradingDaysInput(String(clamped));
    await onUpdateAccount(account.id, {
      autoTradingDays: false,
      monthlyTradingDays: clamped,
    });
  };

  const monthlyMinGoalUsd = round2(startCapital * (parsedMonthlyMin / 100));
  const monthlyMaxGoalUsd = round2(startCapital * (parsedMonthlyMax / 100));

  return (
    <div className="space-y-6">
      {/* Calculator Controls Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              {copy.monthCalendarTitle}
            </h2>
            <p className="text-xs text-slate-500">
              {language === 'gu'
                ? 'દરેક મહિનાના ટ્રેડિંગ દિવસ ઓટો ગણાય છે. દૈનિક & માસિક ટાર્ગેટ રેન્જ અને ચક્રવૃદ્ધિ/સાદા વ્યાજનું પ્લાનિંગ જુઓ.'
                : 'Auto-calculated month trading days with Daily & Monthly target ranges (e.g. 0.50%–1.50%) in Compounding or Simple Interest.'}
            </p>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'calendar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              {copy.calendarGrid}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              {copy.scheduleTable}
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
          {/* Capital Basis */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Starting Capital ($)
            </label>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'opening', label: 'Opening' },
                  { id: 'current', label: 'Current' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCapitalBasis(item.id)}
                  className={`rounded-md py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    capitalBasis === item.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {capitalBasis === 'custom' ? (
              <input
                type="number"
                min="1"
                step="0.01"
                value={customCapitalStr}
                onChange={(e) => setCustomCapitalStr(e.target.value)}
                className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
              />
            ) : (
              <p className="mt-2 font-mono text-sm font-semibold tabular-nums text-slate-900">
                {formatUsd(startCapital)} · {formatInr(startCapital, usdToInrRate)}
              </p>
            )}
          </div>

          {/* Daily & Monthly Target Ranges */}
          <div className="space-y-3">
            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  {copy.dailyTargetRange}
                </label>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-700">
                  {formatUsd(comparison.day1Min)}–{formatUsd(comparison.day1Max)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={dailyMinInput}
                  onChange={(e) => setDailyMinInput(e.target.value)}
                  onBlur={() =>
                    void commitDailyRange(
                      parseFloat(dailyMinInput) || 0.5,
                      parseFloat(dailyMaxInput) || 1.5
                    )
                  }
                  aria-label="Daily min target %"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-amber-600 focus:outline-none"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={dailyMaxInput}
                  onChange={(e) => setDailyMaxInput(e.target.value)}
                  onBlur={() =>
                    void commitDailyRange(
                      parseFloat(dailyMinInput) || 0.5,
                      parseFloat(dailyMaxInput) || 1.5
                    )
                  }
                  aria-label="Daily max target %"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums focus:border-amber-600 focus:outline-none"
                />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {[
                  { min: 0.5, max: 1.5 },
                  { min: 1, max: 2 },
                  { min: 2, max: 5 },
                ].map((preset) => (
                  <button
                    key={`${preset.min}-${preset.max}`}
                    type="button"
                    onClick={() => void commitDailyRange(preset.min, preset.max)}
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                      Math.abs(parsedDailyMin - preset.min) < 0.01 &&
                      Math.abs(parsedDailyMax - preset.max) < 0.01
                        ? 'border-amber-600 bg-amber-50 font-semibold text-amber-800'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset.min}%–{preset.max}%
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-2.5">
              <div className="mb-1 flex items-center justify-between">
                <label className="text-xs font-medium text-slate-700">
                  {copy.monthlyTargetRange}
                </label>
                <span className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700">
                  {formatUsd(monthlyMinGoalUsd)}–{formatUsd(monthlyMaxGoalUsd)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10000"
                  value={monthlyMinInput}
                  onChange={(e) => setMonthlyMinInput(e.target.value)}
                  onBlur={() =>
                    void commitMonthlyRange(
                      parseFloat(monthlyMinInput) || 10,
                      parseFloat(monthlyMaxInput) || 25
                    )
                  }
                  aria-label="Monthly min target %"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10000"
                  value={monthlyMaxInput}
                  onChange={(e) => setMonthlyMaxInput(e.target.value)}
                  onBlur={() =>
                    void commitMonthlyRange(
                      parseFloat(monthlyMinInput) || 10,
                      parseFloat(monthlyMaxInput) || 25
                    )
                  }
                  aria-label="Monthly max target %"
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1 font-mono text-xs tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Daily & Monthly Mode Controls */}
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {copy.dailyMode}
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => void onUpdateAccount(account.id, { dailyInterestMode: mode })}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      account.dailyInterestMode === mode
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'compounding' ? copy.compounding : copy.simpleInterest}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                {copy.monthlyMode}
              </label>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => void onUpdateAccount(account.id, { monthlyInterestMode: mode })}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      account.monthlyInterestMode === mode
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'compounding' ? copy.compounding : copy.simpleInterest}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Auto Month Trading Days & Weekend Inclusion */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-slate-700">{copy.tradingDays}</label>
              <span className="font-mono text-[11px] font-semibold text-indigo-700">
                {isAutoTradingDays
                  ? `Auto: ${autoDaysForViewedMonth}d (${monthTitle.slice(0, 3)})`
                  : `Manual: ${effectiveTradingDays}d`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min="1"
                max="31"
                disabled={isAutoTradingDays}
                value={isAutoTradingDays ? autoDaysForViewedMonth : tradingDaysInput}
                onChange={(e) => setTradingDaysInput(e.target.value)}
                onBlur={() => void commitTradingDays(parseInt(tradingDaysInput, 10) || 22)}
                className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
              />
              {!isAutoTradingDays && (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateAccount(account.id, {
                      autoTradingDays: true,
                      monthlyTradingDays: autoDaysForViewedMonth,
                    })
                  }
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                >
                  Use Auto ({autoDaysForViewedMonth}d)
                </button>
              )}
            </div>

            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isAutoTradingDays}
                onChange={(e) =>
                  void onUpdateAccount(account.id, {
                    autoTradingDays: e.target.checked,
                    monthlyTradingDays: e.target.checked
                      ? autoDaysForViewedMonth
                      : account.monthlyTradingDays,
                  })
                }
                className="h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>{copy.autoTradingDaysLabel}</span>
            </label>

            <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={includeWeekends}
                onChange={(e) => {
                  const nextWk = e.target.checked;
                  const nextAutoDays = countMonthTradingDays(year, monthIdx, nextWk);
                  void onUpdateAccount(account.id, {
                    includeWeekends: nextWk,
                    ...(isAutoTradingDays ? { monthlyTradingDays: nextAutoDays } : {}),
                  });
                }}
                className="h-4 w-4 rounded border-slate-300 text-amber-600"
              />
              <span>{copy.includeWeekends}</span>
            </label>
          </div>
        </div>
      </div>

      {/* Compounding vs Simple Interest Comparison Bar */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div
          className={`rounded-xl border p-5 ${
            account.monthlyInterestMode === 'compounding'
              ? 'border-emerald-400 bg-emerald-50/50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              {copy.compounding} ({comparison.activeDays}d @ {parsedDailyMin}%–{parsedDailyMax}%)
            </span>
            {account.monthlyInterestMode === 'compounding' && (
              <span className="font-semibold text-emerald-700">Active Plan</span>
            )}
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatUsd(comparison.comp.endBalance)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Up to {formatUsd(comparison.compMax.endBalance)} at {parsedDailyMax}%/d
          </div>
          <div className="mt-2 border-t border-slate-200/70 pt-2 font-mono text-xs font-semibold tabular-nums text-emerald-700">
            Profit: {formatUsd(comparison.comp.totalProfit, true)} (
            {formatInr(comparison.comp.totalProfit, usdToInrRate, true)}) · +{comparison.comp.growthPercent}%
          </div>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            account.monthlyInterestMode === 'simple'
              ? 'border-sky-400 bg-sky-50/50'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-medium text-slate-700">
              {copy.simpleInterest} ({comparison.activeDays} days)
            </span>
            {account.monthlyInterestMode === 'simple' && (
              <span className="font-semibold text-sky-700">Active Plan</span>
            )}
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatUsd(comparison.simp.endBalance)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            {formatInr(comparison.simp.endBalance, usdToInrRate)}
          </div>
          <div className="mt-2 border-t border-slate-200/70 pt-2 font-mono text-xs font-semibold tabular-nums text-emerald-700">
            Profit: {formatUsd(comparison.simp.totalProfit, true)} (
            {formatInr(comparison.simp.totalProfit, usdToInrRate, true)}) · +{comparison.simp.growthPercent}%
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <span className="text-xs font-medium text-amber-800">{copy.compoundingAdvantage}</span>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700">
            {formatUsd(comparison.advantage, true)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            {formatInr(comparison.advantage, usdToInrRate, true)}
          </div>
          <p className="mt-2 border-t border-amber-200/60 pt-2 text-xs text-slate-600">
            Monthly target range: {formatUsd(monthlyMinGoalUsd)} – {formatUsd(monthlyMaxGoalUsd)}
          </p>
        </div>
      </div>

      {/* Month Navigator + Calendar / Table */}
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h3 className="min-w-[160px] text-center font-display text-base font-bold text-slate-900">
              {monthTitle}
            </h3>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="font-mono text-xs text-slate-500 tabular-nums">
            <strong className="font-sans text-slate-900">
              {account.monthlyInterestMode === 'compounding'
                ? copy.compounding
                : copy.simpleInterest}
            </strong>{' '}
            · {comparison.activeDays} Trading Days · {parsedDailyMin}%–{parsedDailyMax}%/day
          </div>
        </div>

        {viewMode === 'calendar' ? (
          <div className="p-4 sm:p-6">
            <div className="mb-2 grid grid-cols-7 gap-2 text-center text-xs font-semibold text-slate-500">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
              {Array.from({ length: firstWeekdayOffset }).map((_, i) => (
                <div key={`empty_${i}`} className="hidden rounded-lg bg-slate-50/50 sm:block" />
              ))}

              {calendarData.rows.map((row) => {
                const hasTrades = row.actualTradeCount > 0;
                return (
                  <button
                    key={row.dateStr}
                    type="button"
                    onClick={() => onOpenLogTrade(row.dateStr)}
                    className={`group flex flex-col justify-between rounded-lg border p-2.5 text-left transition-colors hover:border-amber-500 focus-visible:outline-2 focus-visible:outline-amber-600 ${
                      hasTrades
                        ? row.actualPnl >= 0
                          ? 'border-emerald-300 bg-emerald-50/50'
                          : 'border-rose-300 bg-rose-50/50'
                        : row.isTradingDay
                          ? 'border-slate-200 bg-white'
                          : 'border-slate-100 bg-slate-50/70 opacity-75'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span className="font-mono text-xs font-bold tabular-nums text-slate-900">
                        {row.dayOfMonth}{' '}
                        <span className="font-sans font-normal text-slate-400 sm:hidden">
                          {row.weekdayLabel}
                        </span>
                      </span>
                      <span className="font-mono text-[10px] tabular-nums text-slate-500">
                        {formatLot(row.allowedLot)}L
                      </span>
                    </div>

                    {row.isTradingDay ? (
                      <div className="mt-2 space-y-0.5">
                        <div className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
                          {formatUsd(row.targetProfit, true)}
                        </div>
                        <div className="font-mono text-[10px] tabular-nums text-slate-500">
                          {formatInr(row.targetProfit, usdToInrRate, true)}
                        </div>
                        <div className="pt-1 font-mono text-[10px] tabular-nums text-slate-600">
                          Bal: {formatUsd(row.endBalance)}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 text-[11px] text-slate-400">Rest / Off</div>
                    )}

                    {hasTrades && (
                      <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 pt-1.5">
                        <span
                          className={`font-mono text-[11px] font-bold tabular-nums ${
                            row.actualPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          Act: {formatUsd(row.actualPnl, true)}
                        </span>
                        {(row.hasHighRiskTrade || row.hasOvertrade) && (
                          <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                        )}
                        {!row.hasHighRiskTrade && !row.hasOvertrade && row.hasRiskyTrade && (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        )}
                      </div>
                    )}

                    {!hasTrades && (
                      <div className="mt-1.5 hidden items-center gap-1 text-[10px] font-medium text-amber-700 group-hover:flex">
                        <Plus className="h-3 w-3" /> Log
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Day</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Start Balance</th>
                  <th className="px-4 py-3 text-right">Min Target ($ / ₹)</th>
                  <th className="px-4 py-3 text-right">Projected End ($ / ₹)</th>
                  <th className="px-4 py-3 text-right">Allowed Lot</th>
                  <th className="px-6 py-3 text-right">Actual Logged P/L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calendarData.rows
                  .filter((r) => r.isTradingDay)
                  .map((row) => (
                    <tr
                      key={row.dateStr}
                      onClick={() => onOpenLogTrade(row.dateStr)}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="px-6 py-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900">
                        Day {row.dayIndex}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs tabular-nums text-slate-600">
                        {row.dateStr} ({row.weekdayLabel})
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                        {formatUsd(row.startBalance)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-emerald-700">
                          {formatUsd(row.targetProfit, true)}
                        </span>
                        <span className="ml-1.5 text-slate-500">
                          ({formatInr(row.targetProfit, usdToInrRate, true)})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                        <span className="font-semibold text-slate-900">
                          {formatUsd(row.endBalance)}
                        </span>
                        <span className="ml-1.5 text-slate-500">
                          ({formatInr(row.endBalance, usdToInrRate)})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-medium tabular-nums text-amber-800">
                        {formatLot(row.allowedLot)}
                      </td>
                      <td className="px-6 py-2.5 text-right font-mono text-xs tabular-nums">
                        {row.actualTradeCount > 0 ? (
                          <span
                            className={`font-semibold ${
                              row.actualPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                            }`}
                          >
                            {formatUsd(row.actualPnl, true)} ({row.actualTradeCount}x)
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
