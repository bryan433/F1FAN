import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Switch, Modal, TextInput, ActivityIndicator } from 'react-native';
import { Colors } from '../../../core/theme/colors';
import LocalStorageManager from '../../../core/storage/LocalStorageManager';
import AuthService from '../../../core/services/AuthService';
import { showAlert } from '../../../core/utils/alert';
import { Ionicons } from '@expo/vector-icons';

function isRoundWatched(watchedList, roundNum, seasonStr) {
  const targetRound = String(roundNum);
  return watchedList.some(id => {
    const str = String(id).trim();
    const parts = str.split(':');
    if (parts.length >= 2) {
      const roundPart = parts[parts.length - 1];
      const yearPart = parts[parts.length - 2];
      return roundPart === targetRound && (!/^\d{4}$/.test(yearPart) || yearPart === seasonStr);
    }
    return str === targetRound;
  });
}

export default function PerfilScreen({ navigation }) {
  const [settings, setSettings] = useState({
    modoExperto: false,
    evitarSpoilers: false,
    unidades: 'km/h',
    horaChilenaActivada: true,
  });
  const [user, setUser] = useState({
    nombre: '',
    email: null,
    isGuest: true,
    tag: '',
    carrerasVistas: 0,
    polesAcertadas: 0,
    aniosFan: 0
  });
  const [favoritesStats, setFavoritesStats] = useState({ drivers: 0, teams: 0 });
  const [watchedRaces, setWatchedRaces] = useState([]);
  const currentSeason = String(new Date().getFullYear());
  const [totalRounds, setTotalRounds] = useState(null);

  // Estado del modal de autenticación con Supabase
  const [modalVisible, setModalVisible] = useState(false);
  const [isRegister, setIsRegister] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nombreInput, setNombreInput] = useState('');
  const [authError, setAuthError] = useState(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [syncLoading, setSyncLoading] = useState(false);

  // Estado del modal de edición de perfil local
  const [editProfileVisible, setEditProfileVisible] = useState(false);
  const [editName, setEditName] = useState('');
  const [editTag, setEditTag] = useState('');
  const mountedRef = useRef(true);
  const loadRequestRef = useRef(0);

  const loadData = useCallback(async () => {
    const reqId = ++loadRequestRef.current;
    const isStale = () => !mountedRef.current || reqId !== loadRequestRef.current;

    const currentUser = await AuthService.getCurrentUser();
    if (isStale()) return;
    if (currentUser) {
      setUser(prev => ({
        ...prev,
        nombre: currentUser.nombre || '',
        email: currentUser.email || null,
        isGuest: Boolean(currentUser.isGuest),
        tag: currentUser.tag || '',
      }));
    }
    const saved = await LocalStorageManager.obtenerAjustes();
    if (isStale()) return;
    if (saved) setSettings(saved);
    try {
      const [records, teams, watched, cachedCal] = await Promise.all([
        LocalStorageManager.obtenerDetalleFavoritos(),
        LocalStorageManager.obtenerEscuderiasFavoritas().catch(() => []),
        LocalStorageManager.obtenerCarrerasVistas().catch(() => []),
        LocalStorageManager.obtenerEntradaCache?.(`jolpica_v1_calendar_${currentSeason}`).catch(() => null),
      ]);
      if (isStale()) return;
      setFavoritesStats({
        drivers: Array.isArray(records) ? records.length : 0,
        teams: Array.isArray(teams) ? teams.length : 0
      });
      setWatchedRaces(Array.isArray(watched) ? watched : []);
      setTotalRounds(Array.isArray(cachedCal?.data) && cachedCal.data.length > 0 ? cachedCal.data.length : null);
    } catch {}
  }, [currentSeason]);

  useEffect(() => {
    mountedRef.current = true;
    loadData();
    const unsubscribe = LocalStorageManager.suscribirFavoritos?.(loadData);
    const unsubscribeFocus = navigation.addListener?.('focus', loadData);
    return () => {
      mountedRef.current = false;
      loadRequestRef.current += 1;
      unsubscribe?.();
      unsubscribeFocus?.();
    };
  }, [loadData, navigation]);

  const handleAuthSubmit = async () => {
    setAuthError(null);
    if (!emailInput.trim() || !passwordInput.trim()) {
      const msg = 'Por favor ingresa correo y contraseña.';
      setAuthError(msg);
      showAlert('Datos requeridos', msg);
      return;
    }
    setAuthLoading(true);
    try {
      let successTitle = 'Sesión iniciada';
      let successMessage = 'Bienvenido a F1Fan.';
      if (isRegister) {
        const res = await AuthService.signUp(emailInput.trim(), passwordInput, nombreInput.trim() || undefined);
        if (res?.requiresConfirmation) {
          setIsRegister(false);
          showAlert('Revisa tu correo', 'Cuenta creada. Confirma tu correo electrónico antes de iniciar sesión.');
          return;
        }
        successTitle = 'Cuenta creada';
        successMessage = 'Te has registrado con éxito en Supabase.';
      } else {
        await AuthService.login(emailInput.trim(), passwordInput);
      }
      const updatedUser = await AuthService.getCurrentUser();
      if (updatedUser) {
        setUser(prev => ({
          ...prev,
          nombre: updatedUser.nombre || emailInput.split('@')[0],
          email: updatedUser.email,
          tag: updatedUser.tag || prev.tag,
          isGuest: Boolean(updatedUser.isGuest),
        }));
      }
      await loadData();
      if (AuthService.profileSyncError) {
        showAlert(
          'Sesión iniciada; perfil pendiente',
          `Tu sesión está activa, pero el perfil no se pudo sincronizar: ${AuthService.profileSyncError}`
        );
      } else {
        showAlert(successTitle, successMessage);
      }
      setModalVisible(false);
      setEmailInput('');
      setPasswordInput('');
      setNombreInput('');
      setAuthError(null);
    } catch (err) {
      const msg = err.message || 'No se pudo completar la operación.';
      setAuthError(msg);
      showAlert('Error de autenticación', msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    await AuthService.logout();
    setUser(prev => ({
      ...prev,
      nombre: '',
      email: null,
      tag: '',
      isGuest: true
    }));
    showAlert('Sesión cerrada', 'Ahora estás en modo invitado local.');
  };

  const handleSyncCloud = async () => {
    setSyncLoading(true);
    try {
      const res = await AuthService.sincronizarFavoritosConSupabase({ replaceRemote: true });
      if (res.ok) {
        await loadData();
        showAlert('Sincronización exitosa ☁️', `Tus favoritos están respaldados en Supabase (${res.count} elementos sincronizados).`);
      } else {
        showAlert('Aviso', res.error || 'Inicia sesión para sincronizar.');
      }
    } catch (err) {
      showAlert('Error', err.message || 'Fallo de sincronización.');
    } finally {
      setSyncLoading(false);
    }
  };

  // Solo se envía el ajuste modificado: si la carga inicial falló, los valores en pantalla
  // son los predeterminados y no deben pisar los ajustes reales guardados.
  const saveSetting = async (key, value) => {
    const previous = settings[key];
    setSettings(prev => ({ ...prev, [key]: value }));
    try {
      if (await LocalStorageManager.guardarAjustes({ [key]: value })) {
        AuthService.syncLocalChanges?.();
        return;
      }
    } catch (error) {
      console.warn('[PerfilScreen] No se pudo guardar el ajuste:', error?.message || error);
    }
    setSettings(prev => ({ ...prev, [key]: previous }));
    showAlert('No se pudo guardar el ajuste', 'Se mantuvo el valor anterior. Inténtalo de nuevo.');
  };

  const handleToggle = key => saveSetting(key, !settings[key]);

  const handleToggleUnits = () => saveSetting('unidades', settings.unidades === 'km/h' ? 'mph' : 'km/h');

  const handleOpenEditProfile = () => {
    setEditName(user.nombre || '');
    setEditTag(user.tag ? user.tag.replace(/^@/, '') : '');
    setEditProfileVisible(true);
  };

  const handleSaveLocalProfile = async () => {
    if (!editName.trim()) {
      showAlert('Nombre requerido', 'Ingresa tu nombre o apodo.');
      return;
    }
    const cleanTag = editTag.trim() ? `@${editTag.trim().replace(/^@/, '')}` : (user.tag || '');
    const savedProfile = await LocalStorageManager.guardarPerfil({
      nombre: editName.trim(),
      tag: cleanTag,
    });
    if (!savedProfile) {
      showAlert('No se pudo guardar el perfil', 'El perfil anterior se conserva. Inténtalo de nuevo.');
      return;
    }

    let remoteProfileResult = null;
    if (!user.isGuest) {
      try {
        remoteProfileResult = await AuthService.updateProfileName?.(editName.trim());
      } catch (error) {
        remoteProfileResult = { ok: false, error };
      }
    }
    setUser(prev => ({
      ...prev,
      nombre: editName.trim(),
      tag: cleanTag,
    }));
    setEditProfileVisible(false);
    if (remoteProfileResult && !remoteProfileResult.ok) {
      const detail = remoteProfileResult.error?.message || remoteProfileResult.error || 'Error desconocido';
      showAlert(
        'Perfil guardado localmente',
        `No se pudo sincronizar el nombre con Supabase: ${detail}`
      );
    } else {
      showAlert('Perfil actualizado', `Guardado como ${editName.trim()}.`);
    }
  };

  const initials = (user.nombre || 'Usuario')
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
        <Text accessibilityRole="header" style={styles.navTitle}>Perfil & Ajustes</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Tarjeta de Perfil de Fan */}
        <View style={styles.profileCard}>
          <View style={styles.avatarLarge}>
            <Text style={styles.avatarInitial}>{initials || 'F1'}</Text>
          </View>
          <View style={styles.nameBlock}>
            <View style={styles.nameRow}>
              <Text style={styles.userName}>{user.nombre || 'Sin nombre configurado'}</Text>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Editar nombre de aficionado"
                hitSlop={{ top: 9, bottom: 9, left: 9, right: 9 }}
                style={styles.editNameBtn}
                onPress={handleOpenEditProfile}
              >
                <Ionicons name="pencil-outline" size={14} color={Colors.accentCyan} />
              </TouchableOpacity>
            </View>
            <Text style={styles.userTag}>
              {user.email ? user.email : user.tag ? `${user.tag} • Modo Invitado` : 'Modo Invitado'}
            </Text>
            <View style={styles.statusBadgeRow}>
              <View style={[styles.statusDot, { backgroundColor: user.email ? Colors.accentGreen : Colors.accentYellow }]} />
              <Text style={styles.statusText}>
                {user.email ? 'Conectado a Supabase (Cloud DB)' : 'Modo Local (AsyncStorage)'}
              </Text>
            </View>
          </View>
        </View>

        {/* Botones de Acción de Autenticación y Nube */}
        <View style={styles.authActionContainer}>
          {user.email ? (
            <View style={styles.authButtonsRow}>
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.btnAction, styles.btnSync]}
                onPress={handleSyncCloud}
                disabled={syncLoading}
              >
                {syncLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="cloud-upload-outline" size={16} color="#FFFFFF" style={{ marginRight: 6 }} />
                    <Text style={styles.btnActionText}>Sincronizar Nube</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                style={[styles.btnAction, styles.btnLogout]}
                onPress={handleLogout}
              >
                <Ionicons name="log-out-outline" size={16} color={Colors.textSecondary} style={{ marginRight: 4 }} />
                <Text style={styles.btnLogoutText}>Salir</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.btnLoginModal}
              onPress={() => { setAuthError(null); setIsRegister(false); setModalVisible(true); }}
            >
              <Ionicons name="cloud-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
              <Text style={styles.btnLoginModalText}>Iniciar Sesión / Cuenta en Supabase</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Insignias / Métricas del Aficionado (Datos 100% Reales) */}
        <View style={styles.metricsRow}>
          <View style={styles.metricItem}>
            <Text style={styles.metricVal}>{watchedRaces.length}</Text>
            <Text style={styles.metricLbl}>CARRERAS VISTAS</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={[styles.metricVal, { color: Colors.accentYellow }]}>
              {favoritesStats.drivers}
            </Text>
            <Text style={styles.metricLbl}>PILOTOS FAV</Text>
          </View>
          <View style={styles.metricItem}>
            <Text style={[styles.metricVal, { color: Colors.accentCyan }]}>
              {favoritesStats.teams}
            </Text>
            <Text style={styles.metricLbl}>ESCUDERÍAS</Text>
          </View>
        </View>

        {/* Actividad en Temporada conectada a carreras vistas */}
        <View style={styles.activityCard}>
          <View style={styles.activityHeaderRow}>
            <Text style={styles.cardHeading}>PROGRESO EN EL CAMPEONATO {currentSeason}</Text>
            <Text style={styles.activityProgressText}>
              {totalRounds == null
                ? 'Calendario no disponible'
                : `${Array.from({ length: totalRounds }).filter((_, idx) => isRoundWatched(watchedRaces, idx + 1, currentSeason)).length} de ${totalRounds} seguidas`}
            </Text>
          </View>
          {totalRounds == null ? null : (
            <View style={styles.barsContainer}>
              {Array.from({ length: totalRounds }).map((_, i) => {
                const roundNum = i + 1;
                const isWatched = isRoundWatched(watchedRaces, roundNum, currentSeason);
                return (
                  <View key={i} style={styles.barCol}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: isWatched ? '95%' : '35%',
                          backgroundColor: isWatched ? Colors.accentCyan : Colors.borderHighlight
                        }
                      ]}
                    />
                    <Text style={[styles.barLabel, isWatched && { color: Colors.accentCyan, fontWeight: '800' }]}>
                      {roundNum}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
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
              trackColor={{ false: Colors.backgroundDark, true: Colors.accentCyan }}
              thumbColor="#FFFFFF"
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
              trackColor={{ false: Colors.backgroundDark, true: Colors.accentCyan }}
              thumbColor="#FFFFFF"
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
              trackColor={{ false: Colors.backgroundDark, true: Colors.accentGreen }}
              thumbColor="#FFFFFF"
            />
          </View>

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Unidades de Velocidad"
            style={[styles.settingRow, { borderBottomWidth: 0 }]}
            onPress={handleToggleUnits}
          >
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
                onPress={() => { setAuthError(null); setIsRegister(false); }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="log-in-outline"
                  size={15}
                  color={!isRegister ? Colors.primaryRed : Colors.textSecondary}
                  style={{ marginRight: 6 }}
                />
                <Text style={[styles.modalSegmentText, !isRegister && styles.modalSegmentTextActive]}>
                  Ingresar
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSegmentTab, isRegister && styles.modalSegmentTabActive]}
                onPress={() => { setAuthError(null); setIsRegister(true); }}
                activeOpacity={0.8}
              >
                <Ionicons
                  name="person-add-outline"
                  size={15}
                  color={isRegister ? Colors.primaryRed : Colors.textSecondary}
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

            {authError ? (
              <View accessibilityRole="alert" style={styles.modalErrorBox}>
                <Ionicons name="alert-circle" size={15} color={Colors.primaryRed} style={{ marginRight: 6 }} />
                <Text style={styles.modalErrorText}>{authError}</Text>
              </View>
            ) : null}

            <TouchableOpacity
              style={styles.modalSubmitButton}
              onPress={handleAuthSubmit}
              disabled={authLoading}
              activeOpacity={0.85}
            >
              {authLoading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <View style={styles.modalSubmitRow}>
                  <Text style={styles.modalSubmitButtonText}>
                    {isRegister ? 'Registrarme en Supabase' : 'Ingresar'}
                  </Text>
                  <Ionicons name="arrow-forward" size={16} color="#FFFFFF" style={{ marginLeft: 6 }} />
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

      {/* Modal para Editar Nombre / Apodo de Aficionado */}
      <Modal
        visible={editProfileVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEditProfileVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={[styles.modalAccentBar, { backgroundColor: Colors.accentCyan }]} />
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Ionicons name="person-circle-outline" size={20} color={Colors.accentCyan} style={{ marginRight: 8 }} />
                <Text style={styles.modalTitle}>Editar Mi Perfil</Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Cerrar edición de perfil"
                onPress={() => setEditProfileVisible(false)}
                style={styles.modalCloseButton}
              >
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              Personaliza tu nombre de aficionado y apodo para que se muestre en toda la aplicación.
            </Text>

            <View style={styles.modalInputWrapper}>
              <Ionicons name="person-outline" size={17} color={Colors.textSecondary} style={styles.modalInputIcon} />
              <TextInput
                style={styles.modalInputField}
                placeholder="Tu nombre (ej. Bryan)"
                placeholderTextColor={Colors.textMuted}
                value={editName}
                onChangeText={setEditName}
                autoCapitalize="words"
              />
            </View>

            <View style={styles.modalInputWrapper}>
              <Ionicons name="at-outline" size={17} color={Colors.textSecondary} style={styles.modalInputIcon} />
              <TextInput
                style={styles.modalInputField}
                placeholder="Tu tag (ej. bryanf1)"
                placeholderTextColor={Colors.textMuted}
                value={editTag}
                onChangeText={setEditTag}
                autoCapitalize="none"
              />
            </View>

            <TouchableOpacity
              style={[styles.modalSubmitButton, { backgroundColor: Colors.accentCyan }]}
              onPress={handleSaveLocalProfile}
              activeOpacity={0.85}
            >
              <Text style={[styles.modalSubmitButtonText, { color: '#000000' }]}>Guardar Cambios</Text>
            </TouchableOpacity>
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
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: Colors.background,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    padding: 6,
    minWidth: 44,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  navTitle: {
    color: Colors.textPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 30,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundCard,
    padding: 18,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  avatarLarge: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.backgroundCardElevated,
    borderWidth: 2,
    borderColor: Colors.accentCyan,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  avatarInitial: {
    color: Colors.textPrimary,
    fontSize: 20,
    fontWeight: '900',
  },
  nameBlock: {
    flex: 1,
  },
  userName: {
    color: Colors.textPrimary,
    fontSize: 20,
    fontWeight: '900',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editNameBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.backgroundDark,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  userTag: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginHorizontal: 16,
    marginTop: 10,
    gap: 8,
  },
  metricItem: {
    flex: 1,
    backgroundColor: Colors.backgroundCard,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  metricVal: {
    color: Colors.textPrimary,
    fontSize: 22,
    fontWeight: '900',
  },
  metricLbl: {
    color: Colors.textMuted,
    fontSize: 12,
    fontWeight: '800',
    marginTop: 4,
  },
  activityCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  cardHeading: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  activityHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  activityProgressText: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '700',
  },
  barsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 70,
    paddingTop: 10,
  },
  barCol: {
    alignItems: 'center',
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: 6,
    borderRadius: 3,
  },
  barLabel: {
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 6,
  },
  sectionHeader: {
    paddingHorizontal: 16,
    marginTop: 18,
    marginBottom: 8,
  },
  sectionTitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  settingsCard: {
    backgroundColor: Colors.backgroundCard,
    borderRadius: 14,
    marginHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  settingInfo: {
    flex: 1,
    marginRight: 10,
  },
  settingName: {
    color: Colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  settingDesc: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  unitBadge: {
    backgroundColor: Colors.backgroundDark,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: Colors.accentCyan,
  },
  unitText: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '800',
  },
  statusBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginRight: 6,
  },
  statusText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  authActionContainer: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 4,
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
    paddingVertical: 10,
    borderRadius: 8,
  },
  btnSync: {
    backgroundColor: '#1E40AF',
  },
  btnActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  btnLogout: {
    flex: 0.45,
    backgroundColor: Colors.backgroundCardElevated,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  btnLogoutText: {
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  btnLoginModal: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primaryRed,
    paddingVertical: 12,
    minHeight: 44,
    borderRadius: 10,
    shadowColor: Colors.primaryRed,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 4,
  },
  btnLoginModalText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 7, 10, 0.82)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalContent: {
    backgroundColor: Colors.backgroundCardElevated,
    borderRadius: 20,
    padding: 22,
    borderWidth: 1.5,
    borderColor: Colors.borderHighlight,
    position: 'relative',
    overflow: 'hidden',
  },
  modalAccentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: Colors.primaryRed,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 6,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalCloudBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(225, 6, 0, 0.15)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  modalTitle: {
    color: Colors.textPrimary,
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 0.3,
  },
  modalCloseButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.backgroundDark,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginBottom: 14,
    lineHeight: 18,
  },
  modalSegmentContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.backgroundDark,
    borderRadius: 10,
    padding: 3,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  modalSegmentTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 7,
  },
  modalSegmentTabActive: {
    backgroundColor: Colors.backgroundCardElevated,
    borderWidth: 1,
    borderColor: Colors.borderHighlight,
  },
  modalSegmentText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  modalSegmentTextActive: {
    color: Colors.textPrimary,
    fontWeight: '800',
  },
  modalInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.backgroundDark,
    borderRadius: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
    height: 46,
  },
  modalInputIcon: {
    marginRight: 10,
  },
  modalInputField: {
    flex: 1,
    color: Colors.textPrimary,
    fontSize: 13,
    paddingVertical: 0,
  },
  modalErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(225, 6, 0, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(225, 6, 0, 0.45)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 8,
  },
  modalErrorText: {
    flex: 1,
    color: '#FCA5A5',
    fontSize: 12,
    fontWeight: '600',
  },
  modalSubmitButton: {
    backgroundColor: Colors.primaryRed,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    shadowColor: Colors.primaryRed,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 3,
  },
  modalSubmitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalSubmitButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  modalToggleLink: {
    alignItems: 'center',
    marginTop: 12,
    paddingVertical: 6,
  },
  modalToggleLinkText: {
    color: Colors.accentCyan,
    fontSize: 12,
    fontWeight: '700',
  },
  modalSecurityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.divider,
  },
  modalSecurityText: {
    color: Colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
});

