import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  PlusCircle,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  BrokerAccount,
  CashTransaction,
  CashTxType,
  Language,
  LotRuleTier,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  computeCurrentBalance,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';

interface FundsTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onCreateCashTx: (payload: {
    accountId: string;
    type: CashTxType;
    amountUsd: number;
    amountInr: number;
    effectiveRate: number;
    txDate: string;
    method: string;
    notes: string;
  }) => Promise<void>;
  onDeleteCashTx: (txId: string) => Promise<void>;
}

const PAYMENT_METHODS = [
  'UPI',
  'Bank Transfer',
  'USDT (TRC20)',
  'Broker Internal',
  'Debit / Credit Card',
  'Other',
];

export const FundsTab: React.FC<FundsTabProps> = ({
  account,
  trades,
  cashTransactions,
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onCreateCashTx,
  onDeleteCashTx,
}) => {
  const copy = t(language);
  const [txType, setTxType] = useState<CashTxType>('deposit');
  const [txDate, setTxDate] = useState(getLocalDateStr());
  const [amountStr, setAmountStr] = useState('500.00');
  const [amountInrStr, setAmountInrStr] = useState(() => (500 * usdToInrRate).toFixed(2));
  const [method, setMethod] = useState('UPI');
  const [notes, setNotes] = useState('');
  const [filterType, setFilterType] = useState<'all' | CashTxType>('all');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const formatDirectInr = (val: number, showPlus: boolean = false) => {
    const abs = Math.abs(val);
    const formatted = abs.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    if (val < 0) return `-₹${formatted}`;
    if (showPlus && val > 0) return `+₹${formatted}`;
    return `₹${formatted}`;
  };

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () =>
      cashTransactions
        .filter((tx) => tx.accountId === account.id)
        .sort((a, b) => b.txDate.localeCompare(a.txDate)),
    [cashTransactions, account.id]
  );

  const summary = useMemo(() => {
    const deposits = accountCash.filter((c) => c.type === 'deposit');
    const withdrawals = accountCash.filter((c) => c.type === 'withdrawal');

    const totalDeposits = round2(deposits.reduce((s, c) => s + c.amountUsd, 0));
    const totalDepositsInr = round2(
      deposits.reduce(
        (s, c) => s + (c.amountInr && c.amountInr > 0 ? c.amountInr : c.amountUsd * usdToInrRate),
        0
      )
    );
    const totalWithdrawals = round2(withdrawals.reduce((s, c) => s + c.amountUsd, 0));
    const totalWithdrawalsInr = round2(
      withdrawals.reduce(
        (s, c) => s + (c.amountInr && c.amountInr > 0 ? c.amountInr : c.amountUsd * usdToInrRate),
        0
      )
    );

    const netCashflow = round2(totalDeposits - totalWithdrawals);
    const netCashflowInr = round2(totalDepositsInr - totalWithdrawalsInr);
    const currentBalance = computeCurrentBalance(
      account.openingBalance,
      accountTrades,
      accountCash
    );
    const lotInfo = resolveAllowedLot(currentBalance, lotRules, lotStepAmount, lotStepIncrement);
    return {
      totalDeposits,
      totalDepositsInr,
      totalWithdrawals,
      totalWithdrawalsInr,
      netCashflow,
      netCashflowInr,
      currentBalance,
      lotInfo,
      depositCount: deposits.length,
      withdrawalCount: withdrawals.length,
    };
  }, [account, accountCash, accountTrades, lotRules, lotStepAmount, lotStepIncrement, usdToInrRate]);

  const filteredTx = useMemo(() => {
    if (filterType === 'all') return accountCash;
    return accountCash.filter((c) => c.type === filterType);
  }, [accountCash, filterType]);

  const parsedAmount = Math.abs(parseFloat(amountStr) || 0);
  const parsedAmountInr = Math.abs(parseFloat(amountInrStr) || 0);
  const liveEffectiveRate =
    parsedAmount > 0 && parsedAmountInr > 0 ? round2(parsedAmountInr / parsedAmount) : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setErrorMsg(
        language === 'gu' ? 'માન્ય USD ($) રકમ દાખલ કરો.' : 'Enter a valid USD ($) amount greater than 0.'
      );
      return;
    }
    if (!Number.isFinite(parsedAmountInr) || parsedAmountInr <= 0) {
      setErrorMsg(
        language === 'gu'
          ? 'કૃપા કરીને રૂપિયા (₹ INR) ની રકમ ફરજિયાત દાખલ કરો.'
          : 'Please enter the exact INR (₹) amount received or paid (mandatory).'
      );
      return;
    }

    const effectiveRate = round2(parsedAmountInr / parsedAmount);

    setSubmitting(true);
    setErrorMsg('');
    try {
      await onCreateCashTx({
        accountId: account.id,
        type: txType,
        amountUsd: round2(parsedAmount),
        amountInr: round2(parsedAmountInr),
        effectiveRate,
        txDate,
        method,
        notes,
      });
      setAmountStr('');
      setAmountInrStr('');
      setNotes('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteCashTx(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-semibold text-slate-500">{copy.openingBalance}</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatUsd(account.openingBalance)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
            {formatInr(account.openingBalance, usdToInrRate)}
          </div>
        </div>

        <div className="rounded-xl border border-emerald-300 bg-emerald-50/70 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-900">
              {language === 'gu' ? 'કુલ જમા ફંડ (+)' : 'Total Funds Added (+)'}
            </span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-800">
            {formatUsd(summary.totalDeposits, true)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-emerald-700">
            {formatDirectInr(summary.totalDepositsInr, true)} · {summary.depositCount} entries
          </div>
        </div>

        <div className="rounded-xl border border-red-300 bg-red-50/70 p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-red-900">
              {language === 'gu' ? 'કુલ ઉપાડ (-)' : 'Total Withdrawals (-)'}
            </span>
            <ArrowUpRight className="h-4 w-4 text-red-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-red-700">
            {formatUsd(-summary.totalWithdrawals)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-red-700">
            {formatDirectInr(-summary.totalWithdrawalsInr)} · {summary.withdrawalCount} entries
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-600">{copy.currentBalance}</span>
            <Wallet className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatUsd(summary.currentBalance)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-500">
            {formatInr(summary.currentBalance, usdToInrRate)} · Allowed:{' '}
            <strong className="text-slate-900">{formatLot(summary.lotInfo.allowedLot)} Lot</strong>
          </div>
        </div>
      </div>

      {/* Form + History Ledger */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Add Fund / Withdraw Form */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h2 className="text-base font-semibold text-slate-900">
            {language === 'gu'
              ? `ફંડ ઉમેરો અને ઉપાડ નોંધો — ${account.accountLabel}`
              : `Add Fund & Withdrawal — ${account.accountLabel}`}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {language === 'gu'
              ? 'તમામ ડિપોઝિટ અને ઉપાડની એન્ટ્રી તરત જ તમારા ચાલુ બેલેન્સ અને માન્ય XAUUSD લોટમાં અપડેટ થાય છે.'
              : 'Every deposit or withdrawal automatically adjusts your Current Balance and allowed XAUUSD Lot tier.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {/* Deposit vs Withdrawal Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTxType('deposit')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  txType === 'deposit'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowDownLeft className="h-3.5 w-3.5" />
                {copy.addFundLabel}
              </button>
              <button
                type="button"
                onClick={() => setTxType('withdrawal')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  txType === 'withdrawal'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
                {copy.withdrawLabel}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.fundsUsdLabel}
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-500">
                    $
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="100000000"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="e.g. 500"
                    required
                    className="w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    {copy.fundsInrLabel}
                  </label>
                  {parsedAmount > 0 && (
                    <button
                      type="button"
                      onClick={() => setAmountInrStr((parsedAmount * usdToInrRate).toFixed(2))}
                      className="text-[11px] font-semibold text-amber-700 hover:underline"
                    >
                      @ ₹{usdToInrRate.toFixed(2)}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-slate-500">
                    ₹
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    max="10000000000"
                    value={amountInrStr}
                    onChange={(e) => setAmountInrStr(e.target.value)}
                    placeholder="e.g. 46000"
                    required
                    className="w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Live Effective Rate Display */}
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-amber-950">{copy.fundsEffectiveRate}:</span>
                <span className="font-mono text-sm font-bold tabular-nums text-amber-900">
                  {liveEffectiveRate > 0 ? `$1 = ₹${liveEffectiveRate.toFixed(2)}` : '—'}
                </span>
              </div>
              {liveEffectiveRate > 0 && (
                <p className="mt-1 text-[11px] font-mono tabular-nums text-amber-800">
                  {language === 'gu'
                    ? `${formatUsd(parsedAmount)} ના ${formatDirectInr(parsedAmountInr)} → ૧ ડોલર નો ભાવ ₹${liveEffectiveRate.toFixed(2)} થાય છે.`
                    : `${formatUsd(parsedAmount)} ↔ ${formatDirectInr(parsedAmountInr)} = ₹${liveEffectiveRate.toFixed(2)} per $1`}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {copy.date}
              </label>
              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {language === 'gu' ? 'પેમેન્ટ માધ્યમ' : 'Payment Method'}
              </label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-amber-600 focus:outline-none"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                {copy.notes}
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={
                  txType === 'deposit'
                    ? 'e.g. Added capital for 0.02 lot tier'
                    : 'e.g. Monthly profit withdrawal to bank'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
              />
            </div>

            {errorMsg && <p className="text-xs font-medium text-red-600">{errorMsg}</p>}

            <button
              type="submit"
              disabled={submitting}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
                txType === 'deposit'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              <PlusCircle className="h-4 w-4" />
              {submitting
                ? '...'
                : txType === 'deposit'
                  ? `${copy.addFundLabel} ${formatUsd(parsedAmount)}`
                  : `${copy.withdrawLabel} ${formatUsd(parsedAmount)}`}
            </button>
          </form>
        </div>

        {/* Transaction History Table */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                {language === 'gu'
                  ? 'ફંડ અને ઉપાડનો સંપૂર્ણ રેકોર્ડ'
                  : 'Deposit & Withdrawal History'}
              </h3>
              <p className="font-mono text-xs tabular-nums text-slate-500">
                Net Cashflow:{' '}
                <strong
                  className={
                    summary.netCashflow >= 0 ? 'text-emerald-700' : 'text-red-600'
                  }
                >
                  {formatUsd(summary.netCashflow, true)} (
                  {formatDirectInr(summary.netCashflowInr, true)})
                </strong>
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: `All (${accountCash.length})` },
                  { id: 'deposit', label: `Added (${summary.depositCount})` },
                  { id: 'withdrawal', label: `Withdraw (${summary.withdrawalCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterType(tab.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    filterType === tab.id
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTx.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm font-semibold text-slate-900">
                {language === 'gu'
                  ? 'હજી સુધી કોઈ ફંડ કે ઉપાડની એન્ટ્રી નથી'
                  : 'No fund deposits or withdrawals recorded yet'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {language === 'gu'
                  ? 'ડાબી બાજુના ફોર્મમાંથી ફંડ ઉમેરો અથવા ઉપાડની એન્ટ્રી કરો.'
                  : 'Use the form to add capital or log a profit withdrawal for this broker account.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-6 py-3">{copy.date}</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Method</th>
                    <th className="px-4 py-3">{copy.notes}</th>
                    <th className="px-4 py-3 text-right">Amount ($ / ₹) &amp; Rate</th>
                    <th className="px-6 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTx.map((tx) => {
                    const isDeposit = tx.type === 'deposit';
                    const signedAmt = isDeposit ? tx.amountUsd : -tx.amountUsd;
                    const actualInr =
                      tx.amountInr && tx.amountInr > 0
                        ? tx.amountInr
                        : round2(tx.amountUsd * usdToInrRate);
                    const signedInr = isDeposit ? actualInr : -actualInr;
                    const rateUsed =
                      tx.effectiveRate && tx.effectiveRate > 0
                        ? tx.effectiveRate
                        : round2(actualInr / Math.max(0.01, tx.amountUsd));

                    return (
                      <tr
                        key={tx.id}
                        className={
                          isDeposit
                            ? 'bg-emerald-50/40 hover:bg-emerald-50/70'
                            : 'bg-red-50/40 hover:bg-red-50/70'
                        }
                      >
                        <td className="px-6 py-3 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                          {tx.txDate}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                          {isDeposit ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700">
                              <ArrowDownLeft className="h-3.5 w-3.5" /> Add Fund
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700">
                              <ArrowUpRight className="h-3.5 w-3.5" /> Withdrawal
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                          {tx.method}
                        </td>
                        <td className="max-w-[180px] truncate px-4 py-3 text-xs text-slate-600">
                          {tx.notes || '—'}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div
                            className={`font-mono text-xs font-bold tabular-nums ${
                              isDeposit ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatUsd(signedAmt, true)}
                          </div>
                          <div className="font-mono text-[11px] font-medium tabular-nums text-slate-700">
                            {formatDirectInr(signedInr, true)}
                          </div>
                          <div className="mt-0.5 inline-block rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-900">
                            $1 = ₹{rateUsed.toFixed(2)}
                          </div>
                        </td>
                        <td className="px-6 py-3 text-right">
                          <button
                            type="button"
                            disabled={deletingId === tx.id}
                            onClick={() => void handleDelete(tx.id)}
                            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-100 hover:text-red-700 disabled:opacity-40"
                            aria-label="Delete cash transaction"
                          >
                            <Trash2 className="h-4 w-4" />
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
    </div>
  );
};
