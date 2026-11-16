import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import aiAdvisorImg from '../assets/images/ai_advisor_graphic_1794831487751.jpg';
import { AiLotRulesAdvice, BrokerAccount, Language, LotRuleTier } from '../types';
import { t } from '../utils/i18n';
import { loadCustomTradingPairs, mergeTradingPairs } from '../utils/tradingPairs';
import { formatInr, formatLot, formatUsd, resolveAllowedLot, round2 } from '../utils/tradingMath';

interface LotRulesTabProps {
  account?: BrokerAccount;
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onCreateRule: (input: {
    minBalance: number;
    maxBalance: number;
    lotSize: number;
    sortOrder: number;
  }) => Promise<void>;
  onUpdateRule: (
    ruleId: string,
    patch: { minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }
  ) => Promise<void>;
  onDeleteRule: (ruleId: string) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  onUpdateScaling: (stepAmount: number, stepIncrement: number) => Promise<void>;
}

function buildLocalLotAdvice(params: {
  capitalUsd: number;
  usdToInrRate: number;
  pair: string;
  dailyPct: number;
  monthlyPct: number;
  allowedLot: number;
  stepAmount: number;
  stepIncrement: number;
  language: Language;
}): AiLotRulesAdvice {
  const { capitalUsd, usdToInrRate, pair, dailyPct, monthlyPct, allowedLot, stepAmount, stepIncrement, language } =
    params;
  const dailyUsd = round2(capitalUsd * (dailyPct / 100));
  const monthlyUsd = round2(capitalUsd * (monthlyPct / 100));
  const fivePctMaxLoss = round2(capitalUsd * 0.05);
  const safeBase = Math.max(100, Math.round(capitalUsd));

  const suggestedTiers = Array.from({ length: 5 }).map((_, i) => {
    const minBalance = i === 0 ? 1 : i * Math.max(300, Math.round(stepAmount));
    const maxBalance = (i + 1) * Math.max(300, Math.round(stepAmount)) - 1;
    const lotSize = round2(0.01 + i * Math.max(0.01, stepIncrement));
    return { minBalance, maxBalance, lotSize };
  });

  if (language === 'gu') {
    return {
      recommendedLotSummary: `${formatUsd(capitalUsd)} (${formatInr(capitalUsd, usdToInrRate)}) મૂડી માટે ${pair} માં માન્ય સુરક્ષિત લોટ સાઇઝ ${formatLot(allowedLot)} Lot છે. 0.01 વધારે લેવો રિસ્કી અને +0.02 કે વધુ હાઈ-રિસ્ક ગણાશે.`,
      minimumXauusdStart: `XAUUSD (Gold) Standard એકાઉન્ટમાં 0.01 માઇક્રો લોટથી સુરક્ષિત શરૂઆત માટે ઓછામાં ઓછા $100 થી $300 (${formatInr(100, usdToInrRate)} – ${formatInr(300, usdToInrRate)}) જરૂરી છે. Cent એકાઉન્ટમાં $20 થી $50 થી પણ શીખી શકાય છે.`,
      howToTrade: [
        `એક સમયે ફક્ત 1 થી 2 ખુલ્લા ટ્રેડ રાખો અને ${formatLot(allowedLot)} Lot થી વધારે પોઝિશન ન લો.`,
        'દરેક ટ્રેડમાં અગાઉથી Stop-Loss (SL) લગાવો જેથી 1 ટ્રેડમાં 1%–2% થી વધુ નુકસાન ન જાય.',
        'હાઈ-ઇમ્પેક્ટ ન્યૂઝ (CPI / NFP / FOMC) સમયે સ્પ્રેડ વધે ત્યારે XAUUSD એન્ટ્રી ટાળો.',
      ],
      dailyMonthlyGoalPlan: [
        `દૈનિક ટાર્ગેટ (${dailyPct}%): રોજના ${formatUsd(dailyUsd)} (${formatInr(dailyUsd, usdToInrRate)}) — પૂરો થતા ટ્રેડિંગ બંધ કરો.`,
        `માસિક ટાર્ગેટ (${monthlyPct}%): મહિને ${formatUsd(monthlyUsd)} (${formatInr(monthlyUsd, usdToInrRate)}) સુરક્ષિત રીતે હાંસલ કરવા માટે 20–22 ટ્રેડિંગ દિવસો પર ફોકસ રાખો.`,
      ],
      precautions: [
        `દિવસનું મહત્તમ નુકસાન 5% (${formatUsd(-fivePctMaxLoss)}) સુધી સીમિત રાખો — તેનાથી વધુ નુકસાન રિસ્કી દિવસ ગણાય.`,
        'રોજનો ટાર્ગેટ પૂરો થયા પછી ફરી ટ્રેડ (Overtrading) કે બદલાનું ટ્રેડિંગ (Revenge Trading) ન કરો.',
        `જ્યારે બેલેન્સ ${formatUsd(safeBase + stepAmount)} પર પહોંચે ત્યારે જ આગળનો લોટ ટાયર અનલોક કરો.`,
      ],
      withdrawalTiming: [
        'જ્યારે એકાઉન્ટમાં કુલ 10%–20% ચોખ્ખો નફો ભેગો થાય ત્યારે નફાના 50% ઉપાડીને બાકીના 50% થી બેલેન્સ વધારો.',
        'દર શુક્રવારે કે મહિનાના અંતે સુરક્ષિત નફો બેંક / UPI માં વિડ્રો કરવાથી મૂડી સુરક્ષિત રહે છે.',
      ],
      suggestedTiers,
      source: 'local',
    };
  }

  return {
    recommendedLotSummary: `For ${formatUsd(capitalUsd)} (${formatInr(capitalUsd, usdToInrRate)}) on ${pair}, your rule-safe lot size is ${formatLot(allowedLot)} Lot. Taking +0.01 above this is Risky, and +0.02+ is High-Risk.`,
    minimumXauusdStart: `To start XAUUSD Gold safely on a Standard account (0.01 micro lot), keep at least $100–$300 (${formatInr(100, usdToInrRate)} – ${formatInr(300, usdToInrRate)}). For smaller $20–$50 practice, use a Cent account.`,
    howToTrade: [
      `Limit exposure to 1–2 concurrent positions totaling ≤ ${formatLot(allowedLot)} Lot.`,
      'Always set a hard Stop-Loss risking 1%–2% per setup before entry.',
      'Avoid entering XAUUSD during extreme spread spikes around CPI, NFP, or FOMC releases.',
    ],
    dailyMonthlyGoalPlan: [
      `Daily Goal (${dailyPct}%): Aim for ${formatUsd(dailyUsd)} (${formatInr(dailyUsd, usdToInrRate)}) and stop trading immediately once reached.`,
      `Monthly Goal (${monthlyPct}%): Target ${formatUsd(monthlyUsd)} (${formatInr(monthlyUsd, usdToInrRate)}) over 20–22 disciplined trading days.`,
    ],
    precautions: [
      `Enforce a strict 5% daily loss circuit breaker (-${formatUsd(fivePctMaxLoss)}) — stop for the day if hit.`,
      'Never overtrade after meeting your daily goal or double lot size to recover a loss.',
      `Only step up your lot tier once equity stays sustainably above ${formatUsd(safeBase + stepAmount)}.`,
    ],
    withdrawalTiming: [
      'Withdraw 40%–50% of net profits every 10%–20% account gain or at month-end.',
      'Lock profits into your bank/wallet first while leaving compounding buffer inside the broker account.',
    ],
    suggestedTiers,
    source: 'local',
  };
}

export const LotRulesTab: React.FC<LotRulesTabProps> = ({
  account,
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onCreateRule,
  onUpdateRule,
  onDeleteRule,
  onResetDefaults,
  onUpdateScaling,
}) => {
  const copy = t(language);
  const [editingDrafts, setEditingDrafts] = useState<
    Record<string, { min: string; max: string; lot: string }>
  >({});
  const [newMin, setNewMin] = useState('1300');
  const [newMax, setNewMax] = useState('1599');
  const [newLot, setNewLot] = useState('0.05');
  const [advisorImgFailed, setAdvisorImgFailed] = useState(false);
  const [stepAmountInput, setStepAmountInput] = useState(String(lotStepAmount));
  const [stepIncInput, setStepIncInput] = useState(String(lotStepIncrement));
  const [simBalanceInput, setSimBalanceInput] = useState('350');
  const [busy, setBusy] = useState(false);

  // AI Lot & Capital Strategy Advisor State
  const [advisorCapitalInput, setAdvisorCapitalInput] = useState(
    account ? String(account.openingBalance) : '300'
  );
  const [advisorPair, setAdvisorPair] = useState('XAUUSD');
  const [aiAdvice, setAiAdvice] = useState<AiLotRulesAdvice | null>(null);
  const [aiAdviceLoading, setAiAdviceLoading] = useState(false);
  const [aiAdviceError, setAiAdviceError] = useState('');
  const [tiersAppliedMsg, setTiersAppliedMsg] = useState('');

  const availablePairs = useMemo(() => mergeTradingPairs(loadCustomTradingPairs()), []);

  React.useEffect(() => {
    setStepAmountInput(String(lotStepAmount));
    setStepIncInput(String(lotStepIncrement));
  }, [lotStepAmount, lotStepIncrement]);

  React.useEffect(() => {
    setAiAdvice(null);
    setAiAdviceError('');
  }, [language]);

  const sortedRules = useMemo(
    () => [...lotRules].sort((a, b) => a.minBalance - b.minBalance),
    [lotRules]
  );

  // Preview next 6 incremental tiers above top defined tier
  const autoScalePreview = useMemo(() => {
    const topMax = sortedRules.length > 0 ? sortedRules[sortedRules.length - 1].maxBalance : 0;
    const topLot = sortedRules.length > 0 ? sortedRules[sortedRules.length - 1].lotSize : 0;
    const stepAmt = Math.max(1, parseFloat(stepAmountInput) || lotStepAmount);
    const stepInc = Math.max(0.01, parseFloat(stepIncInput) || lotStepIncrement);

    return Array.from({ length: 6 }).map((_, idx) => {
      const minB = topMax + idx * stepAmt + 1;
      const maxB = topMax + (idx + 1) * stepAmt;
      const lot = round2(topLot + (idx + 1) * stepInc);
      return { minB, maxB, lot };
    });
  }, [sortedRules, stepAmountInput, stepIncInput, lotStepAmount, lotStepIncrement]);

  const simResult = useMemo(() => {
    const bal = Math.max(0, parseFloat(simBalanceInput) || 0);
    return resolveAllowedLot(
      bal,
      sortedRules,
      parseFloat(stepAmountInput) || lotStepAmount,
      parseFloat(stepIncInput) || lotStepIncrement
    );
  }, [simBalanceInput, sortedRules, stepAmountInput, stepIncInput, lotStepAmount, lotStepIncrement]);

  const getDraft = (rule: LotRuleTier) =>
    editingDrafts[rule.id] || {
      min: String(rule.minBalance),
      max: String(rule.maxBalance),
      lot: String(rule.lotSize),
    };

  const setDraftField = (rule: LotRuleTier, field: 'min' | 'max' | 'lot', value: string) => {
    const current = getDraft(rule);
    setEditingDrafts((prev) => ({
      ...prev,
      [rule.id]: { ...current, [field]: value },
    }));
  };

  const handleSaveTier = async (rule: LotRuleTier) => {
    const d = getDraft(rule);
    const minB = Math.max(0, parseFloat(d.min) || 0);
    const maxB = Math.max(minB, parseFloat(d.max) || minB);
    const lot = Math.max(0.01, parseFloat(d.lot) || 0.01);
    setBusy(true);
    try {
      await onUpdateRule(rule.id, {
        minBalance: minB,
        maxBalance: maxB,
        lotSize: lot,
        sortOrder: rule.sortOrder,
      });
      setEditingDrafts((prev) => {
        const next = { ...prev };
        delete next[rule.id];
        return next;
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddTier = async (e: React.FormEvent) => {
    e.preventDefault();
    const minB = Math.max(0, parseFloat(newMin) || 0);
    const maxB = Math.max(minB, parseFloat(newMax) || minB);
    const lot = Math.max(0.01, parseFloat(newLot) || 0.01);
    setBusy(true);
    try {
      await onCreateRule({
        minBalance: minB,
        maxBalance: maxB,
        lotSize: lot,
        sortOrder: sortedRules.length + 1,
      });
      setNewMin(String(maxB + 1));
      setNewMax(String(maxB + (parseFloat(stepAmountInput) || 300)));
      setNewLot(String(round2(lot + (parseFloat(stepIncInput) || 0.01))));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveScaling = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onUpdateScaling(
        Math.max(1, parseFloat(stepAmountInput) || 300),
        Math.max(0.01, parseFloat(stepIncInput) || 0.01)
      );
    } finally {
      setBusy(false);
    }
  };

  const handleResetDefaults = async () => {
    setBusy(true);
    try {
      await onResetDefaults();
      setEditingDrafts({});
    } finally {
      setBusy(false);
    }
  };

  const advisorCapital = Math.max(1, parseFloat(advisorCapitalInput) || 100);
  const advisorLotInfo = useMemo(
    () =>
      resolveAllowedLot(
        advisorCapital,
        sortedRules,
        parseFloat(stepAmountInput) || lotStepAmount,
        parseFloat(stepIncInput) || lotStepIncrement
      ),
    [advisorCapital, sortedRules, stepAmountInput, stepIncInput, lotStepAmount, lotStepIncrement]
  );

  const localAdviceFallback = useMemo(
    () =>
      buildLocalLotAdvice({
        capitalUsd: advisorCapital,
        usdToInrRate,
        pair: advisorPair,
        dailyPct: account?.dailyTargetPercent ?? 1.0,
        monthlyPct: account?.monthlyTargetPercent ?? 15,
        allowedLot: advisorLotInfo.allowedLot,
        stepAmount: parseFloat(stepAmountInput) || lotStepAmount,
        stepIncrement: parseFloat(stepIncInput) || lotStepIncrement,
        language,
      }),
    [
      advisorCapital,
      usdToInrRate,
      advisorPair,
      account?.dailyTargetPercent,
      account?.monthlyTargetPercent,
      advisorLotInfo.allowedLot,
      stepAmountInput,
      stepIncInput,
      lotStepAmount,
      lotStepIncrement,
      language,
    ]
  );

  const activeAdvice = aiAdvice || localAdviceFallback;

  const handleFetchAiAdvice = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiAdviceLoading(true);
    setAiAdviceError('');
    setTiersAppliedMsg('');
    try {
      const res = await fetch('/api/ai/lot-rules-advisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          capitalUsd: advisorCapital,
          usdToInrRate,
          pair: advisorPair,
          currentRules: sortedRules.map((r) => ({
            minBalance: r.minBalance,
            maxBalance: r.maxBalance,
            lotSize: r.lotSize,
          })),
          dailyTargetPercent: account?.dailyTargetPercent ?? 1.0,
          monthlyTargetPercent: account?.monthlyTargetPercent ?? 15,
          interestMode: account?.dailyInterestMode ?? 'compounding',
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as AiLotRulesAdvice & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'AI Lot Rules advisor unavailable.');
      }
      setAiAdvice(data);
    } catch (err) {
      setAiAdviceError(err instanceof Error ? err.message : 'Unable to reach AI advisor.');
    } finally {
      setAiAdviceLoading(false);
    }
  };

  const handleApplySuggestedTiers = async () => {
    const tiers = activeAdvice.suggestedTiers;
    if (!tiers || tiers.length === 0) return;
    setBusy(true);
    setTiersAppliedMsg('');
    try {
      const cleanTiers = [...tiers]
        .map((tier, idx) => ({
          minBalance: Math.max(0, Math.round(tier.minBalance)),
          maxBalance: Math.max(Math.round(tier.minBalance), Math.round(tier.maxBalance)),
          lotSize: Math.max(0.01, round2(tier.lotSize)),
          sortOrder: idx + 1,
        }))
        .sort((a, b) => a.minBalance - b.minBalance);

      // Update overlapping existing rules, create extra, delete excess
      for (let i = 0; i < cleanTiers.length; i++) {
        const tItem = cleanTiers[i];
        if (i < sortedRules.length) {
          await onUpdateRule(sortedRules[i].id, tItem);
        } else {
          await onCreateRule(tItem);
        }
      }
      if (sortedRules.length > cleanTiers.length) {
        for (let i = cleanTiers.length; i < sortedRules.length; i++) {
          await onDeleteRule(sortedRules[i].id);
        }
      }
      setEditingDrafts({});
      setTiersAppliedMsg(
        language === 'gu'
          ? 'AI સૂચવેલા લોટ નિયમો સફળતાપૂર્વક અપડેટ થઈ ગયા!'
          : 'Suggested lot brackets applied to your account rules!'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{copy.lotRulesTitle}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{copy.lotRulesSubtitle}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleResetDefaults()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {copy.resetDefaultRules}
        </button>
      </div>

      {/* AI Lot Rules & Capital Strategy Advisor */}
      <div className="rounded-xl border border-amber-300 bg-amber-50/40 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-amber-300 bg-slate-900 text-amber-400">
              {!advisorImgFailed ? (
                <img
                  src={aiAdvisorImg}
                  alt="AI lot advisor visual"
                  referrerPolicy="no-referrer"
                  onError={() => setAdvisorImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Sparkles className="h-5 w-5" />
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-display text-base font-bold text-slate-900">
                  {copy.aiLotAdvisorTitle}
                </h3>
                <span className="font-mono text-[11px] font-semibold text-amber-800">
                  · {activeAdvice.source === 'ai' ? 'Gemini AI' : 'Instant Plan'}
                </span>
              </div>
              <p className="mt-0.5 max-w-2xl text-xs text-slate-600">{copy.aiLotAdvisorDesc}</p>
            </div>
          </div>

          <form onSubmit={handleFetchAiAdvice} className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {language === 'gu' ? 'તમારી મૂડી ($ USD)' : 'Your Capital ($ USD)'}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-500">
                  $
                </span>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={advisorCapitalInput}
                  onChange={(e) => setAdvisorCapitalInput(e.target.value)}
                  className="w-32 rounded-lg border border-slate-300 bg-white py-2 pl-6 pr-2.5 text-xs font-mono font-bold tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                {copy.pairLabel}
              </label>
              <select
                value={advisorPair}
                onChange={(e) => setAdvisorPair(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
              >
                {availablePairs.map((p) => (
                  <option key={p.symbol} value={p.symbol}>
                    {p.symbol} ({p.category})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={aiAdviceLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {aiAdviceLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {aiAdviceLoading ? '...' : copy.aiGetAdviceBtn}
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-700">
          <span>
            Capital: <strong>{formatUsd(advisorCapital)}</strong> (
            <strong>{formatInr(advisorCapital, usdToInrRate)}</strong>)
          </span>
          <span>·</span>
          <span>
            Pair: <strong>{advisorPair}</strong>
          </span>
          <span>·</span>
          <span>
            Current Safe Lot Rule: <strong className="text-emerald-800">{formatLot(advisorLotInfo.allowedLot)} Lot</strong>
          </span>
        </div>

        {aiAdviceError && <p className="text-xs font-medium text-red-700">{aiAdviceError}</p>}
        {tiersAppliedMsg && (
          <p className="text-xs font-semibold text-emerald-800">{tiersAppliedMsg}</p>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {/* Card 1: Recommended Lot Size */}
          <div className="rounded-xl border border-emerald-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              <span>
                {language === 'gu'
                  ? '૧. યોગ્ય લોટ સાઇઝ અને નિયમ'
                  : '1. Recommended Lot & Risk Rule'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-700">
              {activeAdvice.recommendedLotSummary}
            </p>
          </div>

          {/* Card 2: Minimum $ for XAUUSD */}
          <div className="rounded-xl border border-amber-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
              <Coins className="h-4 w-4 text-amber-700" />
              <span>
                {language === 'gu'
                  ? '૨. XAUUSD શરૂ કરવાની લઘુતમ રકમ ($)'
                  : '2. Minimum $ to Start XAUUSD'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-700">
              {activeAdvice.minimumXauusdStart}
            </p>
          </div>

          {/* Card 3: How to Trade */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <TrendingUp className="h-4 w-4 text-sky-700" />
              <span>
                {language === 'gu' ? '૩. ટ્રેડ કેવી રીતે કરવા' : '3. How to Trade Safely'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-slate-700">
              {activeAdvice.howToTrade.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 4: Daily & Monthly Goals */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Target className="h-4 w-4 text-emerald-700" />
              <span>
                {language === 'gu'
                  ? '૪. દૈનિક અને માસિક ગોલ પ્લાન'
                  : '4. Daily & Monthly Goal Setup'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-slate-700">
              {activeAdvice.dailyMonthlyGoalPlan.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 5: Precautions */}
          <div className="rounded-xl border border-red-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-red-900">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <span>
                {language === 'gu'
                  ? '૫. કઈ બાબતોનું ખાસ ધ્યાન રાખવું'
                  : '5. Key Precautions & Risk Rules'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-slate-700">
              {activeAdvice.precautions.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>

          {/* Card 6: When to Withdraw Profit */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <span>
                {language === 'gu'
                  ? '૬. પ્રોફિટ ક્યારે અને કેવી રીતે ઉપાડવો'
                  : '6. Profit Withdrawal Strategy'}
              </span>
            </div>
            <ul className="space-y-1 text-xs leading-relaxed text-slate-700">
              {activeAdvice.withdrawalTiming.map((item, idx) => (
                <li key={idx}>• {item}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Suggested Tiers Preview + Apply Button */}
        {activeAdvice.suggestedTiers && activeAdvice.suggestedTiers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {language === 'gu' ? 'AI સૂચવેલા લોટ બ્રેકેટ્સ:' : 'Suggested Lot Brackets:'}
              </span>
              {activeAdvice.suggestedTiers.map((tier, idx) => (
                <span
                  key={idx}
                  className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800"
                >
                  ${tier.minBalance}–${tier.maxBalance}: {formatLot(tier.lotSize)}L
                </span>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleApplySuggestedTiers()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-200 disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {language === 'gu' ? 'આ નિયમો લાગુ કરો' : 'Apply Suggested Tiers'}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Editable Rule Tiers Table */}
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-2">
          <div className="border-b border-slate-200 px-6 py-4">
            <h3 className="text-base font-semibold text-slate-900">
              Configured Balance Brackets
            </h3>
            <p className="text-xs text-slate-500">
              Modify any Min $, Max $, or Allowed Lot directly and save.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-6 py-3">Min Balance ($)</th>
                  <th className="px-4 py-3">Max Balance ($)</th>
                  <th className="px-4 py-3">Allowed Lot</th>
                  <th className="px-4 py-3 text-right">INR Range</th>
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedRules.map((rule) => {
                  const d = getDraft(rule);
                  const isDirty = Boolean(editingDrafts[rule.id]);
                  return (
                    <tr key={rule.id}>
                      <td className="px-6 py-2.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.min}
                          onChange={(e) => setDraftField(rule, 'min', e.target.value)}
                          className="w-28 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-mono tabular-nums focus:border-amber-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={d.max}
                          onChange={(e) => setDraftField(rule, 'max', e.target.value)}
                          className="w-28 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-mono tabular-nums focus:border-amber-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5">
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={d.lot}
                          onChange={(e) => setDraftField(rule, 'lot', e.target.value)}
                          className="w-24 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-mono font-semibold tabular-nums text-amber-800 focus:border-amber-600 focus:outline-none"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-500 whitespace-nowrap">
                        {formatInr(parseFloat(d.min) || 0, usdToInrRate)} –{' '}
                        {formatInr(parseFloat(d.max) || 0, usdToInrRate)}
                      </td>
                      <td className="px-6 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!isDirty || busy}
                            onClick={() => void handleSaveTier(rule)}
                            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                              isDirty
                                ? 'bg-slate-900 text-white hover:bg-slate-800'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            <Save className="h-3 w-3" /> Save
                          </button>
                          {sortedRules.length > 1 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDeleteRule(rule.id)}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label="Delete tier"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Add New Tier Form */}
          <form
            onSubmit={handleAddTier}
            className="flex flex-wrap items-end gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-4"
          >
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Min Balance ($)
              </label>
              <input
                type="number"
                min="0"
                required
                value={newMin}
                onChange={(e) => setNewMin(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Max Balance ($)
              </label>
              <input
                type="number"
                min="0"
                required
                value={newMax}
                onChange={(e) => setNewMax(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                Lot Size
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={newLot}
                onChange={(e) => setNewLot(e.target.value)}
                className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              {copy.addRuleTier}
            </button>
          </form>
        </div>

        {/* Incremental Auto-Scaling & Simulator */}
        <div className="space-y-6">
          <form
            onSubmit={handleSaveScaling}
            className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900">{copy.autoScaleTitle}</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Automatically scales lot size above your highest defined tier.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {copy.stepAmountLabel}
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={stepAmountInput}
                  onChange={(e) => setStepAmountInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums focus:border-amber-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  {copy.stepIncrementLabel}
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={stepIncInput}
                  onChange={(e) => setStepIncInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Update Auto-Scaling Rule
            </button>

            <div className="border-t border-slate-100 pt-3">
              <div className="mb-2 text-xs font-medium text-slate-600">
                Auto-Scaled Continuation Preview:
              </div>
              <div className="space-y-1.5">
                {autoScalePreview.map((row) => (
                  <div
                    key={row.minB}
                    className="flex items-center justify-between rounded-md bg-slate-50 px-3 py-1.5 text-xs font-mono tabular-nums"
                  >
                    <span className="text-slate-600">
                      ${row.minB} – ${row.maxB}
                    </span>
                    <span className="font-semibold text-slate-900">{formatLot(row.lot)} Lot</span>
                  </div>
                ))}
              </div>
            </div>
          </form>

          {/* Balance Risk Checker */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Quick Lot &amp; Risk Check</h3>
            <div>
              <label className="mb-1 block text-xs text-slate-600">Test Balance ($)</label>
              <input
                type="number"
                min="0"
                step="1"
                value={simBalanceInput}
                onChange={(e) => setSimBalanceInput(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono tabular-nums focus:border-amber-600 focus:outline-none"
              />
            </div>
            <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-emerald-700 font-medium">Safe (Rule):</span>
                <span className="font-bold text-emerald-800">
                  ≤ {formatLot(simResult.allowedLot)} Lot
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-amber-700 font-medium">Risky Trade:</span>
                <span className="font-semibold text-amber-800">
                  {formatLot(round2(simResult.allowedLot + 0.01))} Lot
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-red-700 font-medium">High-Risk Alert:</span>
                <span className="font-semibold text-red-700">
                  ≥ {formatLot(round2(simResult.allowedLot + 0.02))} Lot
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
