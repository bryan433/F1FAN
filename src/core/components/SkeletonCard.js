import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';

/**
 * Static placeholder card (no shimmer, no looping animation) shown while a section loads.
 * `lines` muted bars, optionally preceded by a round block (photo) or a tall block (media).
 */
export default function SkeletonCard({ label, lines = 2, avatar = false, media = false, tinted = false, testID }) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={[styles.card, tinted && styles.tinted]}
    >
      {media && <View style={styles.media} />}
      <View style={styles.row}>
        {avatar && <View style={styles.avatar} />}
        <View style={styles.lines}>
          {Array.from({ length: lines }, (_, index) => (
            <View key={index} style={[styles.bar, index === lines - 1 && lines > 1 && styles.barShort]} />
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  tinted: {
    backgroundColor: Colors.heroTint,
    borderColor: Colors.heroBorder,
    borderRadius: 22,
  },
  media: {
    height: 80,
    borderRadius: 10,
    backgroundColor: Colors.surfaceHigh,
    marginBottom: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.mutedBar,
    marginRight: 14,
  },
  lines: {
    flex: 1,
  },
  bar: {
    height: 12,
    width: '78%',
    borderRadius: 6,
    backgroundColor: Colors.mutedBar,
    marginVertical: 5,
  },
  barShort: {
    width: '44%',
  },
});
