import React, { useState, useEffect } from 'react';
import {

  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Modal,
  Switch,
  ActivityIndicator,
  Platform,
  TextInput,
  Linking,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, APP_NAME, APP_VERSION, LEGAL_LINKS, VALIDATION } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';
import { useLockScreen } from '../lib/lockScreenContext';
import PinModal from '../components/PinModal';

// ─── Cross-platform helpers ─────────────────────────────────────────────────
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    const { Alert } = require('react-native');
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

// ─── Notification preference defaults ───────────────────────────────────────
const DEFAULT_NOTIF_PREFS = {
  transaction_alerts: true,
  promotion_alerts: false,
  security_alerts: true,
};

// ─── Language options ───────────────────────────────────────────────────────
const LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', flag: 'EN' },
  { code: 'ms', label: 'Bahasa Melayu', nativeLabel: 'Bahasa Melayu', flag: 'BM' },
];

// ─── AsyncStorage helper (web-safe) ─────────────────────────────────────────
const storageGet = async (key: string): Promise<string | null> => {
  try {
    if (Platform.OS === 'web') {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    }
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    return await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
};

const storageSet = async (key: string, value: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
      return;
    }
    const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
    await AsyncStorage.setItem(key, value);
  } catch {
    // Silently fail
  }
};

// ─── Section Header Component ───────────────────────────────────────────────
function SectionHeader({ icon, title, color }: { icon: string; title: string; color: string }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={[styles.sectionIconBadge, { backgroundColor: color + '18' }]}>
        <Ionicons name={icon as any} size={18} color={color} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

// ─── Setting Row Component ──────────────────────────────────────────────────
function SettingRow({
  icon,
  iconColor,
  title,
  subtitle,
  onPress,
  rightElement,
  isLast,
  disabled,
}: {
  icon: string;
  iconColor: string;
  title: string;
  subtitle?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  isLast?: boolean;
  disabled?: boolean;
}) {
  const content = (
    <>
      <View style={[styles.settingIconBox, { backgroundColor: iconColor + '14' }]}>
        <Ionicons name={icon as any} size={20} color={iconColor} />
      </View>
      <View style={styles.settingContent}>
        <Text style={[styles.settingTitle, disabled && { opacity: 0.5 }]}>{title}</Text>
        {subtitle ? <Text style={styles.settingSubtitle}>{subtitle}</Text> : null}
      </View>
      {rightElement || (onPress ? <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} /> : null)}
    </>
  );

  if (onPress && !disabled) {
    return (
      <TouchableOpacity
        style={[styles.settingRow, !isLast && styles.settingRowBorder]}
        onPress={onPress}
        activeOpacity={0.7}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.settingRow, !isLast && styles.settingRowBorder]}>
      {content}
    </View>
  );
}


// ═══════════════════════════════════════════════════════════════════════════════
// MAIN SETTINGS SCREEN
// ═══════════════════════════════════════════════════════════════════════════════
export default function SettingsScreen() {
  const router = useRouter();
  const { user } = useAppStore();
  const {
    isBiometricEnabled,
    isBiometricAvailable,
    setBiometricEnabled,
  } = useLockScreen();

  // ── State ──────────────────────────────────────────────────────────────────
  const [changePasswordVisible, setChangePasswordVisible] = useState(false);
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [languageModalVisible, setLanguageModalVisible] = useState(false);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  // PIN
  const [hasPin, setHasPin] = useState(false);
  const [loadingPin, setLoadingPin] = useState(true);

  // Notifications
  const [notifPrefs, setNotifPrefs] = useState(DEFAULT_NOTIF_PREFS);
  const [notifLoading, setNotifLoading] = useState(true);
  const [savingNotif, setSavingNotif] = useState<string | null>(null);

  // Language
  const [selectedLanguage, setSelectedLanguage] = useState('en');
  const [languageLoading, setLanguageLoading] = useState(false);

  // ── Load settings on mount ─────────────────────────────────────────────────
  useEffect(() => {
    if (user?.id) {
      const timer1 = setTimeout(() => checkPinStatus(), 800);
      const timer2 = setTimeout(() => loadNotificationPrefs(), 1200);
      const timer3 = setTimeout(() => loadLanguage(), 500);
      return () => { clearTimeout(timer1); clearTimeout(timer2); clearTimeout(timer3); };
    } else {
      setLoadingPin(false);
      setNotifLoading(false);
    }
  }, [user?.id]);

  // ── PIN status ─────────────────────────────────────────────────────────────
  const checkPinStatus = async () => {
    if (!user?.id) { setLoadingPin(false); return; }
    setLoadingPin(true);
    try {
      const { data, error } = await supabase.functions.invoke('pin-security', {
        body: { action: 'check-status', userId: user.id },
      });
      if (!error && data) setHasPin(data.hasPin || false);
    } catch {
      // Silently fail
    } finally {
      setLoadingPin(false);
    }
  };

  // ── Notification preferences ───────────────────────────────────────────────
  const loadNotificationPrefs = async () => {
    if (!user?.id) { setNotifLoading(false); return; }
    setNotifLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('update-user-settings', {
        body: { action: 'get-notification-preferences', userId: user.id },
      });
      if (!error && data?.preferences) {
        setNotifPrefs(prev => ({ ...prev, ...data.preferences }));
      }
    } catch {
      // Use defaults
    } finally {
      setNotifLoading(false);
    }
  };

  const handleNotifToggle = async (key: string, value: boolean) => {
    if (!user?.id) return;
    const newPrefs = { ...notifPrefs, [key]: value };
    setNotifPrefs(newPrefs);
    setSavingNotif(key);
    try {
      await supabase.functions.invoke('update-user-settings', {
        body: { action: 'update-notification-preferences', userId: user.id, preferences: newPrefs },
      });
    } catch {
      // Revert on failure
      setNotifPrefs(prev => ({ ...prev, [key]: !value }));
      showAlert('Error', 'Failed to update notification preference');
    } finally {
      setSavingNotif(null);
    }
  };

  // ── Language ───────────────────────────────────────────────────────────────
  const loadLanguage = async () => {
    const stored = await storageGet('nocap_language');
    if (stored && ['en', 'ms'].includes(stored)) setSelectedLanguage(stored);
  };

  const handleLanguageChange = async (langCode: string) => {
    setLanguageLoading(true);
    const previous = selectedLanguage;
    setSelectedLanguage(langCode);
    setLanguageModalVisible(false);
    try {
      await storageSet('nocap_language', langCode);
      // Also persist to Supabase
      if (user?.id) {
        await supabase.functions.invoke('update-user-settings', {
          body: { action: 'update-language', userId: user.id, language: langCode },
        });
      }
      showAlert('Language Updated', langCode === 'en' ? 'Language set to English' : 'Bahasa ditetapkan kepada Bahasa Melayu');
    } catch {
      setSelectedLanguage(previous);
      showAlert('Error', 'Failed to update language');
    } finally {
      setLanguageLoading(false);
    }
  };

  // ── Change password ────────────────────────────────────────────────────────
  const resetPasswordForm = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
    setShowCurrentPw(false);
    setShowNewPw(false);
    setShowConfirmPw(false);
  };

  const handleChangePassword = async () => {
    setPasswordError('');

    if (!currentPassword.trim()) {
      setPasswordError('Please enter your current password');
      return;
    }
    if (newPassword.length < VALIDATION.passwordMinLength) {
      setPasswordError(`New password must be at least ${VALIDATION.passwordMinLength} characters`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match');
      return;
    }
    if (currentPassword === newPassword) {
      setPasswordError('New password must be different from current password');
      return;
    }

    setPasswordLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('update-user-settings', {
        body: {
          action: 'change-password',
          userId: user?.id,
          currentPassword,
          newPassword,
        },
      });

      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);

      setChangePasswordVisible(false);
      resetPasswordForm();
      showAlert('Success', 'Your password has been changed successfully.');
    } catch (e: any) {
      setPasswordError(e.message || 'Failed to change password');
    } finally {
      setPasswordLoading(false);
    }
  };

  // ── PIN handlers ───────────────────────────────────────────────────────────
  const handlePinAction = () => {
    if (!hasPin) {
      router.push({ pathname: '/auth/pin-setup', params: { redirect: '/member/settings' } });
    } else {
      setPinModalVisible(true);
    }
  };

  const handlePinSuccess = () => {
    setHasPin(true);
    showAlert('Success', 'PIN updated successfully!');
  };

  // ── Biometric toggle ──────────────────────────────────────────────────────
  const handleBiometricToggle = (value: boolean) => {
    if (value && !hasPin) {
      showAlert('PIN Required', 'Please set up your PIN first before enabling biometric unlock.');
      return;
    }
    setBiometricEnabled(value);
  };

  // ── Current language label ─────────────────────────────────────────────────
  const currentLang = LANGUAGES.find(l => l.code === selectedLanguage) || LANGUAGES[0];

  // ═══════════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════════
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Settings</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ACCOUNT SECTION                                                     */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        <View style={styles.sectionCard}>
          <SectionHeader icon="person-circle" title="Account" color={COLORS.secondary} />

          <SettingRow
            icon="lock-closed"
            iconColor={COLORS.info}
            title="Change Password"
            subtitle="Update your account password"
            onPress={() => { resetPasswordForm(); setChangePasswordVisible(true); }}
          />

          <SettingRow
            icon="keypad"
            iconColor={COLORS.warning}
            title={hasPin ? 'Change PIN' : 'Set Up PIN'}
            subtitle={hasPin ? 'Update your 6-digit transaction PIN' : 'Create a PIN for secure transactions'}
            onPress={handlePinAction}
            isLast
            rightElement={
              loadingPin ? (
                <ActivityIndicator size="small" color={COLORS.secondary} />
              ) : (
                <View style={styles.chipBadge}>
                  <Text style={[styles.chipText, { color: hasPin ? COLORS.success : COLORS.textMuted }]}>
                    {hasPin ? 'Active' : 'Not Set'}
                  </Text>
                </View>
              )
            }
          />
        </View>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* SECURITY SECTION                                                    */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        <View style={styles.sectionCard}>
          <SectionHeader icon="shield-checkmark" title="Security" color={COLORS.success} />

          <SettingRow
            icon="finger-print"
            iconColor={COLORS.info}
            title="Biometric Login"
            subtitle={
              Platform.OS === 'web'
                ? 'Available on mobile devices only'
                : !isBiometricAvailable
                ? 'Not available on this device'
                : isBiometricEnabled
                ? 'Use fingerprint or face to unlock'
                : 'Enable fingerprint or face unlock'
            }
            disabled={Platform.OS === 'web' || !isBiometricAvailable}
            isLast
            rightElement={
              Platform.OS !== 'web' && isBiometricAvailable ? (
                <Switch
                  value={isBiometricEnabled}
                  onValueChange={handleBiometricToggle}
                  trackColor={{ false: COLORS.border, true: COLORS.success + '50' }}
                  thumbColor={isBiometricEnabled ? COLORS.success : COLORS.textMuted}
                />
              ) : (
                <View style={[styles.chipBadge, { backgroundColor: COLORS.textMuted + '20' }]}>
                  <Text style={[styles.chipText, { color: COLORS.textMuted }]}>
                    {Platform.OS === 'web' ? 'Mobile Only' : 'Unavailable'}
                  </Text>
                </View>
              )
            }
          />
        </View>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* NOTIFICATIONS SECTION                                               */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        <View style={styles.sectionCard}>
          <SectionHeader icon="notifications" title="Notifications" color={COLORS.error} />

          {notifLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={COLORS.secondary} />
              <Text style={styles.loadingText}>Loading preferences...</Text>
            </View>
          ) : (
            <>
              <SettingRow
                icon="swap-horizontal"
                iconColor={COLORS.info}
                title="Transaction Alerts"
                subtitle="Payments, transfers, top-ups & withdrawals"
                rightElement={
                  savingNotif === 'transaction_alerts' ? (
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                  ) : (
                    <Switch
                      value={notifPrefs.transaction_alerts}
                      onValueChange={(v) => handleNotifToggle('transaction_alerts', v)}
                      trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                      thumbColor={notifPrefs.transaction_alerts ? COLORS.secondary : COLORS.textMuted}
                    />
                  )
                }
              />

              <SettingRow
                icon="megaphone"
                iconColor={COLORS.secondary}
                title="Promotions"
                subtitle="Special offers, news & announcements"
                rightElement={
                  savingNotif === 'promotion_alerts' ? (
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                  ) : (
                    <Switch
                      value={notifPrefs.promotion_alerts}
                      onValueChange={(v) => handleNotifToggle('promotion_alerts', v)}
                      trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                      thumbColor={notifPrefs.promotion_alerts ? COLORS.secondary : COLORS.textMuted}
                    />
                  )
                }
              />

              <SettingRow
                icon="alert-circle"
                iconColor={COLORS.error}
                title="Security Alerts"
                subtitle="Login attempts, suspicious activity & PIN changes"
                isLast
                rightElement={
                  savingNotif === 'security_alerts' ? (
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                  ) : (
                    <Switch
                      value={notifPrefs.security_alerts}
                      onValueChange={(v) => handleNotifToggle('security_alerts', v)}
                      trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                      thumbColor={notifPrefs.security_alerts ? COLORS.secondary : COLORS.textMuted}
                    />
                  )
                }
              />
            </>
          )}
        </View>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* LANGUAGE SECTION                                                    */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        <View style={styles.sectionCard}>
          <SectionHeader icon="language" title="Language" color="#8B5CF6" />

          <SettingRow
            icon="globe"
            iconColor="#8B5CF6"
            title="App Language"
            subtitle={currentLang.nativeLabel}
            onPress={() => setLanguageModalVisible(true)}
            isLast
            rightElement={
              languageLoading ? (
                <ActivityIndicator size="small" color={COLORS.secondary} />
              ) : (
                <View style={styles.languageBadge}>
                  <Text style={styles.languageBadgeText}>{currentLang.flag}</Text>
                </View>
              )
            }
          />
        </View>

        {/* ════════════════════════════════════════════════════════════════════ */}
        {/* ABOUT SECTION                                                       */}
        {/* ════════════════════════════════════════════════════════════════════ */}
        <View style={styles.sectionCard}>
          <SectionHeader icon="information-circle" title="About" color={COLORS.textSecondary} />

          <SettingRow
            icon="phone-portrait"
            iconColor={COLORS.textSecondary}
            title="App Version"
            subtitle={`${APP_NAME} v${APP_VERSION}`}
            rightElement={
              <View style={styles.versionBadge}>
                <Text style={styles.versionText}>v{APP_VERSION}</Text>
              </View>
            }
          />

          <SettingRow
            icon="document-text"
            iconColor={COLORS.secondary}
            title="Terms of Service"
            subtitle="Read our terms and conditions"
            onPress={() => router.push('/member/terms')}
          />

          <SettingRow
            icon="shield"
            iconColor={COLORS.success}
            title="Privacy Policy"
            subtitle="How we handle your data"
            onPress={() => {
              router.push('/member/terms');
              // The terms page has a privacy tab
            }}
          />

          <SettingRow
            icon="help-circle"
            iconColor={COLORS.info}
            title="Help & Support"
            subtitle="FAQs and contact support"
            onPress={() => router.push('/member/support')}
            isLast
          />
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerText}>{APP_NAME} v{APP_VERSION}</Text>
          <Text style={styles.footerSubtext}>© 2026 Nocap Technologies Sdn Bhd</Text>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* CHANGE PASSWORD MODAL                                               */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <Modal
        visible={changePasswordVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setChangePasswordVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.modalSheet}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View style={styles.modalDragHandle} />
            </View>
            <View style={styles.modalTitleRow}>
              <View style={[styles.modalIconCircle, { backgroundColor: COLORS.info + '20' }]}>
                <Ionicons name="lock-closed" size={24} color={COLORS.info} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Change Password</Text>
                <Text style={styles.modalSubtitle}>Enter your current and new password</Text>
              </View>
              <TouchableOpacity
                onPress={() => setChangePasswordVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} keyboardShouldPersistTaps="handled">
              {/* Current Password */}
              <Text style={styles.inputLabel}>Current Password</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="lock-closed-outline" size={18} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Enter current password"
                  placeholderTextColor={COLORS.textMuted}
                  value={currentPassword}
                  onChangeText={(t) => { setCurrentPassword(t); setPasswordError(''); }}
                  secureTextEntry={!showCurrentPw}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowCurrentPw(!showCurrentPw)} style={styles.eyeBtn}>
                  <Ionicons name={showCurrentPw ? 'eye-off' : 'eye'} size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              {/* New Password */}
              <Text style={styles.inputLabel}>New Password</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="key-outline" size={18} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Enter new password (min 6 chars)"
                  placeholderTextColor={COLORS.textMuted}
                  value={newPassword}
                  onChangeText={(t) => { setNewPassword(t); setPasswordError(''); }}
                  secureTextEntry={!showNewPw}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowNewPw(!showNewPw)} style={styles.eyeBtn}>
                  <Ionicons name={showNewPw ? 'eye-off' : 'eye'} size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Password strength indicator */}
              {newPassword.length > 0 && (
                <View style={styles.strengthRow}>
                  <View style={styles.strengthBarBg}>
                    <View
                      style={[
                        styles.strengthBarFill,
                        {
                          width:
                            newPassword.length < 6
                              ? '25%'
                              : newPassword.length < 8
                              ? '50%'
                              : newPassword.length < 12
                              ? '75%'
                              : '100%',
                          backgroundColor:
                            newPassword.length < 6
                              ? COLORS.error
                              : newPassword.length < 8
                              ? COLORS.warning
                              : COLORS.success,
                        },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.strengthText,
                      {
                        color:
                          newPassword.length < 6
                            ? COLORS.error
                            : newPassword.length < 8
                            ? COLORS.warning
                            : COLORS.success,
                      },
                    ]}
                  >
                    {newPassword.length < 6 ? 'Too short' : newPassword.length < 8 ? 'Fair' : newPassword.length < 12 ? 'Good' : 'Strong'}
                  </Text>
                </View>
              )}

              {/* Confirm Password */}
              <Text style={styles.inputLabel}>Confirm New Password</Text>
              <View style={styles.inputWrapper}>
                <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.inputField}
                  placeholder="Re-enter new password"
                  placeholderTextColor={COLORS.textMuted}
                  value={confirmPassword}
                  onChangeText={(t) => { setConfirmPassword(t); setPasswordError(''); }}
                  secureTextEntry={!showConfirmPw}
                  autoCapitalize="none"
                />
                <TouchableOpacity onPress={() => setShowConfirmPw(!showConfirmPw)} style={styles.eyeBtn}>
                  <Ionicons name={showConfirmPw ? 'eye-off' : 'eye'} size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Match indicator */}
              {confirmPassword.length > 0 && (
                <View style={styles.matchRow}>
                  <Ionicons
                    name={newPassword === confirmPassword ? 'checkmark-circle' : 'close-circle'}
                    size={16}
                    color={newPassword === confirmPassword ? COLORS.success : COLORS.error}
                  />
                  <Text
                    style={[
                      styles.matchText,
                      { color: newPassword === confirmPassword ? COLORS.success : COLORS.error },
                    ]}
                  >
                    {newPassword === confirmPassword ? 'Passwords match' : 'Passwords do not match'}
                  </Text>
                </View>
              )}

              {/* Error */}
              {passwordError ? (
                <View style={styles.errorBox}>
                  <Ionicons name="warning" size={16} color={COLORS.error} />
                  <Text style={styles.errorText}>{passwordError}</Text>
                </View>
              ) : null}

              {/* Submit Button */}
              <TouchableOpacity
                style={[
                  styles.submitButton,
                  (!currentPassword || !newPassword || !confirmPassword || passwordLoading) && styles.submitButtonDisabled,
                ]}
                onPress={handleChangePassword}
                disabled={!currentPassword || !newPassword || !confirmPassword || passwordLoading}
              >
                {passwordLoading ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                    <Text style={styles.submitButtonText}>Update Password</Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setChangePasswordVisible(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* LANGUAGE SELECTOR MODAL                                             */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <Modal
        visible={languageModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => setLanguageModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.langOverlay}
          activeOpacity={1}
          onPress={() => setLanguageModalVisible(false)}
        >
          <View style={styles.langSheet}>
            <View style={styles.langHeader}>
              <Ionicons name="language" size={22} color="#8B5CF6" />
              <Text style={styles.langTitle}>Select Language</Text>
              <TouchableOpacity onPress={() => setLanguageModalVisible(false)}>
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            {LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang.code}
                style={[
                  styles.langOption,
                  selectedLanguage === lang.code && styles.langOptionActive,
                ]}
                onPress={() => handleLanguageChange(lang.code)}
              >
                <View style={styles.langFlagCircle}>
                  <Text style={styles.langFlagText}>{lang.flag}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.langLabel}>{lang.label}</Text>
                  <Text style={styles.langNative}>{lang.nativeLabel}</Text>
                </View>
                {selectedLanguage === lang.code && (
                  <Ionicons name="checkmark-circle" size={22} color={COLORS.secondary} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* PIN MODAL (Change PIN)                                              */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <PinModal
        visible={pinModalVisible}
        onClose={() => setPinModalVisible(false)}
        onSuccess={handlePinSuccess}
        userId={user?.id || ''}
        mode="change"
      />
    </View>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// STYLES
// ═══════════════════════════════════════════════════════════════════════════════
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  // ── Header ──────────────────────────────────────────────────────────────
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },

  scrollContent: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.sm,
  },

  // ── Section Card ────────────────────────────────────────────────────────
  sectionCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.md,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  sectionIconBadge: {
    width: 30,
    height: 30,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },

  // ── Setting Row ─────────────────────────────────────────────────────────
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: 14,
  },
  settingRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  settingIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  settingContent: {
    flex: 1,
    marginRight: SPACING.sm,
  },
  settingTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  settingSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  // ── Badges / Chips ──────────────────────────────────────────────────────
  chipBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.surface,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  languageBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#8B5CF6' + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  languageBadgeText: {
    color: '#8B5CF6',
    fontSize: 13,
    fontWeight: '700',
  },
  versionBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.secondary + '15',
  },
  versionText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '600',
  },

  // ── Loading ─────────────────────────────────────────────────────────────
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.lg,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },

  // ── Footer ──────────────────────────────────────────────────────────────
  footer: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
  },
  footerText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  footerSubtext: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 4,
  },

  // ── Modal Overlay ───────────────────────────────────────────────────────
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  modalHeader: {
    alignItems: 'center',
    paddingTop: SPACING.sm,
  },
  modalDragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  modalSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBody: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
    paddingBottom: SPACING.xl,
  },

  // ── Input Fields ────────────────────────────────────────────────────────
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: SPACING.xs,
    marginTop: SPACING.md,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    height: 50,
  },
  inputIcon: {
    marginRight: SPACING.sm,
  },
  inputField: {
    flex: 1,
    color: COLORS.text,
    fontSize: 15,
    height: '100%',
  },
  eyeBtn: {
    padding: SPACING.xs,
  },

  // ── Strength / Match ───────────────────────────────────────────────────
  strengthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  strengthBarBg: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginRight: SPACING.sm,
    overflow: 'hidden',
  },
  strengthBarFill: {
    height: '100%',
    borderRadius: 2,
  },
  strengthText: {
    fontSize: 11,
    fontWeight: '600',
    width: 60,
    textAlign: 'right',
  },
  matchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
  },
  matchText: {
    fontSize: 12,
    marginLeft: SPACING.xs,
  },

  // ── Error ───────────────────────────────────────────────────────────────
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.md,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 13,
    marginLeft: SPACING.sm,
    flex: 1,
  },

  // ── Buttons ─────────────────────────────────────────────────────────────
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: 14,
    marginTop: SPACING.lg,
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
    marginLeft: SPACING.sm,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
    marginBottom: SPACING.lg,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },

  // ── Language Modal ──────────────────────────────────────────────────────
  langOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
  },
  langSheet: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.lg,
    width: '100%',
    maxWidth: 360,
    overflow: 'hidden',
  },
  langHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  langTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '700',
    flex: 1,
    marginLeft: SPACING.sm,
  },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  langOptionActive: {
    backgroundColor: COLORS.secondary + '10',
  },
  langFlagCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#8B5CF6' + '18',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  langFlagText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#8B5CF6',
  },
  langLabel: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  langNative: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
});
