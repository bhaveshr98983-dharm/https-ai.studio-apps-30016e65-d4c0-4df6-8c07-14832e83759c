import { ThemeId } from '../types';

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  nameGu: string;
  isDark: boolean;
  isGlass?: boolean;
  swatchPrimary: string;
  swatchBg: string;
  swatchSurface: string;
  swatchAccent: string;
}

export const APP_THEMES: ThemeDefinition[] = [
  {
    id: 'aurum-light',
    name: 'Aurum Ivory',
    nameGu: 'ઓરમ આઇવરી',
    isDark: false,
    swatchPrimary: '#0f172a',
    swatchBg: '#f8fafc',
    swatchSurface: '#ffffff',
    swatchAccent: '#b45309',
  },
  {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    nameGu: 'ઓબ્સિડિયન ગોલ્ડ',
    isDark: true,
    swatchPrimary: '#f8fafc',
    swatchBg: '#0b0f19',
    swatchSurface: '#131a29',
    swatchAccent: '#eab308',
  },
  {
    id: 'emerald-mint',
    name: 'Emerald Institutional',
    nameGu: 'એમેરાલ્ડ મિન્ટ',
    isDark: false,
    swatchPrimary: '#064e3b',
    swatchBg: '#f2fbf7',
    swatchSurface: '#ffffff',
    swatchAccent: '#059669',
  },
  {
    id: 'midnight-cobalt',
    name: 'Midnight Cobalt',
    nameGu: 'મિડનાઇટ કોબાલ્ટ',
    isDark: true,
    swatchPrimary: '#eff6ff',
    swatchBg: '#091124',
    swatchSurface: '#101b36',
    swatchAccent: '#38bdf8',
  },
  {
    id: 'crimson-carbon',
    name: 'Carbon Crimson',
    nameGu: 'કાર્બન ક્રિમસન',
    isDark: true,
    swatchPrimary: '#fafafa',
    swatchBg: '#121215',
    swatchSurface: '#1b1b20',
    swatchAccent: '#f43f5e',
  },
  {
    id: 'nordic-frost',
    name: 'Nordic Frost',
    nameGu: 'નોર્ડિક ફ્રોસ્ટ',
    isDark: false,
    swatchPrimary: '#1e293b',
    swatchBg: '#f1f5f9',
    swatchSurface: '#ffffff',
    swatchAccent: '#0284c7',
  },
  {
    id: 'royal-plum',
    name: 'Royal Plum',
    nameGu: 'રોયલ પ્લમ',
    isDark: false,
    swatchPrimary: '#2e1065',
    swatchBg: '#faf7ff',
    swatchSurface: '#ffffff',
    swatchAccent: '#7c3aed',
  },
  {
    id: 'cyber-emerald',
    name: 'Terminal Matrix',
    nameGu: 'ટર્મિનલ ગ્રીન',
    isDark: true,
    swatchPrimary: '#ecfdf5',
    swatchBg: '#071310',
    swatchSurface: '#0d1f1a',
    swatchAccent: '#10b981',
  },
  {
    id: 'sandstone-bronze',
    name: 'Sandstone Bronze',
    nameGu: 'સેન્ડસ્ટોન બ્રોન્ઝ',
    isDark: false,
    swatchPrimary: '#292524',
    swatchBg: '#faf6f0',
    swatchSurface: '#ffffff',
    swatchAccent: '#c2410c',
  },
  {
    id: 'monochrome-ink',
    name: 'Swiss Ink',
    nameGu: 'સ્વિસ ઇંક',
    isDark: false,
    swatchPrimary: '#09090b',
    swatchBg: '#ffffff',
    swatchSurface: '#fafafa',
    swatchAccent: '#18181b',
  },
  {
    id: 'glass-aurora',
    name: 'Glass Aurora',
    nameGu: 'ગ્લાસ ઓરોરા (Glass)',
    isDark: false,
    isGlass: true,
    swatchPrimary: '#0f172a',
    swatchBg: '#dbeafe',
    swatchSurface: '#ffffff',
    swatchAccent: '#0284c7',
  },
];

export function getThemeDefinition(themeId?: string): ThemeDefinition {
  return APP_THEMES.find((t) => t.id === themeId) || APP_THEMES[0];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '#ffffff').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'f').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(255, 255, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
