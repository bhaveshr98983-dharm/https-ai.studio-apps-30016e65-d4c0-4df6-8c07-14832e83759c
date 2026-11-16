import React, { useEffect, useMemo, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  BookOpen,
  Briefcase,
  Calendar,
  Compass,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Scale,
  Sparkles,
  Wallet,
} from 'lucide-react';
import heroJourneyImg from './assets/images/hero_trade_journey_1794831487681.jpg';
import traderEmblemImg from './assets/images/trader_profile_emblem_1794831488395.jpg';
import { AiInsightsTab } from './components/AiInsightsTab';
import { BrokerAccountsTab } from './components/BrokerAccountsTab';
import { FundsTab } from './components/FundsTab';
import { LogTradeModal } from './components/LogTradeModal';
import { LotRulesTab } from './components/LotRulesTab';
import { MonthlyCalendarTab } from './components/MonthlyCalendarTab';
import { OverviewTab } from './components/OverviewTab';
import { SettingsMenuModal } from './components/SettingsMenuModal';
import { TradeJournalTab } from './components/TradeJournalTab';
import { TradeJourneyTab } from './components/TradeJourneyTab';
import { auth, googleProvider, setGmailAccessToken } from './firebase';
import {
  createBrokerAccount,
  createCashTransaction,
  createLotRule,
  createTradeEntry,
  deleteBrokerAccount,
  deleteCashTransaction,
  deleteLotRule,
  deleteTradeEntry,
  ensureUserWorkspaceSeeded,
  resetDefaultLotRules,
  subscribeBrokerAccounts,
  subscribeCashTransactions,
  subscribeLotRules,
  subscribeTrades,
  subscribeWorkspace,
  updateBrokerAccount,
  updateLotRule,
  updateTradeEntry,
  updateWorkspace,
} from './services/firestoreService';
import {
  BrokerAccount,
  CashTransaction,
  Language,
  LotRuleTier,
  NavTab,
  ThemeId,
  TradeEntry,
  UserWorkspace,
} from './types';
import { t } from './utils/i18n';
import { getThemeDefinition, hexToRgba } from './utils/themes';
import {
  computeCurrentBalance,
  formatInr,
  formatUsd,
  getLocalDateStr,
  round2,
} from './utils/tradingMath';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [workspace, setWorkspace] = useState<UserWorkspace | null>(null);
  const [lotRules, setLotRules] = useState<LotRuleTier[]>([]);
  const [accounts, setAccounts] = useState<BrokerAccount[]>([]);
  const [trades, setTrades] = useState<TradeEntry[]>([]);
  const [cashTransactions, setCashTransactions] = useState<CashTransaction[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState('');

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logModalDate, setLogModalDate] = useState<string | undefined>(undefined);
  const [editingTrade, setEditingTrade] = useState<TradeEntry | null>(null);
  const [menuModalOpen, setMenuModalOpen] = useState(false);
  const [rateDraft, setRateDraft] = useState('84.50');
  const [fetchingRate, setFetchingRate] = useState(false);
  const [guestLang, setGuestLang] = useState<Language>('en');
  const [viewingDate, setViewingDate] = useState(() => getLocalDateStr());
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        setDataLoading(true);
        setDataError('');
        try {
          await ensureUserWorkspaceSeeded(currentUser);
        } catch (err) {
          setDataError(err instanceof Error ? err.message : 'Failed to initialize workspace.');
        } finally {
          setDataLoading(false);
        }
      } else {
        setGmailAccessToken(null);
        setWorkspace(null);
        setLotRules([]);
        setAccounts([]);
        setTrades([]);
        setCashTransactions([]);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;

    const handleErr = (err: Error) => {
      setDataError(err.message);
    };

    const u1 = subscribeWorkspace(
      user.uid,
      (ws) => {
        setWorkspace(ws);
        if (ws?.usdToInrRate) {
          setRateDraft(ws.usdToInrRate.toFixed(2));
        }
      },
      handleErr
    );
    const u2 = subscribeLotRules(user.uid, setLotRules, handleErr);
    const u3 = subscribeBrokerAccounts(user.uid, setAccounts, handleErr);
    const u4 = subscribeTrades(user.uid, setTrades, handleErr);
    const u5 = subscribeCashTransactions(user.uid, setCashTransactions, handleErr);

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
    };
  }, [authReady, user]);

  const themeId: ThemeId = workspace?.themeId || 'aurum-light';
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', themeId);
    const themeDef = getThemeDefinition(themeId);

    const hasCustomColors = Boolean(
      workspace?.customCanvasBg ||
        workspace?.customSurfaceBg ||
        workspace?.customTextColor ||
        workspace?.customAccentColor
    );
    if (hasCustomColors) {
      root.setAttribute('data-custom-theme', 'true');
    } else {
      root.removeAttribute('data-custom-theme');
    }

    const setOrClear = (prop: string, val?: string) => {
      if (val && val.trim()) {
        root.style.setProperty(prop, val.trim());
      } else {
        root.style.removeProperty(prop);
      }
    };

    setOrClear('--t-canvas', workspace?.customCanvasBg);
    setOrClear('--t-surface', workspace?.customSurfaceBg);
    setOrClear('--t-text', workspace?.customTextColor);
    setOrClear('--t-accent', workspace?.customAccentColor);

    const blur = typeof workspace?.glassBlur === 'number' ? workspace.glassBlur : 16;
    const opacity = typeof workspace?.glassOpacity === 'number' ? workspace.glassOpacity : 68;
    const alpha = Math.max(0.1, Math.min(1, opacity / 100));
    const surfaceHex = workspace?.customSurfaceBg || themeDef.swatchSurface;

    root.style.setProperty('--t-glass-blur', `${blur}px`);
    root.style.setProperty('--t-glass-alpha', `${alpha}`);
    root.style.setProperty('--t-surface-glass', hexToRgba(surfaceHex, alpha));
  }, [
    themeId,
    workspace?.customCanvasBg,
    workspace?.customSurfaceBg,
    workspace?.customTextColor,
    workspace?.customAccentColor,
    workspace?.glassBlur,
    workspace?.glassOpacity,
  ]);

  const language: Language = workspace?.language || guestLang;
  const copy = t(language);
  const usdToInrRate = workspace?.usdToInrRate || 84.5;
  const lotStepAmount = workspace?.lotStepAmount || 300;
  const lotStepIncrement = workspace?.lotStepIncrement || 0.01;

  const activeAccountsList = useMemo(
    () => accounts.filter((a) => (a.status || 'active') === 'active'),
    [accounts]
  );

  const activeAccount = useMemo(() => {
    if (accounts.length === 0) return null;
    const chosen = accounts.find((a) => a.id === workspace?.activeAccountId);
    if (chosen && (chosen.status || 'active') === 'active') return chosen;
    return activeAccountsList[0] || accounts[0];
  }, [accounts, activeAccountsList, workspace?.activeAccountId]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      setGmailAccessToken(cred?.accessToken || null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setGmailAccessToken(null);
    await signOut(auth);
  };

  const handleCommitRate = async () => {
    if (!user) return;
    const num = parseFloat(rateDraft);
    if (!Number.isFinite(num) || num <= 0) {
      setRateDraft(usdToInrRate.toFixed(2));
      return;
    }
    await updateWorkspace(user.uid, { usdToInrRate: round2(num) });
  };

  const handleFetchLiveInrRate = async () => {
    if (!user) return;
    setFetchingRate(true);
    try {
      const res = await fetch('https://open.er-api.com/v6/latest/USD');
      if (res.ok) {
        const json = (await res.json()) as { rates?: { INR?: number } };
        const inr = json?.rates?.INR;
        if (inr && Number.isFinite(inr)) {
          const rounded = round2(inr);
          setRateDraft(rounded.toFixed(2));
          await updateWorkspace(user.uid, { usdToInrRate: rounded });
        }
      }
    } catch {
      // Keep manual rate if offline
    } finally {
      setFetchingRate(false);
    }
  };

  const openLogTrade = (dateStr?: string, tradeToEdit?: TradeEntry) => {
    setEditingTrade(tradeToEdit || null);
    setLogModalDate(dateStr);
    setLogModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-amber-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              {copy.brand}
            </span>
            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <span className="whitespace-nowrap shrink-0">XAUUSD P&amp;L</span>
              <span className="whitespace-nowrap shrink-0">Trade Journey AI</span>
              <span className="whitespace-nowrap shrink-0">Target Ranges</span>
              <span className="whitespace-nowrap shrink-0">Multi-Broker</span>
            </nav>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={authBusy}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              {authBusy ? '...' : copy.signInButton}
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl px-6 py-12">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="space-y-6 lg:col-span-6">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                <span>XAUUSD &amp; Multi-Asset Desk</span>
                <span aria-hidden="true">·</span>
                <span>USD &amp; INR</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setGuestLang(guestLang === 'en' ? 'gu' : 'en')}
                  className="font-semibold text-amber-700 underline underline-offset-4 hover:text-amber-800"
                >
                  {guestLang === 'en' ? 'ગુજરાતીમાં જુઓ' : 'Switch to English'}
                </button>
              </div>

              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
                {copy.signInTitle}
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                {copy.signInSubtitle}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  disabled={authBusy}
                  className="rounded-lg bg-indigo-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-50"
                >
                  {authBusy ? '...' : copy.signInButton}
                </button>
              </div>

              {authError && <p className="text-xs font-medium text-rose-600">{authError}</p>}
            </div>

            <div className="space-y-4 lg:col-span-6">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="h-48 bg-gradient-to-br from-slate-900 via-indigo-950 to-amber-950">
                  {!heroImgFailed ? (
                    <img
                      src={heroJourneyImg}
                      alt="Vaadon Trade AI gold trading terminal visual"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-amber-300">
                      <Sparkles className="h-10 w-10" />
                    </div>
                  )}
                </div>
                <div className="p-5">
                  <h2 className="text-sm font-bold text-slate-900">Built-In XAUUSD Guardrails</h2>
                  <div className="mt-3 divide-y divide-slate-100 text-xs">
                    <div className="flex items-center justify-between py-2">
                      <span className="text-slate-600">$1 – $399 Balance</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        0.01 Lot
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-slate-600">$400 – $599 / $600 – $999</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        0.02 / 0.03 Lot
                      </span>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="text-slate-600">+$300 Incremental Scaling</span>
                      <span className="font-mono font-semibold tabular-nums text-amber-700">
                        +0.01 Lot
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const sidebarItems: {
    id: NavTab;
    label: string;
    icon: React.ReactNode;
    accentClass: string;
  }[] = [
    {
      id: 'overview',
      label: copy.navOverview,
      icon: <LayoutDashboard className="h-4 w-4" />,
      accentClass: 'text-amber-700 bg-amber-50 border-amber-300',
    },
    {
      id: 'journey',
      label: copy.navJourney,
      icon: <Compass className="h-4 w-4" />,
      accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-300',
    },
    {
      id: 'calendar',
      label: copy.navCalendar,
      icon: <Calendar className="h-4 w-4" />,
      accentClass: 'text-sky-700 bg-sky-50 border-sky-300',
    },
    {
      id: 'journal',
      label: copy.navJournal,
      icon: <BookOpen className="h-4 w-4" />,
      accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-300',
    },
    {
      id: 'ai',
      label: copy.navAiInsights,
      icon: <Sparkles className="h-4 w-4" />,
      accentClass: 'text-indigo-700 bg-indigo-50 border-indigo-300',
    },
    {
      id: 'funds',
      label: copy.navFunds,
      icon: <Wallet className="h-4 w-4" />,
      accentClass: 'text-emerald-700 bg-emerald-50 border-emerald-300',
    },
    {
      id: 'accounts',
      label: copy.navAccounts,
      icon: <Briefcase className="h-4 w-4" />,
      accentClass: 'text-amber-700 bg-amber-50 border-amber-300',
    },
    {
      id: 'rules',
      label: copy.navRules,
      icon: <Scale className="h-4 w-4" />,
      accentClass: 'text-sky-700 bg-sky-50 border-sky-300',
    },
  ];

  const activeNavMeta = sidebarItems.find((item) => item.id === activeTab) || sidebarItems[0];

  return (
    <div className="theme-canvas flex min-h-screen bg-slate-50 text-slate-900 transition-colors">
      {/* Desktop Left Sidebar Rail Separating Every Function */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-amber-300 bg-gradient-to-br from-amber-500 to-indigo-700">
            {!emblemFailed ? (
              <img
                src={traderEmblemImg}
                alt="Desk emblem"
                referrerPolicy="no-referrer"
                onError={() => setEmblemFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white">
                <Sparkles className="h-4 w-4" />
              </div>
            )}
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="block truncate font-display text-base font-bold tracking-tight text-slate-900"
            >
              {copy.brand}
            </button>
            <div className="truncate text-[10px] font-medium text-slate-500">
              Pro Multi-Asset AI Desk
            </div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Workspace modules">
          {sidebarItems.map((item) => {
            const isSelected = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? item.accentClass
                    : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-slate-200 p-4">
          <button
            type="button"
            disabled={!activeAccount}
            onClick={() => setMenuModalOpen(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40 whitespace-nowrap"
          >
            <Menu className="h-3.5 w-3.5" />
            {copy.menuSettings}
          </button>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-slate-500">{user.displayName || user.email}</span>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              title={copy.signOut}
              aria-label={copy.signOut}
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Strict 3-Zone Top Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
            {/* Zone 1: Active View Title / Mobile Brand */}
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="font-display text-base font-bold text-slate-900 lg:hidden">
                {copy.brand}
              </span>
              <span className="text-slate-300 lg:hidden">/</span>
              <span className="font-display text-base font-bold text-slate-900 whitespace-nowrap">
                {activeNavMeta.label}
              </span>
            </div>

            {/* Zone 2: Account Switcher + USD/INR + Language */}
            <div className="flex flex-wrap items-center gap-3">
              {accounts.length > 0 && activeAccount && (
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={copy.activeAccount}
                    value={activeAccount.id}
                    onChange={(e) =>
                      void updateWorkspace(user.uid, { activeAccountId: e.target.value })
                    }
                    className="max-w-[230px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:border-indigo-600 focus:outline-none"
                  >
                    {accounts.map((acc) => {
                      const accStatus = acc.status || 'active';
                      const bal = computeCurrentBalance(
                        acc.openingBalance,
                        trades.filter((tr) => tr.accountId === acc.id),
                        cashTransactions.filter((tx) => tx.accountId === acc.id)
                      );
                      const statusSuffix =
                        accStatus === 'pending'
                          ? ` [${copy.statusPending}]`
                          : accStatus === 'rejected'
                            ? ` [${copy.statusRejected}]`
                            : '';
                      return (
                        <option
                          key={acc.id}
                          value={acc.id}
                          disabled={accStatus !== 'active'}
                        >
                          {acc.accountLabel} ({acc.brokerName}) — {formatUsd(bal)} /{' '}
                          {formatInr(bal, usdToInrRate)}
                          {statusSuffix}
                        </option>
                      );
                    })}
                  </select>
                  <button
                    type="button"
                    onClick={() => setActiveTab('accounts')}
                    className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-500 hover:text-indigo-700 whitespace-nowrap"
                    title={copy.openAccount}
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-700" />
                    {copy.openAccount}
                  </button>
                </div>
              )}

              <div className="hidden md:flex items-center gap-1 text-xs">
                <span className="text-slate-500">₹</span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={rateDraft}
                  onChange={(e) => setRateDraft(e.target.value)}
                  onBlur={() => void handleCommitRate()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCommitRate();
                  }}
                  aria-label="USD to INR exchange rate"
                  className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900 focus:border-indigo-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => void handleFetchLiveInrRate()}
                  disabled={fetchingRate}
                  title="Refresh live USD/INR rate"
                  className="rounded-md border border-slate-200 bg-white p-1 text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${fetchingRate ? 'animate-spin' : ''}`} />
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                {(
                  [
                    { id: 'en', label: 'EN' },
                    { id: 'gu', label: 'ગુજરાતી' },
                  ] as const
                ).map((lang) => (
                  <button
                    key={lang.id}
                    type="button"
                    onClick={() => void updateWorkspace(user.uid, { language: lang.id })}
                    className={`rounded-md px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      language === lang.id
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Zone 3: Settings Menu + Primary Log Trade CTA */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={!activeAccount}
                onClick={() => setMenuModalOpen(true)}
                className="inline-flex lg:hidden items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900"
              >
                <Menu className="h-3.5 w-3.5" />
                Menu
              </button>
              <button
                type="button"
                disabled={!activeAccount}
                onClick={() => openLogTrade()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                {copy.logTrade}
              </button>
            </div>
          </div>

          {/* Mobile Horizontal Nav Strip */}
          <div className="flex items-center gap-3 overflow-x-auto border-t border-slate-100 px-4 py-2 lg:hidden">
            {sidebarItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'bg-indigo-50 text-indigo-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </header>

        {/* Workspace Main Viewport */}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          {dataError && (
            <div className="mb-6 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">
              {dataError}
            </div>
          )}

          {dataLoading || !activeAccount ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-36 animate-pulse rounded-2xl border border-slate-200 bg-white"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  selectedDate={viewingDate}
                  onSelectedDateChange={setViewingDate}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onNavigateCalendar={() => setActiveTab('calendar')}
                  onNavigateRules={() => setActiveTab('rules')}
                  onNavigateJourney={() => setActiveTab('journey')}
                />
              )}

              {activeTab === 'journey' && (
                <TradeJourneyTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                />
              )}

              {activeTab === 'calendar' && (
                <MonthlyCalendarTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onOpenLogTrade={(d) => openLogTrade(d)}
                />
              )}

              {activeTab === 'journal' && (
                <TradeJournalTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onOpenLogTrade={() => openLogTrade()}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                  onDeleteTrade={(id) => deleteTradeEntry(user.uid, id)}
                />
              )}

              {activeTab === 'ai' && (
                <AiInsightsTab
                  account={activeAccount}
                  accounts={accounts}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onEditTrade={(trade) => openLogTrade(trade.tradeDate, trade)}
                />
              )}

              {activeTab === 'funds' && (
                <FundsTab
                  account={activeAccount}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onCreateCashTx={async (payload) => {
                    await createCashTransaction(user.uid, payload);
                  }}
                  onDeleteCashTx={(txId) => deleteCashTransaction(user.uid, txId)}
                />
              )}

              {activeTab === 'accounts' && (
                <BrokerAccountsTab
                  accounts={accounts}
                  activeAccountId={activeAccount.id}
                  currentUserId={user.uid}
                  currentUserEmail={user.email || ''}
                  trades={trades}
                  cashTransactions={cashTransactions}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onSelectAccount={(id) => updateWorkspace(user.uid, { activeAccountId: id })}
                  onCreateAccount={async (payload) => {
                    const newId = await createBrokerAccount(user.uid, payload);
                    if (payload.status === 'active') {
                      await updateWorkspace(user.uid, { activeAccountId: newId });
                    }
                  }}
                  onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
                  onDeleteAccount={async (id) => {
                    await deleteBrokerAccount(user.uid, id);
                    if (activeAccount.id === id) {
                      const remaining =
                        accounts.find((a) => a.id !== id && (a.status || 'active') === 'active') ||
                        accounts.find((a) => a.id !== id);
                      if (remaining) {
                        await updateWorkspace(user.uid, { activeAccountId: remaining.id });
                      }
                    }
                  }}
                />
              )}

              {activeTab === 'rules' && (
                <LotRulesTab
                  account={activeAccount}
                  lotRules={lotRules}
                  lotStepAmount={lotStepAmount}
                  lotStepIncrement={lotStepIncrement}
                  usdToInrRate={usdToInrRate}
                  language={language}
                  onCreateRule={async (input) => {
                    await createLotRule(user.uid, input);
                  }}
                  onUpdateRule={(id, patch) => updateLotRule(user.uid, id, patch)}
                  onDeleteRule={(id) => deleteLotRule(user.uid, id)}
                  onResetDefaults={() => resetDefaultLotRules(user.uid, lotRules)}
                  onUpdateScaling={(stepAmt, stepInc) =>
                    updateWorkspace(user.uid, {
                      lotStepAmount: stepAmt,
                      lotStepIncrement: stepInc,
                    })
                  }
                />
              )}
            </>
          )}
        </main>
      </div>

      {activeAccount && (
        <>
          <LogTradeModal
            isOpen={logModalOpen}
            onClose={() => {
              setLogModalOpen(false);
              setEditingTrade(null);
            }}
            account={activeAccount}
            trades={trades}
            cashTransactions={cashTransactions}
            lotRules={lotRules}
            lotStepAmount={lotStepAmount}
            lotStepIncrement={lotStepIncrement}
            usdToInrRate={usdToInrRate}
            language={language}
            initialDate={logModalDate}
            editingTrade={editingTrade}
            onSave={async (payload) => {
              await createTradeEntry(user.uid, payload);
            }}
            onUpdate={async (tradeId, patch) => {
              await updateTradeEntry(user.uid, tradeId, patch);
            }}
            onCommitted={(savedDate) => {
              if (savedDate) {
                setViewingDate(savedDate);
              }
            }}
          />

          <SettingsMenuModal
            isOpen={menuModalOpen}
            onClose={() => setMenuModalOpen(false)}
            account={activeAccount}
            workspace={workspace}
            trades={trades}
            cashTransactions={cashTransactions}
            language={language}
            themeId={themeId}
            usdToInrRate={usdToInrRate}
            onUpdateWorkspace={(patch) => updateWorkspace(user.uid, patch)}
            onFetchLiveRate={handleFetchLiveInrRate}
            onUpdateAccount={(id, patch) => updateBrokerAccount(user.uid, id, patch)}
            onNavigateTab={setActiveTab}
          />
        </>
      )}
    </div>
  );
}
