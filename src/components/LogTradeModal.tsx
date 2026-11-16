import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  AiSuggestedPair,
  BrokerAccount,
  CashTransaction,
  ExtractedScreenshotTrade,
  Language,
  LotRuleTier,
  TradeDirection,
  TradeEntry,
} from '../types';
import { t } from '../utils/i18n';
import {
  loadCustomTradingPairs,
  mergeTradingPairs,
  PairCategory,
  saveCustomTradingPairs,
  TradingPairOption,
} from '../utils/tradingPairs';
import {
  classifyTradeRisk,
  computeBalanceBeforeDate,
  evaluateDailyTargetWithCarryover,
  formatInr,
  formatLot,
  formatUsd,
  getLocalDateStr,
  isFivePercentDailyLoss,
  resolveAllowedLot,
  round2,
} from '../utils/tradingMath';

export interface TradeSavePayload {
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

export interface TradeUpdatePatch {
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

interface LogTradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: BrokerAccount;
  trades: TradeEntry[];
  cashTransactions?: CashTransaction[];
  lotRules: LotRuleTier[];
  lotStepAmount: number;
  lotStepIncrement: number;
  usdToInrRate: number;
  language: Language;
  initialDate?: string;
  editingTrade?: TradeEntry | null;
  onSave: (payload: TradeSavePayload) => Promise<void>;
  onUpdate?: (tradeId: string, patch: TradeUpdatePatch) => Promise<void>;
  onCommitted?: (savedDate: string) => void;
}

interface BatchReviewRow extends ExtractedScreenshotTrade {
  id: string;
  selected: boolean;
}

function getCreatedSeconds(val: unknown): number {
  if (val && typeof val === 'object' && 'seconds' in val) {
    const s = (val as { seconds?: unknown }).seconds;
    return typeof s === 'number' ? s : 0;
  }
  return 0;
}

function isValidScreenshotFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg|heic|heif)$/i.test(file.name || '');
}

async function prepareScreenshotPayload(
  file: File
): Promise<{ imageBase64: string; mimeType: string; previewUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) {
        reject(new Error('Screenshot file appears to be empty.'));
        return;
      }
      const img = new Image();
      img.onerror = () => {
        // Fallback if browser cannot decode exotic image into canvas but FileReader succeeded
        if (file.type && file.type.startsWith('image/') && file.size <= 4 * 1024 * 1024) {
          resolve({
            imageBase64: dataUrl,
            mimeType: file.type,
            previewUrl: dataUrl,
          });
          return;
        }
        reject(new Error('Unsupported or corrupted screenshot image. Please use PNG or JPG.'));
      };
      img.onload = () => {
        const maxDim = 2048;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            imageBase64: dataUrl,
            mimeType: file.type || 'image/jpeg',
            previewUrl: dataUrl,
          });
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedUrl = canvas.toDataURL('image/jpeg', 0.92);
        resolve({
          imageBase64: compressedUrl,
          mimeType: 'image/jpeg',
          previewUrl: compressedUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const LogTradeModal: React.FC<LogTradeModalProps> = ({
  isOpen,
  onClose,
  account,
  trades,
  cashTransactions = [],
  lotRules,
  lotStepAmount,
  lotStepIncrement,
  usdToInrRate,
  language,
  initialDate,
  editingTrade = null,
  onSave,
  onUpdate,
  onCommitted,
}) => {
  const copy = t(language);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeEditingTrade, setActiveEditingTrade] = useState<TradeEntry | null>(editingTrade);
  const [tradeDate, setTradeDate] = useState(initialDate || getLocalDateStr());
  const [tradeTime, setTradeTime] = useState('');
  const [pair, setPair] = useState('XAUUSD');
  const [pairCategory, setPairCategory] = useState<PairCategory>('all');
  const [customPairs, setCustomPairs] = useState<TradingPairOption[]>(() => loadCustomTradingPairs());
  const [showAiPairBar, setShowAiPairBar] = useState(false);
  const [aiPairQuery, setAiPairQuery] = useState('');
  const [aiPairLoading, setAiPairLoading] = useState(false);
  const [aiPairError, setAiPairError] = useState('');
  const [aiSuggestedPairs, setAiSuggestedPairs] = useState<AiSuggestedPair[]>([]);

  const [direction, setDirection] = useState<TradeDirection>('BUY');
  const [openPriceStr, setOpenPriceStr] = useState('');
  const [closePriceStr, setClosePriceStr] = useState('');
  const [outcome, setOutcome] = useState<'profit' | 'loss'>('profit');
  const [amountStr, setAmountStr] = useState('1.00');
  const [lotStr, setLotStr] = useState('0.01');
  const [notes, setNotes] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [justSavedMsg, setJustSavedMsg] = useState('');

  // AI Screenshot Scanner State
  const [aiScanning, setAiScanning] = useState(false);
  const [aiScanError, setAiScanError] = useState('');
  const [aiScanSummary, setAiScanSummary] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState('');
  const [batchRows, setBatchRows] = useState<BatchReviewRow[]>([]);
  const [dragActive, setDragActive] = useState(false);

  const allPairs = useMemo(() => mergeTradingPairs(customPairs), [customPairs]);
  const filteredPairOptions = useMemo(() => {
    if (pairCategory === 'all') return allPairs;
    return allPairs.filter((p) => p.category === pairCategory);
  }, [allPairs, pairCategory]);

  const applyTradeToForm = useCallback((tr: TradeEntry | null, fallbackDate?: string) => {
    setActiveEditingTrade(tr);
    if (tr) {
      setTradeDate(tr.tradeDate);
      setTradeTime(tr.tradeTime || '');
      setPair(tr.pair || 'XAUUSD');
      setDirection(tr.direction);
      setOpenPriceStr(tr.openPrice && tr.openPrice > 0 ? String(tr.openPrice) : '');
      setClosePriceStr(tr.closePrice && tr.closePrice > 0 ? String(tr.closePrice) : '');
      setOutcome(tr.pnlUsd >= 0 ? 'profit' : 'loss');
      setAmountStr(Math.abs(tr.pnlUsd).toFixed(2));
      setLotStr(tr.lotSize.toFixed(2));
      setNotes(tr.notes || '');
      setAcknowledged(false);
      setErrorMsg('');
      setJustSavedMsg('');
    } else {
      setTradeDate(fallbackDate || getLocalDateStr());
      setTradeTime('');
      setPair('XAUUSD');
      setDirection('BUY');
      setOpenPriceStr('');
      setClosePriceStr('');
      setOutcome('profit');
      setAmountStr('1.00');
      setLotStr('0.01');
      setNotes('');
      setAcknowledged(false);
      setErrorMsg('');
      setJustSavedMsg('');
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    applyTradeToForm(editingTrade, initialDate);
    setAiScanning(false);
    setAiScanError('');
    setAiScanSummary('');
    setScreenshotPreview('');
    setBatchRows([]);
    setShowAiPairBar(false);
    setAiPairError('');
  }, [isOpen, initialDate, editingTrade, applyTradeToForm]);

  const handleAiSuggestPairs = async () => {
    setAiPairLoading(true);
    setAiPairError('');
    try {
      const res = await fetch('/api/ai/suggest-pairs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: aiPairQuery.trim(),
          category: pairCategory,
          language,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        pairs?: AiSuggestedPair[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to fetch AI trading pairs.');
      }
      const list = Array.isArray(data.pairs) ? data.pairs : [];
      setAiSuggestedPairs(list);

      // Persist newly discovered pairs into local custom catalog automatically
      if (list.length > 0) {
        const mapped: TradingPairOption[] = list.map((p) => ({
          symbol: p.symbol.trim().toUpperCase(),
          name: p.name,
          nameGu: p.name,
          category: p.category,
          lotTip: p.lotTip,
        }));
        setCustomPairs((prev) => {
          const bySym = new Map<string, TradingPairOption>();
          prev.forEach((item) => bySym.set(item.symbol.toUpperCase(), item));
          mapped.forEach((item) => bySym.set(item.symbol.toUpperCase(), item));
          const merged = Array.from(bySym.values());
          saveCustomTradingPairs(merged);
          return merged;
        });
      }
    } catch (err) {
      setAiPairError(err instanceof Error ? err.message : 'Unable to suggest pairs.');
    } finally {
      setAiPairLoading(false);
    }
  };

  const applyExtractedToSingleForm = useCallback((item: ExtractedScreenshotTrade) => {
    setActiveEditingTrade(null);
    setTradeDate(item.tradeDate);
    setTradeTime(item.tradeTime || '');
    setPair(item.pair || 'XAUUSD');
    setDirection(item.direction);
    setOpenPriceStr(item.openPrice > 0 ? String(item.openPrice) : '');
    setClosePriceStr(item.closePrice > 0 ? String(item.closePrice) : '');
    setOutcome(item.pnlUsd >= 0 ? 'profit' : 'loss');
    setAmountStr(Math.abs(item.pnlUsd).toFixed(2));
    setLotStr(item.lotSize.toFixed(2));
    setNotes(item.notes || '');
    setAcknowledged(false);
    setErrorMsg('');
  }, []);

  const handleScanScreenshotFile = useCallback(
    async (file: File) => {
      if (aiScanning) return;
      if (!isValidScreenshotFile(file)) {
        setAiScanError(
          language === 'gu'
            ? 'કૃપા કરીને માન્ય ઈમેજ / સ્ક્રીનશોટ ફાઈલ (PNG, JPG, WebP) પસંદ કરો.'
            : 'Please select a valid image or screenshot file (PNG, JPG, WebP).'
        );
        return;
      }

      setAiScanning(true);
      setAiScanError('');
      setAiScanSummary('');
      setBatchRows([]);
      setErrorMsg('');

      try {
        const prepared = await prepareScreenshotPayload(file);
        setScreenshotPreview(prepared.previewUrl);

        const res = await fetch('/api/ai/parse-trade-screenshot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: prepared.imageBase64,
            mimeType: prepared.mimeType,
            defaultDate: tradeDate,
            language,
          }),
        });

        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          detectedSummary?: string;
          trades?: ExtractedScreenshotTrade[];
        };

        if (!res.ok) {
          throw new Error(data.error || `Server error (${res.status}) while scanning screenshot.`);
        }

        const extracted = Array.isArray(data.trades) ? data.trades : [];
        if (extracted.length === 0) {
          throw new Error(
            language === 'gu'
              ? 'ફોટોમાં કોઈ ટ્રેડ એન્ટ્રી મળી નથી. સ્પષ્ટ ટ્રેડ હિસ્ટ્રી સ્ક્રીનશોટ અપલોડ કરો.'
              : 'No trade entries were detected in this screenshot. Try a clearer crop of your trade row(s).'
          );
        }

        if (extracted.length === 1) {
          applyExtractedToSingleForm(extracted[0]);
          setAiScanSummary(
            data.detectedSummary ||
              (language === 'gu'
                ? '1 ટ્રેડ ઓળખાયો — નીચે ફોર્મમાં વિગતો ભરાઈ ગઈ છે, તપાસીને Save કરો.'
                : 'Detected 1 trade — fields below auto-filled, review and click Save.')
          );
        } else {
          setAiScanSummary(
            data.detectedSummary || `Detected ${extracted.length} trade(s) from screenshot.`
          );
          setBatchRows(
            extracted.map((tr, idx) => ({
              ...tr,
              id: `ai_row_${idx}_${Date.now()}`,
              selected: true,
            }))
          );
        }
      } catch (err) {
        setAiScanError(err instanceof Error ? err.message : 'Unable to analyze screenshot.');
      } finally {
        setAiScanning(false);
      }
    },
    [aiScanning, tradeDate, language, applyExtractedToSingleForm]
  );

  // Support Ctrl+V / Cmd+V screenshot paste while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/') || item.kind === 'file') {
          const blob = item.getAsFile();
          if (blob && isValidScreenshotFile(blob)) {
            e.preventDefault();
            void handleScanScreenshotFile(blob);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, handleScanScreenshotFile]);

  const accountTrades = useMemo(
    () => trades.filter((tr) => tr.accountId === account.id),
    [trades, account.id]
  );

  const accountCash = useMemo(
    () => cashTransactions.filter((tx) => tx.accountId === account.id),
    [cashTransactions, account.id]
  );

  const parsedAmount = Math.abs(parseFloat(amountStr) || 0);
  const signedPnl = outcome === 'profit' ? round2(parsedAmount) : round2(-parsedAmount);
  const parsedOpenPrice = parseFloat(openPriceStr);
  const parsedClosePrice = parseFloat(closePriceStr);

  const evaluation = useMemo(() => {
    const otherTrades = activeEditingTrade
      ? accountTrades.filter((tr) => tr.id !== activeEditingTrade.id)
      : accountTrades;

    const startOfDayBal = computeBalanceBeforeDate(
      account.openingBalance,
      otherTrades,
      tradeDate,
      accountCash
    );

    const sameDayOthersSorted = otherTrades
      .filter((tr) => tr.tradeDate === tradeDate)
      .sort((a, b) => getCreatedSeconds(a.createdAt) - getCreatedSeconds(b.createdAt));

    const editCreatedSec = activeEditingTrade
      ? getCreatedSeconds(activeEditingTrade.createdAt)
      : Infinity;
    const priorTradesOnDay =
      activeEditingTrade && activeEditingTrade.tradeDate === tradeDate && editCreatedSec > 0
        ? sameDayOthersSorted.filter((tr) => getCreatedSeconds(tr.createdAt) <= editCreatedSec)
        : sameDayOthersSorted;

    const entryNumber = activeEditingTrade
      ? priorTradesOnDay.length + 1
      : sameDayOthersSorted.length + 1;

    const priorDayNetPnl = round2(priorTradesOnDay.reduce((s, tr) => s + tr.pnlUsd, 0));
    const fullSameDayOtherNet = round2(sameDayOthersSorted.reduce((s, tr) => s + tr.pnlUsd, 0));
    const balanceBeforeThisTrade = round2(startOfDayBal + priorDayNetPnl);

    const lotRes = resolveAllowedLot(
      balanceBeforeThisTrade,
      lotRules,
      lotStepAmount,
      lotStepIncrement
    );
    const enteredLot = Math.max(0.01, parseFloat(lotStr) || 0.01);
    const lotRiskStatus = classifyTradeRisk(enteredLot, lotRes.allowedLot);

    const projectedDayNetPnl = round2(
      (activeEditingTrade && activeEditingTrade.tradeDate === tradeDate
        ? priorDayNetPnl
        : fullSameDayOtherNet) + signedPnl
    );
    const triggersFivePctLoss = isFivePercentDailyLoss(startOfDayBal, projectedDayNetPnl);
    const effectiveRiskStatus =
      triggersFivePctLoss && lotRiskStatus === 'safe' ? 'risky' : lotRiskStatus;

    const carryoverEval = evaluateDailyTargetWithCarryover(
      account,
      otherTrades,
      tradeDate,
      accountCash
    );
    const dailyTargetUsd = carryoverEval.adjustedTargetUsd;
    const isOvertrade =
      dailyTargetUsd === 0
        ? carryoverEval.carryoverCreditInUsd > 0 && priorTradesOnDay.length > 0
        : priorDayNetPnl >= dailyTargetUsd;

    return {
      startOfDayBal,
      sameDayTrades: sameDayOthersSorted,
      entryNumber,
      priorDayNetPnl,
      projectedDayNetPnl,
      balanceBeforeThisTrade,
      allowedLot: lotRes.allowedLot,
      matchedRangeLabel: lotRes.matchedRangeLabel,
      enteredLot,
      lotRiskStatus,
      triggersFivePctLoss,
      effectiveRiskStatus,
      dailyTargetUsd,
      isOvertrade,
    };
  }, [
    account,
    accountTrades,
    accountCash,
    tradeDate,
    lotRules,
    lotStepAmount,
    lotStepIncrement,
    lotStr,
    activeEditingTrade,
    signedPnl,
  ]);

  // Evaluate sequential risk & overtrade preview for AI Batch Rows
  const batchEvaluations = useMemo(() => {
    if (batchRows.length === 0) return new Map<string, { allowedLot: number; riskStatus: 'safe' | 'risky' | 'high_risk'; isOvertrade: boolean; is5PctLoss: boolean }>();

    const map = new Map<
      string,
      { allowedLot: number; riskStatus: 'safe' | 'risky' | 'high_risk'; isOvertrade: boolean; is5PctLoss: boolean }
    >();
    const simulatedTrades: TradeEntry[] = [...accountTrades];

    for (const row of batchRows) {
      const startOfDayBal = computeBalanceBeforeDate(
        account.openingBalance,
        simulatedTrades,
        row.tradeDate,
        accountCash
      );
      const sameDayExisting = simulatedTrades.filter((t) => t.tradeDate === row.tradeDate);
      const priorDayNet = round2(sameDayExisting.reduce((s, t) => s + t.pnlUsd, 0));
      const balBefore = round2(startOfDayBal + priorDayNet);

      const lotRes = resolveAllowedLot(balBefore, lotRules, lotStepAmount, lotStepIncrement);
      const lotRisk = classifyTradeRisk(row.lotSize, lotRes.allowedLot);
      const projectedDayNet = round2(priorDayNet + row.pnlUsd);
      const is5Pct = isFivePercentDailyLoss(startOfDayBal, projectedDayNet);
      const effRisk = is5Pct && lotRisk === 'safe' ? 'risky' : lotRisk;

      const carryoverEval = evaluateDailyTargetWithCarryover(
        account,
        simulatedTrades,
        row.tradeDate,
        accountCash
      );
      const targetUsd = carryoverEval.adjustedTargetUsd;
      const isOvertrade =
        targetUsd === 0
          ? carryoverEval.carryoverCreditInUsd > 0 && sameDayExisting.length > 0
          : priorDayNet >= targetUsd;

      map.set(row.id, {
        allowedLot: lotRes.allowedLot,
        riskStatus: effRisk,
        isOvertrade,
        is5PctLoss: is5Pct,
      });

      if (row.selected) {
        simulatedTrades.push({
          id: row.id,
          userId: account.userId,
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime,
          pair: row.pair,
          direction: row.direction,
          lotSize: row.lotSize,
          openPrice: row.openPrice,
          closePrice: row.closePrice,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: row.pnlUsd,
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes,
        });
      }
    }
    return map;
  }, [batchRows, account, accountTrades, accountCash, lotRules, lotStepAmount, lotStepIncrement]);

  if (!isOpen) return null;

  const needsAcknowledge = evaluation.effectiveRiskStatus !== 'safe' || evaluation.isOvertrade;
  const selectedBatchRows = batchRows.filter((r) => r.selected);

  const resetScannerAndTransientState = () => {
    setScreenshotPreview('');
    setAiScanSummary('');
    setAiScanError('');
    setBatchRows([]);
    setAcknowledged(false);
    setErrorMsg('');
  };

  const submitTrade = async (keepOpenForNext: boolean) => {
    if (amountStr.trim() === '' || (!Number.isFinite(parseFloat(amountStr)) && amountStr !== '0')) {
      setErrorMsg(
        language === 'gu'
          ? 'કૃપા કરીને નફો અથવા નુકસાનની માન્ય રકમ ($) દાખલ કરો.'
          : 'Enter a valid profit or loss amount ($).'
      );
      return;
    }
    if (needsAcknowledge && !acknowledged) {
      setErrorMsg(copy.acknowledgeRisk);
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    setJustSavedMsg('');
    try {
      const cleanOpen =
        Number.isFinite(parsedOpenPrice) && parsedOpenPrice > 0 ? parsedOpenPrice : undefined;
      const cleanClose =
        Number.isFinite(parsedClosePrice) && parsedClosePrice > 0 ? parsedClosePrice : undefined;
      const activePair = pair.trim().toUpperCase() || 'XAUUSD';

      if (activeEditingTrade && onUpdate) {
        await onUpdate(activeEditingTrade.id, {
          tradeDate,
          tradeTime: tradeTime.trim(),
          pair: activePair,
          direction,
          lotSize: evaluation.enteredLot,
          openPrice: cleanOpen ?? 0,
          closePrice: cleanClose ?? 0,
          allowedLotAtTrade: evaluation.allowedLot,
          balanceBeforeTrade: evaluation.balanceBeforeThisTrade,
          pnlUsd: signedPnl,
          riskStatus: evaluation.effectiveRiskStatus,
          isOvertrade: evaluation.isOvertrade,
          notes,
        });
        onCommitted?.(tradeDate);
        resetScannerAndTransientState();
        applyTradeToForm(null, tradeDate);
        onClose();
      } else {
        const savedIndex = evaluation.entryNumber;
        await onSave({
          accountId: account.id,
          tradeDate,
          tradeTime: tradeTime.trim() || undefined,
          pair: activePair,
          direction,
          lotSize: evaluation.enteredLot,
          openPrice: cleanOpen,
          closePrice: cleanClose,
          allowedLotAtTrade: evaluation.allowedLot,
          balanceBeforeTrade: evaluation.balanceBeforeThisTrade,
          pnlUsd: signedPnl,
          riskStatus: evaluation.effectiveRiskStatus,
          isOvertrade: evaluation.isOvertrade,
          notes,
        });

        onCommitted?.(tradeDate);

        if (keepOpenForNext) {
          // Keep tradeDate & pair while clearing entry-specific values for continuous next entry
          resetScannerAndTransientState();
          setAmountStr('');
          setNotes('');
          setTradeTime('');
          setOpenPriceStr('');
          setClosePriceStr('');
          setJustSavedMsg(
            language === 'gu'
              ? `એન્ટ્રી #${savedIndex} સેવ થઈ ગઈ — હવે એન્ટ્રી #${savedIndex + 1} દાખલ કરો`
              : `Saved Entry #${savedIndex} — Ready for Entry #${savedIndex + 1}`
          );
        } else {
          resetScannerAndTransientState();
          applyTradeToForm(null, tradeDate);
          onClose();
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save trade.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBatchSelected = async () => {
    if (selectedBatchRows.length === 0) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const runningTrades: TradeEntry[] = [...accountTrades];
      let latestBatchDate = tradeDate;
      for (const row of selectedBatchRows) {
        if (row.tradeDate) latestBatchDate = row.tradeDate;
        const startOfDayBal = computeBalanceBeforeDate(
          account.openingBalance,
          runningTrades,
          row.tradeDate,
          accountCash
        );
        const sameDayExisting = runningTrades.filter((t) => t.tradeDate === row.tradeDate);
        const priorDayNet = round2(sameDayExisting.reduce((s, t) => s + t.pnlUsd, 0));
        const balBefore = round2(startOfDayBal + priorDayNet);

        const lotRes = resolveAllowedLot(balBefore, lotRules, lotStepAmount, lotStepIncrement);
        const safeLot = Math.max(0.01, round2(row.lotSize || 0.01));
        const lotRisk = classifyTradeRisk(safeLot, lotRes.allowedLot);
        const projectedDayNet = round2(priorDayNet + row.pnlUsd);
        const is5Pct = isFivePercentDailyLoss(startOfDayBal, projectedDayNet);
        const effRisk = is5Pct && lotRisk === 'safe' ? 'risky' : lotRisk;

        const carryoverEval = evaluateDailyTargetWithCarryover(
          account,
          runningTrades,
          row.tradeDate,
          accountCash
        );
        const targetUsd = carryoverEval.adjustedTargetUsd;
        const isOvertrade =
          targetUsd === 0
            ? carryoverEval.carryoverCreditInUsd > 0 && sameDayExisting.length > 0
            : priorDayNet >= targetUsd;

        await onSave({
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime?.trim() || undefined,
          pair: row.pair?.trim().toUpperCase() || 'XAUUSD',
          direction: row.direction,
          lotSize: safeLot,
          openPrice: row.openPrice > 0 ? row.openPrice : undefined,
          closePrice: row.closePrice > 0 ? row.closePrice : undefined,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: round2(row.pnlUsd),
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes || 'AI Screenshot Import',
        });

        runningTrades.push({
          id: `saved_${row.id}`,
          userId: account.userId,
          accountId: account.id,
          tradeDate: row.tradeDate,
          tradeTime: row.tradeTime,
          pair: row.pair || 'XAUUSD',
          direction: row.direction,
          lotSize: safeLot,
          openPrice: row.openPrice,
          closePrice: row.closePrice,
          allowedLotAtTrade: lotRes.allowedLot,
          balanceBeforeTrade: balBefore,
          pnlUsd: round2(row.pnlUsd),
          riskStatus: effRisk,
          isOvertrade,
          notes: row.notes,
        });
      }
      onCommitted?.(latestBatchDate);
      setBatchRows([]);
      setScreenshotPreview('');
      setAiScanSummary('');
      setJustSavedMsg(
        language === 'gu'
          ? `સ્ક્રીનશોટમાંથી ${selectedBatchRows.length} ટ્રેડ્સ ઓટોમેટિક ઉમેરાઈ ગયા!`
          : `Added ${selectedBatchRows.length} trades from screenshot automatically!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save extracted trades.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitTrade(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="log-trade-title"
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="log-trade-title"
                className="inline-flex items-center gap-1.5 text-lg font-semibold text-slate-900"
              >
                {activeEditingTrade && <Pencil className="h-4 w-4 text-amber-700" />}
                {activeEditingTrade ? copy.editTrade : copy.logTrade} — {pair || 'XAUUSD'}
              </h2>
              <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-amber-800">
                {copy.entryLabel} #{evaluation.entryNumber}
              </span>
              {activeEditingTrade && (
                <button
                  type="button"
                  onClick={() => applyTradeToForm(null, tradeDate)}
                  className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {copy.aiSwitchNewEntry}
                </button>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {account.accountLabel} · {copy.currentBalance}:{' '}
              <span className="font-mono tabular-nums text-slate-800">
                {formatUsd(evaluation.balanceBeforeThisTrade)}
              </span>{' '}
              / {formatInr(evaluation.balanceBeforeThisTrade, usdToInrRate)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-600"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          {/* AI Screenshot Auto-Entry Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void handleScanScreenshotFile(file);
            }}
            className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
              dragActive
                ? 'border-amber-500 bg-amber-50/70'
                : 'border-amber-300/80 bg-amber-50/35'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-amber-400">
                  {aiScanning ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-xs font-bold text-slate-900">{copy.aiScreenshotTitle}</h3>
                  <p className="mt-0.5 max-w-md text-[11px] leading-relaxed text-slate-600">
                    {copy.aiScreenshotDesc}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="ai-screenshot-file-input"
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  disabled={aiScanning}
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleScanScreenshotFile(file);
                    e.target.value = '';
                  }}
                />
                <label
                  htmlFor="ai-screenshot-file-input"
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap ${
                    aiScanning ? 'pointer-events-none opacity-50' : ''
                  }`}
                >
                  {aiScanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {aiScanning ? copy.aiScanningScreenshot : copy.aiUploadScreenshot}
                </label>
              </div>
            </div>

            {(screenshotPreview || aiScanSummary || aiScanError) && (
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-amber-200/70 pt-3">
                {screenshotPreview && (
                  <img
                    src={screenshotPreview}
                    alt="Uploaded trade screenshot"
                    className="h-12 w-12 rounded-md border border-slate-200 object-cover"
                  />
                )}
                <div className="min-w-0 flex-1 text-xs break-words">
                  {aiScanError ? (
                    <p className="font-medium text-red-700">{aiScanError}</p>
                  ) : aiScanning ? (
                    <p className="flex items-center gap-1.5 font-medium text-amber-900">
                      <Camera className="h-3.5 w-3.5" /> {copy.aiScanningScreenshot}
                    </p>
                  ) : (
                    <p className="font-semibold text-emerald-800">{aiScanSummary}</p>
                  )}
                </div>
                {screenshotPreview && !aiScanning && (
                  <button
                    type="button"
                    onClick={() => {
                      setScreenshotPreview('');
                      setAiScanSummary('');
                      setAiScanError('');
                      setBatchRows([]);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Multi-Trade AI Batch Review List (Editable inline directly inside Trade Entry) */}
          {batchRows.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold text-slate-900">
                    AI Extracted {batchRows.length} Trades — Review &amp; Edit Before Adding
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Edit any cell below or click &quot;Form&quot; to inspect in the full calculator.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting || selectedBatchRows.length === 0}
                  onClick={() => void handleSaveBatchSelected()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {copy.aiSaveAllSelected} ({selectedBatchRows.length})
                </button>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {batchRows.map((row, idx) => {
                  const ev = batchEvaluations.get(row.id);
                  return (
                    <div
                      key={row.id}
                      className={`rounded-lg border p-2.5 text-xs transition-colors ${
                        row.selected ? 'border-slate-300 bg-white' : 'border-slate-200 bg-slate-100/70 opacity-60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={(e) =>
                              setBatchRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id ? { ...r, selected: e.target.checked } : r
                                )
                              )
                            }
                            className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600"
                          />
                          <span>#{idx + 1}</span>
                          {ev && (
                            <span
                              className={`font-mono text-[10px] font-bold ${
                                ev.riskStatus === 'high_risk' || ev.isOvertrade
                                  ? 'text-red-700'
                                  : ev.riskStatus === 'risky'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                              }`}
                            >
                              {ev.riskStatus.toUpperCase()}
                              {ev.isOvertrade ? ' · OVERTRADE' : ''}
                              {ev.is5PctLoss ? ' · 5%+ LOSS' : ''}
                            </span>
                          )}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            applyExtractedToSingleForm(row);
                            setBatchRows((prev) => prev.filter((r) => r.id !== row.id));
                          }}
                          className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-50"
                        >
                          Edit in Form
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-7">
                        <input
                          type="text"
                          value={row.pair}
                          maxLength={20}
                          placeholder="Pair"
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, pair: e.target.value.toUpperCase() } : r
                              )
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-semibold uppercase text-slate-900"
                        />
                        <input
                          type="date"
                          value={row.tradeDate}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, tradeDate: e.target.value } : r
                              )
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 font-mono text-[11px] text-slate-900"
                        />
                        <input
                          type="text"
                          value={row.tradeTime}
                          placeholder="Time"
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id ? { ...r, tradeTime: e.target.value } : r
                              )
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 font-mono text-[11px] text-slate-900"
                        />
                        <select
                          value={row.direction}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, direction: e.target.value as TradeDirection }
                                  : r
                              )
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 font-mono text-[11px] font-semibold text-slate-900"
                        >
                          <option value="BUY">BUY</option>
                          <option value="SELL">SELL</option>
                        </select>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={row.lotSize}
                          onChange={(e) =>
                            setBatchRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, lotSize: parseFloat(e.target.value) || 0.01 }
                                  : r
                              )
                            )
                          }
                          title="Lot Size"
                          className="rounded border border-slate-300 px-2 py-1 font-mono text-[11px] text-slate-900"
                        />
                        <div className="flex items-center gap-1 col-span-2 sm:col-span-2">
                          <input
                            type="number"
                            step="0.01"
                            value={row.openPrice || ''}
                            placeholder="Open"
                            onChange={(e) =>
                              setBatchRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, openPrice: parseFloat(e.target.value) || 0 }
                                    : r
                                )
                              )
                            }
                            className="w-1/3 rounded border border-slate-300 px-1.5 py-1 font-mono text-[11px] text-slate-800"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={row.closePrice || ''}
                            placeholder="Close"
                            onChange={(e) =>
                              setBatchRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, closePrice: parseFloat(e.target.value) || 0 }
                                    : r
                                )
                              )
                            }
                            className="w-1/3 rounded border border-slate-300 px-1.5 py-1 font-mono text-[11px] text-slate-800"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={row.pnlUsd}
                            onChange={(e) =>
                              setBatchRows((prev) =>
                                prev.map((r) =>
                                  r.id === row.id
                                    ? { ...r, pnlUsd: parseFloat(e.target.value) || 0 }
                                    : r
                                )
                              )
                            }
                            title="Profit / Loss ($)"
                            className={`w-1/3 rounded border border-slate-300 px-1.5 py-1 font-mono text-[11px] font-bold ${
                              row.pnlUsd >= 0 ? 'text-emerald-700' : 'text-red-600'
                            }`}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Same-Day Existing Entries Strip — Click Any Trade Directly Here to Edit! */}
            {evaluation.sameDayTrades.length > 0 && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-800">
                  <span>
                    {tradeDate} · {evaluation.sameDayTrades.length} logged ·{' '}
                    <span className="font-normal text-amber-800">{copy.clickEntryToEdit}</span>
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      evaluation.priorDayNetPnl >= 0 ? 'text-emerald-700' : 'text-red-600'
                    }`}
                  >
                    Prior Net: {formatUsd(evaluation.priorDayNetPnl, true)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-mono tabular-nums">
                  {evaluation.sameDayTrades.map((tr, idx) => (
                    <button
                      key={tr.id}
                      type="button"
                      onClick={() => applyTradeToForm(tr)}
                      title={copy.editTrade}
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 transition-colors hover:ring-1 hover:ring-amber-500 ${
                        tr.pnlUsd >= 0
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-red-200 bg-red-50 text-red-700'
                      }`}
                    >
                      <span>
                        #{idx + 1} {tr.direction} {formatLot(tr.lotSize)}L
                        {tr.tradeTime ? ` (${tr.tradeTime})` : ''} ({formatUsd(tr.pnlUsd, true)})
                      </span>
                      <Pencil className="h-3 w-3 opacity-75" />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {justSavedMsg && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{justSavedMsg}</span>
              </div>
            )}

            {/* Overtrading Warning Banner */}
            {evaluation.isOvertrade && (
              <div className="flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 p-3.5 text-red-900">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-red-800">{copy.overtradingTitle}</p>
                  <p className="mt-0.5 text-red-700">{copy.overtradingBody}</p>
                  <p className="mt-1 font-mono tabular-nums text-red-800">
                    Target: {formatUsd(evaluation.dailyTargetUsd)} · Prior Logged:{' '}
                    {formatUsd(evaluation.priorDayNetPnl, true)}
                  </p>
                </div>
              </div>
            )}

            {/* 5%+ Daily Loss Risk Alert */}
            {evaluation.triggersFivePctLoss && (
              <div className="flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 p-3.5 text-red-900">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-red-800">{copy.dailyLoss5Title}</p>
                  <p className="mt-0.5 text-red-700">{copy.dailyLoss5Body}</p>
                  <p className="mt-1 font-mono tabular-nums text-red-800">
                    Day Start: {formatUsd(evaluation.startOfDayBal)} (5% Limit: -
                    {formatUsd(round2(evaluation.startOfDayBal * 0.05))}) · Projected Day Net:{' '}
                    {formatUsd(evaluation.projectedDayNetPnl, true)}
                  </p>
                </div>
              </div>
            )}

            {/* Lot Size Risk Evaluation Banner */}
            {evaluation.lotRiskStatus === 'high_risk' && (
              <div className="flex items-start gap-3 rounded-lg border border-red-300 bg-red-50 p-3.5 text-red-900">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-red-800">{copy.riskHighTitle}</p>
                  <p className="mt-0.5 text-red-700">{copy.riskHighBody}</p>
                  <p className="mt-1 font-mono tabular-nums text-red-800">
                    Rule ({evaluation.matchedRangeLabel}): {formatLot(evaluation.allowedLot)} Lot ·
                    Entered: {formatLot(evaluation.enteredLot)} Lot
                  </p>
                </div>
              </div>
            )}

            {evaluation.lotRiskStatus === 'risky' && (
              <div className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-amber-950">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-amber-900">{copy.riskRiskyTitle}</p>
                  <p className="mt-0.5 text-amber-800">{copy.riskRiskyBody}</p>
                  <p className="mt-1 font-mono tabular-nums text-amber-900">
                    Rule ({evaluation.matchedRangeLabel}): {formatLot(evaluation.allowedLot)} Lot ·
                    Entered: {formatLot(evaluation.enteredLot)} Lot
                  </p>
                </div>
              </div>
            )}

            {evaluation.effectiveRiskStatus === 'safe' && !evaluation.isOvertrade && (
              <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  <strong className="font-semibold">{copy.riskSafeTitle}:</strong>{' '}
                  {copy.riskSafeBody} ({evaluation.matchedRangeLabel} → max{' '}
                  <span className="font-mono tabular-nums">{formatLot(evaluation.allowedLot)}</span>{' '}
                  Lot)
                </span>
              </div>
            )}

            {/* Date, Time & Multi-Asset Symbol Selector + AI Pair Finder */}
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  {(
                    [
                      { id: 'all', label: copy.pairCatAll },
                      { id: 'metals', label: copy.pairCatMetals },
                      { id: 'forex', label: copy.pairCatForex },
                      { id: 'crypto', label: copy.pairCatCrypto },
                    ] as const
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setPairCategory(cat.id)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        pairCategory === cat.id
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAiPairBar((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                >
                  <Sparkles className="h-3 w-3" />
                  {copy.aiFindPairsBtn}
                </button>
              </div>

              {showAiPairBar && (
                <div className="rounded-lg border border-amber-300 bg-white p-3 space-y-2.5">
                  <div className="text-[11px] font-semibold text-slate-800">
                    {copy.aiFindPairsTitle}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={aiPairQuery}
                      onChange={(e) => setAiPairQuery(e.target.value)}
                      placeholder={
                        language === 'gu'
                          ? 'દા.ત. JPY pairs, Silver/Platinum, Top Crypto, Exotics...'
                          : 'e.g. JPY crosses, Copper/Silver, Top Altcoins, Exotics...'
                      }
                      className="min-w-[180px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={aiPairLoading}
                      onClick={() => void handleAiSuggestPairs()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      {aiPairLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {aiPairLoading ? '...' : copy.aiFindPairsBtn}
                    </button>
                  </div>
                  {aiPairError && <p className="text-[11px] text-red-600">{aiPairError}</p>}
                  {aiSuggestedPairs.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {aiSuggestedPairs.map((item) => (
                        <button
                          key={item.symbol}
                          type="button"
                          onClick={() => setPair(item.symbol.toUpperCase())}
                          title={`${item.name} · ${item.lotTip}`}
                          className={`rounded-md border px-2 py-1 text-[11px] font-mono font-semibold transition-colors ${
                            pair === item.symbol.toUpperCase()
                              ? 'border-amber-600 bg-amber-100 text-amber-950'
                              : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-amber-400'
                          }`}
                        >
                          {item.symbol}
                          <span className="ml-1 font-sans text-[10px] font-normal text-slate-500">
                            ({item.category})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-700">{copy.date}</label>
                    <span className="font-mono text-[11px] font-semibold text-amber-700">
                      #{evaluation.entryNumber}
                    </span>
                  </div>
                  <input
                    type="date"
                    value={tradeDate}
                    onChange={(e) => {
                      setTradeDate(e.target.value);
                      setJustSavedMsg('');
                    }}
                    required
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {copy.tradeTimeLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={tradeTime}
                    onChange={(e) => setTradeTime(e.target.value)}
                    placeholder="e.g. 09:15 → 09:42"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {copy.pairCatAll}
                  </label>
                  <select
                    value={filteredPairOptions.some((p) => p.symbol === pair) ? pair : ''}
                    onChange={(e) => {
                      if (e.target.value) setPair(e.target.value);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                  >
                    <option value="">
                      {language === 'gu' ? 'યાદીમાંથી પસંદ કરો...' : 'Pick pair...'}
                    </option>
                    {filteredPairOptions.map((opt) => (
                      <option key={opt.symbol} value={opt.symbol}>
                        {opt.symbol} — {language === 'gu' ? opt.nameGu : opt.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700">
                    {copy.pairLabel}
                  </label>
                  <input
                    type="text"
                    maxLength={20}
                    value={pair}
                    onChange={(e) => setPair(e.target.value.toUpperCase())}
                    placeholder="XAUUSD"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-semibold uppercase text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Direction & Open -> Close Price */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.direction}
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  {(['BUY', 'SELL'] as TradeDirection[]).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setDirection(dir)}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                        direction === dir
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {dir}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.openPriceLabel}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={openPriceStr}
                  onChange={(e) => setOpenPriceStr(e.target.value)}
                  placeholder="e.g. 2645.50"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.closePriceLabel}
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={closePriceStr}
                  onChange={(e) => setClosePriceStr(e.target.value)}
                  placeholder="e.g. 2652.10"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
                />
              </div>
            </div>

            {/* Lot Size & Profit/Loss */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-700">{copy.lotSize}</label>
                  <span className="text-xs text-slate-500 font-mono tabular-nums">
                    Max: {formatLot(evaluation.allowedLot)}
                  </span>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={lotStr}
                  onChange={(e) => setLotStr(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {[0.01, 0.02, 0.03, 0.04, 0.05].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLotStr(preset.toFixed(2))}
                      className={`rounded border px-2 py-0.5 text-xs font-mono tabular-nums transition-colors ${
                        Math.abs(parseFloat(lotStr) - preset) < 0.001
                          ? 'border-amber-600 bg-amber-50 text-amber-800 font-semibold'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset.toFixed(2)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">
                  {copy.tradeResult}
                </label>
                <div className="mb-2 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setOutcome('profit')}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      outcome === 'profit'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {copy.profitLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutcome('loss')}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      outcome === 'loss'
                        ? 'bg-red-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {copy.lossLabel}
                  </button>
                </div>

                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-500">
                    $
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="1000000"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm font-mono tabular-nums text-slate-900 focus:border-amber-600 focus:outline-none"
                  />
                </div>
                <p className="mt-1 text-xs font-mono tabular-nums text-slate-500">
                  {formatUsd(signedPnl, true)} · {formatInr(signedPnl, usdToInrRate, true)}
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">{copy.notes}</label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. London session breakout, SL respected"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-600 focus:outline-none"
              />
            </div>

            {needsAcknowledge && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(e) => setAcknowledged(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-600"
                />
                <span>{copy.acknowledgeRisk}</span>
              </label>
            )}

            {errorMsg && <p className="text-xs font-medium text-red-600">{errorMsg}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              {!activeEditingTrade ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void submitTrade(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  {copy.saveAndAddNext} #{evaluation.entryNumber + 1}
                </button>
              ) : (
                <span className="text-xs text-slate-500">
                  Editing saved entry #{evaluation.entryNumber} on {tradeDate}
                </span>
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  {copy.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {submitting
                    ? '...'
                    : activeEditingTrade
                      ? copy.saveChanges
                      : `${copy.saveChanges} (#${evaluation.entryNumber})`}
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
