import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '20mb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const MODEL_CHAIN = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'] as const;
const modelCooldownUntil: Record<string, number> = {};

function isRetryableModelError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('"code":429') ||
    msg.includes('quota') ||
    msg.includes('rate limit') ||
    msg.includes('"code":503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('overloaded') ||
    msg.includes('"code":404') ||
    msg.includes('NOT_FOUND')
  );
}

async function generateContentWithFallback(
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>
) {
  let lastError: unknown;
  const now = Date.now();
  const activeModels = MODEL_CHAIN.filter((m) => (modelCooldownUntil[m] || 0) <= now);
  const candidatesToTry = activeModels.length > 0 ? activeModels : [...MODEL_CHAIN];

  for (const model of candidatesToTry) {
    try {
      return await ai.models.generateContent({
        ...params,
        model,
      });
    } catch (err) {
      lastError = err;
      if (isRetryableModelError(err)) {
        modelCooldownUntil[model] = Date.now() + 5 * 60 * 1000;
        console.warn(`Model ${model} unavailable/rate-limited, cooling down 5m and trying fallback...`);
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

function safeParseJsonObject(rawText: string): Record<string, unknown> {
  let cleaned = String(rawText || '').trim();
  if (!cleaned) return {};
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('AI returned an invalid JSON format.');
  }
}

function extractReadableErrorMessage(error: unknown, lang: 'en' | 'gu', fallbackMsg: string): { status: number; message: string } {
  const raw = error instanceof Error ? error.message : String(error || fallbackMsg);
  const lower = raw.toLowerCase();

  if (lower.includes('resource_exhausted') || lower.includes('"code":429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        lang === 'gu'
          ? 'AI ક્વોટા/રેટ લિમિટ હાલ પૂરી થઈ ગઈ છે. કૃપા કરીને થોડી વાર પછી ફરી પ્રયાસ કરો.'
          : 'AI daily/minute quota is temporarily reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('api key') || lower.includes('"code":403') || lower.includes('permission_denied')) {
    return {
      status: 403,
      message:
        lang === 'gu'
          ? 'AI API કી પરવાનગી ઉપલબ્ધ નથી. કૃપા કરીને API સેટિંગ્સ તપાસો.'
          : 'Gemini API key permission error. Please check your Gemini API configuration.',
    };
  }
  if (
    lower.includes('"code":400') ||
    lower.includes('invalid_argument') ||
    lower.includes('unable to process input image')
  ) {
    return {
      status: 400,
      message:
        lang === 'gu'
          ? 'સ્ક્રીનશોટ ફોર્મેટ વાંચી શકાયું નહીં. કૃપા કરીને PNG અથવા JPG સ્ક્રીનશોટ અપલોડ કરો.'
          : 'Could not read image format. Please upload a clear PNG or JPG screenshot.',
    };
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; code?: number } };
    if (parsed?.error?.message) {
      return {
        status: Number(parsed.error.code) || 500,
        message: parsed.error.message,
      };
    }
  } catch {
    // plain text error
  }
  return { status: 500, message: raw || fallbackMsg };
}

function parseNumericValue(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  let str = String(value ?? '').trim();
  if (!str) return 0;
  // Handle Unicode minus and accounting parentheses e.g. "(12.50)" -> "-12.50"
  str = str.replace(/[\u2212\u2013\u2014]/g, '-');
  const isParenNegative = /^\(.*\)$/.test(str);
  str = str.replace(/[$,\s()]/g, '');
  const num = Number(str);
  if (!Number.isFinite(num)) return 0;
  return isParenNegative ? -Math.abs(num) : num;
}

function normalizeExtractedDate(raw: unknown, fallbackDate: string): string {
  const s = String(raw || '').trim();
  if (!s) return fallbackDate;
  // Extract YYYY-MM-DD or YYYY.MM.DD or YYYY/MM/DD anywhere in string
  const ymd = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (ymd) {
    const y = ymd[1];
    const m = ymd[2].padStart(2, '0');
    const d = ymd[3].padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  // Extract DD.MM.YYYY or DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const y = dmy[3];
    // Assume DD/MM/YYYY unless second > 12
    const day = second > 12 ? second : first;
    const month = second > 12 ? first : second;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return fallbackDate;
}

interface AnalyzeAccountBody {
  accountLabel?: string;
  openingBalance?: number;
  currentBalance?: number;
  dailyTargetPercent?: number;
  dailyInterestMode?: string;
  monthlyInterestMode?: string;
  allowedLot?: number;
  matchedRangeLabel?: string;
  totalTrades?: number;
  todayTradesCount?: number;
  todayNetPnl?: number;
  todayTargetUsd?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  winRate?: number;
  monthlyNetPnl?: number;
  monthlyTargetUsd?: number;
  language?: 'en' | 'gu';
}

app.post('/api/ai/analyze-account', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as AnalyzeAccountBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL output fields (headline, summary, riskFactors, actionItems) in clear, natural Gujarati script (using standard XAUUSD, Lot, USD terms where natural).'
        : 'Write ALL output fields (headline, summary, riskFactors, actionItems) in clear, concise English.';

    const metricsSummary = {
      accountLabel: String(body.accountLabel || 'XAUUSD Account'),
      openingBalanceUsd: Number(body.openingBalance || 0),
      currentBalanceUsd: Number(body.currentBalance || 0),
      dailyTargetPercent: Number(body.dailyTargetPercent || 0.5),
      dailyInterestMode: String(body.dailyInterestMode || 'compounding'),
      monthlyInterestMode: String(body.monthlyInterestMode || 'compounding'),
      allowedLotSize: Number(body.allowedLot || 0.01),
      lotRuleRange: String(body.matchedRangeLabel || '$1 - $399'),
      totalTradesLogged: Number(body.totalTrades || 0),
      todayTradesCount: Number(body.todayTradesCount || 0),
      todayNetPnlUsd: Number(body.todayNetPnl || 0),
      todayTargetUsd: Number(body.todayTargetUsd || 0),
      riskyTradesCount: Number(body.riskyCount || 0),
      highRiskTradesCount: Number(body.highRiskCount || 0),
      overtradesCount: Number(body.overtradeCount || 0),
      winRatePercent: Number(body.winRate || 0),
      monthToDateNetPnlUsd: Number(body.monthlyNetPnl || 0),
      monthlyTargetUsd: Number(body.monthlyTargetUsd || 0),
    };

    const response = await generateContentWithFallback({
      contents: `Analyze this Forex Gold (XAUUSD) trading account and classify whether the account is SAFE, NEAR_RISKY (borderline / approaching risky territory), or RISKY.\n\nAccount Telemetry:\n${JSON.stringify(metricsSummary, null, 2)}`,
      config: {
        systemInstruction: `You are a senior Forex Gold (XAUUSD) risk management auditor.
Evaluate the account strictly into one of three status values:
- "SAFE": Disciplined lot sizing (zero or minimal rule breaks), no overtrading pattern, healthy capital buffer above drawdown.
- "NEAR_RISKY": Borderline / near risky — e.g. occasional risky lot trade, overtrading after hitting daily target, drawdown between 5%-15% below opening balance, or balance sitting close to dropping below a lot tier.
- "RISKY": High-risk lot usage, repeated overtrading, severe drawdown (>15% below opening balance), or aggressive daily target risk.
Keep summary to 2 concise sentences, 2-3 specific riskFactors, and 2-3 concrete actionItems.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['SAFE', 'NEAR_RISKY', 'RISKY'],
              description: 'Overall account safety classification.',
            },
            headline: {
              type: Type.STRING,
              description: 'Short 4-8 word verdict headline.',
            },
            summary: {
              type: Type.STRING,
              description: 'Concise 2-sentence explanation of account safety or risk.',
            },
            riskFactors: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Key observed safety or risk factors.',
            },
            actionItems: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Concrete next actions to keep the XAUUSD account safe.',
            },
          },
          required: ['status', 'headline', 'summary', 'riskFactors', 'actionItems'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI analysis error:', error);
    const lang = (req.body as AnalyzeAccountBody)?.language === 'gu' ? 'gu' : 'en';
    const clean = extractReadableErrorMessage(error, lang, 'Failed to analyze account.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface AnalyzeFilteredBody {
  filterSummary?: string;
  timeframeLabel?: string;
  tradeCount?: number;
  netPnlUsd?: number;
  grossProfitUsd?: number;
  grossLossUsd?: number;
  winRate?: number;
  safeCount?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  sampleTrades?: {
    date: string;
    direction: string;
    lot: number;
    allowedLot: number;
    pnlUsd: number;
    riskStatus: string;
    isOvertrade: boolean;
  }[];
  language?: 'en' | 'gu';
}

app.post('/api/ai/analyze-filtered', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as AnalyzeFilteredBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL output fields (headline, summary, patternsDetected, recommendations) in clear, natural Gujarati script.'
        : 'Write ALL output fields (headline, summary, patternsDetected, recommendations) in clear, concise English.';

    const response = await generateContentWithFallback({
      contents: `Analyze this filtered slice of XAUUSD Gold trades and give a discipline & profitability audit.\n\nFilter Context: ${String(body.filterSummary || 'All Trades')} (${String(body.timeframeLabel || 'All Days')})\nMetrics:\n${JSON.stringify(
        {
          tradeCount: Number(body.tradeCount || 0),
          netPnlUsd: Number(body.netPnlUsd || 0),
          grossProfitUsd: Number(body.grossProfitUsd || 0),
          grossLossUsd: Number(body.grossLossUsd || 0),
          winRate: Number(body.winRate || 0),
          safeCount: Number(body.safeCount || 0),
          riskyCount: Number(body.riskyCount || 0),
          highRiskCount: Number(body.highRiskCount || 0),
          overtradeCount: Number(body.overtradeCount || 0),
          sampleTrades: (body.sampleTrades || []).slice(0, 20),
        },
        null,
        2
      )}`,
      config: {
        systemInstruction: `You are a senior Forex Gold (XAUUSD) trading coach & risk auditor.
Classify the filtered slice as SAFE, NEAR_RISKY, or RISKY, summarize performance & discipline patterns, and provide 2-3 crisp recommendations.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            status: {
              type: Type.STRING,
              enum: ['SAFE', 'NEAR_RISKY', 'RISKY'],
            },
            headline: { type: Type.STRING },
            summary: { type: Type.STRING },
            patternsDetected: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            recommendations: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['status', 'headline', 'summary', 'patternsDetected', 'recommendations'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('Filtered AI analysis error:', error);
    const lang = (req.body as AnalyzeFilteredBody)?.language === 'gu' ? 'gu' : 'en';
    const clean = extractReadableErrorMessage(error, lang, 'Failed to analyze filtered trades.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface ParseScreenshotBody {
  imageBase64?: string;
  mimeType?: string;
  defaultDate?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/parse-trade-screenshot', async (req, res) => {
  const body = (req.body || {}) as ParseScreenshotBody;
  const lang = body.language === 'gu' ? 'gu' : 'en';
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const rawImage = String(body.imageBase64 || '').trim();
    if (!rawImage) {
      res.status(400).json({ error: 'Screenshot image data is required.' });
      return;
    }

    const commaIndex = rawImage.indexOf(',');
    const headerMime =
      commaIndex > 0 ? rawImage.slice(0, commaIndex).match(/data:(image\/[^;]+);/i)?.[1] : undefined;
    const base64Data = (commaIndex >= 0 ? rawImage.slice(commaIndex + 1) : rawImage).replace(/\s+/g, '');
    if (!base64Data) {
      res.status(400).json({ error: 'Screenshot image payload is empty.' });
      return;
    }

    const requestedMime = String(body.mimeType || headerMime || 'image/jpeg').trim();
    const mimeType = requestedMime.startsWith('image/') ? requestedMime : 'image/jpeg';
    const fallbackDate = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(body.defaultDate || ''))
      ? String(body.defaultDate)
      : new Date().toISOString().slice(0, 10);

    const imagePart = {
      inlineData: {
        mimeType,
        data: base64Data,
      },
    };

    const textPart = {
      text: `Extract every visible closed or active trade entry from this trading screenshot (MT4, MT5 light/dark mode, Exness, XM, OctaFX, cTrader, TradingView, Binance, or broker history).
Fallback date if the screenshot omits the date/year: ${fallbackDate}.
Language for detectedSummary: ${lang === 'gu' ? 'Gujarati' : 'English'}.
Rules:
1. Extract EVERY individual trade row shown (if 1 trade is visible, return 1 item; if multiple rows are visible, return all rows in visual order). Do NOT include summary totals like "Profit:" / "Deposit:" / "Withdrawal:" / "Balance:" footer rows as trades.
2. For each trade extract:
   - tradeDate: "YYYY-MM-DD" (use ${fallbackDate} if year/date not shown, or parse e.g. 2026.11.16 -> 2026-11-16 or 16/11/2026 -> 2026-11-16).
   - tradeTime: Time or Open->Close time window string (e.g. "09:15 -> 09:42" or "14:32:10"), empty string "" if absent.
   - pair: Symbol normalized cleanly (e.g. "XAUUSD", "GOLD" -> "XAUUSD", "XAUUSDm" -> "XAUUSD", max 20 chars).
   - direction: strictly "BUY" or "SELL" (treat "buy limit"/"long" as "BUY", "sell limit"/"short" as "SELL").
   - lotSize: numeric lot/volume size (e.g. 0.01, 0.05; in MT4/MT5 often shown after buy/sell like "buy 0.02").
   - openPrice: numeric entry/open price (e.g. 2645.50), 0 if absent.
   - closePrice: numeric exit/close price (e.g. 2652.10), 0 if absent.
   - pnlUsd: signed profit/loss in USD (negative number for losses/red/minus sign, positive for profits/blue/green).
   - notes: short context like SL/TP or order type if visible (max 120 chars).`,
    };

    const response = await generateContentWithFallback({
      contents: { parts: [imagePart, textPart] },
      config: {
        systemInstruction:
          'You are an accurate OCR and financial trade parser for MT4/MT5/broker screenshots (light or dark UI). Extract exact numbers, dates, times, open/close prices, lot sizes, and signed USD P&L without hallucinating non-existent rows. If an image shows no trades at all, return trades: [].',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedSummary: {
              type: Type.STRING,
              description: 'Brief 1-sentence summary of what trades were extracted from the screenshot.',
            },
            trades: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  tradeDate: { type: Type.STRING },
                  tradeTime: { type: Type.STRING },
                  pair: { type: Type.STRING },
                  direction: { type: Type.STRING, enum: ['BUY', 'SELL'] },
                  lotSize: { type: Type.NUMBER },
                  openPrice: { type: Type.NUMBER },
                  closePrice: { type: Type.NUMBER },
                  pnlUsd: { type: Type.NUMBER },
                  notes: { type: Type.STRING },
                },
                required: ['pair', 'direction', 'lotSize', 'pnlUsd'],
              },
            },
          },
          required: ['detectedSummary', 'trades'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}') as {
      detectedSummary?: string;
      trades?: Array<Record<string, unknown>>;
    };

    const round2Local = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
    const roundPriceLocal = (n: number) => Math.round((n + Number.EPSILON) * 100000) / 100000;

    const cleanTrades = (Array.isArray(parsed.trades) ? parsed.trades : [])
      .slice(0, 50)
      .map((item) => {
        const tradeDate = normalizeExtractedDate(item.tradeDate, fallbackDate);
        const tradeTime = String(item.tradeTime || '').trim().slice(0, 40);
        const rawPair = String(item.pair || 'XAUUSD')
          .toUpperCase()
          .replace(/[^A-Z0-9._-]/g, '')
          .slice(0, 20);
        const pair =
          rawPair === 'GOLD' || rawPair === 'GOLDUSD'
            ? 'XAUUSD'
            : rawPair === 'SILVER'
              ? 'XAGUSD'
              : rawPair === 'BITCOIN'
                ? 'BTCUSD'
                : rawPair || 'XAUUSD';
        const dirRaw = String(item.direction || 'BUY').toUpperCase();
        const direction = dirRaw.includes('SELL') || dirRaw.includes('SHORT') ? 'SELL' : 'BUY';
        const lotRaw = parseNumericValue(item.lotSize);
        const lotSize = lotRaw > 0 ? Math.min(1000, round2Local(lotRaw)) : 0.01;
        const openRaw = parseNumericValue(item.openPrice);
        const closeRaw = parseNumericValue(item.closePrice);
        const openPrice = openRaw > 0 ? Math.min(10000000, roundPriceLocal(openRaw)) : 0;
        const closePrice = closeRaw > 0 ? Math.min(10000000, roundPriceLocal(closeRaw)) : 0;
        const pnlRaw = parseNumericValue(item.pnlUsd);
        const pnlUsd = Math.max(-100000000, Math.min(100000000, round2Local(pnlRaw)));
        const notes = String(item.notes || '').trim().slice(0, 300);

        return {
          tradeDate,
          tradeTime,
          pair,
          direction,
          lotSize,
          openPrice,
          closePrice,
          pnlUsd,
          notes,
        };
      });

    res.json({
      detectedSummary: String(parsed.detectedSummary || `Extracted ${cleanTrades.length} trade(s).`),
      trades: cleanTrades,
    });
  } catch (error) {
    console.error('Screenshot trade parse error:', error);
    const clean = extractReadableErrorMessage(error, lang, 'Failed to parse trade screenshot.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface LotRulesAdvisorBody {
  capitalUsd?: number;
  usdToInrRate?: number;
  pair?: string;
  currentRules?: { minBalance: number; maxBalance: number; lotSize: number }[];
  dailyTargetPercent?: number;
  monthlyTargetPercent?: number;
  interestMode?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/lot-rules-advisor', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as LotRulesAdvisorBody;
    const capitalUsd = Math.max(1, Number(body.capitalUsd || 100));
    const usdToInrRate = Math.max(1, Number(body.usdToInrRate || 84.5));
    const pair = String(body.pair || 'XAUUSD').toUpperCase().slice(0, 20);
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const capitalInr = Math.round(capitalUsd * usdToInrRate);

    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL text explanations (recommendedLotSummary, minimumXauusdStart, howToTrade, dailyMonthlyGoalPlan, precautions, withdrawalTiming) in clear, practical Gujarati script (using standard terms like XAUUSD, Lot, Stop-Loss, USD, ₹).'
        : 'Write ALL text explanations in clear, concise English.';

    const response = await generateContentWithFallback({
      contents: `Build a complete capital-based lot size & trading discipline plan for a trader.
Trader Capital: $${capitalUsd} USD (approx ₹${capitalInr} INR at ₹${usdToInrRate}/$)
Primary Pair: ${pair}
Current Settings: Daily Target ${body.dailyTargetPercent ?? 0.5}%, Monthly Target ${body.monthlyTargetPercent ?? 10}%, Mode: ${body.interestMode || 'compounding'}
Existing Lot Tiers: ${JSON.stringify((body.currentRules || []).slice(0, 10))}

Specifically answer all of these clearly:
1. Recommended Lot Size for $${capitalUsd} (safe lot vs max limit, and explain risk per pip/move for ${pair}).
2. Minimum USD capital required to start trading XAUUSD Gold safely (comparing Standard account micro lot 0.01 vs Cent account).
3. How to trade with $${capitalUsd} (position sizing, max concurrent orders, SL discipline, avoiding high-spread/news spikes).
4. How to set realistic Daily & Monthly Goals (show exact daily $ / ₹ and monthly $ / ₹ realistic targets for $${capitalUsd}).
5. Key precautions to keep in mind (5% daily drawdown stop, no revenge trading, no overtrading once daily goal is met).
6. When and how much profit to withdraw (profit withdrawal schedule vs growing to next lot tier).
7. Suggest 5 clean incremental lot-rule tiers starting around or covering $${capitalUsd} up to scaling levels.`,
      config: {
        systemInstruction: `You are a conservative, practical Forex Gold (XAUUSD), Metals, Currencies & Crypto risk-management mentor.
Never promise guaranteed returns; give realistic capital preservation rules, clear numbers in USD and INR, and actionable guidance.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedLotSummary: { type: Type.STRING },
            minimumXauusdStart: { type: Type.STRING },
            howToTrade: { type: Type.ARRAY, items: { type: Type.STRING } },
            dailyMonthlyGoalPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
            precautions: { type: Type.ARRAY, items: { type: Type.STRING } },
            withdrawalTiming: { type: Type.ARRAY, items: { type: Type.STRING } },
            suggestedTiers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  minBalance: { type: Type.NUMBER },
                  maxBalance: { type: Type.NUMBER },
                  lotSize: { type: Type.NUMBER },
                },
                required: ['minBalance', 'maxBalance', 'lotSize'],
              },
            },
          },
          required: [
            'recommendedLotSummary',
            'minimumXauusdStart',
            'howToTrade',
            'dailyMonthlyGoalPlan',
            'precautions',
            'withdrawalTiming',
            'suggestedTiers',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI Lot Rules advisor error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as LotRulesAdvisorBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to generate AI lot rules plan.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface SuggestPairsBody {
  query?: string;
  category?: string;
  language?: 'en' | 'gu';
}

app.post('/api/ai/suggest-pairs', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as SuggestPairsBody;
    const query = String(body.query || 'popular forex, metals and crypto pairs').trim().slice(0, 120);
    const category = String(body.category || 'all').trim();
    const lang = body.language === 'gu' ? 'gu' : 'en';

    const response = await generateContentWithFallback({
      contents: `Return up to 12 real broker trading symbols (MT4/MT5/Crypto format, uppercase, max 16 chars) matching request: "${query}" (category filter: ${category}).
Include Metals (like XAUUSD, XAGUSD, XPTUSD, XPDUSD), Forex Currencies (majors/crosses/exotics like EURUSD, GBPJPY, USDINR), or Crypto (like BTCUSD, ETHUSD, SOLUSD, XRPUSD, BTCUSDT).
Provide lotTip in ${lang === 'gu' ? 'Gujarati' : 'English'} briefly explaining lot sizing / volatility note for each symbol.`,
      config: {
        systemInstruction:
          'You are a multi-asset broker symbol directory assistant for Forex Currencies, Precious Metals, and Cryptocurrencies. Output only real standardized MT5/broker tickers.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            pairs: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  symbol: { type: Type.STRING },
                  name: { type: Type.STRING },
                  category: { type: Type.STRING, enum: ['metals', 'forex', 'crypto'] },
                  lotTip: { type: Type.STRING },
                },
                required: ['symbol', 'name', 'category', 'lotTip'],
              },
            },
          },
          required: ['summary', 'pairs'],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}') as {
      summary?: string;
      pairs?: Array<{ symbol?: string; name?: string; category?: string; lotTip?: string }>;
    };

    const cleanPairs = (Array.isArray(parsed.pairs) ? parsed.pairs : [])
      .slice(0, 16)
      .map((p) => ({
        symbol: String(p.symbol || '').toUpperCase().replace(/[^A-Z0-9._-]/g, '').slice(0, 20),
        name: String(p.name || p.symbol || '').trim().slice(0, 60),
        category:
          p.category === 'metals' || p.category === 'crypto' ? p.category : ('forex' as const),
        lotTip: String(p.lotTip || '').trim().slice(0, 140),
      }))
      .filter((p) => p.symbol.length >= 3);

    res.json({
      summary: String(parsed.summary || ''),
      pairs: cleanPairs,
    });
  } catch (error) {
    console.error('AI suggest pairs error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as SuggestPairsBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to suggest trading pairs.');
    res.status(clean.status).json({ error: clean.message });
  }
});

interface TradeJourneyBody {
  accountLabel?: string;
  brokerName?: string;
  leverage?: string;
  openingBalance?: number;
  currentBalance?: number;
  totalDeposits?: number;
  totalWithdrawals?: number;
  totalTrades?: number;
  winRate?: number;
  profitFactor?: number;
  disciplineScore?: number;
  riskyCount?: number;
  highRiskCount?: number;
  overtradeCount?: number;
  overtradeDaysCount?: number;
  bestDayPnl?: number;
  worstDayPnl?: number;
  maxWinStreak?: number;
  maxLossStreak?: number;
  dailyRange?: string;
  monthlyRange?: string;
  pairBreakdown?: { pair: string; trades: number; pnlUsd: number; winRate: number }[];
  recentTradesSample?: {
    date: string;
    pair: string;
    direction: string;
    lot: number;
    pnlUsd: number;
    riskStatus: string;
    isOvertrade: boolean;
  }[];
  language?: 'en' | 'gu';
}

app.post('/api/ai/trade-journey', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured in environment secrets.',
      });
      return;
    }

    const body = (req.body || {}) as TradeJourneyBody;
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const languageInstruction =
      lang === 'gu'
        ? 'Write ALL text fields in clear, encouraging, practical Gujarati script (using standard terms like XAUUSD, Lot, USD, Win Rate, Stop-Loss where helpful).'
        : 'Write ALL text fields in clear, crisp, institutional-grade English.';

    const journeySnapshot = {
      accountLabel: String(body.accountLabel || 'Gold Desk'),
      brokerName: String(body.brokerName || 'Broker'),
      leverage: String(body.leverage || '1:500'),
      openingBalanceUsd: Number(body.openingBalance || 0),
      currentBalanceUsd: Number(body.currentBalance || 0),
      totalDepositsUsd: Number(body.totalDeposits || 0),
      totalWithdrawalsUsd: Number(body.totalWithdrawals || 0),
      dailyTargetRange: String(body.dailyRange || '0.5% - 1.5%'),
      monthlyTargetRange: String(body.monthlyRange || '10% - 25%'),
      totalTrades: Number(body.totalTrades || 0),
      winRatePercent: Number(body.winRate || 0),
      profitFactor: Number(body.profitFactor || 0),
      disciplineScorePercent: Number(body.disciplineScore || 100),
      riskyTradesCount: Number(body.riskyCount || 0),
      highRiskTradesCount: Number(body.highRiskCount || 0),
      overtradeTradesCount: Number(body.overtradeCount || 0),
      overtradeDaysCount: Number(body.overtradeDaysCount || 0),
      bestDayPnlUsd: Number(body.bestDayPnl || 0),
      worstDayPnlUsd: Number(body.worstDayPnl || 0),
      maxWinStreak: Number(body.maxWinStreak || 0),
      maxLossStreak: Number(body.maxLossStreak || 0),
      pairBreakdown: (body.pairBreakdown || []).slice(0, 10),
      recentTradesSample: (body.recentTradesSample || []).slice(0, 25),
    };

    const response = await generateContentWithFallback({
      contents: `Analyze this trader's complete multi-asset Forex / Gold (XAUUSD) / Crypto Trade Journey and generate a comprehensive mentorship report.\n\nJourney Telemetry:\n${JSON.stringify(journeySnapshot, null, 2)}`,
      config: {
        systemInstruction: `You are an elite quantitative Forex Gold (XAUUSD) & multi-asset trading performance mentor.
Provide a deeply insightful, constructive Trade Journey report covering:
- overallStage: e.g. "Foundation Stage", "Building Momentum", "Consistent Scaling", "Recovery & Reset", or "Institutional Discipline" (in chosen language).
- headline: crisp 5-9 word title capturing their journey.
- executiveSummary: 2-3 clear sentences on growth trajectory, capital protection, and edge.
- journeyMilestones: 3 bullet points highlighting concrete milestones or progress checkpoints.
- strengths: 2-3 bullet points on what the trader is doing well.
- blindSpots: 2-3 bullet points pinpointing lot violations, overtrading leakages, or drawdown triggers.
- psychologyInsights: 2-3 behavioral insights (streaks, revenge/overtrade impulses, target discipline).
- sevenDayActionPlan: 3 concrete, measurable rules for the next 7 trading days.
- bestPairInsight: 1 concise sentence analyzing their best/worst symbol performance.
${languageInstruction}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallStage: { type: Type.STRING },
            headline: { type: Type.STRING },
            executiveSummary: { type: Type.STRING },
            journeyMilestones: { type: Type.ARRAY, items: { type: Type.STRING } },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            blindSpots: { type: Type.ARRAY, items: { type: Type.STRING } },
            psychologyInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
            sevenDayActionPlan: { type: Type.ARRAY, items: { type: Type.STRING } },
            bestPairInsight: { type: Type.STRING },
          },
          required: [
            'overallStage',
            'headline',
            'executiveSummary',
            'journeyMilestones',
            'strengths',
            'blindSpots',
            'psychologyInsights',
            'sevenDayActionPlan',
            'bestPairInsight',
          ],
        },
      },
    });

    const parsed = safeParseJsonObject(response.text || '{}');
    res.json({ ...parsed, source: 'ai' });
  } catch (error) {
    console.error('AI trade journey error:', error);
    const clean = extractReadableErrorMessage(error, (req.body as TradeJourneyBody)?.language === 'gu' ? 'gu' : 'en', 'Failed to analyze trade journey.');
    res.status(clean.status).json({ error: clean.message });
  }
});

// ==========================================
// Gmail OTP Verification for Broker Accounts
// ==========================================

interface GmailOtpRecord {
  otpHash: string;
  salt: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
  gmailId: string;
  uid: string;
}

const gmailOtpStore = new Map<string, GmailOtpRecord>();
const verifiedOtpTokens = new Map<string, { gmailId: string; uid: string; expiresAt: number }>();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeHeaderValue(value: string): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 120);
}

function hashOtpCode(otp: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${otp}`).digest('hex');
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function encodeMimeSubject(subject: string): string {
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function cleanupExpiredOtps() {
  const now = Date.now();
  for (const [k, v] of gmailOtpStore.entries()) {
    if (v.expiresAt <= now) gmailOtpStore.delete(k);
  }
  for (const [k, v] of verifiedOtpTokens.entries()) {
    if (v.expiresAt <= now) verifiedOtpTokens.delete(k);
  }
}

app.post('/api/otp/send-gmail-otp', async (req, res) => {
  cleanupExpiredOtps();
  try {
    const authHeader = req.headers.authorization || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const accessToken = bearerMatch?.[1]?.trim();

    const body = (req.body || {}) as {
      gmailId?: string;
      uid?: string;
      accountLabel?: string;
      brokerName?: string;
      language?: 'en' | 'gu';
    };
    const lang = body.language === 'gu' ? 'gu' : 'en';
    const uid = sanitizeHeaderValue(body.uid || '');
    const gmailId = sanitizeHeaderValue(body.gmailId || '').toLowerCase();

    if (!accessToken) {
      res.status(401).json({
        code: 'GMAIL_AUTH_REQUIRED',
        error:
          lang === 'gu'
            ? 'OTP મોકલવા માટે કૃપા કરીને Gmail પરવાનગી કનેક્ટ કરો.'
            : 'Please authorize Gmail permission to send the verification OTP.',
      });
      return;
    }

    if (!uid || !gmailId || gmailId.length > 120 || !EMAIL_REGEX.test(gmailId)) {
      res.status(400).json({
        error:
          lang === 'gu'
            ? 'કૃપા કરીને માન્ય Gmail આઈડી દાખલ કરો.'
            : 'Please enter a valid Gmail / email address.',
      });
      return;
    }

    const key = `${uid}::${gmailId}`;
    const existing = gmailOtpStore.get(key);
    const now = Date.now();
    if (existing && now - existing.lastSentAt < 20_000) {
      const waitSec = Math.ceil((20_000 - (now - existing.lastSentAt)) / 1000);
      res.status(429).json({
        error:
          lang === 'gu'
            ? `કૃપા કરીને ફરી OTP મોકલતા પહેલા ${waitSec} સેકન્ડ રાહ જુઓ.`
            : `Please wait ${waitSec}s before requesting another OTP.`,
      });
      return;
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtpCode(otp, salt);
    const expiresAt = now + 10 * 60 * 1000;

    const accountLabel = sanitizeHeaderValue(body.accountLabel || 'New Broker Account');
    const brokerName = sanitizeHeaderValue(body.brokerName || 'Broker');

    const subject =
      lang === 'gu'
        ? `Vaadon Trade AI — બ્રોકર એકાઉન્ટ OTP કોડ: ${otp}`
        : `Vaadon Trade AI — Broker Account OTP Code: ${otp}`;

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: linear-gradient(135deg, #4f46e5, #0f172a); padding: 20px 24px; color: #ffffff;">
          <div style="font-size: 18px; font-weight: 700;">Vaadon Trade AI</div>
          <div style="font-size: 12px; color: #cbd5e1; margin-top: 2px;">Broker Account Gmail OTP Verification</div>
        </div>
        <div style="padding: 24px; color: #1e293b;">
          <p style="margin: 0 0 12px; font-size: 14px;">
            ${
              lang === 'gu'
                ? `નવા બ્રોકર એકાઉન્ટ <strong>${accountLabel}</strong> (${brokerName}) માટે તમારો Gmail OTP વેરિફિકેશન કોડ નીચે મુજબ છે:`
                : `Use the 6-digit verification code below to verify your Gmail ID for broker account <strong>${accountLabel}</strong> (${brokerName}):`
            }
          </p>
          <div style="margin: 20px 0; text-align: center; background: #f8fafc; border: 1px dashed #6366f1; border-radius: 10px; padding: 16px;">
            <span style="font-family: monospace; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #312e81;">${otp}</span>
          </div>
          <p style="margin: 0 0 8px; font-size: 12px; color: #475569;">
            ${
              lang === 'gu'
                ? 'આ કોડ ૧૦ મિનિટ સુધી માન્ય રહેશે. OTP વેરિફાય કર્યા પછી એકાઉન્ટ ઓનર મંજૂરી (Approval) બાદ Active થશે.'
                : 'This code expires in 10 minutes. Once verified, your broker account will be queued for owner approval before activation.'
            }
          </p>
        </div>
      </div>
    `.trim();

    const rfc2822 = [
      `To: ${gmailId}`,
      `Subject: ${encodeMimeSubject(subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      htmlBody,
    ].join('\r\n');

    const raw = toBase64Url(rfc2822);

    const gmailResponse = await fetch(
      'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      }
    );

    if (gmailResponse.status === 401 || gmailResponse.status === 403) {
      const errText = await gmailResponse.text().catch(() => '');
      console.warn('Gmail API auth error:', gmailResponse.status, errText);
      res.status(401).json({
        code: 'GMAIL_AUTH_REQUIRED',
        error:
          lang === 'gu'
            ? 'Gmail સત્ર સમાપ્ત થયું છે અથવા પરવાનગી બાકી છે. ફરી "Connect Gmail" દબાવી પરવાનગી આપો.'
            : 'Gmail authorization expired or missing send permission. Click Authorize Gmail to grant permission.',
      });
      return;
    }

    if (!gmailResponse.ok) {
      const errData = (await gmailResponse.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      const detail = errData?.error?.message || `HTTP ${gmailResponse.status}`;
      console.error('Gmail send failed:', detail);
      res.status(502).json({
        error:
          lang === 'gu'
            ? `Gmail પર OTP મોકલવામાં ભૂલ આવી: ${detail}`
            : `Failed to send Gmail OTP: ${detail}`,
      });
      return;
    }

    gmailOtpStore.set(key, {
      otpHash,
      salt,
      expiresAt,
      lastSentAt: now,
      attempts: 0,
      gmailId,
      uid,
    });

    res.json({
      sent: true,
      targetEmail: gmailId,
      expiresInSeconds: 600,
    });
  } catch (error) {
    console.error('Send Gmail OTP error:', error);
    res.status(500).json({ error: 'Unable to send Gmail verification OTP.' });
  }
});

app.post('/api/otp/verify-gmail-otp', (req, res) => {
  cleanupExpiredOtps();
  const body = (req.body || {}) as {
    gmailId?: string;
    uid?: string;
    otp?: string;
    language?: 'en' | 'gu';
  };
  const lang = body.language === 'gu' ? 'gu' : 'en';
  const uid = sanitizeHeaderValue(body.uid || '');
  const gmailId = sanitizeHeaderValue(body.gmailId || '').toLowerCase();
  const otp = String(body.otp || '').replace(/\s+/g, '');

  if (!uid || !gmailId || !/^\d{6}$/.test(otp)) {
    res.status(400).json({
      error:
        lang === 'gu'
          ? 'કૃપા કરીને ૬ અંકનો માન્ય OTP કોડ દાખલ કરો.'
          : 'Please enter a valid 6-digit OTP code.',
    });
    return;
  }

  const key = `${uid}::${gmailId}`;
  const record = gmailOtpStore.get(key);
  if (!record || record.expiresAt <= Date.now()) {
    gmailOtpStore.delete(key);
    res.status(400).json({
      error:
        lang === 'gu'
          ? 'OTP કોડ સમાપ્ત થઈ ગયો છે અથવા મળ્યો નથી. કૃપા કરીને નવો OTP મોકલો.'
          : 'OTP expired or not found. Please send a new OTP.',
    });
    return;
  }

  if (record.attempts >= 5) {
    gmailOtpStore.delete(key);
    res.status(429).json({
      error:
        lang === 'gu'
          ? 'ઘણા ખોટા પ્રયત્નો થયા. કૃપા કરીને નવો OTP મોકલો.'
          : 'Too many incorrect attempts. Please request a new OTP.',
    });
    return;
  }

  const expectedBuf = Buffer.from(record.otpHash, 'hex');
  const candidateBuf = Buffer.from(hashOtpCode(otp, record.salt), 'hex');
  const isMatch =
    expectedBuf.length === candidateBuf.length &&
    crypto.timingSafeEqual(expectedBuf, candidateBuf);

  if (!isMatch) {
    record.attempts += 1;
    res.status(400).json({
      error:
        lang === 'gu'
          ? `OTP કોડ ખોટો છે (${5 - record.attempts} પ્રયત્નો બાકી).`
          : `Incorrect OTP code (${5 - record.attempts} attempts remaining).`,
    });
    return;
  }

  gmailOtpStore.delete(key);
  const verificationToken = crypto.randomBytes(24).toString('hex');
  const verifiedAt = new Date().toISOString();
  verifiedOtpTokens.set(verificationToken, {
    gmailId,
    uid,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });

  res.json({
    verified: true,
    verificationToken,
    verifiedAt,
    gmailId,
  });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

void startServer();
