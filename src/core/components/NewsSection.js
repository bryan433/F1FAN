import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import PressableScale from './PressableScale';
import NewsCarousel from './NewsCarousel';
import NewsRow from './NewsRow';
import { formatSavedAt } from '../utils/relativeTime';

export const NEWS_COPY = {
  'sin-servidor': 'Las noticias necesitan el servidor de F1Fan, que no está configurado.',
  'sin-conexion': 'Sin conexión. Las noticias aparecerán cuando vuelvas a estar en línea.',
  error: 'No se pudieron cargar las noticias.',
};

/**
 * Copy key for an unavailable result. `offline` is the screen's own connection indicator:
 * when the screen just reached its data source (`offline === false`), a network failure of the
 * news feed is reported as a load error rather than claiming the device has no connection.
 */
export function newsUnavailableKey(motivo, offline) {
  if (motivo === 'sin-servidor') return 'sin-servidor';
  if (motivo === 'sin-conexion') return offline === false ? 'error' : 'sin-conexion';
  return 'error';
}

function Skeleton({ featured }) {
  return (
    <View testID="news-skeleton" accessible accessibilityLabel="Cargando noticias" accessibilityState={{ busy: true }}>
      {featured && (
        <View style={styles.skeletonCard}>
          <View style={styles.skeletonImage} />
          <View style={[styles.skeletonBar, styles.skeletonInset, styles.skeletonWide]} />
          <View style={[styles.skeletonBar, styles.skeletonInset, styles.skeletonShort]} />
        </View>
      )}
      {!featured && [0, 1].map(index => (
        <View key={index} style={styles.skeletonRow}>
          <View style={styles.skeletonThumb} />
          <View style={styles.skeletonLines}>
            <View style={[styles.skeletonBar, styles.skeletonWide]} />
            <View style={[styles.skeletonBar, styles.skeletonShort]} />
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * "Noticias" block: Motorsport.com headlines with loading, cached and unavailable states.
 * - variant 'featured': a manual carousel of large cards, up to `maxRows + 1` (Inicio).
 * - variant 'list': rows only (Más).
 * Static skeleton; the carousel never advances on its own (no autoplay).
 */
export default function NewsSection({
  state, onRetry, sourceLabel, variant = 'featured', offline, maxRows = 4, title = 'Noticias',
}) {
  const status = state?.status ?? 'idle';
  const featured = variant === 'featured';
  const items = status === 'ready' && Array.isArray(state.items) ? state.items : [];
  const [lead, ...rest] = items;
  const rows = featured ? rest.slice(0, maxRows) : items.slice(0, maxRows + 1);
  const cards = lead ? [lead, ...rows] : [];
  const savedAt = state?.origen === 'cache' ? formatSavedAt(state.guardadoEn) : null;
  const copyKey = status === 'unavailable' ? newsUnavailableKey(state.motivo, offline) : null;

  return (
    <View testID="news-section">
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.headerTitle}>{title}</Text>
      </View>

      {(status === 'idle' || status === 'loading') && <Skeleton featured={featured} />}

      {status === 'ready' && (
        <>
          {featured && cards.length > 0 && <NewsCarousel items={cards} />}
          {!featured && rows.map(item => <NewsRow key={item.id ?? item.link} item={item} />)}
          {sourceLabel ? <Text style={styles.caption}>{`Fuente: ${sourceLabel}`}</Text> : null}
          {savedAt && <Text style={styles.caption}>Guardado {savedAt}</Text>}
        </>
      )}

      {copyKey && (
        <View style={styles.statusCard}>
          <View style={styles.statusBar} />
          <View style={styles.statusBody}>
            <Text accessibilityRole={copyKey === 'error' ? 'alert' : undefined} style={styles.statusText}>{NEWS_COPY[copyKey]}</Text>
            {copyKey !== 'sin-servidor' && onRetry && (
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel="Volver a cargar noticias"
                onPress={onRetry}
                style={styles.retryPill}
              >
                <Text style={styles.retryText}>Volver a cargar</Text>
              </PressableScale>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    marginHorizontal: 16,
    marginTop: 22,
    marginBottom: 11,
  },
  headerTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
  },
  caption: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 2,
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 13,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  statusBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    backgroundColor: Colors.mutedBar,
    marginRight: 13,
  },
  statusBody: {
    flex: 1,
  },
  statusText: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  // Secondary pill.
  retryPill: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 10,
    borderRadius: 999,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  retryText: {
    ...font('archivo', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  skeletonCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingBottom: 14,
    overflow: 'hidden',
  },
  skeletonImage: {
    height: 150,
    backgroundColor: Colors.surfaceHigh,
    marginBottom: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
    padding: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  skeletonThumb: {
    width: 64,
    height: 64,
    borderRadius: 10,
    backgroundColor: Colors.mutedBar,
    marginRight: 12,
  },
  skeletonLines: {
    flex: 1,
  },
  skeletonBar: {
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.mutedBar,
    marginBottom: 8,
  },
  skeletonInset: {
    marginHorizontal: 14,
  },
  skeletonWide: {
    width: '82%',
  },
  skeletonShort: {
    width: '46%',
    marginBottom: 0,
  },
});
