// Design palette (F1FAN mockup). Keys read by the QA contrast suite stay as hex strings.
export const Colors = {
  // Surfaces
  background: '#0B0B0F',
  backgroundCard: '#15151C',
  backgroundCardElevated: '#1C1C24',
  backgroundDark: '#0F0F14',       // Tab bar, elevated headers
  backgroundInput: '#1C1C24',
  surfaceHigh: '#23232C',          // Avatars, pressed chips, tracks
  heroTint: '#1D0F0C',             // Solid stand-in for the hero's dark red gradient

  textPrimary: '#FFFFFF',
  textSecondary: '#A0A0A8',
  textMuted: '#85858D',            // ~white at 50%; keeps 4.5:1 on cards
  textFaint: 'rgba(255, 255, 255, 0.28)', // Decorative glyphs only (separators), never content

  primaryRed: '#FF2A00',           // Brand accent: active tab, primary action, links
  accentSoft: '#FF6A45',           // Eyebrow on the red hero
  accentCyan: '#00D7B6',           // Live timing / Mercedes
  accentOrange: '#FF8000',         // McLaren orange
  accentYellow: '#FFB300',         // Favorite star / yellow flag
  accentGreen: '#17E88F',          // Track green / live status
  accentBlue: '#2563EB',           // Info / highlights
  accentPurple: '#B14CFF',         // Fastest lap / personal best

  live: '#17E88F',
  liveInk: '#05130D',              // Text on live green (and other bright fills)
  liveBorder: 'rgba(23, 232, 143, 0.3)',
  star: '#FFB300',

  border: 'rgba(255, 255, 255, 0.08)',
  borderHighlight: '#3A3A46',
  divider: 'rgba(255, 255, 255, 0.06)',
  hairline: 'rgba(255, 255, 255, 0.08)',
  mutedBar: '#3A3A46',             // Inactive status bars, empty states
  heroBorder: 'rgba(255, 42, 0, 0.28)',
  pillBackground: 'rgba(255, 255, 255, 0.12)',
  pillBorder: 'rgba(255, 255, 255, 0.16)',

  statusLive: '#17E88F',
  statusFinished: '#6A6A76',
  statusUpcoming: '#2563EB',

  teams: {
    'red_bull': '#5F7AD6',
    'ferrari': '#E8002D',
    'mercedes': '#00D7B6',
    'mclaren': '#FF8000',
    'aston_martin': '#00594F',
    'alpine': '#0093CC',
    'williams': '#1868DB',
    'rb': '#6692FF',
    'kick_sauber': '#52E252',
    'haas': '#B6BABD',
  }
};

/**
 * Applies an alpha channel to a hex color ('#RGB' or '#RRGGBB'); other values are returned as-is.
 * Used for team-color tints (design: team color at 14% / 25%).
 */
export function withAlpha(color, alpha) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color ?? '').trim());
  if (!match) return color;
  const hex = match[1].length === 3 ? match[1].split('').map(c => c + c).join('') : match[1];
  const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
  const a = Math.min(1, Math.max(0, Number(alpha) || 0));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
