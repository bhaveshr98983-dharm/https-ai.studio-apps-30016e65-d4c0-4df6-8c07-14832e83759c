import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AccountType,
  BrokerAccount,
  BrokerAccountStatus,
  CashTransaction,
  CashTxType,
  InterestMode,
  Language,
  LotRuleTier,
  ThemeId,
  TradeDirection,
  TradeEntry,
  UserWorkspace,
} from '../types';
import { DEFAULT_LOT_TIER_SEEDS, round2 } from '../utils/tradingMath';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampStr(val: string, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function clampNum(val: number, min: number, max: number): number {
  const n = Number.isFinite(val) ? val : min;
  return Math.min(max, Math.max(min, n));
}

export async function ensureUserWorkspaceSeeded(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    return;
  }

  const defaultAccountId = 'acc_primary_xauusd';
  const batch = writeBatch(db);

  batch.set(userRef, {
    uid: user.uid,
    email: clampStr(user.email || 'trader@aurumledger.app', 200),
    displayName: clampStr(user.displayName || 'Gold Trader', 120),
    language: 'en' as Language,
    usdToInrRate: 84.5,
    activeAccountId: defaultAccountId,
    lotStepAmount: 300,
    lotStepIncrement: 0.01,
    themeId: 'aurum-light' as ThemeId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  for (const seed of DEFAULT_LOT_TIER_SEEDS) {
    const ruleRef = doc(db, 'users', user.uid, 'lotRules', seed.id);
    batch.set(ruleRef, {
      id: seed.id,
      userId: user.uid,
      minBalance: seed.minBalance,
      maxBalance: seed.maxBalance,
      lotSize: seed.lotSize,
      sortOrder: seed.sortOrder,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const now = new Date();
  const autoMonthDays = Array.from(
    { length: new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() },
    (_, i) => new Date(now.getFullYear(), now.getMonth(), i + 1).getDay()
  ).filter((d) => d !== 0 && d !== 6).length;

  const accountRef = doc(db, 'users', user.uid, 'brokerAccounts', defaultAccountId);
  batch.set(accountRef, {
    id: defaultAccountId,
    userId: user.uid,
    accountLabel: 'Primary Gold Account',
    brokerName: 'Exness',
    serverName: 'Exness-MT5Real',
    accountNumber: '10042891',
    accountPassword: '',
    accountType: 'Standard' as AccountType,
    openingBalance: 100,
    dailyTargetPercent: 0.5,
    dailyTargetMinPercent: 0.5,
    dailyTargetMaxPercent: 1.5,
    monthlyTargetPercent: 10,
    monthlyTargetMinPercent: 10,
    monthlyTargetMaxPercent: 25,
    dailyInterestMode: 'compounding' as InterestMode,
    monthlyInterestMode: 'compounding' as InterestMode,
    monthlyTradingDays: autoMonthDays,
    autoTradingDays: true,
    includeWeekends: false,
    mobileNumber: '',
    gmailId: clampStr(user.email || '', 120),
    leverage: '1:500',
    status: 'active' as BrokerAccountStatus,
    gmailVerified: Boolean(user.emailVerified),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export function subscribeWorkspace(
  uid: string,
  onData: (ws: UserWorkspace | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserWorkspace) : null);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeLotRules(
  uid: string,
  onData: (rules: LotRuleTier[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/lotRules`;
  const q = query(collection(db, 'users', uid, 'lotRules'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as LotRuleTier)
        .sort((a, b) => a.minBalance - b.minBalance || a.sortOrder - b.sortOrder);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeBrokerAccounts(
  uid: string,
  onData: (accounts: BrokerAccount[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/brokerAccounts`;
  const q = query(collection(db, 'users', uid, 'brokerAccounts'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as BrokerAccount);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

function getCreatedSeconds(val: unknown): number {
  if (val && typeof val === 'object' && 'seconds' in val) {
    const s = (val as { seconds?: unknown }).seconds;
    return typeof s === 'number' ? s : 0;
  }
  return 0;
}

export function subscribeTrades(
  uid: string,
  onData: (trades: TradeEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/trades`;
  const q = query(collection(db, 'users', uid, 'trades'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as TradeEntry)
        .sort(
          (a, b) =>
            b.tradeDate.localeCompare(a.tradeDate) ||
            getCreatedSeconds(b.createdAt) - getCreatedSeconds(a.createdAt)
        );
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function updateWorkspace(
  uid: string,
  patch: Partial<
    Pick<
      UserWorkspace,
      | 'displayName'
      | 'language'
      | 'usdToInrRate'
      | 'activeAccountId'
      | 'lotStepAmount'
      | 'lotStepIncrement'
      | 'themeId'
      | 'customCanvasBg'
      | 'customSurfaceBg'
      | 'customTextColor'
      | 'customAccentColor'
      | 'glassBlur'
      | 'glassOpacity'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.displayName !== undefined) cleanPatch.displayName = clampStr(patch.displayName, 120);
  if (patch.language !== undefined) cleanPatch.language = patch.language === 'gu' ? 'gu' : 'en';
  if (patch.usdToInrRate !== undefined) {
    cleanPatch.usdToInrRate = clampNum(round2(patch.usdToInrRate), 1, 1000);
  }
  if (patch.activeAccountId !== undefined) {
    cleanPatch.activeAccountId = clampStr(patch.activeAccountId, 128);
  }
  if (patch.lotStepAmount !== undefined) {
    cleanPatch.lotStepAmount = clampNum(round2(patch.lotStepAmount), 1, 1000000);
  }
  if (patch.lotStepIncrement !== undefined) {
    cleanPatch.lotStepIncrement = clampNum(round2(patch.lotStepIncrement), 0.01, 100);
  }
  if (patch.themeId !== undefined) {
    cleanPatch.themeId = clampStr(patch.themeId, 40);
  }
  if (patch.customCanvasBg !== undefined) {
    cleanPatch.customCanvasBg = clampStr(patch.customCanvasBg, 20);
  }
  if (patch.customSurfaceBg !== undefined) {
    cleanPatch.customSurfaceBg = clampStr(patch.customSurfaceBg, 20);
  }
  if (patch.customTextColor !== undefined) {
    cleanPatch.customTextColor = clampStr(patch.customTextColor, 20);
  }
  if (patch.customAccentColor !== undefined) {
    cleanPatch.customAccentColor = clampStr(patch.customAccentColor, 20);
  }
  if (patch.glassBlur !== undefined) {
    cleanPatch.glassBlur = Math.round(clampNum(patch.glassBlur, 0, 40));
  }
  if (patch.glassOpacity !== undefined) {
    cleanPatch.glassOpacity = Math.round(clampNum(patch.glassOpacity, 10, 100));
  }

  try {
    await updateDoc(doc(db, 'users', uid), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createBrokerAccount(
  uid: string,
  input: {
    accountLabel: string;
    brokerName: string;
    serverName: string;
    accountNumber: string;
    accountPassword: string;
    accountType: AccountType;
    openingBalance: number;
    dailyTargetPercent: number;
    dailyTargetMinPercent?: number;
    dailyTargetMaxPercent?: number;
    monthlyTargetPercent?: number;
    monthlyTargetMinPercent?: number;
    monthlyTargetMaxPercent?: number;
    dailyInterestMode: InterestMode;
    monthlyInterestMode: InterestMode;
    monthlyTradingDays: number;
    autoTradingDays?: boolean;
    includeWeekends?: boolean;
    mobileNumber?: string;
    gmailId?: string;
    leverage?: string;
    status?: BrokerAccountStatus;
    gmailVerified?: boolean;
    otpVerifiedAt?: string;
    approvedAt?: string;
  }
): Promise<string> {
  const accountId = makeSafeId('acc');
  const path = `users/${uid}/brokerAccounts/${accountId}`;

  const dMin = clampNum(
    round2(input.dailyTargetMinPercent ?? input.dailyTargetPercent),
    0.01,
    100
  );
  const dMax = clampNum(
    round2(Math.max(dMin, input.dailyTargetMaxPercent ?? dMin)),
    0.01,
    100
  );
  const mMin = clampNum(
    round2(input.monthlyTargetMinPercent ?? input.monthlyTargetPercent ?? 10),
    0.01,
    10000
  );
  const mMax = clampNum(
    round2(Math.max(mMin, input.monthlyTargetMaxPercent ?? mMin)),
    0.01,
    10000
  );

  const payload: Record<string, unknown> = {
    id: accountId,
    userId: uid,
    accountLabel: clampStr(input.accountLabel, 80) || 'Gold Account',
    brokerName: clampStr(input.brokerName, 80) || 'Broker',
    serverName: clampStr(input.serverName, 80),
    accountNumber: clampStr(input.accountNumber, 64) || '0000',
    accountPassword: clampStr(input.accountPassword, 128),
    accountType: input.accountType,
    openingBalance: clampNum(round2(input.openingBalance), 0, 100000000),
    dailyTargetPercent: dMin,
    dailyTargetMinPercent: dMin,
    dailyTargetMaxPercent: dMax,
    monthlyTargetPercent: mMin,
    monthlyTargetMinPercent: mMin,
    monthlyTargetMaxPercent: mMax,
    dailyInterestMode: input.dailyInterestMode,
    monthlyInterestMode: input.monthlyInterestMode,
    monthlyTradingDays: Math.round(clampNum(input.monthlyTradingDays, 1, 31)),
    autoTradingDays: input.autoTradingDays !== false,
    includeWeekends: Boolean(input.includeWeekends),
    mobileNumber: clampStr(input.mobileNumber || '', 24),
    gmailId: clampStr(input.gmailId || '', 120),
    leverage: clampStr(input.leverage || '1:500', 20) || '1:500',
    status: input.status || 'pending',
    gmailVerified: Boolean(input.gmailVerified),
    ...(input.otpVerifiedAt ? { otpVerifiedAt: clampStr(input.otpVerifiedAt, 40) } : {}),
    ...(input.approvedAt ? { approvedAt: clampStr(input.approvedAt, 40) } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'brokerAccounts', accountId), payload);
    return accountId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateBrokerAccount(
  uid: string,
  accountId: string,
  patch: Partial<{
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
    status: BrokerAccountStatus;
    gmailVerified: boolean;
    otpVerifiedAt: string;
    approvedAt: string;
  }>
): Promise<void> {
  const path = `users/${uid}/brokerAccounts/${accountId}`;
  const cleanPatch: Record<string, unknown> = { updatedAt: serverTimestamp() };

  if (patch.accountLabel !== undefined) {
    cleanPatch.accountLabel = clampStr(patch.accountLabel, 80) || 'Gold Account';
  }
  if (patch.brokerName !== undefined) {
    cleanPatch.brokerName = clampStr(patch.brokerName, 80) || 'Broker';
  }
  if (patch.serverName !== undefined) cleanPatch.serverName = clampStr(patch.serverName, 80);
  if (patch.accountNumber !== undefined) {
    cleanPatch.accountNumber = clampStr(patch.accountNumber, 64) || '0000';
  }
  if (patch.accountPassword !== undefined) {
    cleanPatch.accountPassword = clampStr(patch.accountPassword, 128);
  }
  if (patch.accountType !== undefined) cleanPatch.accountType = patch.accountType;
  if (patch.openingBalance !== undefined) {
    cleanPatch.openingBalance = clampNum(round2(patch.openingBalance), 0, 100000000);
  }
  if (patch.dailyTargetPercent !== undefined && Number.isFinite(patch.dailyTargetPercent)) {
    cleanPatch.dailyTargetPercent = clampNum(round2(patch.dailyTargetPercent), 0.01, 100);
  }
  if (patch.dailyTargetMinPercent !== undefined && Number.isFinite(patch.dailyTargetMinPercent)) {
    const clampedMin = clampNum(round2(patch.dailyTargetMinPercent), 0.01, 100);
    cleanPatch.dailyTargetMinPercent = clampedMin;
    if (patch.dailyTargetPercent === undefined) {
      cleanPatch.dailyTargetPercent = clampedMin;
    }
  }
  if (patch.dailyTargetMaxPercent !== undefined && Number.isFinite(patch.dailyTargetMaxPercent)) {
    const minRef =
      typeof cleanPatch.dailyTargetMinPercent === 'number'
        ? cleanPatch.dailyTargetMinPercent
        : 0.01;
    cleanPatch.dailyTargetMaxPercent = clampNum(
      round2(Math.max(minRef, patch.dailyTargetMaxPercent)),
      0.01,
      100
    );
  }
  if (patch.monthlyTargetPercent !== undefined && Number.isFinite(patch.monthlyTargetPercent)) {
    cleanPatch.monthlyTargetPercent = clampNum(round2(patch.monthlyTargetPercent), 0.01, 10000);
  }
  if (
    patch.monthlyTargetMinPercent !== undefined &&
    Number.isFinite(patch.monthlyTargetMinPercent)
  ) {
    const clampedMMin = clampNum(round2(patch.monthlyTargetMinPercent), 0.01, 10000);
    cleanPatch.monthlyTargetMinPercent = clampedMMin;
    if (patch.monthlyTargetPercent === undefined) {
      cleanPatch.monthlyTargetPercent = clampedMMin;
    }
  }
  if (
    patch.monthlyTargetMaxPercent !== undefined &&
    Number.isFinite(patch.monthlyTargetMaxPercent)
  ) {
    const mMinRef =
      typeof cleanPatch.monthlyTargetMinPercent === 'number'
        ? cleanPatch.monthlyTargetMinPercent
        : 0.01;
    cleanPatch.monthlyTargetMaxPercent = clampNum(
      round2(Math.max(mMinRef, patch.monthlyTargetMaxPercent)),
      0.01,
      10000
    );
  }
  if (patch.dailyInterestMode !== undefined) {
    cleanPatch.dailyInterestMode = patch.dailyInterestMode;
  }
  if (patch.monthlyInterestMode !== undefined) {
    cleanPatch.monthlyInterestMode = patch.monthlyInterestMode;
  }
  if (patch.monthlyTradingDays !== undefined) {
    cleanPatch.monthlyTradingDays = Math.round(clampNum(patch.monthlyTradingDays, 1, 31));
  }
  if (patch.autoTradingDays !== undefined) {
    cleanPatch.autoTradingDays = Boolean(patch.autoTradingDays);
  }
  if (patch.includeWeekends !== undefined) {
    cleanPatch.includeWeekends = Boolean(patch.includeWeekends);
  }
  if (patch.mobileNumber !== undefined) {
    cleanPatch.mobileNumber = clampStr(patch.mobileNumber, 24);
  }
  if (patch.gmailId !== undefined) {
    cleanPatch.gmailId = clampStr(patch.gmailId, 120);
  }
  if (patch.leverage !== undefined) {
    cleanPatch.leverage = clampStr(patch.leverage, 20);
  }
  if (patch.status !== undefined) {
    cleanPatch.status =
      patch.status === 'pending' || patch.status === 'rejected' ? patch.status : 'active';
  }
  if (patch.gmailVerified !== undefined) {
    cleanPatch.gmailVerified = Boolean(patch.gmailVerified);
  }
  if (patch.otpVerifiedAt !== undefined) {
    cleanPatch.otpVerifiedAt = clampStr(patch.otpVerifiedAt, 40);
  }
  if (patch.approvedAt !== undefined) {
    cleanPatch.approvedAt = clampStr(patch.approvedAt, 40);
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'brokerAccounts', accountId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteBrokerAccount(uid: string, accountId: string): Promise<void> {
  const path = `users/${uid}/brokerAccounts/${accountId}`;
  try {
    const tradesQ = query(
      collection(db, 'users', uid, 'trades'),
      where('userId', '==', uid),
      where('accountId', '==', accountId)
    );
    const cashQ = query(
      collection(db, 'users', uid, 'cashTransactions'),
      where('userId', '==', uid),
      where('accountId', '==', accountId)
    );
    const [tradesSnap, cashSnap] = await Promise.all([getDocs(tradesQ), getDocs(cashQ)]);
    const batch = writeBatch(db);
    tradesSnap.docs.forEach((d) => batch.delete(d.ref));
    cashSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'brokerAccounts', accountId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function createLotRule(
  uid: string,
  input: { minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }
): Promise<string> {
  const ruleId = makeSafeId('rule');
  const path = `users/${uid}/lotRules/${ruleId}`;
  const minB = clampNum(round2(input.minBalance), 0, 100000000);
  const maxB = clampNum(round2(input.maxBalance), minB, 100000000);

  try {
    await setDoc(doc(db, 'users', uid, 'lotRules', ruleId), {
      id: ruleId,
      userId: uid,
      minBalance: minB,
      maxBalance: maxB,
      lotSize: clampNum(round2(input.lotSize), 0.01, 1000),
      sortOrder: Math.round(clampNum(input.sortOrder, 0, 1000)),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ruleId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateLotRule(
  uid: string,
  ruleId: string,
  patch: { minBalance: number; maxBalance: number; lotSize: number; sortOrder: number }
): Promise<void> {
  const path = `users/${uid}/lotRules/${ruleId}`;
  const minB = clampNum(round2(patch.minBalance), 0, 100000000);
  const maxB = clampNum(round2(patch.maxBalance), minB, 100000000);

  try {
    await updateDoc(doc(db, 'users', uid, 'lotRules', ruleId), {
      minBalance: minB,
      maxBalance: maxB,
      lotSize: clampNum(round2(patch.lotSize), 0.01, 1000),
      sortOrder: Math.round(clampNum(patch.sortOrder, 0, 1000)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteLotRule(uid: string, ruleId: string): Promise<void> {
  const path = `users/${uid}/lotRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'lotRules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function resetDefaultLotRules(
  uid: string,
  currentRules: LotRuleTier[]
): Promise<void> {
  const path = `users/${uid}/lotRules`;
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'users', uid, 'lotRules'), where('userId', '==', uid))
    );
    const idsToDelete = new Set<string>(currentRules.map((r) => r.id));
    existingSnap.docs.forEach((d) => idsToDelete.add(d.id));

    if (idsToDelete.size > 0) {
      const deleteBatch = writeBatch(db);
      idsToDelete.forEach((id) => {
        deleteBatch.delete(doc(db, 'users', uid, 'lotRules', id));
      });
      await deleteBatch.commit();
    }

    const createBatch = writeBatch(db);
    for (const seed of DEFAULT_LOT_TIER_SEEDS) {
      createBatch.set(doc(db, 'users', uid, 'lotRules', seed.id), {
        id: seed.id,
        userId: uid,
        minBalance: seed.minBalance,
        maxBalance: seed.maxBalance,
        lotSize: seed.lotSize,
        sortOrder: seed.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    createBatch.update(doc(db, 'users', uid), {
      lotStepAmount: 300,
      lotStepIncrement: 0.01,
      updatedAt: serverTimestamp(),
    });
    await createBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

function roundPrice(val: number): number {
  return Math.round((val + Number.EPSILON) * 100000) / 100000;
}

export async function createTradeEntry(
  uid: string,
  input: {
    accountId: string;
    tradeDate: string;
    tradeTime?: string;
    pair: string;
    direction: TradeDirection;
    lotSize: number;
    openPrice?: number;
    closePrice?: number;
    allowedLotAtTrade: number;
    balanceBeforeTrade: number;
    pnlUsd: number;
    riskStatus: 'safe' | 'risky' | 'high_risk';
    isOvertrade: boolean;
    notes: string;
  }
): Promise<string> {
  const tradeId = makeSafeId('trd');
  const path = `users/${uid}/trades/${tradeId}`;
  const validDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(input.tradeDate)
    ? input.tradeDate
    : new Date().toISOString().slice(0, 10);

  const payload: Record<string, unknown> = {
    id: tradeId,
    userId: uid,
    accountId: input.accountId,
    tradeDate: validDate,
    pair: clampStr(input.pair || 'XAUUSD', 20) || 'XAUUSD',
    direction: input.direction,
    lotSize: clampNum(round2(input.lotSize), 0.01, 1000),
    allowedLotAtTrade: clampNum(round2(input.allowedLotAtTrade), 0, 1000),
    balanceBeforeTrade: clampNum(round2(input.balanceBeforeTrade), 0, 100000000),
    pnlUsd: clampNum(round2(input.pnlUsd), -100000000, 100000000),
    riskStatus: input.riskStatus,
    isOvertrade: Boolean(input.isOvertrade),
    notes: clampStr(input.notes, 300),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.tradeTime !== undefined && input.tradeTime.trim()) {
    payload.tradeTime = clampStr(input.tradeTime, 40);
  }
  if (typeof input.openPrice === 'number' && Number.isFinite(input.openPrice) && input.openPrice > 0) {
    payload.openPrice = clampNum(roundPrice(input.openPrice), 0, 10000000);
  }
  if (typeof input.closePrice === 'number' && Number.isFinite(input.closePrice) && input.closePrice > 0) {
    payload.closePrice = clampNum(roundPrice(input.closePrice), 0, 10000000);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'trades', tradeId), payload);
    return tradeId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateTradeEntry(
  uid: string,
  tradeId: string,
  patch: {
    tradeDate: string;
    tradeTime?: string;
    pair?: string;
    direction: TradeDirection;
    lotSize: number;
    openPrice?: number;
    closePrice?: number;
    allowedLotAtTrade: number;
    balanceBeforeTrade: number;
    pnlUsd: number;
    riskStatus: 'safe' | 'risky' | 'high_risk';
    isOvertrade: boolean;
    notes: string;
  }
): Promise<void> {
  const path = `users/${uid}/trades/${tradeId}`;
  const validDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(patch.tradeDate)
    ? patch.tradeDate
    : new Date().toISOString().slice(0, 10);

  const cleanPatch: Record<string, unknown> = {
    tradeDate: validDate,
    direction: patch.direction,
    lotSize: clampNum(round2(patch.lotSize), 0.01, 1000),
    allowedLotAtTrade: clampNum(round2(patch.allowedLotAtTrade), 0, 1000),
    balanceBeforeTrade: clampNum(round2(patch.balanceBeforeTrade), 0, 100000000),
    pnlUsd: clampNum(round2(patch.pnlUsd), -100000000, 100000000),
    riskStatus: patch.riskStatus,
    isOvertrade: Boolean(patch.isOvertrade),
    notes: clampStr(patch.notes, 300),
    updatedAt: serverTimestamp(),
  };

  if (patch.pair !== undefined && patch.pair.trim()) {
    cleanPatch.pair = clampStr(patch.pair, 20) || 'XAUUSD';
  }
  if (patch.tradeTime !== undefined) {
    cleanPatch.tradeTime = clampStr(patch.tradeTime, 40);
  }
  if (typeof patch.openPrice === 'number' && Number.isFinite(patch.openPrice) && patch.openPrice >= 0) {
    cleanPatch.openPrice = clampNum(roundPrice(patch.openPrice), 0, 10000000);
  }
  if (typeof patch.closePrice === 'number' && Number.isFinite(patch.closePrice) && patch.closePrice >= 0) {
    cleanPatch.closePrice = clampNum(roundPrice(patch.closePrice), 0, 10000000);
  }

  try {
    await updateDoc(doc(db, 'users', uid, 'trades', tradeId), cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTradeEntry(uid: string, tradeId: string): Promise<void> {
  const path = `users/${uid}/trades/${tradeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'trades', tradeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export function subscribeCashTransactions(
  uid: string,
  onData: (txs: CashTransaction[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}/cashTransactions`;
  const q = query(collection(db, 'users', uid, 'cashTransactions'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as CashTransaction)
        .sort((a, b) => b.txDate.localeCompare(a.txDate));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createCashTransaction(
  uid: string,
  input: {
    accountId: string;
    type: CashTxType;
    amountUsd: number;
    amountInr?: number;
    effectiveRate?: number;
    txDate: string;
    method: string;
    notes: string;
  }
): Promise<string> {
  const txId = makeSafeId('tx');
  const path = `users/${uid}/cashTransactions/${txId}`;
  const validDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(input.txDate)
    ? input.txDate
    : new Date().toISOString().slice(0, 10);

  const safeUsd = clampNum(round2(Math.abs(input.amountUsd)), 0.01, 100000000);
  const payload: Record<string, unknown> = {
    id: txId,
    userId: uid,
    accountId: input.accountId,
    type: input.type,
    amountUsd: safeUsd,
    txDate: validDate,
    method: clampStr(input.method || 'UPI', 60),
    notes: clampStr(input.notes, 300),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.amountInr === 'number' && Number.isFinite(input.amountInr) && input.amountInr > 0) {
    const safeInr = clampNum(round2(Math.abs(input.amountInr)), 0.01, 10000000000);
    payload.amountInr = safeInr;
    const computedRate =
      typeof input.effectiveRate === 'number' && Number.isFinite(input.effectiveRate) && input.effectiveRate > 0
        ? input.effectiveRate
        : round2(safeInr / safeUsd);
    payload.effectiveRate = clampNum(round2(computedRate), 0.01, 100000);
  }

  try {
    await setDoc(doc(db, 'users', uid, 'cashTransactions', txId), payload);
    return txId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteCashTransaction(uid: string, txId: string): Promise<void> {
  const path = `users/${uid}/cashTransactions/${txId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'cashTransactions', txId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
