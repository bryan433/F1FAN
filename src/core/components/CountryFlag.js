import React, { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { getCountryIso2, getFlagImageUrl, getNationalityIso2 } from '../utils/countryFlags';

const FLAG_ASPECT = 0.7; // Most flags are 3:2 or 4:3; a fixed box keeps rows aligned.

/** ISO2 for the given props: an explicit code wins, then a country name, then a nationality. */
export function resolveFlagIso(iso2, country, nationality) {
  if (typeof iso2 === 'string' && /^[a-z]{2}$/i.test(iso2.trim())) return iso2.trim().toLowerCase();
  return getCountryIso2(country) ?? getNationalityIso2(nationality) ?? null;
}

/**
 * Small rounded flag image (flagcdn PNG). Decorative: the country name is always shown as
 * text next to it. When no ISO code can be resolved or the image fails it renders `fallback`
 * (nothing by default), so callers can keep their own emoji or text.
 */
export default function CountryFlag({ iso2, country, nationality, size = 20, style, fallback = null }) {
  const iso = resolveFlagIso(iso2, country, nationality);
  // Twice the point size so the flag stays sharp on high-density screens.
  const uri = iso ? getFlagImageUrl(iso, size * 2) : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [uri]);

  if (!uri || failed) return fallback;
  const height = Math.round(size * FLAG_ASPECT);
  return (
    <Image
      testID="country-flag"
      source={{ uri }}
      resizeMode="cover"
      onError={() => setFailed(true)}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.flag, { width: size, height, borderRadius: Math.max(2, Math.round(size / 8)) }, style]}
    />
  );
}

const styles = StyleSheet.create({
  flag: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.hairline,
  },
});
