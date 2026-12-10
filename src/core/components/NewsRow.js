import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Type } from '../theme/typography';
import PressableScale from './PressableScale';
import { newsAccessibilityLabel, newsMeta, openNewsLink, useImageFailure } from './NewsCard';

const THUMB_SIZE = 64;

/** Compact headline row: square thumbnail, two-line title and mono meta. Opens the article. */
export default function NewsRow({ item, style }) {
  const [showImage, onImageError] = useImageFailure(item?.imageUrl);
  if (!item) return null;

  return (
    <PressableScale
      accessibilityRole="link"
      accessibilityLabel={newsAccessibilityLabel(item)}
      accessibilityHint="Abre la noticia en el navegador"
      onPress={() => openNewsLink(item.link)}
      style={[styles.row, style]}
    >
      {showImage && (
        <Image
          testID="news-row-image"
          source={{ uri: item.imageUrl }}
          resizeMode="cover"
          onError={onImageError}
          style={styles.thumb}
        />
      )}
      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
        {newsMeta(item) ? <Text style={styles.meta}>{newsMeta(item)}</Text> : null}
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: 10,
    marginRight: 12,
    backgroundColor: Colors.surfaceHigh,
  },
  body: {
    flex: 1,
  },
  title: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
    fontSize: 14,
    lineHeight: 19,
  },
  meta: {
    ...Type.monoMeta,
    color: Colors.textMuted,
    marginTop: 5,
  },
});
