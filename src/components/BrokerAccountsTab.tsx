import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Plus,
  Send,
  Shield,
  ShieldCheck,
  Target,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import traderEmblemImg from '../assets/images/trader_profile_emblem_1794831488395.jpg';
import {
  getGmailAccessToken,
  requestGmailAccessToken,
  setGmailAccessToken,
} from '../firebase';
import {
  AccountType,
  BrokerAccount,
  BrokerAccountStatus,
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
  getDailyTargetRange,
  getEffectiveTradingDays,
  getMonthlyTargetRange,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';

interface AccountFormPayload {
  accountLabel: string;
  brokerName: string;
  serverName: string;
  accountNumber: string;
  accountPassword: string;
  accountType: AccountType;
  openingBalance: number;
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
  mobileNumber: string;
  gmailId: string;
  leverage: string;
  status?: BrokerAccountStatus;
  gmailVerified?: boolean;
  otpVerifiedAt?: string;
  approvedAt?: string;
}

interface BrokerAccountsTabProps {
  accounts: BrokerAccount[];
  activeAccountId: string;
  currentUserId: string;
  currentUserEmail: string;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  onSelectAccount: (accountId: string) => Promise<void>;
  onCreateAccount: (payload: AccountFormPayload) => Promise<void>;
  onUpdateAccount: (accountId: string, patch: Partial<AccountFormPayload>) => Promise<void>;
  onDeleteAccount: (accountId: string) => Promise<void>;
}

const LEVERAGE_PRESETS = ['1:100', '1:200', '1:500', '1:1000', '1:2000', 'Unlimited'];

function buildEmptyForm() {
  const now = new Date();
  const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), false);
  return {
    accountLabel: '',
    brokerName: 'Exness',
    serverName: 'Exness-MT5Real',
    accountNumber: '',
    accountPassword: '',
    accountType: 'Standard' as AccountType,
    leverage: '1:500',
    mobileNumber: '',
    gmailId: '',
    openingBalance: '100',
    dailyTargetMinPercent: '0.50',
    dailyTargetMaxPercent: '1.50',
    monthlyTargetMinPercent: '10.00',
    monthlyTargetMaxPercent: '25.00',
    dailyInterestMode: 'compounding' as InterestMode,
    monthlyInterestMode: 'compounding' as InterestMode,
    autoTradingDays: true,
    includeWeekends: false,
    monthlyTradingDays: String(autoDays),
  };
}

export const BrokerAccountsTab: React.FC<BrokerAccountsTabProps> = ({
  accounts,
  activeAccountId,
  currentUserId,
  currentUserEmail,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  onSelectAccount,
  onCreateAccount,
  onUpdateAccount,
  onDeleteAccount,
}) => {
  const copy = t(language);
  const now = new Date();
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [originalGmail, setOriginalGmail] = useState('');
  const [form, setForm] = useState(buildEmptyForm);
  const [saving, setSaving] = useState(false);
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Gmail OTP state
  const [hasGmailToken, setHasGmailToken] = useState(() => Boolean(getGmailAccessToken()));
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpSentTo, setOtpSentTo] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpVerifiedAt, setOtpVerifiedAt] = useState('');
  const [otpError, setOtpError] = useState('');
  const [otpSuccessMsg, setOtpSuccessMsg] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  // Owner approval & destructive action confirmation state
  const [approvalBusyId, setApprovalBusyId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: 'reject' | 'delete';
    account: BrokerAccount;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [bannerNotice, setBannerNotice] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const resetOtpState = () => {
    setOtpSending(false);
    setOtpVerifying(false);
    setOtpSentTo('');
    setOtpCode('');
    setOtpVerified(false);
    setOtpVerifiedAt('');
    setOtpError('');
    setOtpSuccessMsg('');
    setResendCooldown(0);
  };

  const openAddModal = () => {
    setEditingId(null);
    setOriginalGmail('');
    setForm(buildEmptyForm());
    resetOtpState();
    setHasGmailToken(Boolean(getGmailAccessToken()));
    setModalOpen(true);
  };

  const openEditModal = (acc: BrokerAccount) => {
    const dRange = getDailyTargetRange(acc);
    const mRange = getMonthlyTargetRange(acc);
    const isAuto = acc.autoTradingDays !== false;
    const incWk = Boolean(acc.includeWeekends);
    const effDays = isAuto
      ? countMonthTradingDays(now.getFullYear(), now.getMonth(), incWk)
      : acc.monthlyTradingDays;

    setEditingId(acc.id);
    setOriginalGmail((acc.gmailId || '').trim().toLowerCase());
    setForm({
      accountLabel: acc.accountLabel,
      brokerName: acc.brokerName,
      serverName: acc.serverName,
      accountNumber: acc.accountNumber,
      accountPassword: acc.accountPassword,
      accountType: acc.accountType,
      leverage: acc.leverage || '1:500',
      mobileNumber: acc.mobileNumber || '',
      gmailId: acc.gmailId || '',
      openingBalance: String(acc.openingBalance),
      dailyTargetMinPercent: dRange.minPct.toFixed(2),
      dailyTargetMaxPercent: dRange.maxPct.toFixed(2),
      monthlyTargetMinPercent: mRange.minPct.toFixed(2),
      monthlyTargetMaxPercent: mRange.maxPct.toFixed(2),
      dailyInterestMode: acc.dailyInterestMode,
      monthlyInterestMode: acc.monthlyInterestMode,
      autoTradingDays: isAuto,
      includeWeekends: incWk,
      monthlyTradingDays: String(effDays),
    });
    resetOtpState();
    setOtpVerified(Boolean(acc.gmailVerified));
    setOtpVerifiedAt(acc.otpVerifiedAt || '');
    setHasGmailToken(Boolean(getGmailAccessToken()));
    setModalOpen(true);
  };

  const normalizedFormGmail = form.gmailId.trim().toLowerCase();
  const gmailUnchangedInEdit =
    Boolean(editingId) &&
    normalizedFormGmail !== '' &&
    normalizedFormGmail === originalGmail;
  const requiresGmailOtp = !editingId || (normalizedFormGmail !== '' && normalizedFormGmail !== originalGmail);
  const canSubmitAccount = !requiresGmailOtp || otpVerified;

  const handleGmailInputChange = (val: string) => {
    setForm((prev) => ({ ...prev, gmailId: val }));
    const nextNorm = val.trim().toLowerCase();
    if (editingId && nextNorm === originalGmail) {
      setOtpVerified(true);
      setOtpError('');
    } else {
      setOtpVerified(false);
      setOtpVerifiedAt('');
      setOtpSentTo('');
      setOtpCode('');
      setOtpError('');
      setOtpSuccessMsg('');
    }
  };

  const handleSendGmailOtp = async () => {
    const email = form.gmailId.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setOtpError(
        language === 'gu'
          ? 'કૃપા કરીને માન્ય Gmail આઈડી દાખલ કરો.'
          : 'Please enter a valid Gmail / email address first.'
      );
      return;
    }

    setOtpSending(true);
    setOtpError('');
    setOtpSuccessMsg('');
    try {
      let token = getGmailAccessToken();
      if (!token) {
        token = await requestGmailAccessToken();
        setHasGmailToken(true);
      }

      const sendRequest = async (bearer: string) =>
        fetch('/api/otp/send-gmail-otp', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${bearer}`,
          },
          body: JSON.stringify({
            uid: currentUserId,
            gmailId: email,
            accountLabel: form.accountLabel.trim() || `${form.brokerName} Gold`,
            brokerName: form.brokerName.trim() || 'Exness',
            language,
          }),
        });

      let res = await sendRequest(token);
      if (res.status === 401) {
        setGmailAccessToken(null);
        token = await requestGmailAccessToken();
        setHasGmailToken(true);
        res = await sendRequest(token);
      }

      const data = (await res.json().catch(() => ({}))) as {
        sent?: boolean;
        targetEmail?: string;
        error?: string;
      };

      if (!res.ok || !data.sent) {
        throw new Error(data.error || 'Failed to send Gmail OTP.');
      }

      setOtpSentTo(data.targetEmail || email);
      setOtpVerified(false);
      setOtpCode('');
      setResendCooldown(25);
      setOtpSuccessMsg(
        language === 'gu'
          ? `${data.targetEmail || email} પર ૬ અંકનો OTP મોકલી દેવાયો છે.`
          : `6-digit OTP sent to ${data.targetEmail || email}. Check your Gmail inbox.`
      );
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Unable to send Gmail OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyGmailOtp = async () => {
    const email = form.gmailId.trim().toLowerCase();
    const cleanOtp = otpCode.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanOtp)) {
      setOtpError(
        language === 'gu'
          ? 'કૃપા કરીને ૬ અંકનો OTP દાખલ કરો.'
          : 'Please enter the 6-digit OTP code from Gmail.'
      );
      return;
    }

    setOtpVerifying(true);
    setOtpError('');
    try {
      const res = await fetch('/api/otp/verify-gmail-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uid: currentUserId,
          gmailId: email,
          otp: cleanOtp,
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        verified?: boolean;
        verifiedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.verified) {
        throw new Error(data.error || 'OTP verification failed.');
      }

      setOtpVerified(true);
      setOtpVerifiedAt(data.verifiedAt || new Date().toISOString());
      setOtpSuccessMsg(
        language === 'gu'
          ? 'Gmail OTP સફળતાપૂર્વક વેરિફાય થઈ ગયો! હવે તમે એકાઉન્ટ સબમિટ કરી શકો છો.'
          : 'Gmail OTP verified! Submit below to queue this account for owner approval.'
      );
    } catch (err) {
      setOtpError(err instanceof Error ? err.message : 'Failed to verify OTP.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleApproveAccount = async (acc: BrokerAccount) => {
    setApprovalBusyId(acc.id);
    try {
      await onUpdateAccount(acc.id, {
        status: 'active',
        approvedAt: new Date().toISOString(),
      });
      await onSelectAccount(acc.id);
      setBannerNotice(
        language === 'gu'
          ? `${acc.accountLabel} ને Approval મળી ગયું અને Active થઈ ગયું છે!`
          : `${acc.accountLabel} has been approved and activated as your Active Desk.`
      );
      window.setTimeout(() => setBannerNotice(''), 5000);
    } finally {
      setApprovalBusyId(null);
    }
  };

  const handleConfirmRejectOrDelete = async () => {
    if (!confirmAction) return;
    setConfirmBusy(true);
    try {
      if (confirmAction.type === 'reject') {
        await onUpdateAccount(confirmAction.account.id, { status: 'rejected' });
        setBannerNotice(
          language === 'gu'
            ? `${confirmAction.account.accountLabel} વિનંતી Rejected માર્ક થઈ.`
            : `${confirmAction.account.accountLabel} request marked as rejected.`
        );
      } else {
        await onDeleteAccount(confirmAction.account.id);
      }
      setConfirmAction(null);
      window.setTimeout(() => setBannerNotice(''), 4000);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleToggleAutoDays = (checked: boolean) => {
    const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), form.includeWeekends);
    setForm((prev) => ({
      ...prev,
      autoTradingDays: checked,
      monthlyTradingDays: checked ? String(autoDays) : prev.monthlyTradingDays,
    }));
  };

  const handleToggleIncludeWeekends = (checked: boolean) => {
    const autoDays = countMonthTradingDays(now.getFullYear(), now.getMonth(), checked);
    setForm((prev) => ({
      ...prev,
      includeWeekends: checked,
      monthlyTradingDays: prev.autoTradingDays ? String(autoDays) : prev.monthlyTradingDays,
    }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitAccount) {
      setOtpError(
        language === 'gu'
          ? 'પહેલા Gmail OTP વેરિફિકેશન પૂર્ણ કરો.'
          : 'Please complete Gmail OTP verification before saving.'
      );
      return;
    }

    setSaving(true);
    try {
      const dMin = round2(Math.min(100, Math.max(0.01, parseFloat(form.dailyTargetMinPercent) || 0.5)));
      const dMax = round2(
        Math.min(100, Math.max(dMin, parseFloat(form.dailyTargetMaxPercent) || dMin))
      );
      const mMin = round2(
        Math.min(10000, Math.max(0.01, parseFloat(form.monthlyTargetMinPercent) || 10))
      );
      const mMax = round2(
        Math.min(10000, Math.max(mMin, parseFloat(form.monthlyTargetMaxPercent) || mMin))
      );
      const effDays = form.autoTradingDays
        ? countMonthTradingDays(now.getFullYear(), now.getMonth(), form.includeWeekends)
        : Math.min(31, Math.max(1, parseInt(form.monthlyTradingDays, 10) || 22));

      const payload: AccountFormPayload = {
        accountLabel: form.accountLabel.trim() || `${form.brokerName} Gold`,
        brokerName: form.brokerName.trim() || 'Exness',
        serverName: form.serverName.trim(),
        accountNumber: form.accountNumber.trim() || '000000',
        accountPassword: form.accountPassword,
        accountType: form.accountType,
        openingBalance: Math.max(0, parseFloat(form.openingBalance) || 0),
        dailyTargetPercent: dMin,
        dailyTargetMinPercent: dMin,
        dailyTargetMaxPercent: dMax,
        monthlyTargetPercent: mMin,
        monthlyTargetMinPercent: mMin,
        monthlyTargetMaxPercent: mMax,
        dailyInterestMode: form.dailyInterestMode,
        monthlyInterestMode: form.monthlyInterestMode,
        monthlyTradingDays: effDays,
        autoTradingDays: form.autoTradingDays,
        includeWeekends: form.includeWeekends,
        mobileNumber: form.mobileNumber.trim().slice(0, 24),
        gmailId: form.gmailId.trim().slice(0, 120),
        leverage: (form.leverage.trim() || '1:500').slice(0, 20),
      };

      if (editingId) {
        if (!gmailUnchangedInEdit && otpVerified) {
          payload.gmailVerified = true;
          payload.otpVerifiedAt = otpVerifiedAt || new Date().toISOString();
        }
        await onUpdateAccount(editingId, payload);
      } else {
        payload.status = 'pending';
        payload.gmailVerified = true;
        payload.otpVerifiedAt = otpVerifiedAt || new Date().toISOString();
        await onCreateAccount(payload);
        setBannerNotice(
          language === 'gu'
            ? `${payload.accountLabel} Gmail OTP સાથે બની ગયું છે — નીચે Approval આપો એટલે Active થઈ જશે.`
            : `${payload.accountLabel} created via Gmail OTP — approve it below to make it Active.`
        );
        window.setTimeout(() => setBannerNotice(''), 6000);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      // Clipboard blocked in sandboxed context; ignore silently
    }
  };

  const pendingAccounts = accounts.filter((a) => a.status === 'pending');

  return (
    <div className="space-y-6">
      {/* Redesigned Broker Account Hub Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-white p-6">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-amber-200 bg-gradient-to-br from-amber-500 to-indigo-700">
            {!emblemFailed ? (
              <img
                src={traderEmblemImg}
                alt="Broker desk emblem"
                referrerPolicy="no-referrer"
                onError={() => setEmblemFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white">
                <Briefcase className="h-6 w-6" />
              </div>
            )}
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">{copy.navAccounts}</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {language === 'gu'
                ? 'બ્રોકર ID/પાસવર્ડ, મોબાઇલ, Gmail, Leverage, દૈનિક & માસિક ટાર્ગેટ રેન્જ અને ઓટો ટ્રેડિંગ દિવસ મેનેજ કરો.'
                : 'Configure broker credentials, leverage, contact info (Mobile & Gmail), Daily/Monthly target ranges, and auto month trading days.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          {copy.addBrokerAccount}
        </button>
      </div>

      {/* Status Notice Banner */}
      {bannerNotice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{bannerNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerNotice('')}
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Owner Approval Queue for Gmail-OTP Verified Pending Accounts */}
      {pendingAccounts.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                <Clock className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    {copy.pendingApprovalQueueTitle}
                  </h3>
                  <span className="rounded bg-amber-200 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-950">
                    {pendingAccounts.length}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {copy.pendingApprovalQueueDesc}
                  {currentUserEmail ? ` (${currentUserEmail})` : ''}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {pendingAccounts.map((acc) => {
              const busy = approvalBusyId === acc.id;
              return (
                <div
                  key={`pending_${acc.id}`}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-white p-4"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-slate-900">
                        {acc.accountLabel}
                      </span>
                      <span className="text-xs text-slate-500">
                        {acc.brokerName} · #{acc.accountNumber} · {acc.leverage || '1:500'}
                      </span>
                      {acc.gmailVerified && (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          {copy.gmailOtpVerifiedBadge}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                      {acc.gmailId && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Mail className="h-3.5 w-3.5 text-indigo-600" />
                          {acc.gmailId}
                        </span>
                      )}
                      {acc.mobileNumber && (
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Phone className="h-3.5 w-3.5 text-sky-600" />
                          {acc.mobileNumber}
                        </span>
                      )}
                      <span className="font-mono font-semibold text-slate-800">
                        {copy.openingBalance}: {formatUsd(acc.openingBalance)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApproveAccount(acc)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {busy ? '...' : copy.approveActivateBtn}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAction({ type: 'reject', account: acc })}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {copy.rejectRequestBtn}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Account Cards Grid */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {accounts.map((acc) => {
          const accStatus: BrokerAccountStatus = acc.status || 'active';
          const isActive = acc.id === activeAccountId && accStatus === 'active';
          const accTrades = trades.filter((tr) => tr.accountId === acc.id);
          const accCash = cashTransactions.filter((tx) => tx.accountId === acc.id);
          const currentBal = computeCurrentBalance(acc.openingBalance, accTrades, accCash);
          const netPnl = round2(accTrades.reduce((s, tr) => s + tr.pnlUsd, 0));
          const lotInfo = resolveAllowedLot(currentBal, lotRules, lotStepAmount, lotStepIncrement);
          const dRange = getDailyTargetRange(acc);
          const mRange = getMonthlyTargetRange(acc);
          const effDays = getEffectiveTradingDays(now.getFullYear(), now.getMonth(), acc);
          const showPwd = Boolean(visiblePasswords[acc.id]);

          return (
            <div
              key={acc.id}
              className={`rounded-2xl border bg-white p-6 transition-colors ${
                isActive
                  ? 'border-amber-500 ring-1 ring-amber-400/40'
                  : accStatus === 'pending'
                    ? 'border-amber-300 bg-amber-50/20'
                    : accStatus === 'rejected'
                      ? 'border-rose-200 bg-rose-50/10'
                      : 'border-slate-200'
              }`}
            >
              {/* Top Row */}
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-bold text-slate-900">
                      {acc.accountLabel}
                    </h3>
                    {isActive && (
                      <span className="text-xs font-semibold text-amber-700">· Active Desk</span>
                    )}
                    {accStatus === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        <Clock className="h-3 w-3" />
                        {copy.statusPending}
                      </span>
                    )}
                    {accStatus === 'rejected' && (
                      <span className="inline-flex items-center gap-1 rounded bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                        <XCircle className="h-3 w-3" />
                        {copy.statusRejected}
                      </span>
                    )}
                    {acc.gmailVerified && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                        <ShieldCheck className="h-3 w-3" />
                        OTP
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{acc.brokerName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{acc.accountType}</span>
                    {acc.serverName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{acc.serverName}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-indigo-700">
                      <Gauge className="h-3 w-3" /> {acc.leverage || '1:500'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {accStatus === 'active' && !isActive && (
                    <button
                      type="button"
                      onClick={() => void onSelectAccount(acc.id)}
                      className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap"
                    >
                      Select
                    </button>
                  )}
                  {accStatus !== 'active' && (
                    <button
                      type="button"
                      disabled={approvalBusyId === acc.id}
                      onClick={() => void handleApproveAccount(acc)}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                    >
                      {approvalBusyId === acc.id ? '...' : copy.approveActivateBtn}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(acc)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    aria-label="Edit account"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  {accounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'delete', account: acc })}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      aria-label="Delete account"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Balance & Lot Strip */}
              <div className="mt-4 grid grid-cols-3 gap-3 border-y border-slate-100 py-3.5">
                <div>
                  <div className="text-[11px] text-slate-500">{copy.currentBalance}</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-slate-900">
                    {formatUsd(currentBal)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {formatInr(currentBal, usdToInrRate)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{copy.openingBalance}</div>
                  <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-800">
                    {formatUsd(acc.openingBalance)}
                  </div>
                  <div
                    className={`font-mono text-[11px] font-semibold tabular-nums ${
                      netPnl >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {formatUsd(netPnl, true)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">{copy.allowedLot}</div>
                  <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-amber-700">
                    {formatLot(lotInfo.allowedLot)}
                  </div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-500">
                    {effDays}d/mo {acc.autoTradingDays !== false ? '(Auto)' : ''}
                  </div>
                </div>
              </div>

              {/* Target Ranges Summary */}
              <div className="mt-3.5 grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/50 px-3 py-2">
                  <div className="text-[11px] font-medium text-emerald-800">
                    {copy.dailyTargetRange}
                  </div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                    {dRange.minPct}% – {dRange.maxPct}%
                  </div>
                </div>
                <div className="rounded-lg border border-sky-200/80 bg-sky-50/50 px-3 py-2">
                  <div className="text-[11px] font-medium text-sky-800">
                    {copy.monthlyTargetRange}
                  </div>
                  <div className="mt-0.5 font-mono font-bold tabular-nums text-slate-900">
                    {mRange.minPct}% – {mRange.maxPct}%
                  </div>
                </div>
              </div>

              {/* Contact & Credentials Reference */}
              <div className="mt-3.5 space-y-2 text-xs">
                {(acc.mobileNumber || acc.gmailId) && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {acc.mobileNumber && (
                      <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                        <span className="inline-flex items-center gap-1.5 text-slate-500">
                          <Phone className="h-3.5 w-3.5 text-sky-600" />
                          <span className="font-mono font-medium text-slate-900">
                            {acc.mobileNumber}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.mobileNumber!, `mob_${acc.id}`)}
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Copy mobile number"
                        >
                          {copiedKey === `mob_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                    {acc.gmailId && (
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-500">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                          <span className="truncate font-mono font-medium text-slate-900">
                            {acc.gmailId}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.gmailId!, `gm_${acc.id}`)}
                          className="shrink-0 text-slate-400 hover:text-slate-700"
                          aria-label="Copy Gmail"
                        >
                          {copiedKey === `gm_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">{copy.accountNumber}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium tabular-nums text-slate-900">
                      {acc.accountNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(acc.accountNumber, `id_${acc.id}`)}
                      className="text-slate-400 hover:text-slate-700"
                      aria-label="Copy account ID"
                    >
                      {copiedKey === `id_${acc.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <span className="text-slate-500">{copy.accountPassword}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-900">
                      {acc.accountPassword
                        ? showPwd
                          ? acc.accountPassword
                          : '••••••••'
                        : 'Not saved'}
                    </span>
                    {acc.accountPassword && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setVisiblePasswords((p) => ({ ...p, [acc.id]: !p[acc.id] }))
                          }
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Toggle password visibility"
                        >
                          {showPwd ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopy(acc.accountPassword, `pw_${acc.id}`)}
                          className="text-slate-400 hover:text-slate-700"
                          aria-label="Copy password"
                        >
                          {copiedKey === `pw_${acc.id}` ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Redesigned 4-Section Add / Edit Broker Account Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {editingId ? copy.editAccount : copy.addBrokerAccount}
                </h3>
                <p className="text-xs text-slate-500">
                  {language === 'gu'
                    ? 'બ્રોકર વિગતો, સંપર્ક માહિતી, ટાર્ગેટ રેન્જ અને ઓટો ટ્રેડિંગ દિવસ સેટ કરો'
                    : 'Configure broker profile, contact details, daily/monthly target ranges, and auto month schedule'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-5 p-6">
              {/* Section 1: Broker Identity & Leverage */}
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-800">
                  <Briefcase className="h-4 w-4" />
                  <span>1. Broker Profile &amp; Leverage</span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountLabel}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={form.accountLabel}
                      onChange={(e) => setForm({ ...form, accountLabel: e.target.value })}
                      placeholder="e.g. Exness Gold Main"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.brokerName}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={form.brokerName}
                      onChange={(e) => setForm({ ...form, brokerName: e.target.value })}
                      placeholder="Exness / XM / Octa"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {['Exness', 'XM', 'Octa', 'IC Markets', 'Deriv'].map((b) => (
                        <button
                          key={b}
                          type="button"
                          onClick={() => setForm({ ...form, brokerName: b })}
                          className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-indigo-400 hover:text-indigo-700"
                        >
                          {b}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.serverName}
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={form.serverName}
                      onChange={(e) => setForm({ ...form, serverName: e.target.value })}
                      placeholder="e.g. Exness-MT5Real8"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountType}
                    </label>
                    <select
                      value={form.accountType}
                      onChange={(e) =>
                        setForm({ ...form, accountType: e.target.value as AccountType })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-600 focus:outline-none"
                    >
                      {(['Standard', 'Cent', 'Raw Spread', 'Pro', 'Demo'] as AccountType[]).map(
                        (type) => (
                          <option key={type} value={type}>
                            {type}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.leverageLabel}
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={form.leverage}
                      onChange={(e) => setForm({ ...form, leverage: e.target.value })}
                      placeholder="1:500"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-indigo-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-slate-500">Presets:</span>
                  {LEVERAGE_PRESETS.map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setForm({ ...form, leverage: lev })}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                        form.leverage === lev
                          ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {lev}
                    </button>
                  ))}
                </div>
              </div>

              {/* Section 2: Contact Info & Gmail OTP Verification */}
              <div className="space-y-3 rounded-xl border border-sky-200/80 bg-sky-50/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-sky-900">
                    <Mail className="h-4 w-4" />
                    <span>
                      2. {copy.mobileNumber} &amp; {copy.otpStepTitle}
                    </span>
                  </div>
                  {otpVerified && (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {copy.gmailOtpVerifiedBadge}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.mobileNumber}
                    </label>
                    <input
                      type="tel"
                      maxLength={24}
                      value={form.mobileNumber}
                      onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-sky-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.gmailId} {!editingId && <span className="text-rose-600">*</span>}
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        required={!editingId}
                        maxLength={120}
                        value={form.gmailId}
                        onChange={(e) => handleGmailInputChange(e.target.value)}
                        placeholder="yourname@gmail.com"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-sky-600 focus:outline-none"
                      />
                      {requiresGmailOtp && !otpVerified && (
                        <button
                          type="button"
                          disabled={otpSending || resendCooldown > 0 || !form.gmailId.trim()}
                          onClick={() => void handleSendGmailOtp()}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {otpSending
                            ? '...'
                            : resendCooldown > 0
                              ? `${resendCooldown}s`
                              : otpSentTo
                                ? copy.resendOtpBtn
                                : hasGmailToken
                                  ? copy.sendOtpBtn
                                  : copy.authorizeAndSendOtpBtn}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* OTP Entry Box */}
                {requiresGmailOtp && !otpVerified && (
                  <div className="rounded-lg border border-sky-200 bg-white p-3 space-y-2.5">
                    <div className="text-[11px] text-slate-600">{copy.otpRequiredHint}</div>
                    {otpSentTo && (
                      <div className="flex flex-wrap items-end gap-2">
                        <div className="flex-1 min-w-[160px]">
                          <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                            {copy.otpCodeLabel}
                          </label>
                          <div className="relative">
                            <KeyRound className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={otpCode}
                              onChange={(e) =>
                                setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="123456"
                              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 font-mono text-sm font-bold tracking-[0.25em] text-slate-900 focus:border-indigo-600 focus:outline-none"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={otpVerifying || otpCode.length !== 6}
                          onClick={() => void handleVerifyGmailOtp()}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {otpVerifying ? '...' : copy.verifyOtpBtn}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {otpError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                    {otpError}
                  </div>
                )}
                {otpSuccessMsg && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    {otpSuccessMsg}
                  </div>
                )}
              </div>

              {/* Section 3: Credentials & Opening Balance */}
              <div className="space-y-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                  <Shield className="h-4 w-4" />
                  <span>3. Login Credentials &amp; {copy.openingBalance}</span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountNumber}
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={form.accountNumber}
                      onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                      placeholder="MT4/MT5 Login ID"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.accountPassword}
                    </label>
                    <input
                      type="password"
                      maxLength={128}
                      value={form.accountPassword}
                      onChange={(e) => setForm({ ...form, accountPassword: e.target.value })}
                      placeholder="Reference password"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.openingBalance} ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={form.openingBalance}
                      onChange={(e) => setForm({ ...form, openingBalance: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 4: Daily & Monthly Target Ranges + Auto Month Days */}
              <div className="space-y-4 rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <Target className="h-4 w-4" />
                  <span>4. Target Ranges &amp; Auto Month Schedule</span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {copy.dailyTargetRange} (e.g. 0.50% – 1.50%)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.minTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="100"
                          required
                          value={form.dailyTargetMinPercent}
                          onChange={(e) =>
                            setForm({ ...form, dailyTargetMinPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.maxTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="100"
                          required
                          value={form.dailyTargetMaxPercent}
                          onChange={(e) =>
                            setForm({ ...form, dailyTargetMaxPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {copy.monthlyTargetRange} (e.g. 10% – 25%)
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.minTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="10000"
                          required
                          value={form.monthlyTargetMinPercent}
                          onChange={(e) =>
                            setForm({ ...form, monthlyTargetMinPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                      <div>
                        <span className="mb-0.5 block text-[10px] text-slate-500">
                          {copy.maxTarget}
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          max="10000"
                          required
                          value={form.monthlyTargetMaxPercent}
                          onChange={(e) =>
                            setForm({ ...form, monthlyTargetMaxPercent: e.target.value })
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm tabular-nums focus:border-emerald-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.dailyMode}
                    </label>
                    <select
                      value={form.dailyInterestMode}
                      onChange={(e) =>
                        setForm({ ...form, dailyInterestMode: e.target.value as InterestMode })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="compounding">{copy.compounding}</option>
                      <option value="simple">{copy.simpleInterest}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.monthlyMode}
                    </label>
                    <select
                      value={form.monthlyInterestMode}
                      onChange={(e) =>
                        setForm({ ...form, monthlyInterestMode: e.target.value as InterestMode })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs focus:border-emerald-600 focus:outline-none"
                    >
                      <option value="compounding">{copy.compounding}</option>
                      <option value="simple">{copy.simpleInterest}</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      {copy.tradingDays}
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      disabled={form.autoTradingDays}
                      value={form.monthlyTradingDays}
                      onChange={(e) => setForm({ ...form, monthlyTradingDays: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.autoTradingDays}
                      onChange={(e) => handleToggleAutoDays(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                    />
                    <span>{copy.autoTradingDaysLabel}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={form.includeWeekends}
                      onChange={(e) => handleToggleIncludeWeekends(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-amber-600"
                    />
                    <span>{copy.includeWeekends}</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="text-[11px] text-slate-500">
                  {!canSubmitAccount &&
                    (language === 'gu'
                      ? 'સબમિટ કરતા પહેલા Gmail OTP વેરિફાય કરો.'
                      : 'Complete Gmail OTP verification to enable saving.')}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copy.cancel}
                  </button>
                  <button
                    type="submit"
                    disabled={saving || !canSubmitAccount}
                    className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    {saving ? '...' : copy.saveChanges}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Dialog for Reject / Delete Actions */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {confirmAction.type === 'reject'
                    ? copy.confirmRejectTitle
                    : copy.confirmDeleteAccountTitle}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  {confirmAction.type === 'reject'
                    ? copy.confirmRejectDesc
                    : copy.confirmDeleteAccountDesc}
                </p>
                <div className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800">
                  {confirmAction.account.accountLabel} ({confirmAction.account.brokerName} · #
                  {confirmAction.account.accountNumber})
                </div>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copy.cancel}
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmRejectOrDelete()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {confirmBusy
                  ? '...'
                  : confirmAction.type === 'reject'
                    ? copy.rejectRequestBtn
                    : copy.delete}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
