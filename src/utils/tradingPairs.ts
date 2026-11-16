export type PairCategory = 'all' | 'metals' | 'forex' | 'crypto';

export interface TradingPairOption {
  symbol: string;
  name: string;
  nameGu: string;
  category: Exclude<PairCategory, 'all'>;
  lotTip?: string;
}

export const BUILTIN_TRADING_PAIRS: TradingPairOption[] = [
  // Metals (Primary XAUUSD + Precious Metals)
  { symbol: 'XAUUSD', name: 'Gold / US Dollar', nameGu: 'ગોલ્ડ (XAUUSD)', category: 'metals' },
  { symbol: 'XAGUSD', name: 'Silver / US Dollar', nameGu: 'સિલ્વર (XAGUSD)', category: 'metals' },
  { symbol: 'XPTUSD', name: 'Platinum / US Dollar', nameGu: 'પ્લેટિનમ (XPTUSD)', category: 'metals' },
  { symbol: 'XPDUSD', name: 'Palladium / US Dollar', nameGu: 'પેલેડિયમ (XPDUSD)', category: 'metals' },
  { symbol: 'XAUEUR', name: 'Gold / Euro', nameGu: 'ગોલ્ડ / યુરો (XAUEUR)', category: 'metals' },
  { symbol: 'XAUGBP', name: 'Gold / British Pound', nameGu: 'ગોલ્ડ / પાઉન્ડ (XAUGBP)', category: 'metals' },
  { symbol: 'XAUJPY', name: 'Gold / Japanese Yen', nameGu: 'ગોલ્ડ / યેન (XAUJPY)', category: 'metals' },
  { symbol: 'XAUAUD', name: 'Gold / Australian Dollar', nameGu: 'ગોલ્ડ / AUD (XAUAUD)', category: 'metals' },
  { symbol: 'XAGEUR', name: 'Silver / Euro', nameGu: 'સિલ્વર / યુરો (XAGEUR)', category: 'metals' },

  // Forex Currencies (Majors, Crosses & Exotics)
  { symbol: 'EURUSD', name: 'Euro / US Dollar', nameGu: 'યુરો / USD', category: 'forex' },
  { symbol: 'GBPUSD', name: 'British Pound / US Dollar', nameGu: 'પાઉન્ડ / USD', category: 'forex' },
  { symbol: 'USDJPY', name: 'US Dollar / Japanese Yen', nameGu: 'USD / જાપાની યેન', category: 'forex' },
  { symbol: 'USDCHF', name: 'US Dollar / Swiss Franc', nameGu: 'USD / સ્વિસ ફ્રેન્ક', category: 'forex' },
  { symbol: 'AUDUSD', name: 'Australian Dollar / USD', nameGu: 'AUD / USD', category: 'forex' },
  { symbol: 'USDCAD', name: 'US Dollar / Canadian Dollar', nameGu: 'USD / CAD', category: 'forex' },
  { symbol: 'NZDUSD', name: 'New Zealand Dollar / USD', nameGu: 'NZD / USD', category: 'forex' },
  { symbol: 'EURJPY', name: 'Euro / Japanese Yen', nameGu: 'EUR / JPY', category: 'forex' },
  { symbol: 'GBPJPY', name: 'Pound / Japanese Yen', nameGu: 'GBP / JPY', category: 'forex' },
  { symbol: 'EURGBP', name: 'Euro / British Pound', nameGu: 'EUR / GBP', category: 'forex' },
  { symbol: 'AUDJPY', name: 'Australian Dollar / Yen', nameGu: 'AUD / JPY', category: 'forex' },
  { symbol: 'CADJPY', name: 'Canadian Dollar / Yen', nameGu: 'CAD / JPY', category: 'forex' },
  { symbol: 'CHFJPY', name: 'Swiss Franc / Yen', nameGu: 'CHF / JPY', category: 'forex' },
  { symbol: 'EURAUD', name: 'Euro / Australian Dollar', nameGu: 'EUR / AUD', category: 'forex' },
  { symbol: 'EURCAD', name: 'Euro / Canadian Dollar', nameGu: 'EUR / CAD', category: 'forex' },
  { symbol: 'EURCHF', name: 'Euro / Swiss Franc', nameGu: 'EUR / CHF', category: 'forex' },
  { symbol: 'EURNZD', name: 'Euro / New Zealand Dollar', nameGu: 'EUR / NZD', category: 'forex' },
  { symbol: 'GBPAUD', name: 'Pound / Australian Dollar', nameGu: 'GBP / AUD', category: 'forex' },
  { symbol: 'GBPCAD', name: 'Pound / Canadian Dollar', nameGu: 'GBP / CAD', category: 'forex' },
  { symbol: 'GBPCHF', name: 'Pound / Swiss Franc', nameGu: 'GBP / CHF', category: 'forex' },
  { symbol: 'GBPNZD', name: 'Pound / New Zealand Dollar', nameGu: 'GBP / NZD', category: 'forex' },
  { symbol: 'AUDCAD', name: 'AUD / CAD', nameGu: 'AUD / CAD', category: 'forex' },
  { symbol: 'AUDCHF', name: 'AUD / CHF', nameGu: 'AUD / CHF', category: 'forex' },
  { symbol: 'AUDNZD', name: 'AUD / NZD', nameGu: 'AUD / NZD', category: 'forex' },
  { symbol: 'NZDJPY', name: 'NZD / JPY', nameGu: 'NZD / JPY', category: 'forex' },
  { symbol: 'NZDCAD', name: 'NZD / CAD', nameGu: 'NZD / CAD', category: 'forex' },
  { symbol: 'USDINR', name: 'US Dollar / Indian Rupee', nameGu: 'USD / ભારતીય રૂપિયો', category: 'forex' },
  { symbol: 'USDSGD', name: 'US Dollar / Singapore Dollar', nameGu: 'USD / SGD', category: 'forex' },
  { symbol: 'USDCNH', name: 'US Dollar / Chinese Yuan', nameGu: 'USD / CNH', category: 'forex' },
  { symbol: 'USDMXN', name: 'US Dollar / Mexican Peso', nameGu: 'USD / MXN', category: 'forex' },
  { symbol: 'USDZAR', name: 'US Dollar / South African Rand', nameGu: 'USD / ZAR', category: 'forex' },
  { symbol: 'USDTRY', name: 'US Dollar / Turkish Lira', nameGu: 'USD / TRY', category: 'forex' },

  // Crypto (Major Coins & USDT Pairs)
  { symbol: 'BTCUSD', name: 'Bitcoin / US Dollar', nameGu: 'બિટકોઇન (BTCUSD)', category: 'crypto' },
  { symbol: 'ETHUSD', name: 'Ethereum / US Dollar', nameGu: 'ઇથેરિયમ (ETHUSD)', category: 'crypto' },
  { symbol: 'SOLUSD', name: 'Solana / US Dollar', nameGu: 'સોલાના (SOLUSD)', category: 'crypto' },
  { symbol: 'BNBUSD', name: 'BNB / US Dollar', nameGu: 'BNB / USD', category: 'crypto' },
  { symbol: 'XRPUSD', name: 'Ripple XRP / US Dollar', nameGu: 'XRP / USD', category: 'crypto' },
  { symbol: 'ADAUSD', name: 'Cardano / US Dollar', nameGu: 'Cardano (ADAUSD)', category: 'crypto' },
  { symbol: 'DOGEUSD', name: 'Dogecoin / US Dollar', nameGu: 'Dogecoin (DOGEUSD)', category: 'crypto' },
  { symbol: 'LTCUSD', name: 'Litecoin / US Dollar', nameGu: 'Litecoin (LTCUSD)', category: 'crypto' },
  { symbol: 'AVAXUSD', name: 'Avalanche / US Dollar', nameGu: 'Avalanche (AVAXUSD)', category: 'crypto' },
  { symbol: 'DOTUSD', name: 'Polkadot / US Dollar', nameGu: 'Polkadot (DOTUSD)', category: 'crypto' },
  { symbol: 'MATICUSD', name: 'Polygon / US Dollar', nameGu: 'Polygon (MATICUSD)', category: 'crypto' },
  { symbol: 'LINKUSD', name: 'Chainlink / US Dollar', nameGu: 'Chainlink (LINKUSD)', category: 'crypto' },
  { symbol: 'TONUSD', name: 'Toncoin / US Dollar', nameGu: 'Toncoin (TONUSD)', category: 'crypto' },
  { symbol: 'SUIUSD', name: 'Sui / US Dollar', nameGu: 'Sui (SUIUSD)', category: 'crypto' },
  { symbol: 'BCHUSD', name: 'Bitcoin Cash / US Dollar', nameGu: 'Bitcoin Cash (BCHUSD)', category: 'crypto' },
  { symbol: 'BTCUSDT', name: 'Bitcoin / Tether USDT', nameGu: 'BTC / USDT', category: 'crypto' },
  { symbol: 'ETHUSDT', name: 'Ethereum / Tether USDT', nameGu: 'ETH / USDT', category: 'crypto' },
  { symbol: 'SOLUSDT', name: 'Solana / Tether USDT', nameGu: 'SOL / USDT', category: 'crypto' },
];

const CUSTOM_PAIRS_STORAGE_KEY = 'aurumledger_custom_pairs_v1';

export function loadCustomTradingPairs(): TradingPairOption[] {
  try {
    const raw = localStorage.getItem(CUSTOM_PAIRS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TradingPairOption[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.symbol === 'string' && p.symbol.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveCustomTradingPairs(pairs: TradingPairOption[]): void {
  try {
    localStorage.setItem(CUSTOM_PAIRS_STORAGE_KEY, JSON.stringify(pairs));
  } catch {
    // Ignore storage quota errors
  }
}

export function mergeTradingPairs(customPairs: TradingPairOption[]): TradingPairOption[] {
  const map = new Map<string, TradingPairOption>();
  for (const item of BUILTIN_TRADING_PAIRS) {
    map.set(item.symbol.toUpperCase(), item);
  }
  for (const item of customPairs) {
    const sym = item.symbol.trim().toUpperCase();
    if (!sym) continue;
    map.set(sym, {
      symbol: sym,
      name: item.name || sym,
      nameGu: item.nameGu || item.name || sym,
      category: item.category || classifyPairCategory(sym),
      lotTip: item.lotTip,
    });
  }
  return Array.from(map.values());
}

export function classifyPairCategory(
  symbol: string,
  customPairs: TradingPairOption[] = []
): Exclude<PairCategory, 'all'> {
  const clean = (symbol || 'XAUUSD').trim().toUpperCase();
  const customMatch = customPairs.find((p) => p.symbol.toUpperCase() === clean);
  if (customMatch) return customMatch.category;

  const builtIn = BUILTIN_TRADING_PAIRS.find((p) => p.symbol === clean);
  if (builtIn) return builtIn.category;

  if (
    clean.startsWith('XAU') ||
    clean.startsWith('XAG') ||
    clean.startsWith('XPT') ||
    clean.startsWith('XPD') ||
    clean.includes('GOLD') ||
    clean.includes('SILVER') ||
    clean.includes('COPPER')
  ) {
    return 'metals';
  }

  if (
    clean.includes('BTC') ||
    clean.includes('ETH') ||
    clean.includes('SOL') ||
    clean.includes('XRP') ||
    clean.includes('BNB') ||
    clean.includes('DOGE') ||
    clean.includes('ADA') ||
    clean.includes('LTC') ||
    clean.includes('USDT') ||
    clean.includes('TON') ||
    clean.includes('SHIB') ||
    clean.includes('AVAX') ||
    clean.includes('LINK') ||
    clean.includes('DOT') ||
    clean.includes('MATIC') ||
    clean.includes('SUI') ||
    clean.includes('PEPE')
  ) {
    return 'crypto';
  }

  return 'forex';
}
