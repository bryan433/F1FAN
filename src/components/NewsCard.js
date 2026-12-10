import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet, Linking, Alert, useWindowDimensions } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import PressableScale from './PressableScale';
import { formatRelativeTime } from '../utils/relativeTime';

const GUTTER = 16;

/** "Motorsport.com · hace 2 h" (parts the item does not have are omitted). */
export function newsMeta(item, now = Date.now()) {
  return [item?.source, formatRelativeTime(item?.publishedAt, now)].filter(Boolean).join(' · ');
}

/** Accessible name for a headline link: title, source and age. */
export function newsAccessibilityLabel(item, now = Date.now()) {
  const meta = [item?.source, formatRelativeTime(item?.publishedAt, now)].filter(Boolean).join(', ');
  return meta ? `${item?.title ?? ''}. ${meta}` : String(item?.title ?? '');
}

/** Opens the article in the browser; a failure is reported instead of failing silently. */
export function openNewsLink(link) {
  const fail = () => {
    Alert.alert('No se pudo abrir la noticia', 'Inténtalo de nuevo en unos minutos.');
  };
  try {
    return Promise.resolve(Linking.openURL(link)).catch(fail);
  } catch {
    fail();
    return Promise.resolve();
  }
}

/** Tracks an image load failure so a broken image is removed instead of leaving an empty box. */
export function useImageFailure(uri) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri]);
  return [Boolean(uri) && !failed, () => setFailed(true)];
}

/**
 * Featured headline: 16:9 image, title and mono meta. Pressing opens the article.
 * `width` is the space the card sits in (default: the window width); the card keeps a 16 px
 * gutter on each side. Other props reach the pressable and may override its defaults (e.g. a
 * carousel's `onPress`, `focusable` or `testID`).
 */
export default function NewsCard({ item, style, width, ...rest }) {
  const { width: windowWidth } = useWindowDimensions();
  const [showImage, onImageError] = useImageFailure(item?.imageUrl);
  if (!item) return null;
  const available = Number.isFinite(width) && width > 0 ? width : windowWidth;
  const imageWidth = Math.max(0, Math.round(available - GUTTER * 2 - 2));
  const imageHeight = Math.round((imageWidth * 9) / 16);

  return (
    <PressableScale
      accessibilityRole="link"
      accessibilityLabel={newsAccessibilityLabel(item)}
      accessibilityHint="Abre la noticia en el navegador"
      onPress={() => openNewsLink(item.link)}
      {...rest}
      style={[styles.card, style]}
    >
      {showImage && (
        <Image
          testID="news-card-image"
          source={{ uri: item.imageUrl }}
          resizeMode="cover"
          onError={onImageError}
          style={[styles.image, { width: imageWidth, height: imageHeight }]}
        />
      )}
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={3}>{item.title}</Text>
        {newsMeta(item) ? <Text style={styles.meta}>{newsMeta(item)}</Text> : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    marginHorizontal: GUTTER,
    marginBottom: 10,
    overflow: 'hidden',
  },
  image: {
    backgroundColor: Colors.surfaceHigh,
  },
  body: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 13,
  },
  title: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 18,
    lineHeight: 23,
    letterSpacing: -0.2,
  },
  meta: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginTop: 7,
  },
});
