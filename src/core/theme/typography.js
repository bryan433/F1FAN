/**
 * Typography tokens for the F1FAN design language.
 *
 * - Archivo: all UI text (heavy weights with negative tracking for titles).
 * - IBM Plex Mono: numbers, times, gaps, positions, countdowns and eyebrow/meta lines.
 *
 * Custom fonts are selected through their weight-specific family names. Android does not
 * synthesize weights for custom families, so every helper resets `fontWeight` to 'normal'
 * and the weight is carried by the family name alone.
 *
 * Sizes follow the design conversion rule: the mockup frames are 340px wide and phones are
 * about 390pt, so text uses max(12, round(px * 1.15)) and spacing uses round(px * 1.1).
 */

// Family names as registered by useFonts in App.js.
export const FontFamily = {
  archivo: {
    400: 'Archivo_400Regular',
    500: 'Archivo_500Medium',
    600: 'Archivo_600SemiBold',
    700: 'Archivo_700Bold',
    800: 'Archivo_800ExtraBold',
    900: 'Archivo_900Black',
  },
  mono: {
    400: 'IBMPlexMono_400Regular',
    500: 'IBMPlexMono_500Medium',
    600: 'IBMPlexMono_600SemiBold',
    700: 'IBMPlexMono_700Bold',
  },
};

const FAMILY_ALIASES = { archivo: 'archivo', sans: 'archivo', mono: 'mono', plex: 'mono', plexMono: 'mono' };
const NAMED_WEIGHTS = { normal: 400, regular: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };

function toNumericWeight(weight) {
  if (typeof weight === 'number' && Number.isFinite(weight)) return weight;
  const named = NAMED_WEIGHTS[String(weight).toLowerCase()];
  if (named) return named;
  const parsed = Number(weight);
  return Number.isFinite(parsed) ? parsed : 400;
}

/**
 * Returns the style fragment for a family and weight, e.g. font('archivo', 800).
 * Unavailable weights resolve to the nearest loaded face (Plex Mono 800 -> 700).
 * @param {'archivo'|'mono'} family
 * @param {number|string} weight
 * @returns {{fontFamily: string, fontWeight: 'normal'}}
 */
export function font(family = 'archivo', weight = 400) {
  const faces = FontFamily[FAMILY_ALIASES[family] ?? 'archivo'];
  const target = toNumericWeight(weight);
  const nearest = Object.keys(faces)
    .map(Number)
    .reduce((best, candidate) => (Math.abs(candidate - target) < Math.abs(best - target) ? candidate : best));
  return { fontFamily: faces[nearest], fontWeight: 'normal' };
}

/** Design px -> RN font size (never below the 12pt accessibility floor). */
export const toFontSize = px => Math.max(12, Math.round(px * 1.15));

/** Design px -> RN spacing or radius. */
export const toSpacing = px => Math.round(px * 1.1);

/** CSS em letter-spacing -> RN points for a given font size. */
export const tracking = (em, fontSize) => Math.round(em * fontSize * 100) / 100;

/**
 * Text role presets from the design tokens. They carry family, size, tracking and casing only;
 * colors are applied by each component.
 */
export const Type = {
  // Hero display: Archivo 900, 30px, -0.03em, uppercase.
  display: { ...font('archivo', 900), fontSize: 35, lineHeight: 36, letterSpacing: -1, textTransform: 'uppercase' },
  // Screen title: Archivo 800, 22px, -0.02em.
  screenTitle: { ...font('archivo', 800), fontSize: 25, letterSpacing: -0.5 },
  // Card title: Archivo 700, 12.5-13.5px.
  cardTitle: { ...font('archivo', 700), fontSize: 15 },
  // Row title: Archivo 600, 13px.
  rowTitle: { ...font('archivo', 600), fontSize: 15 },
  // Body: Archivo 500, 12px.
  body: { ...font('archivo', 500), fontSize: 14 },
  // Caption: Archivo 500, 10-10.5px.
  caption: { ...font('archivo', 500), fontSize: 12 },
  // Section header: Archivo 800, 11px, 0.16em, uppercase (muted color).
  sectionHeader: { ...font('archivo', 800), fontSize: 13, letterSpacing: 1.8, textTransform: 'uppercase' },
  // Section header right-side link: Archivo 600, 10px (accent color).
  sectionLink: { ...font('archivo', 600), fontSize: 12 },
  // Tab label: Archivo 700, 9px, 0.06em, uppercase.
  tabLabel: { ...font('archivo', 700), fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  // Pill / chip label: Archivo 700, 10px.
  pill: { ...font('archivo', 700), fontSize: 12, letterSpacing: 0.3 },
  // Eyebrow: Plex Mono 700, 9.5px, 0.16em, uppercase.
  eyebrow: { ...font('mono', 700), fontSize: 12, letterSpacing: 1.9, textTransform: 'uppercase' },
  // Meta line: Plex Mono 500, 10.5px (session times, secondary data).
  monoMeta: { ...font('mono', 500), fontSize: 12 },
  // Data value: Plex Mono 600, 11-13px.
  monoValue: { ...font('mono', 600), fontSize: 13 },
  // Big number: Plex Mono 700, 26px, line-height 1 (countdown digits).
  monoBig: { ...font('mono', 700), fontSize: 30, lineHeight: 32 },
  // Unit label under a big number: 9px, 0.1em, uppercase.
  unitLabel: { ...font('mono', 500), fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase' },
  // Team number badge: Plex Mono 800 (nearest loaded face is 700), 15px.
  badgeNumber: { ...font('mono', 800), fontSize: 17 },
};
