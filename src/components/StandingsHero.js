import React from 'react';
import { Animated, View, Text, StyleSheet } from 'react-native';
import { Colors } from '../theme/colors';
import { Type, font } from '../theme/typography';
import DriverPhoto from './DriverPhoto';
import useEntrance, { wipeInStyle } from '../hooks/useEntrance';

const fullName = driver => [driver?.nombre, driver?.apellido].filter(Boolean).join(' ') || driver?.codigo || 'Piloto';
const hasValue = value => value !== null && value !== undefined && value !== '';

/**
 * Caption for the standings leader. "Campeón" is only used when the published data proves the
 * season finished; otherwise the table is presented as the standings after a round.
 */
export function standingsCaption(standings, temporada) {
  if (standings?.temporadaTerminada === true) return `Campeón ${temporada}`;
  return Number.isInteger(standings?.ronda) ? `Líder · tras la ronda ${standings.ronda}` : 'Líder del campeonato';
}

function leaderLabel(standings, temporada, leader) {
  const role = standings?.temporadaTerminada === true
    ? `Campeón ${temporada}`
    : `Líder del campeonato${Number.isInteger(standings?.ronda) ? ` tras la ronda ${standings.ronda}` : ''}`;
  const parts = [`${role}: ${fullName(leader)}`];
  if (leader.equipo) parts.push(leader.equipo);
  if (hasValue(leader.puntos)) parts.push(`${leader.puntos} puntos`);
  return parts.join(', ');
}

function ChaserRow({ driver }) {
  const name = fullName(driver);
  return (
    <View
      style={styles.chaser}
      accessible
      accessibilityLabel={`Posición ${driver.posicion}: ${name}${driver.equipo ? `, ${driver.equipo}` : ''}${hasValue(driver.puntos) ? `, ${driver.puntos} puntos` : ''}`}
    >
      <Text style={styles.chaserPos}>{driver.posicion}</Text>
      <View style={[styles.teamBar, { backgroundColor: driver.colorHex || Colors.mutedBar }]} />
      <DriverPhoto uri={driver.headshotUrl} name={name} code={driver.codigo} teamColor={driver.colorHex} size={36} decorative />
      <View style={styles.chaserInfo}>
        <Text style={styles.chaserName} numberOfLines={1}>{name}</Text>
        {driver.equipo ? <Text style={styles.chaserTeam} numberOfLines={1}>{driver.equipo}</Text> : null}
      </View>
      <Text style={styles.chaserPoints}>{hasValue(driver.puntos) ? driver.puntos : '—'}</Text>
    </View>
  );
}

/**
 * Inicio's bold element when no race is upcoming: the championship leader (or champion) with a
 * large photo, then P2 and P3 as compact rows.
 */
export default function StandingsHero({ standings, temporada }) {
  const top3 = Array.isArray(standings?.top3) ? standings.top3 : [];
  const leader = top3[0];
  const available = standings?.disponible === true && Boolean(leader);
  // One orchestrated entrance on the first data load: photo ring, name and points, P2, P3.
  const [ringIn, infoIn, ...chasersIn] = useEntrance(4, available, { stagger: 70 });
  if (standings?.disponible !== true || !leader) {
    return (
      <View style={styles.unavailable}>
        <Text style={styles.unavailableText}>
          {`La clasificación de ${temporada ?? 'la temporada'} no está disponible en este momento.`}
        </Text>
      </View>
    );
  }
  const season = standings.temporada ?? temporada;

  return (
    <View testID="standings-hero" style={styles.hero}>
      <Text style={styles.eyebrow}>{standingsCaption(standings, season)}</Text>
      <View style={styles.leader} accessible accessibilityLabel={leaderLabel(standings, season, leader)}>
        <Animated.View
          style={{
            opacity: ringIn,
            transform: [{ scale: ringIn.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
          }}
        >
          <DriverPhoto
            uri={leader.headshotUrl}
            name={fullName(leader)}
            code={leader.codigo}
            teamColor={leader.colorHex}
            size={88}
            decorative
          />
        </Animated.View>
        <Animated.View style={[styles.leaderInfo, wipeInStyle(infoIn)]}>
          {leader.nombre ? <Text style={styles.firstName}>{leader.nombre}</Text> : null}
          <Text style={styles.lastName} numberOfLines={2}>{(leader.apellido || leader.codigo || 'Piloto').toUpperCase()}</Text>
          {leader.equipo ? <Text style={styles.team}>{leader.equipo}</Text> : null}
          <View style={styles.pointsRow}>
            <Text style={styles.points}>{hasValue(leader.puntos) ? leader.puntos : '—'}</Text>
            <Text style={styles.pointsUnit}>PTS</Text>
            {Number.isInteger(leader.victorias) && (
              <Text style={styles.wins}>{leader.victorias === 1 ? '1 victoria' : `${leader.victorias} victorias`}</Text>
            )}
          </View>
        </Animated.View>
      </View>

      {top3.length > 1 && (
        <View style={styles.chasers}>
          {top3.slice(1).map((driver, index) => (
            <Animated.View key={`${driver.posicion}-${driver.apellido}`} style={chasersIn[index] ? wipeInStyle(chasersIn[index]) : null}>
              <ChaserRow driver={driver} />
            </Animated.View>
          ))}
        </View>
      )}

      {standings.aviso ? <Text style={styles.notice}>{standings.aviso}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: Colors.heroTint,
    borderColor: Colors.heroBorder,
    borderWidth: 1,
    borderRadius: 22,
    padding: 18,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  eyebrow: {
    ...Type.eyebrow,
    color: Colors.accentSoft,
    marginBottom: 14,
  },
  leader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  leaderInfo: {
    flex: 1,
    marginLeft: 16,
  },
  firstName: {
    ...font('archivo', 600),
    color: Colors.textSecondary,
    fontSize: 15,
  },
  lastName: {
    ...Type.display,
    color: Colors.textPrimary,
    fontSize: 30,
    lineHeight: 32,
  },
  team: {
    ...Type.body,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  pointsRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    marginTop: 8,
  },
  points: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 24,
    lineHeight: 28,
  },
  pointsUnit: {
    ...Type.unitLabel,
    color: Colors.textMuted,
    marginLeft: 5,
    marginRight: 10,
  },
  wins: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
  },
  chasers: {
    marginTop: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.hairline,
    paddingTop: 6,
  },
  chaser: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  chaserPos: {
    ...font('mono', 700),
    width: 22,
    color: Colors.textPrimary,
    fontSize: 15,
  },
  // 3x26 team bar.
  teamBar: {
    width: 3,
    height: 26,
    borderRadius: 2,
    marginRight: 10,
  },
  chaserInfo: {
    flex: 1,
    marginLeft: 10,
    marginRight: 8,
  },
  chaserName: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
  },
  chaserTeam: {
    ...Type.caption,
    color: Colors.textMuted,
    marginTop: 1,
  },
  chaserPoints: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 15,
  },
  notice: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 17,
    marginTop: 10,
  },
  unavailable: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginBottom: 4,
  },
  unavailableText: {
    ...Type.body,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
});
