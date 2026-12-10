import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import { Ionicons } from '@expo/vector-icons';

export default function Header({ title, subtitle, showProfile = true, onProfilePress }) {
  return (
    <View style={styles.container}>
      <View style={styles.textContainer}>
        <Text style={styles.title}>{title || 'F1FAN'}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {showProfile ? (
        <TouchableOpacity style={styles.avatarButton} onPress={onProfilePress} activeOpacity={0.8}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>DM</Text>
          </View>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    backgroundColor: Colors.background,
  },
  textContainer: {
    flex: 1,
  },
  title: {
    ...Type.screenTitle,
    color: Colors.textPrimary,
  },
  subtitle: {
    ...font('archivo', 500),
    color: Colors.textMuted,
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginTop: 4,
  },
  avatarButton: {
    marginLeft: 12,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    ...font('archivo', 700),
    color: Colors.textPrimary,
    fontSize: 13,
    letterSpacing: 0.3,
  },
});
