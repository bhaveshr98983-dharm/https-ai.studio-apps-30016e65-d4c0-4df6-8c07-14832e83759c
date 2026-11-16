import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Brain,
  CheckCircle2,
  Compass,
  Flame,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import heroJourneyImg from '../assets/images/hero_trade_journey_1794831487681.jpg';
import aiAdvisorImg from '../assets/images/ai_advisor_graphic_1794831487751.jpg';
import {
  AiTradeJourneyReport,
  BrokerAccount,
  CashTransaction,
  Language,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  computeCurrentBalance,
  computeFivePercentLossDateSet,
  computeOvertradeStats,
  formatInr,
  formatLot,
  formatUsd,
  getDailyTargetRange,
  getMonthlyTargetRange,
  round2,
} from '../utils/tradingMath';

interface TradeJourneyTabProps {
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  usdToInrRate: number;
  language: Language;
  onOpenLogTrade: (date?: string) => void;
  onEditTrade: (trade: TradeEntry) => void;
}

interface EquityPoint {
  dateStr: string;
  equityUsd: number;
  dayPnlUsd: number;
  cashDeltaUsd: number;
  tradeCount: number;
  hasWarning: boolean;
}

interface PairStat {
  pair: string;
  trades: number;
  wins: number;
  winRate: number;
  pnlUsd: number;
  avgLot: number;
}

function buildLocalJourneyReport(params: {
  account: BrokerAccount;
  totalTrades: number;
  currentBalance: number;
  netPnl: number;
  winRate: number;
  profitFactor: number;
  disciplineScore: number;
  riskyCount: number;
  highRiskCount: number;
  overtradeCount: number;
  overtradeDaysCount: number;
  maxWinStreak: number;
  maxLossStreak: number;
  bestPair: PairStat | null;
  worstPair: PairStat | null;
  language: Language;
}): AiTradeJourneyReport {
  const {
    account,
    totalTrades,
    currentBalance,
    netPnl,
    winRate,
    profitFactor,
    disciplineScore,
    riskyCount,
    highRiskCount,
    overtradeCount,
    overtradeDaysCount,
    maxWinStreak,
    maxLossStreak,
    bestPair,
    worstPair,
    language,
  } = params;

  const dailyR = getDailyTargetRange(account);
  const monthlyR = getMonthlyTargetRange(account);
  const hasViolations = highRiskCount > 0 || overtradeCount >= 3;
  const hasMinorWarn = riskyCount > 0 || overtradeCount > 0;

  if (language === 'gu') {
    const stage =
      totalTrades < 5
        ? 'શરૂઆતી તબક્કો (Foundation)'
        : hasViolations
          ? 'રિસ્ક સુધારણા તબક્કો (Reset & Control)'
          : netPnl >= 0 && disciplineScore >= 85
            ? 'સતત ગ્રોથ તબક્કો (Consistent Scaling)'
            : 'ગતિ નિર્માણ તબક્કો (Building Edge)';

    return {
      overallStage: stage,
      headline:
        netPnl >= 0
          ? `${account.accountLabel}: ${disciplineScore}% શિસ્ત સાથે ${formatUsd(netPnl, true)} નેટ ગ્રોથ`
          : `${account.accountLabel}: મૂડી સુરક્ષા અને લોટ નિયંત્રણ પર ફોકસ જરૂરી`,
      executiveSummary:
        totalTrades === 0
          ? `તમારું ${account.brokerName} એકાઉન્ટ ${formatUsd(account.openingBalance)} ઓપનિંગ બેલેન્સ અને ${dailyR.minPct}%–${dailyR.maxPct}% દૈનિક ટાર્ગેટ સાથે તૈયાર છે. પહેલો ટ્રેડ લોગ થતા જ સંપૂર્ણ જર્ની એનાલિસિસ અહીં બનશે.`
          : `કુલ ${totalTrades} ટ્રેડ્સમાં ${winRate}% જીતની ટકાવારી અને ${profitFactor} પ્રોફિટ ફેક્ટર સાથે ચાલુ બેલેન્સ ${formatUsd(currentBalance)} છે. દૈનિક રેન્જ ${dailyR.minPct}%–${dailyR.maxPct}% અને માસિક ${monthlyR.minPct}%–${monthlyR.maxPct}% ના લક્ષ્ય તરફ ${disciplineScore}% નિયમ પાલન જળવાયું છે.`,
      journeyMilestones: [
        `કુલ ${totalTrades} ટ્રેડ્સ પૂર્ણ · મહત્તમ જીત સ્ટ્રીક ${maxWinStreak} · મહત્તમ હાર સ્ટ્રીક ${maxLossStreak}`,
        `નિયમ પાલન સ્કોર ${disciplineScore}% (${riskyCount + highRiskCount} લોટ ઉલ્લંઘન)`,
        `દૈનિક ટાર્ગેટ રેન્જ ${dailyR.minPct}%–${dailyR.maxPct}% · માસિક રેન્જ ${monthlyR.minPct}%–${monthlyR.maxPct}%`,
      ],
      strengths: [
        winRate >= 50
          ? `${winRate}% વિન રેટ અને ${profitFactor} પ્રોફિટ ફેક્ટર દર્શાવે છે કે તમારી એન્ટ્રીની પસંદગી સારી છે.`
          : 'તમે નિયમિત ટ્રેડ જર્નલ રાખી રહ્યા છો જે લાંબા ગાળાના સુધારા માટે સૌથી મહત્વપૂર્ણ છે.',
        disciplineScore >= 85
          ? 'લોટ સાઇઝ નિયમોનું ઊંચું પાલન મૂડીને મોટા ડ્રોડાઉનથી બચાવે છે.'
          : 'વિવિધ પેર અને સેશન્સમાં ટ્રેડિંગ અનુભવ વધી રહ્યો છે.',
      ],
      blindSpots: [
        hasMinorWarn
          ? `${riskyCount + highRiskCount} વખત નિયમ કરતાં વધુ લોટ અને ${overtradeDaysCount} દિવસ ઓવર-ટ્રેડિંગ (${overtradeCount} ટ્રેડ) નોંધાયા.`
          : 'હજુ સુધી કોઈ મોટું લોટ ઉલ્લંઘન નથી — આ શિસ્ત જાળવી રાખો.',
        worstPair && worstPair.pnlUsd < 0
          ? `${worstPair.pair} માં ${formatUsd(worstPair.pnlUsd)} નુકસાન થયું છે — આ પેરમાં Stop-Loss ચુસ્ત રાખો.`
          : 'સતત જીત પછી તરત લોટ સાઇઝ વધારવાની લાલચ ટાળો.',
      ],
      psychologyInsights: [
        maxLossStreak >= 3
          ? `સતત ${maxLossStreak} હારની સ્ટ્રીક પછી ટ્રેડ બંધ કરીને બ્રેક લેવાથી રિવેન્જ ટ્રેડિંગ અટકશે.`
          : 'નાની સ્ટ્રીક દરમિયાન પણ ભાવનાત્મક નિયંત્રણ જાળવો.',
        overtradeCount > 0
          ? `રોજનો ${dailyR.minPct}% લઘુતમ ટાર્ગેટ પૂરો થાય એટલે જ દિવસનો પ્રોફિટ સુરક્ષિત કરવાનું શીખો.`
          : 'ટાર્ગેટ પૂરો થતા ટ્રેડ બંધ રાખવાની આદત તમારી સૌથી મોટી તાકાત છે.',
      ],
      sevenDayActionPlan: [
        `દરરોજ ${dailyR.minPct}% થી ${dailyR.maxPct}% વચ્ચે ટાર્ગેટ પૂરો થતા ટ્રેડિંગ બંધ રાખો.`,
        `કોઈપણ ટ્રેડમાં માન્ય લોટ સાઇઝ કરતાં 0.01 પણ વધારે ન લો અને દૈનિક નુકસાન 5% ની નીચે રાખો.`,
        `આગામી 7 દિવસ સુધી ફક્ત ઉચ્ચ વિશ્વાસવાળા સેટઅપ (${bestPair?.pair || 'XAUUSD'}) પર જ ધ્યાન આપો.`,
      ],
      bestPairInsight: bestPair
        ? `તમારું શ્રેષ્ઠ પ્રદર્શન ${bestPair.pair} માં રહ્યું છે (${bestPair.trades} ટ્રેડ, ${bestPair.winRate}% વિન રેટ, ${formatUsd(bestPair.pnlUsd, true)}).`
        : 'જ્યારે વધુ પેર પર ટ્રેડ્સ ઉમેરાશે ત્યારે AI સૌથી નફાકારક પેરની ઓળખ કરશે.',
      source: 'local',
    };
  }

  const stage =
    totalTrades < 5
      ? 'Foundation Stage'
      : hasViolations
        ? 'Risk Calibration Stage'
        : netPnl >= 0 && disciplineScore >= 85
          ? 'Consistent Scaling'
          : 'Building Momentum';

  return {
    overallStage: stage,
    headline:
      netPnl >= 0
        ? `${account.accountLabel}: ${formatUsd(netPnl, true)} Net Growth at ${disciplineScore}% Discipline`
        : `${account.accountLabel}: Capital Protection & Lot Discipline Focus`,
    executiveSummary:
      totalTrades === 0
        ? `Your ${account.brokerName} account is configured with ${formatUsd(account.openingBalance)} opening equity, ${account.leverage || '1:500'} leverage, and ${dailyR.minPct}%–${dailyR.maxPct}% daily targets. Log your first trade to unlock automated curve diagnostics.`
        : `Across ${totalTrades} trades, you achieved a ${winRate}% win rate and ${profitFactor} profit factor with ${formatUsd(currentBalance)} current equity. Rule adherence sits at ${disciplineScore}% while working inside your ${dailyR.minPct}%–${dailyR.maxPct}% daily and ${monthlyR.minPct}%–${monthlyR.maxPct}% monthly range.`,
    journeyMilestones: [
      `${totalTrades} total trades logged · Best win streak: ${maxWinStreak} · Max loss streak: ${maxLossStreak}`,
      `Rule adherence score: ${disciplineScore}% (${riskyCount + highRiskCount} lot rule exceptions)`,
      `Target corridors set to ${dailyR.minPct}%–${dailyR.maxPct}% daily and ${monthlyR.minPct}%–${monthlyR.maxPct}% monthly`,
    ],
    strengths: [
      winRate >= 50
        ? `${winRate}% win rate paired with ${profitFactor} profit factor confirms positive expectancy.`
        : 'Consistent trade logging gives clear visibility into risk and pair behavior.',
      disciplineScore >= 85
        ? 'Strong lot-size compliance shields your equity curve from oversized drawdown spikes.'
        : 'Active tracking across setups reveals clear areas to sharpen execution.',
    ],
    blindSpots: [
      hasMinorWarn
        ? `Detected ${riskyCount + highRiskCount} oversized lot entries and ${overtradeCount} overtrades across ${overtradeDaysCount} days.`
        : 'Zero lot violations so far — keep defending your position sizing ceiling.',
      worstPair && worstPair.pnlUsd < 0
        ? `${worstPair.pair} has dragged equity by ${formatUsd(worstPair.pnlUsd)}; tighten stop placement or cut frequency there.`
        : 'Watch against increasing lot size prematurely right after a winning streak.',
    ],
    psychologyInsights: [
      maxLossStreak >= 3
        ? `After a ${maxLossStreak}-loss streak, enforce a mandatory 24h cooldown before resuming.`
        : 'Stay calm during flat consolidation periods without forcing low-quality entries.',
      overtradeCount > 0
        ? `Lock in profits once reaching your ${dailyR.minPct}% daily minimum rather than chasing extra trades up to ${dailyR.maxPct}%.`
        : 'Closing the platform once daily targets hit is preserving your hard-earned edge.',
    ],
    sevenDayActionPlan: [
      `Stop trading for the day once daily net reaches your ${dailyR.minPct}%–${dailyR.maxPct}% target zone.`,
      `Keep every order strictly ≤ your allowed lot rule and maintain the 5% daily loss circuit breaker.`,
      `Prioritize A+ setups on ${bestPair?.pair || 'XAUUSD'} and review your curve at week-end.`,
    ],
    bestPairInsight: bestPair
      ? `Top performing symbol: ${bestPair.pair} (${bestPair.trades} trades, ${bestPair.winRate}% win rate, ${formatUsd(bestPair.pnlUsd, true)}).`
      : 'Log trades across your preferred symbols to surface asset-by-asset edge.',
    source: 'local',
  };
}

export const TradeJourneyTab: React.FC<TradeJourneyTabProps> = ({
  account,
  trades,
  cashTransactions = [],
  usdToInrRate,
  language,
  onOpenLogTrade,
  onEditTrade,
}) => {
  const copy = t(language);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [advisorImgFailed, setAdvisorImgFailed] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const [aiReport, setAiReport] = useState<AiTradeJourneyReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const cacheRef = useRef<Map<string, AiTradeJourneyReport>>(new Map());

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );
  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const analytics = useMemo(() => {
    const currentBalance = computeCurrentBalance(account.openingBalance, accountTrades, accountCash);
    const totalDeposits = round2(
      accountCash.filter((c) => c.type === 'deposit').reduce((s, c) => s + c.amountUsd, 0)
    );
    const totalWithdrawals = round2(
      accountCash.filter((c) => c.type === 'withdrawal').reduce((s, c) => s + c.amountUsd, 0)
    );
    const netPnl = round2(accountTrades.reduce((s, tr) => s + tr.pnlUsd, 0));

    const wins = accountTrades.filter((tr) => tr.pnlUsd > 0);
    const losses = accountTrades.filter((tr) => tr.pnlUsd < 0);
    const grossProfit = round2(wins.reduce((s, tr) => s + tr.pnlUsd, 0));
    const grossLoss = round2(Math.abs(losses.reduce((s, tr) => s + tr.pnlUsd, 0)));
    const profitFactor =
      grossLoss > 0 ? round2(grossProfit / grossLoss) : grossProfit > 0 ? 9.99 : 0;
    const winRate =
      accountTrades.length > 0 ? round2((wins.length / accountTrades.length) * 100) : 0;

    const fivePctDates = computeFivePercentLossDateSet(
      account.openingBalance,
      accountTrades,
      accountCash
    );
    const safeTrades = accountTrades.filter(
      (tr) => tr.riskStatus === 'safe' && !fivePctDates.has(tr.tradeDate)
    ).length;
    const disciplineScore =
      accountTrades.length > 0 ? round2((safeTrades / accountTrades.length) * 100) : 100;
    const riskyCount = accountTrades.filter((tr) => tr.riskStatus === 'risky').length;
    const highRiskCount = accountTrades.filter((tr) => tr.riskStatus === 'high_risk').length;
    const overtradeStats = computeOvertradeStats(accountTrades);

    // Chronological trades for streaks & equity curve
    const chronoTrades = [...accountTrades].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
    let curWin = 0;
    let maxWinStreak = 0;
    let curLoss = 0;
    let maxLossStreak = 0;
    for (const tr of chronoTrades) {
      if (tr.pnlUsd > 0) {
        curWin += 1;
        curLoss = 0;
        if (curWin > maxWinStreak) maxWinStreak = curWin;
      } else if (tr.pnlUsd < 0) {
        curLoss += 1;
        curWin = 0;
        if (curLoss > maxLossStreak) maxLossStreak = curLoss;
      }
    }

    // Equity Curve aggregated by unique date across trades + cash transactions
    const dateSet = new Set<string>();
    accountTrades.forEach((tr) => dateSet.add(tr.tradeDate));
    accountCash.forEach((tx) => dateSet.add(tx.txDate));
    const sortedDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));

    let runningEq = round2(account.openingBalance);
    const equityPoints: EquityPoint[] = [
      {
        dateStr: 'Start',
        equityUsd: runningEq,
        dayPnlUsd: 0,
        cashDeltaUsd: 0,
        tradeCount: 0,
        hasWarning: false,
      },
    ];

    let bestDayPnl = 0;
    let bestDayDate = '—';
    let worstDayPnl = 0;
    let worstDayDate = '—';

    for (const d of sortedDates) {
      const dayTrades = accountTrades.filter((tr) => tr.tradeDate === d);
      const dayCash = accountCash.filter((tx) => tx.txDate === d);
      const dayPnlUsd = round2(dayTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
      const cashDeltaUsd = round2(
        dayCash.reduce((s, tx) => s + (tx.type === 'deposit' ? tx.amountUsd : -tx.amountUsd), 0)
      );
      runningEq = round2(runningEq + cashDeltaUsd + dayPnlUsd);

      if (dayTrades.length > 0) {
        if (bestDayDate === '—' || dayPnlUsd > bestDayPnl) {
          bestDayPnl = dayPnlUsd;
          bestDayDate = d;
        }
        if (worstDayDate === '—' || dayPnlUsd < worstDayPnl) {
          worstDayPnl = dayPnlUsd;
          worstDayDate = d;
        }
      }

      equityPoints.push({
        dateStr: d,
        equityUsd: runningEq,
        dayPnlUsd,
        cashDeltaUsd,
        tradeCount: dayTrades.length,
        hasWarning:
          fivePctDates.has(d) ||
          dayTrades.some((tr) => tr.riskStatus !== 'safe' || tr.isOvertrade),
      });
    }

    // Pair breakdown
    const pairMap = new Map<string, { trades: number; wins: number; pnlUsd: number; lotSum: number }>();
    for (const tr of accountTrades) {
      const p = (tr.pair || 'XAUUSD').toUpperCase();
      const cur = pairMap.get(p) || { trades: 0, wins: 0, pnlUsd: 0, lotSum: 0 };
      cur.trades += 1;
      if (tr.pnlUsd > 0) cur.wins += 1;
      cur.pnlUsd = round2(cur.pnlUsd + tr.pnlUsd);
      cur.lotSum += tr.lotSize;
      pairMap.set(p, cur);
    }

    const pairStats: PairStat[] = Array.from(pairMap.entries())
      .map(([pair, s]) => ({
        pair,
        trades: s.trades,
        wins: s.wins,
        winRate: round2((s.wins / s.trades) * 100),
        pnlUsd: s.pnlUsd,
        avgLot: round2(s.lotSum / s.trades),
      }))
      .sort((a, b) => b.pnlUsd - a.pnlUsd);

    const bestPair = pairStats.length > 0 ? pairStats[0] : null;
    const worstPair = pairStats.length > 1 ? pairStats[pairStats.length - 1] : null;

    return {
      currentBalance,
      totalDeposits,
      totalWithdrawals,
      netPnl,
      winRate,
      profitFactor,
      disciplineScore,
      riskyCount,
      highRiskCount,
      overtradeCount: overtradeStats.overtradeTradesCount,
      overtradeDaysCount: overtradeStats.overtradeDaysCount,
      maxWinStreak,
      maxLossStreak,
      bestDayPnl,
      bestDayDate,
      worstDayPnl,
      worstDayDate,
      equityPoints,
      pairStats,
      bestPair,
      worstPair,
    };
  }, [account.openingBalance, accountTrades, accountCash]);

  const localBaseline = useMemo(
    () =>
      buildLocalJourneyReport({
        account,
        totalTrades: accountTrades.length,
        currentBalance: analytics.currentBalance,
        netPnl: analytics.netPnl,
        winRate: analytics.winRate,
        profitFactor: analytics.profitFactor,
        disciplineScore: analytics.disciplineScore,
        riskyCount: analytics.riskyCount,
        highRiskCount: analytics.highRiskCount,
        overtradeCount: analytics.overtradeCount,
        overtradeDaysCount: analytics.overtradeDaysCount,
        maxWinStreak: analytics.maxWinStreak,
        maxLossStreak: analytics.maxLossStreak,
        bestPair: analytics.bestPair,
        worstPair: analytics.worstPair,
        language,
      }),
    [account, accountTrades.length, analytics, language]
  );

  const cacheKey = `${account.id}:${accountTrades.length}:${analytics.netPnl}:${analytics.totalDeposits}:${analytics.totalWithdrawals}:${language}`;

  const fetchAiJourney = useCallback(
    async (forceRefresh: boolean = false) => {
      if (!forceRefresh && cacheRef.current.has(cacheKey)) {
        setAiReport(cacheRef.current.get(cacheKey)!);
        return;
      }
      setAiLoading(true);
      setAiError('');
      try {
        const dailyR = getDailyTargetRange(account);
        const monthlyR = getMonthlyTargetRange(account);
        const res = await fetch('/api/ai/trade-journey', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountLabel: account.accountLabel,
            brokerName: account.brokerName,
            leverage: account.leverage || '1:500',
            openingBalance: account.openingBalance,
            currentBalance: analytics.currentBalance,
            totalDeposits: analytics.totalDeposits,
            totalWithdrawals: analytics.totalWithdrawals,
            totalTrades: accountTrades.length,
            winRate: analytics.winRate,
            profitFactor: analytics.profitFactor,
            disciplineScore: analytics.disciplineScore,
            riskyCount: analytics.riskyCount,
            highRiskCount: analytics.highRiskCount,
            overtradeCount: analytics.overtradeCount,
            overtradeDaysCount: analytics.overtradeDaysCount,
            bestDayPnl: analytics.bestDayPnl,
            worstDayPnl: analytics.worstDayPnl,
            maxWinStreak: analytics.maxWinStreak,
            maxLossStreak: analytics.maxLossStreak,
            dailyRange: `${dailyR.minPct}% - ${dailyR.maxPct}%`,
            monthlyRange: `${monthlyR.minPct}% - ${monthlyR.maxPct}%`,
            pairBreakdown: analytics.pairStats.map((p) => ({
              pair: p.pair,
              trades: p.trades,
              pnlUsd: p.pnlUsd,
              winRate: p.winRate,
            })),
            recentTradesSample: accountTrades.slice(0, 20).map((tr) => ({
              date: tr.tradeDate,
              pair: tr.pair,
              direction: tr.direction,
              lot: tr.lotSize,
              pnlUsd: tr.pnlUsd,
              riskStatus: tr.riskStatus,
              isOvertrade: tr.isOvertrade,
            })),
            language,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'AI service unavailable');
        }
        const data = (await res.json()) as AiTradeJourneyReport;
        cacheRef.current.set(cacheKey, data);
        setAiReport(data);
      } catch (err) {
        setAiError(err instanceof Error ? err.message : 'Unable to reach AI journey mentor');
      } finally {
        setAiLoading(false);
      }
    },
    [account, accountTrades, analytics, cacheKey, language]
  );

  // Automatic debounced AI Journey synthesis whenever account, trades, or language changes
  useEffect(() => {
    if (cacheRef.current.has(cacheKey)) {
      setAiReport(cacheRef.current.get(cacheKey)!);
      return;
    }
    setAiReport(null);
    const timer = setTimeout(() => {
      void fetchAiJourney(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [cacheKey, fetchAiJourney]);

  const activeReport = aiReport || localBaseline;

  // Equity curve SVG geometry
  const eqChart = useMemo(() => {
    const width = 760;
    const height = 240;
    const padLeft = 60;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const pts = analytics.equityPoints;
    const vals = pts.map((p) => p.equityUsd);
    const minVal = Math.min(...vals, account.openingBalance);
    const maxVal = Math.max(...vals, account.openingBalance + 10);
    const span = maxVal - minVal || 10;

    const toY = (v: number) => padTop + ((maxVal - v) / span) * plotH;
    const coords = pts.map((p, idx) => {
      const x = pts.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (pts.length - 1)) * plotW;
      const y = toY(p.equityUsd);
      return { ...p, x, y };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');
    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`
        : '';

    const openingY = toY(account.openingBalance);
    const gridTicks = [maxVal, round2((maxVal + minVal) / 2), minVal];

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      coords,
      linePath,
      areaPath,
      openingY,
      gridTicks,
      toY,
    };
  }, [analytics.equityPoints, account.openingBalance]);

  const hoveredPoint = hoveredIdx !== null ? eqChart.coords[hoveredIdx] : null;

  return (
    <div className="space-y-6">
      {/* AI Trade Journey Hero Banner */}
      <div className="overflow-hidden rounded-2xl border border-indigo-200 bg-white">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          <div className="flex flex-col justify-between p-6 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-indigo-700">
                <Sparkles className="h-4 w-4 text-amber-600" />
                <span>{activeReport.overallStage}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-slate-500">
                  {activeReport.source === 'ai' ? 'Gemini Auto-Analyzed' : 'Live Statistical Baseline'}
                </span>
              </div>
              <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900">
                {copy.tradeJourneyTitle}
              </h2>
              <p className="mt-1 text-sm font-medium text-indigo-900">{activeReport.headline}</p>
              <p className="mt-2.5 text-xs leading-relaxed text-slate-600 sm:text-sm">
                {activeReport.executiveSummary}
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => void fetchAiJourney(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                {aiLoading ? copy.analyzingAi : copy.refreshJourneyAi}
              </button>
              <button
                type="button"
                onClick={() => onOpenLogTrade()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {copy.logTrade}
              </button>
              {aiError && <span className="text-xs text-rose-600">{aiError}</span>}
            </div>
          </div>

          <div className="relative min-h-[190px] bg-gradient-to-br from-slate-900 via-indigo-950 to-amber-950 lg:col-span-5">
            {!heroImgFailed ? (
              <img
                src={heroJourneyImg}
                alt="Gold trading equity trajectory visualization"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full w-full object-cover opacity-90"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center text-amber-200">
                <Compass className="h-10 w-10 text-amber-400" />
                <div className="mt-2 font-display text-sm font-semibold text-white">
                  {account.accountLabel}
                </div>
                <div className="font-mono text-xs text-amber-300">
                  {formatUsd(analytics.currentBalance)}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Journey Stat Strip (4 Colorful Cards) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-emerald-800">
            <span>{copy.currentBalance}</span>
            <TrendingUp className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatUsd(analytics.currentBalance)}
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            {formatInr(analytics.currentBalance, usdToInrRate)}
          </div>
          <div className="mt-2 border-t border-emerald-200/70 pt-2 font-mono text-xs font-semibold tabular-nums text-emerald-800">
            Net P&amp;L: {formatUsd(analytics.netPnl, true)}
          </div>
        </div>

        <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-sky-800">
            <span>{copy.winRate} &amp; Profit Factor</span>
            <Award className="h-4 w-4 text-sky-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {analytics.winRate}%
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Profit Factor: <strong className="text-sky-900">{analytics.profitFactor}</strong>
          </div>
          <div className="mt-2 border-t border-sky-200/70 pt-2 font-mono text-xs tabular-nums text-sky-900">
            {accountTrades.length} Trades · Best Day {formatUsd(analytics.bestDayPnl, true)}
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-amber-800">
            <span>{copy.disciplineScore}</span>
            <Target className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {analytics.disciplineScore}%
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Risky: {analytics.riskyCount + analytics.highRiskCount} · Overtrades: {analytics.overtradeCount}
          </div>
          <div className="mt-2 border-t border-amber-200/70 pt-2 font-mono text-xs tabular-nums text-amber-900">
            Overtrade Days: {analytics.overtradeDaysCount}
          </div>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-800">
            <span>Streaks &amp; Extremes</span>
            <Flame className="h-4 w-4 text-indigo-700" />
          </div>
          <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
            <span className="text-2xl font-bold text-emerald-700">{analytics.maxWinStreak}W</span>
            <span className="text-sm text-slate-400">/</span>
            <span className="text-2xl font-bold text-rose-600">{analytics.maxLossStreak}L</span>
          </div>
          <div className="mt-0.5 font-mono text-xs tabular-nums text-slate-600">
            Best Day: {analytics.bestDayDate}
          </div>
          <div className="mt-2 border-t border-indigo-200/70 pt-2 font-mono text-xs tabular-nums text-rose-700">
            Worst Day: {formatUsd(analytics.worstDayPnl)} ({analytics.worstDayDate})
          </div>
        </div>
      </div>

      {/* Full Journey Equity Curve Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              {language === 'gu' ? 'સંપૂર્ણ એકાઉન્ટ ઇક્વિટી ગ્રાફ (Full Journey Equity Curve)' : 'Full Account Equity Curve'}
            </h3>
            <p className="text-xs text-slate-500">
              {language === 'gu'
                ? 'ઓપનિંગ બેલેન્સથી આજ સુધીની મુસાફરી (ફંડ, ઉપાડ અને દરેક દિવસનો નફો/નુકસાન)'
                : 'Progression from opening balance through deposits, withdrawals, and daily trading outcomes'}
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-indigo-700">
            {account.brokerName} · {account.leverage || '1:500'}
          </span>
        </div>

        <div className="relative mt-4">
          <svg
            viewBox={`0 0 ${eqChart.width} ${eqChart.height}`}
            className="h-60 w-full overflow-visible"
            role="img"
            aria-label="Full trade journey equity curve"
          >
            <defs>
              <linearGradient id="journeyEqGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.02" />
              </linearGradient>
            </defs>

            {eqChart.gridTicks.map((tick, idx) => {
              const y = eqChart.toY(tick);
              return (
                <g key={`jg-${idx}`}>
                  <line
                    x1={eqChart.padLeft}
                    y1={y}
                    x2={eqChart.width - eqChart.padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={eqChart.padLeft - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-400 font-mono text-[9px]"
                  >
                    {formatUsd(tick)}
                  </text>
                </g>
              );
            })}

            {/* Opening Balance Baseline */}
            <line
              x1={eqChart.padLeft}
              y1={eqChart.openingY}
              x2={eqChart.width - eqChart.padRight}
              y2={eqChart.openingY}
              stroke="#d97706"
              strokeDasharray="4 4"
              strokeWidth="1.25"
            />

            {eqChart.areaPath && <path d={eqChart.areaPath} fill="url(#journeyEqGrad)" />}

            {eqChart.linePath && (
              <path
                d={eqChart.linePath}
                fill="none"
                stroke="#4f46e5"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {hoveredPoint && (
              <line
                x1={hoveredPoint.x}
                y1={eqChart.padTop}
                x2={hoveredPoint.x}
                y2={eqChart.height - eqChart.padBottom}
                stroke="#94a3b8"
                strokeDasharray="2 2"
              />
            )}

            {eqChart.coords.map((pt, idx) => {
              const showLabel =
                idx === 0 ||
                idx === eqChart.coords.length - 1 ||
                eqChart.coords.length <= 10 ||
                idx % Math.ceil(eqChart.coords.length / 7) === 0;
              return (
                <g
                  key={`${pt.dateStr}_${idx}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="cursor-pointer"
                >
                  <rect
                    x={pt.x - 10}
                    y={eqChart.padTop}
                    width={20}
                    height={eqChart.height - eqChart.padTop - eqChart.padBottom}
                    fill="transparent"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={hoveredIdx === idx ? 5 : pt.hasWarning ? 4 : 3}
                    fill={pt.hasWarning ? '#ef4444' : '#ffffff'}
                    stroke={pt.hasWarning ? '#b91c1c' : '#4f46e5'}
                    strokeWidth="2"
                  />
                  {showLabel && (
                    <text
                      x={pt.x}
                      y={eqChart.height - 8}
                      textAnchor="middle"
                      className="fill-slate-400 font-mono text-[9px]"
                    >
                      {pt.dateStr === 'Start' ? 'Start' : pt.dateStr.slice(5)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {hoveredPoint && (
            <div className="pointer-events-none absolute right-2 top-2 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 font-mono text-[11px] tabular-nums shadow-md">
              <div className="font-bold text-slate-900">{hoveredPoint.dateStr}</div>
              <div className="text-indigo-700">
                Equity: {formatUsd(hoveredPoint.equityUsd)} ({formatInr(hoveredPoint.equityUsd, usdToInrRate)})
              </div>
              {hoveredPoint.tradeCount > 0 && (
                <div className={hoveredPoint.dayPnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'}>
                  Day Net: {formatUsd(hoveredPoint.dayPnlUsd, true)} ({hoveredPoint.tradeCount}x)
                </div>
              )}
              {hoveredPoint.cashDeltaUsd !== 0 && (
                <div className="text-amber-700">
                  Cash Flow: {formatUsd(hoveredPoint.cashDeltaUsd, true)}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* AI Mentorship Grid: Milestones, Strengths, Blind Spots, Psychology & 7-Day Roadmap */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                <span>{language === 'gu' ? 'તમારી તાકાત (Strengths)' : 'Key Strengths'}</span>
              </div>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                {activeReport.strengths.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-amber-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-800">
                <AlertTriangle className="h-4 w-4" />
                <span>{language === 'gu' ? 'ધ્યાન આપવા જેવી બાબતો (Blind Spots)' : 'Risk Blind Spots'}</span>
              </div>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                {activeReport.blindSpots.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-sky-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-sky-800">
                <Brain className="h-4 w-4" />
                <span>{language === 'gu' ? 'મનોવિજ્ઞાન અને શિસ્ત (Psychology)' : 'Psychology Insights'}</span>
              </div>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                {activeReport.psychologyInsights.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-indigo-200 bg-white p-5">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-800">
                <Award className="h-4 w-4" />
                <span>{language === 'gu' ? 'જર્ની માઇલસ્ટોન્સ (Milestones)' : 'Journey Milestones'}</span>
              </div>
              <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-700">
                {activeReport.journeyMilestones.map((item, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 7-Day Action Roadmap */}
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-6">
            <h3 className="flex items-center gap-2 text-sm font-bold text-indigo-950">
              <Compass className="h-4 w-4 text-indigo-700" />
              {language === 'gu' ? 'આગામી ૭ દિવસનો AI એક્શન પ્લાન' : '7-Day Execution Roadmap'}
            </h3>
            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {activeReport.sevenDayActionPlan.map((step, i) => (
                <div key={i} className="rounded-lg border border-indigo-200/80 bg-white p-3.5">
                  <div className="font-mono text-[11px] font-bold text-indigo-700">STEP 0{i + 1}</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700">{step}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: AI Visual Card + Best Pair & Pair Performance Breakdown */}
        <div className="space-y-6 lg:col-span-4">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="h-36 bg-gradient-to-br from-amber-900 via-slate-900 to-emerald-950">
              {!advisorImgFailed ? (
                <img
                  src={aiAdvisorImg}
                  alt="AI risk calibration graphic"
                  referrerPolicy="no-referrer"
                  onError={() => setAdvisorImgFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full items-center justify-center text-amber-300">
                  <Sparkles className="h-8 w-8" />
                </div>
              )}
            </div>
            <div className="p-5">
              <div className="text-xs font-bold text-amber-800">
                {language === 'gu' ? 'શ્રેષ્ઠ પેર એજ (Best Pair Insight)' : 'Symbol Edge Insight'}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                {activeReport.bestPairInsight}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">
              {language === 'gu' ? 'પેર પ્રમાણે પરિણામ (Pair Breakdown)' : 'Performance by Symbol'}
            </h3>
            {analytics.pairStats.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                {language === 'gu'
                  ? 'ટ્રેડ્સ ઉમેરતા જ XAUUSD અને અન્ય પેરનું વિશ્લેષણ અહીં દેખાશે.'
                  : 'Log trades to compare profitability across XAUUSD, Forex, and Crypto.'}
              </p>
            ) : (
              <div className="mt-3 space-y-3">
                {analytics.pairStats.map((ps) => (
                  <div
                    key={ps.pair}
                    className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-mono font-bold text-slate-900">{ps.pair}</div>
                      <div className="font-mono text-[11px] text-slate-500">
                        {ps.trades}x · {ps.winRate}% Win · Avg {formatLot(ps.avgLot)}L
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div
                        className={`font-bold ${
                          ps.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {formatUsd(ps.pnlUsd, true)}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {formatInr(ps.pnlUsd, usdToInrRate, true)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Journey Timeline Table (Latest 10 trades clickable for edit) */}
      {accountTrades.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
            <h3 className="text-sm font-semibold text-slate-900">
              {language === 'gu' ? 'ટ્રેડ જર્ની ટાઇમલાઇન (તાજેતરના ૧૦)' : 'Recent Journey Timeline'}
            </h3>
            <span className="font-mono text-xs text-slate-500">
              {accountTrades.length} total
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-6 py-2.5">{copy.date}</th>
                  <th className="px-4 py-2.5">Pair / Side</th>
                  <th className="px-4 py-2.5 text-right">{copy.lotSize}</th>
                  <th className="px-4 py-2.5">Discipline</th>
                  <th className="px-4 py-2.5 text-right">{copy.pnlUsd}</th>
                  <th className="px-6 py-2.5 text-right">Edit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountTrades.slice(0, 10).map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50">
                    <td className="px-6 py-2.5 font-mono tabular-nums text-slate-700">
                      {tr.tradeDate}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {tr.pair} ·{' '}
                      <span className={tr.direction === 'BUY' ? 'text-emerald-700' : 'text-rose-600'}>
                        {tr.direction}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-800">
                      {formatLot(tr.lotSize)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center gap-1 font-medium">
                        {tr.riskStatus === 'high_risk' ? (
                          <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                        ) : tr.riskStatus === 'risky' ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        {tr.riskStatus === 'high_risk'
                          ? 'High Risk'
                          : tr.riskStatus === 'risky'
                            ? 'Risky'
                            : 'Safe'}
                        {tr.isOvertrade ? ' · Overtrade' : ''}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          tr.pnlUsd >= 0 ? 'text-emerald-700' : 'text-rose-600'
                        }`}
                      >
                        {tr.pnlUsd >= 0 ? (
                          <TrendingUp className="h-3 w-3" />
                        ) : (
                          <TrendingDown className="h-3 w-3" />
                        )}
                        {formatUsd(tr.pnlUsd, true)}
                      </span>
                    </td>
                    <td className="px-6 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onEditTrade(tr)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-700"
                        aria-label={copy.editTrade}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
