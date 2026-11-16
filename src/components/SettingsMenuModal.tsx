import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  Check,
  ChevronRight,
  Coins,
  FileDown,
  Palette,
  RefreshCw,
  RotateCcw,
  Scale,
  Sliders,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  BrokerAccount,
  CashTransaction,
  InterestMode,
  Language,
  NavTab,
  ThemeId,
  TradeEntry,
  UserWorkspace,
} from '../types';
import { t } from '../utils/i18n';
import { exportAccountPdfStatement } from '../utils/pdfExport';
import { APP_THEMES, getThemeDefinition } from '../utils/themes';
import {
  countMonthTradingDays,
  getDailyTargetRange,
  getLocalDateStr,
  getMonthlyTargetRange,
  round2,
} from '../utils/tradingMath';

type MenuSection = 'menu' | 'themes' | 'daily' | 'monthly' | 'currency' | 'pdf';

interface SettingsMenuModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: BrokerAccount;
  workspace: UserWorkspace | null;
  trades: TradeEntry[];
  cashTransactions: CashTransaction[];
  language: Language;
  themeId: ThemeId;
  usdToInrRate: number;
  onUpdateWorkspace: (
    patch: Partial<
      Pick<
        UserWorkspace,
        | 'language'
        | 'usdToInrRate'
        | 'themeId'
        | 'customCanvasBg'
        | 'customSurfaceBg'
        | 'customTextColor'
        | 'customAccentColor'
        | 'glassBlur'
        | 'glassOpacity'
      >
    >
  ) => Promise<void>;
  onFetchLiveRate: () => Promise<void>;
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
  onNavigateTab: (tab: NavTab) => void;
}

export const SettingsMenuModal: React.FC<SettingsMenuModalProps> = ({
  isOpen,
  onClose,
  account,
  workspace,
  trades,
  cashTransactions,
  language,
  themeId,
  usdToInrRate,
  onUpdateWorkspace,
  onFetchLiveRate,
  onUpdateAccount,
  onNavigateTab,
}) => {
  const copy = t(language);
  const now = new Date();
  const todayStr = getLocalDateStr(now);
  const [activeSection, setActiveSection] = useState<MenuSection>('menu');

  const dRange = getDailyTargetRange(account);
  const mRange = getMonthlyTargetRange(account);
  const autoCurrentMonthDays = countMonthTradingDays(
    now.getFullYear(),
    now.getMonth(),
    Boolean(account.includeWeekends)
  );

  const [rateInput, setRateInput] = useState(usdToInrRate.toFixed(2));
  const [dailyMinInput, setDailyMinInput] = useState(String(dRange.minPct));
  const [dailyMaxInput, setDailyMaxInput] = useState(String(dRange.maxPct));
  const [monthlyMinInput, setMonthlyMinInput] = useState(String(mRange.minPct));
  const [monthlyMaxInput, setMonthlyMaxInput] = useState(String(mRange.maxPct));
  const [monthlyDaysInput, setMonthlyDaysInput] = useState(String(account.monthlyTradingDays));
  const [pdfStartDate, setPdfStartDate] = useState(`${todayStr.slice(0, 7)}-01`);
  const [pdfEndDate, setPdfEndDate] = useState(todayStr);
  const [fetchingRate, setFetchingRate] = useState(false);

  const activeThemeDef = getThemeDefinition(themeId);
  const [canvasBgInput, setCanvasBgInput] = useState(
    workspace?.customCanvasBg || activeThemeDef.swatchBg
  );
  const [surfaceBgInput, setSurfaceBgInput] = useState(
    workspace?.customSurfaceBg || activeThemeDef.swatchSurface
  );
  const [textColorInput, setTextColorInput] = useState(
    workspace?.customTextColor || activeThemeDef.swatchPrimary
  );
  const [accentColorInput, setAccentColorInput] = useState(
    workspace?.customAccentColor || activeThemeDef.swatchAccent
  );
  const [glassBlurInput, setGlassBlurInput] = useState(workspace?.glassBlur ?? 16);
  const [glassOpacityInput, setGlassOpacityInput] = useState(workspace?.glassOpacity ?? 68);

  useEffect(() => {
    if (isOpen) {
      setActiveSection('menu');
    }
  }, [isOpen]);

  useEffect(() => {
    setRateInput(usdToInrRate.toFixed(2));
  }, [usdToInrRate]);

  useEffect(() => {
    const dr = getDailyTargetRange(account);
    const mr = getMonthlyTargetRange(account);
    setDailyMinInput(String(dr.minPct));
    setDailyMaxInput(String(dr.maxPct));
    setMonthlyMinInput(String(mr.minPct));
    setMonthlyMaxInput(String(mr.maxPct));
    setMonthlyDaysInput(String(account.monthlyTradingDays));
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

  useEffect(() => {
    const def = getThemeDefinition(themeId);
    setCanvasBgInput(workspace?.customCanvasBg || def.swatchBg);
    setSurfaceBgInput(workspace?.customSurfaceBg || def.swatchSurface);
    setTextColorInput(workspace?.customTextColor || def.swatchPrimary);
    setAccentColorInput(workspace?.customAccentColor || def.swatchAccent);
    setGlassBlurInput(workspace?.glassBlur ?? 16);
    setGlassOpacityInput(workspace?.glassOpacity ?? 68);
  }, [
    themeId,
    workspace?.customCanvasBg,
    workspace?.customSurfaceBg,
    workspace?.customTextColor,
    workspace?.customAccentColor,
    workspace?.glassBlur,
    workspace?.glassOpacity,
  ]);

  if (!isOpen) return null;

  const commitRate = async () => {
    const val = parseFloat(rateInput);
    if (Number.isFinite(val) && val >= 1) {
      await onUpdateWorkspace({ usdToInrRate: round2(val) });
    } else {
      setRateInput(usdToInrRate.toFixed(2));
    }
  };

  const commitDailyRange = async (minVal: number, maxVal: number) => {
    const minC = round2(Math.min(100, Math.max(0.01, minVal)));
    const maxC = round2(Math.min(100, Math.max(minC, maxVal)));
    setDailyMinInput(String(minC));
    setDailyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      dailyTargetPercent: minC,
      dailyTargetMinPercent: minC,
      dailyTargetMaxPercent: maxC,
    });
  };

  const commitMonthlyRange = async (minVal: number, maxVal: number) => {
    const minC = round2(Math.min(10000, Math.max(0.01, minVal)));
    const maxC = round2(Math.min(10000, Math.max(minC, maxVal)));
    setMonthlyMinInput(String(minC));
    setMonthlyMaxInput(String(maxC));
    await onUpdateAccount(account.id, {
      monthlyTargetPercent: minC,
      monthlyTargetMinPercent: minC,
      monthlyTargetMaxPercent: maxC,
    });
  };

  const commitMonthlyDays = async (val: number) => {
    const clamped = Math.round(Math.min(31, Math.max(1, val)));
    setMonthlyDaysInput(String(clamped));
    await onUpdateAccount(account.id, { autoTradingDays: false, monthlyTradingDays: clamped });
  };

  const handleRefreshRate = async () => {
    setFetchingRate(true);
    try {
      await onFetchLiveRate();
    } finally {
      setFetchingRate(false);
    }
  };

  const handleSetAllDatesPreset = () => {
    const accDates = [
      ...trades.filter((tr) => tr.accountId === account.id).map((tr) => tr.tradeDate),
      ...cashTransactions.filter((tx) => tx.accountId === account.id).map((tx) => tx.txDate),
    ].sort();
    setPdfStartDate(accDates[0] || todayStr);
    setPdfEndDate(accDates[accDates.length - 1] || todayStr);
  };

  const handleSelectThemePreset = async (nextThemeId: ThemeId) => {
    await onUpdateWorkspace({
      themeId: nextThemeId,
      customCanvasBg: '',
      customSurfaceBg: '',
      customTextColor: '',
      customAccentColor: '',
    });
  };

  const handleResetCustomTheme = async () => {
    await onUpdateWorkspace({
      customCanvasBg: '',
      customSurfaceBg: '',
      customTextColor: '',
      customAccentColor: '',
      glassBlur: 16,
      glassOpacity: 68,
    });
  };

  const sectionTitleMap: Record<MenuSection, string> = {
    menu: copy.menuSettings,
    themes: language === 'gu' ? 'થીમ & ગ્લાસ કસ્ટમાઇઝર' : 'Themes & Glass Customizer',
    daily: copy.dailyPlanSettings,
    monthly: copy.monthlyPlanSettings,
    currency: language === 'gu' ? 'ભાષા અને ડોલર ભાવ' : 'Currency & Language',
    pdf: copy.pdfExportTitle,
  };

  const effDaysDisplay =
    account.autoTradingDays !== false ? autoCurrentMonthDays : account.monthlyTradingDays;

  const menuOptions: {
    id: MenuSection;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'themes',
      title:
        language === 'gu'
          ? 'થીમ સ્ટુડિયો (૧૧ થીમ + ગ્લાસ + કસ્ટમાઇઝ)'
          : 'Theme & Glass Customizer (11 Styles)',
      subtitle:
        language === 'gu'
          ? 'ગ્લાસ થીમ, કલર પિકર અને લાઇવ કસ્ટમાઇઝેશન'
          : '11 themes including Glass Aurora + live color & blur sliders',
      icon: <Palette className="h-4 w-4 text-amber-700" />,
    },
    {
      id: 'daily',
      title: copy.dailyPlanSettings,
      subtitle: `${dRange.minPct}%–${dRange.maxPct}%/day · ${
        account.dailyInterestMode === 'compounding' ? copy.compounding : copy.simpleInterest
      }`,
      icon: <Target className="h-4 w-4 text-emerald-700" />,
    },
    {
      id: 'monthly',
      title: copy.monthlyPlanSettings,
      subtitle: `${mRange.minPct}%–${mRange.maxPct}%/mo · ${effDaysDisplay} days ${
        account.autoTradingDays !== false ? '(Auto)' : ''
      } · ${
        account.monthlyInterestMode === 'compounding' ? copy.compounding : copy.simpleInterest
      }`,
      icon: <Calendar className="h-4 w-4 text-sky-700" />,
    },
    {
      id: 'currency',
      title: language === 'gu' ? 'ભાષા અને ડોલર ભાવ ($ → ₹)' : 'USD/INR Rate & Language',
      subtitle: `$1 = ₹${usdToInrRate.toFixed(2)} · ${language === 'gu' ? 'ગુજરાતી' : 'English'}`,
      icon: <Coins className="h-4 w-4 text-amber-700" />,
    },
    {
      id: 'pdf',
      title: copy.pdfExportTitle,
      subtitle: `1 Day · Monthly (1 Row/Day) · All Days · Start → End`,
      icon: <FileDown className="h-4 w-4 text-slate-700" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-menu-title"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            {activeSection !== 'menu' ? (
              <button
                type="button"
                onClick={() => setActiveSection('menu')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {copy.backToMenu}
              </button>
            ) : (
              <Sliders className="h-5 w-5 text-amber-700" />
            )}
            <div>
              <h2 id="settings-menu-title" className="font-display text-base font-bold text-slate-900">
                {sectionTitleMap[activeSection]}
              </h2>
              <p className="text-[11px] text-slate-500">
                {account.accountLabel} ({account.brokerName})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6">
          {activeSection === 'menu' && (
            <div className="space-y-3">
              {menuOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setActiveSection(opt.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left transition-colors hover:border-amber-500 hover:bg-slate-50"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                      {opt.icon}
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{opt.title}</div>
                      <div className="text-xs text-slate-500">{opt.subtitle}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
              ))}

              <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('accounts');
                    onClose();
                  }}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition-colors hover:border-amber-500"
                >
                  <div className="flex items-center gap-2.5">
                    <Briefcase className="h-4 w-4 text-amber-700" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{copy.navAccounts}</div>
                      <div className="text-[11px] text-slate-500">Opening Bal, Leverage &amp; Brokers</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onNavigateTab('rules');
                    onClose();
                  }}
                  className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition-colors hover:border-amber-500"
                >
                  <div className="flex items-center gap-2.5">
                    <Scale className="h-4 w-4 text-amber-700" />
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{copy.navRules}</div>
                      <div className="text-[11px] text-slate-500">Lot Scaling &amp; Multi-Pairs</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </button>
              </div>
            </div>
          )}

          {activeSection === 'themes' && (
            <div className="space-y-6">
              <div>
                <p className="mb-3 text-xs text-slate-500">
                  {language === 'gu'
                    ? '૧૧ થીમ (Glass Aurora સહિત) માંથી પસંદ કરો અથવા નીચે જાતે કલર અને ગ્લાસ બ્લર કસ્ટમાઇઝ કરો.'
                    : 'Choose any of the 11 presets (including Glass Aurora) or customize colors & frosted glass below.'}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {APP_THEMES.map((theme) => {
                    const isSelected = themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => void handleSelectThemePreset(theme.id)}
                        className={`flex flex-col items-start rounded-lg border p-3 text-left transition-all ${
                          isSelected
                            ? 'border-amber-600 ring-2 ring-amber-500/30'
                            : 'border-slate-200 hover:border-slate-400'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-4 w-4 rounded-full border border-slate-300"
                              style={{ backgroundColor: theme.swatchBg }}
                            />
                            <span
                              className="h-4 w-4 rounded-full"
                              style={{ backgroundColor: theme.swatchAccent }}
                            />
                            {theme.isGlass && <Sparkles className="h-3.5 w-3.5 text-sky-600" />}
                          </div>
                          {isSelected && <Check className="h-3.5 w-3.5 text-amber-600" />}
                        </div>
                        <span className="mt-2 text-xs font-semibold text-slate-900">
                          {language === 'gu' ? theme.nameGu : theme.name}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {theme.isGlass ? 'Frosted Glass' : theme.isDark ? 'Dark Theme' : 'Light Theme'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900">{copy.customThemeTitle}</div>
                  <button
                    type="button"
                    onClick={() => void handleResetCustomTheme()}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {copy.resetThemeColors}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-700">
                    <span>Canvas BG</span>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="color"
                        value={canvasBgInput}
                        onChange={(e) => {
                          setCanvasBgInput(e.target.value);
                          void onUpdateWorkspace({ customCanvasBg: e.target.value });
                        }}
                        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[10px] text-slate-600">{canvasBgInput}</span>
                    </div>
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-700">
                    <span>Card Surface</span>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="color"
                        value={surfaceBgInput}
                        onChange={(e) => {
                          setSurfaceBgInput(e.target.value);
                          void onUpdateWorkspace({ customSurfaceBg: e.target.value });
                        }}
                        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[10px] text-slate-600">{surfaceBgInput}</span>
                    </div>
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-700">
                    <span>Primary Text</span>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="color"
                        value={textColorInput}
                        onChange={(e) => {
                          setTextColorInput(e.target.value);
                          void onUpdateWorkspace({ customTextColor: e.target.value });
                        }}
                        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[10px] text-slate-600">{textColorInput}</span>
                    </div>
                  </label>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-700">
                    <span>Accent Color</span>
                    <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1">
                      <input
                        type="color"
                        value={accentColorInput}
                        onChange={(e) => {
                          setAccentColorInput(e.target.value);
                          void onUpdateWorkspace({ customAccentColor: e.target.value });
                        }}
                        className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                      />
                      <span className="font-mono text-[10px] text-slate-600">{accentColorInput}</span>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-3 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700">
                      <span>{copy.glassBlurLabel}</span>
                      <span className="font-mono font-semibold">{glassBlurInput}px</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="36"
                      step="1"
                      value={glassBlurInput}
                      onChange={(e) => setGlassBlurInput(parseInt(e.target.value, 10))}
                      onMouseUp={() =>
                        void onUpdateWorkspace({
                          themeId: 'glass-aurora',
                          glassBlur: glassBlurInput,
                        })
                      }
                      onTouchEnd={() =>
                        void onUpdateWorkspace({
                          themeId: 'glass-aurora',
                          glassBlur: glassBlurInput,
                        })
                      }
                      className="w-full accent-sky-600"
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700">
                      <span>{copy.glassOpacityLabel}</span>
                      <span className="font-mono font-semibold">{glassOpacityInput}%</span>
                    </div>
                    <input
                      type="range"
                      min="25"
                      max="95"
                      step="1"
                      value={glassOpacityInput}
                      onChange={(e) => setGlassOpacityInput(parseInt(e.target.value, 10))}
                      onMouseUp={() =>
                        void onUpdateWorkspace({
                          themeId: 'glass-aurora',
                          glassOpacity: glassOpacityInput,
                        })
                      }
                      onTouchEnd={() =>
                        void onUpdateWorkspace({
                          themeId: 'glass-aurora',
                          glassOpacity: glassOpacityInput,
                        })
                      }
                      className="w-full accent-sky-600"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeSection === 'daily' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  {copy.dailyTargetRange} (0.01% – 100%)
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">{copy.minTarget}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="100"
                      value={dailyMinInput}
                      onChange={(e) => setDailyMinInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">{copy.maxTarget}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="100"
                      value={dailyMaxInput}
                      onChange={(e) => setDailyMaxInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() =>
                        void commitDailyRange(
                          parseFloat(dailyMinInput) || 0.5,
                          parseFloat(dailyMaxInput) || 1.5
                        )
                      }
                      className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copy.saveChanges}
                    </button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {[
                    { min: 0.5, max: 1.5 },
                    { min: 1, max: 2 },
                    { min: 2, max: 5 },
                    { min: 3, max: 7 },
                  ].map((p) => (
                    <button
                      key={`${p.min}-${p.max}`}
                      type="button"
                      onClick={() => void commitDailyRange(p.min, p.max)}
                      className="rounded border border-slate-200 px-2.5 py-1 font-mono text-xs text-slate-700 hover:bg-slate-50"
                    >
                      {p.min}% – {p.max}%
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.dailyMode}
                </label>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                  {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void onUpdateAccount(account.id, { dailyInterestMode: mode })}
                      className={`rounded-md py-2 text-xs font-medium transition-colors ${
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
            </div>
          )}

          {activeSection === 'monthly' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  {copy.monthlyTargetRange} (e.g. 10.00% – 25.00%)
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">{copy.minTarget}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="10000"
                      value={monthlyMinInput}
                      onChange={(e) => setMonthlyMinInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <span className="mb-1 block text-[11px] text-slate-500">{copy.maxTarget}</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max="10000"
                      value={monthlyMaxInput}
                      onChange={(e) => setMonthlyMaxInput(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() =>
                        void commitMonthlyRange(
                          parseFloat(monthlyMinInput) || 10,
                          parseFloat(monthlyMaxInput) || 25
                        )
                      }
                      className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copy.saveChanges}
                    </button>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {[
                    { min: 5, max: 10 },
                    { min: 10, max: 25 },
                    { min: 15, max: 30 },
                    { min: 20, max: 40 },
                  ].map((p) => (
                    <button
                      key={`${p.min}-${p.max}`}
                      type="button"
                      onClick={() => void commitMonthlyRange(p.min, p.max)}
                      className="rounded border border-slate-200 px-2.5 py-1 font-mono text-xs text-slate-700 hover:bg-slate-50"
                    >
                      {p.min}% – {p.max}%
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.monthlyMode}
                </label>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                  {(['compounding', 'simple'] as InterestMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => void onUpdateAccount(account.id, { monthlyInterestMode: mode })}
                      className={`rounded-md py-2 text-xs font-medium transition-colors ${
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

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">{copy.tradingDays}</label>
                  <span className="font-mono text-xs font-semibold text-indigo-700">
                    This Month Auto: {autoCurrentMonthDays}d
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="31"
                    disabled={account.autoTradingDays !== false}
                    value={
                      account.autoTradingDays !== false ? autoCurrentMonthDays : monthlyDaysInput
                    }
                    onChange={(e) => setMonthlyDaysInput(e.target.value)}
                    className="w-28 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                  />
                  {account.autoTradingDays === false && (
                    <button
                      type="button"
                      onClick={() => void commitMonthlyDays(parseInt(monthlyDaysInput, 10) || 22)}
                      className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      {copy.saveChanges}
                    </button>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-indigo-200 bg-indigo-50/40 px-3.5 py-2.5 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={account.autoTradingDays !== false}
                  onChange={(e) =>
                    void onUpdateAccount(account.id, {
                      autoTradingDays: e.target.checked,
                      monthlyTradingDays: e.target.checked
                        ? autoCurrentMonthDays
                        : account.monthlyTradingDays,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>{copy.autoTradingDaysLabel}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={Boolean(account.includeWeekends)}
                  onChange={(e) => {
                    const nextWk = e.target.checked;
                    const nextAutoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), nextWk);
                    void onUpdateAccount(account.id, {
                      includeWeekends: nextWk,
                      ...(account.autoTradingDays !== false ? { monthlyTradingDays: nextAutoDays } : {}),
                    });
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600"
                />
                <span>{copy.includeWeekends}</span>
              </label>
            </div>
          )}

          {activeSection === 'currency' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.usdInrRate} (₹)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    onBlur={() => void commitRate()}
                    className="w-32 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void commitRate()}
                    className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {copy.saveChanges}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRefreshRate()}
                    disabled={fetchingRate}
                    className="rounded-lg border border-slate-300 p-2 text-slate-600 hover:bg-slate-50"
                    title="Fetch live USD/INR rate"
                  >
                    <RefreshCw className={`h-4 w-4 ${fetchingRate ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">Language</label>
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-slate-100 p-1">
                  {(
                    [
                      { id: 'en', label: 'English (EN)' },
                      { id: 'gu', label: 'ગુજરાતી (GU)' },
                    ] as const
                  ).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => void onUpdateWorkspace({ language: lang.id })}
                      className={`rounded-md py-2 text-xs font-medium transition-colors ${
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
            </div>
          )}

          {activeSection === 'pdf' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                {language === 'gu'
                  ? 'Monthly PDF માં ૧ દિવસના તમામ ટ્રેડ્સનો સરવાળો ૧ જ રો માં આવશે; 1 Day, All Days અને Start→End માં તમામ વ્યક્તિગત ટ્રેડ એન્ટ્રી આવશે.'
                  : 'Monthly PDF consolidates each day into 1 summed row (even with 10 trades/day). 1 Day, All Days, and Start → End list every individual trade entry.'}
              </p>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {copy.pdfStartDate}
                  </label>
                  <input
                    type="date"
                    value={pdfStartDate}
                    onChange={(e) => setPdfStartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    {copy.pdfEndDate}
                  </label>
                  <input
                    type="date"
                    value={pdfEndDate}
                    onChange={(e) => setPdfEndDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPdfStartDate(todayStr);
                    setPdfEndDate(todayStr);
                  }}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Today Only
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPdfStartDate(`${todayStr.slice(0, 7)}-01`);
                    setPdfEndDate(todayStr);
                  }}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  This Month
                </button>
                <button
                  type="button"
                  onClick={handleSetAllDatesPreset}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  All Dates
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() =>
                    void exportAccountPdfStatement({
                      reportType: 'daily',
                      account,
                      trades,
                      cashTransactions,
                      usdToInrRate,
                      selectedDate: pdfEndDate,
                      language,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  1 Day PDF ({pdfEndDate})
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
                      selectedMonth: pdfEndDate.slice(0, 7),
                      language,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  {copy.pdfMonthlyBtn} (1 Row/Day)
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
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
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
                      startDate: pdfStartDate,
                      endDate: pdfEndDate,
                      language,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Start → End PDF
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
