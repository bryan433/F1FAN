import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Alert, Modal, TextInput, ActivityIndicator } from 'react-native';
import { Colors, withAlpha } from '../theme/colors';
import { font, Type } from '../theme/typography';
import LocalStorageManager from '../storage/LocalStorageManager';
import AuthService from '../services/AuthService';
import { Ionicons } from '@expo/vector-icons';

export default function PerfilScreen({ navigation }) {
  const [settings, setSettings] = useState({
    modoExperto: false,
    evitarSpoilers: false,
    unidades: 'km/h',
    horaChilenaActivada: true,
  });
  const [user, setUser] = useState({
    nombre: 'Diego Morales',
    email: null,
    isGuest: true,
    tag: '@diegof1',
    carrerasVistas: 47,
    polesAcertadas: 12,
    aniosFan: 9
  });
  const [favoritesStats, setFavoritesStats] = useState({ drivers: 0, teams: 0 });

  // Estado del modal de autenticación con Supabase
  const [modalVisible, setModalVisible] = useState(false);
  const [isRegister, setIsRegister] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nombreInput, setNombreInput] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);

  useEffect(() => {
    const loadSettings = async () => {
      const saved = await LocalStorageManager.obtenerAjustes();
      if (saved) setSettings(saved);
      const currentUser = await AuthService.getCurrentUser();
      if (currentUser) {
        setUser(prev => ({
          ...prev,
          nombre: currentUser.nombre || prev.nombre,
          email: currentUser.email || null,
          isGuest: Boolean(currentUser.isGuest)
        }));
      }
      try {
        const [records, teams] = await Promise.all([
          LocalStorageManager.obtenerDetalleFavoritos(),
          LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => [])
        ]);
        setFavoritesStats({
          drivers: Array.isArray(records) ? records.length : 0,
          teams: Array.isArray(teams) ? teams.length : 0
        });
      } catch {}
    };
    loadSettings();
  }, []);

  const handleAuthSubmit = async () => {
    if (!emailInput.trim() || !passwordInput.trim()) {
      Alert.alert('Datos requeridos', 'Por favor ingresa correo y contraseña.');
      return;
    }
    setAuthLoading(true);
    try {
      if (isRegister) {
        await AuthService.signUp(emailInput.trim(), passwordInput, nombreInput.trim() || undefined);
        Alert.alert('Cuenta creada', 'Te has registrado con éxito en Supabase.');
      } else {
        await AuthService.login(emailInput.trim(), passwordInput);
        Alert.alert('Sesión iniciada', 'Bienvenido a F1Fan.');
      }
      const updatedUser = await AuthService.getCurrentUser();
      if (updatedUser) {
        setUser(prev => ({
          ...prev,
          nombre: updatedUser.nombre || emailInput.split('@')[0],
          email: updatedUser.email,
          isGuest: false
        }));
      }
      setModalVisible(false);
      setEmailInput('');
      setPasswordInput('');
      setNombreInput('');
    } catch (err) {
      Alert.alert('Error de autenticación', err.message || 'No se pudo completar la operación.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await AuthService.logout();
    setUser(prev => ({
      ...prev,
      nombre: 'Aficionado F1',
      email: null,
      isGuest: true
    }));
    Alert.alert('Sesión cerrada', 'Ahora estás en modo invitado local.');
  };

  const handleSyncCloud = async () => {
    setSyncLoading(true);
    try {
      const res = await AuthService.sincronizarFavoritosConSupabase();
      if (res.ok) {
        Alert.alert('Sincronización exitosa ☁️', `Tus favoritos están respaldados en Supabase (${res.count} elementos sincronizados).`);
      } else {
        Alert.alert('Aviso', res.error || 'Inicia sesión para sincronizar.');
      }
    } catch (err) {
      Alert.alert('Error', err.message || 'Fallo de sincronización.');
    } finally {
      setSyncLoading(false);
    }
  };

  // Solo se envía el ajuste modificado: si la carga inicial falló, los valores en pantalla
  // son los predeterminados y no deben pisar los ajustes reales guardados.
  const saveSetting = async (key, value) => {
    const previous = settings[key];
    setSettings(prev => ({ ...prev, [key]: value }));
    if (await LocalStorageManager.guardarAjustes({ [key]: value })) return;
    setSettings(prev => ({ ...prev, [key]: previous }));
    Alert.alert('No se pudo guardar el ajuste', 'Se mantuvo el valor anterior. Inténtalo de nuevo.');
  };

  const handleToggle = key => saveSetting(key, !settings[key]);

  const handleToggleUnits = () => saveSetting('unidades', settings.unidades === 'km/h' ? 'mph' : 'km/h');

  const initials = (user.nombre || 'Fan')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');

  return (
    <View style={styles.container}>
      <View style={styles.navBar}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Volver"
          style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.navTitle}>Perfil & Ajustes</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Tarjeta de Perfil de Fan */}
        <View style={styles.profileCard}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarInitial}>{initials || 'F1'}</Text>
          </View>
          <View style={styles.nameBlock}>
            <Text style={styles.userName}>{user.nombre}</Text>
            <Text style={styles.userTag}>
              {user.email ? user.email : `${user.tag} • Fan Platinum`}
            </Text>
            <View style={styles.statusBadgeRow}>
              <View style={[styles.statusDot, { backgroundColor: user.email ? Colors.accentGreen : Colors.accentYellow }]} />
              <Text style={styles.statusText}>
                {user.email ? 'Conectado a Supabase' : 'Modo Local (AsyncStorage)'}
              </Text>
            </View>
          </View>
        </View>

        {/* Botones de Acción de Autenticación y Nube */}
        <View style={styles.authActionContainer}>
          {user.email ? (
            <View style={styles.authButtonsRow}>
              <TouchableOpacity
                style={[styles.btnAction, styles.btnSync]}
                onPress={handleSyncCloud}
                disabled={syncLoading}
              >
                {syncLoading ? (
                  <ActivityIndicator size="small" color={Colors.background} />
                ) : (
                  <>
                    <Ionicons name="cloud-upload-outline" size={16} color={Colors.background} style={{ marginRight: 6 }} />
                    <Text style={styles.btnActionText}>Sincronizar Nube</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.btnAction, styles.btnLogout]}
                onPress={handleLogout}
              >
                <Ionicons name="log-out-outline" size={16} color={Colors.textSecondary} style={{ marginRight: 4 }} />
                <Text style={styles.btnLogoutText}>Salir</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.btnLoginModal}
              onPress={() => { setIsRegister(false); setModalVisible(true); }}
            >
              <Ionicons name="cloud-outline" size={18} color={Colors.background} style={{ marginRight: 8 }} />
              <Text style={styles.btnLoginModalText}>Iniciar Sesión / Cuenta en Supabase</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Insignias / Métricas del Aficionado (Mockup 13) */}
        <View style={styles.metricsRow}>
          <View style={styles.metricItem}>
            <Text style={styles.metricVal}>{user.carrerasVistas}</Text>
            <Text style={styles.metricLbl}>CARRERAS VISTAS</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={[styles.metricVal, { color: Colors.accentYellow }]}>
              {favoritesStats.drivers > 0 ? favoritesStats.drivers : user.polesAcertadas}
            </Text>
            <Text style={styles.metricLbl}>
              {favoritesStats.drivers > 0 ? 'PILOTOS FAV' : 'POLES ACERTADAS'}
            </Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={[styles.metricVal, { color: Colors.accentCyan }]}>
              {favoritesStats.teams > 0 ? favoritesStats.teams : user.aniosFan}
            </Text>
            <Text style={styles.metricLbl}>
              {favoritesStats.teams > 0 ? 'ESCUDERÍAS FAV' : 'AÑOS FAN'}
            </Text>
          </View>
        </View>

        {/* Actividad en Temporada (Mockup 13) */}
        <View style={styles.activityCard}>
          <Text style={styles.cardHeading}>ACTIVIDAD EN EL CAMPEONATO 2026</Text>
          <View style={styles.barsContainer}>
            {[40, 65, 80, 50, 95, 70, 85, 60, 90, 75, 80, 100].map((h, i) => (
              <View key={i} style={styles.barCol}>
                <View style={[styles.barFill, { height: `${h}%`, backgroundColor: i === 11 ? Colors.accentCyan : Colors.borderHighlight }]} />
                <Text style={styles.barLabel}>{i + 1}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Sección de Ajustes (Mockup 13) */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>AJUSTES DE LA APLICACIÓN</Text>
        </View>

        <View style={styles.settingsCard}>
          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingName}>Modo Experto</Text>
              <Text style={styles.settingDesc}>Habilita telemetría detallada y micro-sectores</Text>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Modo Experto"
              value={settings.modoExperto}
              onValueChange={() => handleToggle('modoExperto')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingName}>Evitar Spoilers</Text>
              <Text style={styles.settingDesc}>Oculta posiciones y podios hasta abrir la carrera</Text>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Evitar Spoilers"
              value={settings.evitarSpoilers}
              onValueChange={() => handleToggle('evitarSpoilers')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingName}>Hora Local de Chile (CLT)</Text>
              <Text style={styles.settingDesc}>Ajuste automático según HU-02 a Santiago</Text>
            </View>
            <Switch
              accessibilityRole="switch"
              accessibilityLabel="Hora Local de Chile (CLT)"
              value={settings.horaChilenaActivada}
              onValueChange={() => handleToggle('horaChilenaActivada')}
              trackColor={{ false: Colors.mutedBar, true: Colors.live }}
              thumbColor={Colors.textPrimary}
            />
          </View>

          <TouchableOpacity style={[styles.settingRow, { borderBottomWidth: 0 }]} onPress={handleToggleUnits}>
            <View style={styles.settingInfo}>
              <Text style={styles.settingName}>Unidades de Velocidad</Text>
              <Text style={styles.settingDesc}>Sistema de medición para telemetría y live</Text>
            </View>
            <View style={styles.unitBadge}>
              <Text style={styles.unitText}>{settings.unidades}</Text>
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal de Inicio de Sesión y Registro con Supabase */}
      <Modal
        visible={modalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            {/* Barra superior de acento F1 */}
            <View style={styles.modalAccentBar} />

            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <View style={styles.modalCloudBadge}>
                  <Ionicons name="cloud" size={16} color={Colors.primaryRed} />
                </View>
                <Text style={styles.modalTitle}>
                  {isRegister ? 'Crear Cuenta Supabase' : 'Iniciar Sesión'}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cerrar modal de autenticación"
                onPress={() => setModalVisible(false)}
                style={styles.modalCloseButton}
              >
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalSubtitle}>
              Conecta tu cuenta para sincronizar tus favoritos en la nube de Supabase y acceder a ellos en tiempo real.
            </Text>

            {/* Segmented Tab Switcher */}
            <View style={styles.modalSegmentContainer}>
              <TouchableOpacity
                style={[styles.modalSegmentTab, !isRegister && styles.modalSegmentTabActive]}
                onPress={() => setIsRegister(false)}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="log-in-outline"
                  size={15}
                  color={!isRegister ? Colors.background : Colors.textSecondary}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.modalSegmentText, !isRegister && styles.modalSegmentTextActive]}>
                  Ingresar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSegmentTab, isRegister && styles.modalSegmentTabActive]}
                onPress={() => setIsRegister(true)}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="person-add-outline"
                  size={15}
                  color={isRegister ? Colors.background : Colors.textSecondary}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.modalSegmentText, isRegister && styles.modalSegmentTextActive]}>
                  Registrarse
                </Text>
              </TouchableOpacity>
            </View>

            {/* Form Inputs */}
            {isRegister && (
              <View style={styles.modalInputWrapper}>
                <Ionicons name="person-outline" size={17} color={Colors.textSecondary} style={styles.modalInputIcon} />
                <TextInput
                  style={styles.modalInputField}
                  placeholder="Nombre o apodo"
                  placeholderTextColor={Colors.textMuted}
                  value={nombreInput}
                  onChangeText={setNombreInput}
                  autoCapitalize="words"
                />
              </View>
            )}

            <View style={styles.modalInputWrapper}>
              <Ionicons name="mail-outline" size={17} color={Colors.textSecondary} style={styles.modalInputIcon} />
              <TextInput
                style={styles.modalInputField}
                placeholder="Correo electrónico"
                placeholderTextColor={Colors.textMuted}
                value={emailInput}
                onChangeText={setEmailInput}
                autoCapitalize="none"
                keyboardType="email-address"
              />
            </View>

            <View style={styles.modalInputWrapper}>
              <Ionicons name="lock-closed-outline" size={17} color={Colors.textSecondary} style={styles.modalInputIcon} />
              <TextInput
                style={styles.modalInputField}
                placeholder="Contraseña"
                placeholderTextColor={Colors.textMuted}
                value={passwordInput}
                onChangeText={setPasswordInput}
                secureTextEntry={true}
              />
            </View>

            <TouchableOpacity
              style={styles.modalSubmitButton}
              onPress={handleAuthSubmit}
              disabled={authLoading}
              activeOpacity={0.85}
            >
              {authLoading ? (
                <ActivityIndicator color={Colors.background} />
              ) : (
                <View style={styles.modalSubmitRow}>
                  <Text style={styles.modalSubmitButtonText}>
                    {isRegister ? 'Registrarme en Supabase' : 'Ingresar'}
                  </Text>
                  <Ionicons name="arrow-forward" size={16} color={Colors.background} style={{ marginLeft: 6 }} />
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalToggleLink}
              onPress={() => setIsRegister(prev => !prev)}
            >
              <Text style={styles.modalToggleLinkText}>
                {isRegister
                  ? '¿Ya tienes cuenta? Inicia sesión aquí'
                  : '¿No tienes cuenta? Regístrate gratis aquí'}
              </Text>
            </TouchableOpacity>

            <View style={styles.modalSecurityBadge}>
              <Ionicons name="shield-checkmark" size={13} color={Colors.accentCyan} style={{ marginRight: 6 }} />
              <Text style={styles.modalSecurityText}>
                Supabase Auth · Sesión segura con JWT y PostgreSQL
              </Text>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  navBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 8,
    backgroundColor: Colors.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.hairline,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    ...font('archivo', 800),
    flexShrink: 1,
    textAlign: 'center',
    color: Colors.textPrimary,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 33,
  },
  // Profile header (screen 13): elevated surface with the avatar ring.
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCardElevated,
    padding: 18,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  avatarLarge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surfaceHigh,
    borderWidth: 2,
    borderColor: Colors.accentCyan,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 15,
  },
  avatarInitial: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 22,
  },
  nameBlock: {
    flex: 1,
  },
  userName: {
    ...font('archivo', 800),
    color: Colors.textPrimary,
    fontSize: 20,
    letterSpacing: -0.3,
  },
  userTag: {
    ...Type.monoMeta,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  // Metric tiles: mono values over small Archivo labels.
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 12,
    gap: 8,
  },
  metricItem: {
    flex: 1,
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 13,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  metricVal: {
    ...font('mono', 700),
    color: Colors.textPrimary,
    fontSize: 22,
    lineHeight: 26,
  },
  metricLbl: {
    ...font('archivo', 600),
    color: Colors.textMuted,
    fontSize: 12,
    letterSpacing: 0.6,
    marginTop: 5,
  },
  activityCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    paddingVertical: 14,
    paddingHorizontal: 15,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  cardHeading: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
    marginBottom: 12,
  },
  barsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 86,
    paddingTop: 6,
  },
  barCol: {
    alignItems: 'center',
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: 10,
    borderRadius: 2,
  },
  barLabel: {
    ...font('mono', 500),
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 6,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    marginTop: 24,
    marginBottom: 10,
  },
  sectionTitle: {
    ...Type.sectionHeader,
    color: Colors.textMuted,
  },
  // Setting rows with switches (design: "AJUSTES").
  settingsCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 15,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.hairline,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: 15,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  settingInfo: {
    flex: 1,
    marginRight: 12,
  },
  settingName: {
    ...Type.rowTitle,
    color: Colors.textPrimary,
    fontSize: 14,
  },
  settingDesc: {
    ...Type.caption,
    color: Colors.textMuted,
    lineHeight: 16,
    marginTop: 2,
  },
  unitBadge: {
    backgroundColor: Colors.pillBackground,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  unitText: {
    ...font('mono', 600),
    color: Colors.textPrimary,
    fontSize: 13,
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 6,
  },
  statusText: {
    ...Type.caption,
    flexShrink: 1,
    color: Colors.textSecondary,
  },
  authActionContainer: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 2,
  },
  authButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  btnAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 999,
  },
  // Primary CTA: white with dark ink.
  btnSync: {
    backgroundColor: Colors.textPrimary,
  },
  btnActionText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 13,
  },
  // Secondary pill.
  btnLogout: {
    flex: 0.45,
    backgroundColor: Colors.pillBackground,
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  btnLogoutText: {
    ...font('archivo', 600),
    color: Colors.textSecondary,
    fontSize: 13,
  },
  btnLoginModal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: 12,
    paddingHorizontal: 18,
    backgroundColor: Colors.textPrimary,
    borderRadius: 999,
  },
  btnLoginModalText: {
    ...font('archivo', 700),
    flexShrink: 1,
    color: Colors.background,
    fontSize: 14,
    letterSpacing: 0.2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: withAlpha(Colors.background, 0.85),
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  // Login sheet: surface card with a hairline border, no shadow.
  modalContent: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 22,
    padding: 22,
    borderWidth: 1,
    borderColor: Colors.hairline,
    position: 'relative',
    overflow: 'hidden',
  },
  modalAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: Colors.heroBorder,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
    marginBottom: 8,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
  },
  modalCloudBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: withAlpha(Colors.primaryRed, 0.14),
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  modalTitle: {
    ...font('archivo', 800),
    flexShrink: 1,
    color: Colors.textPrimary,
    fontSize: 19,
    letterSpacing: -0.3,
  },
  modalCloseButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.pillBackground,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.pillBorder,
  },
  modalSubtitle: {
    ...Type.body,
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  // Segments: the active one is white with dark ink.
  modalSegmentContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.background,
    borderRadius: 13,
    padding: 3,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.hairline,
  },
  modalSegmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    paddingVertical: 8,
    borderRadius: 10,
  },
  modalSegmentTabActive: {
    backgroundColor: Colors.textPrimary,
  },
  modalSegmentText: {
    ...font('archivo', 700),
    color: Colors.textSecondary,
    fontSize: 13,
  },
  modalSegmentTextActive: {
    color: Colors.background,
  },
  modalInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 13,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: Colors.hairline,
    marginBottom: 10,
    height: 48,
  },
  modalInputIcon: {
    marginRight: 10,
  },
  modalInputField: {
    ...font('archivo', 500),
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 15,
    paddingVertical: 0,
  },
  modalSubmitButton: {
    backgroundColor: Colors.textPrimary,
    minHeight: 48,
    paddingVertical: 12,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  modalSubmitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalSubmitButtonText: {
    ...font('archivo', 700),
    color: Colors.background,
    fontSize: 15,
    letterSpacing: 0.2,
  },
  modalToggleLink: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: 8,
  },
  modalToggleLinkText: {
    ...Type.sectionLink,
    color: Colors.primaryRed,
    fontSize: 13,
    textAlign: 'center',
  },
  modalSecurityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  modalSecurityText: {
    ...font('mono', 500),
    flexShrink: 1,
    color: Colors.textMuted,
    fontSize: 12,
  },
});
