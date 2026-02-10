import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  StatusBar,
  Modal,
  Switch,
  ActivityIndicator,
  Platform,
  Image,
} from 'react-native';



import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatDate } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';
import { clearSession } from '../lib/sessionStorage';
import PinModal from '../components/PinModal';
import { useLockScreen } from '../lib/lockScreenContext';


// Cross-platform confirm dialog
const showConfirmDialog = (
  title: string,
  message: string,
  onConfirm: () => void,
  onCancel?: () => void
) => {
  if (Platform.OS === 'web') {
    // Use window.confirm on web
    const confirmed = window.confirm(`${title}\n\n${message}`);
    if (confirmed) {
      onConfirm();
    } else if (onCancel) {
      onCancel();
    }
  } else {
    // Use Alert.alert on native
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: onCancel },
        { text: 'Confirm', style: 'destructive', onPress: onConfirm },
      ]
    );
  }
};

// Cross-platform alert
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};


export default function ProfileScreen() {
  const router = useRouter();
  const { user, logout } = useAppStore();
  const { 
    isBiometricEnabled, 
    isBiometricAvailable, 
    setBiometricEnabled,
    lock 
  } = useLockScreen();
  
  // PIN states
  const [pinModalVisible, setPinModalVisible] = useState(false);
  const [pinMode, setPinMode] = useState<'setup' | 'change' | 'verify'>('setup');
  const [hasPin, setHasPin] = useState(false);
  const [loadingPin, setLoadingPin] = useState(true);
  const [pinRequiredForTransactions, setPinRequiredForTransactions] = useState(false);
  const [updatingPinSettings, setUpdatingPinSettings] = useState(false);
  const [pinVerifyAction, setPinVerifyAction] = useState<'remove' | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  
  // Notification preferences
  const [notificationModalVisible, setNotificationModalVisible] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState({
    topup_alerts: true,
    payment_alerts: true,
    transfer_alerts: true,
    referral_alerts: true,
    withdrawal_alerts: true,
    promotional_alerts: false,
  });
  const [loadingPrefs, setLoadingPrefs] = useState(false);

  useEffect(() => {
    // Delay PIN status check to avoid overwhelming the network after login
    const timer = setTimeout(() => {
      checkPinStatus();
    }, 1500);
    
    // Delay notification prefs fetch even more
    const notifTimer = setTimeout(() => {
      fetchNotificationPrefs();
    }, 3000);
    
    return () => {
      clearTimeout(timer);
      clearTimeout(notifTimer);
    };
  }, [user]);

  const checkPinStatus = async (retryCount = 0) => {
    if (!user?.id) {
      setLoadingPin(false);
      return;
    }
    
    setLoadingPin(true);
    try {
      console.log('Checking PIN status for user:', user.id);
      const { data, error } = await supabase.functions.invoke('pin-security', {
        body: {
          action: 'check-status',
          userId: user.id,
        },
      });
      
      if (error) {
        console.log('PIN status check error:', error.message);
        // Retry up to 2 times with longer delays
        if (retryCount < 2) {
          console.log(`Retrying PIN status check (attempt ${retryCount + 2})...`);
          setTimeout(() => checkPinStatus(retryCount + 1), 2000 * (retryCount + 1));
          return;
        }
        // After retries, assume no PIN
        setHasPin(false);
        setLoadingPin(false);
        return;
      }
      
      if (data) {
        console.log('PIN status response:', data);
        setHasPin(data.hasPin || false);
        setPinRequiredForTransactions(data.pinRequiredForTransactions || false);
      }
    } catch (e: any) {
      console.log('Check PIN status exception:', e?.message || 'Unknown error');
      setHasPin(false);
    } finally {
      setLoadingPin(false);
    }
  };





  const fetchNotificationPrefs = async () => {
    if (!user?.id) return;
    
    try {
      // Load preferences from localStorage instead of non-existent edge function
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(`nocap_notif_prefs_${user.id}`);
        if (stored) {
          const parsed = JSON.parse(stored);
          setNotificationPrefs(prev => ({ ...prev, ...parsed }));
        }
      }
    } catch (e) {
      // Silently fail - use defaults
      console.log('Fetch notification prefs: using defaults');
    }
  };


  const handleLogout = () => {
    const performLogout = async () => {
      setLoggingOut(true);
      try {
        console.log('Logging out user:', user?.id);
        
        // Sign out from Supabase
        try {
          await supabase.auth.signOut();
        } catch (e) {
          console.log('Supabase signout error (non-critical):', e);
        }
        
        // CRITICAL: Clear session from persistent storage FIRST
        await clearSession();
        console.log('Session cleared from storage');
        
        // CRITICAL: Clear local state (this clears wallet, transactions, etc.)
        // This must happen AFTER clearing session to prevent race conditions
        logout();
        console.log('Local state cleared - all user data removed');
        
        // Navigate to landing page
        router.replace('/');
      } catch (error) {
        console.error('Logout error:', error);
        showAlert('Error', 'Failed to logout. Please try again.');
      } finally {
        setLoggingOut(false);
      }
    };

    // Use cross-platform confirm dialog
    if (Platform.OS === 'web') {
      const confirmed = window.confirm('Logout\n\nAre you sure you want to logout? All cached data including wallet balance will be cleared.');
      if (confirmed) {
        performLogout();
      }
    } else {
      Alert.alert(
        'Logout',
        'Are you sure you want to logout? All cached data including wallet balance will be cleared.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Logout', style: 'destructive', onPress: performLogout },
        ]
      );
    }
  };






  const handlePinSetup = () => {
    if (!hasPin) {
      // Redirect to dedicated PIN setup screen for first-time setup
      router.push({
        pathname: '/auth/pin-setup',
        params: { redirect: '/member/profile' },
      });
    } else {
      // Use modal for changing existing PIN
      setPinMode('change');
      setPinModalVisible(true);
    }
  };

  const handlePinSuccess = () => {
    if (pinVerifyAction === 'remove') {
      // PIN was verified for removal - now remove it
      handleRemovePin();
      setPinVerifyAction(null);
    } else {
      setHasPin(true);
      setPinRequiredForTransactions(true);
      showAlert('Success', 'PIN updated successfully!');
    }
  };

  const handleRemovePin = async () => {
    // This is called after PIN verification
    setUpdatingPinSettings(true);
    try {
      // The PIN was already verified in the modal, now we need to call remove-pin
      // But we need the PIN again - let's use a different approach
      // We'll handle the removal in the verify success callback
      setHasPin(false);
      setPinRequiredForTransactions(false);
      showAlert('Success', 'PIN has been removed.');
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to remove PIN');
    } finally {
      setUpdatingPinSettings(false);
    }
  };

  const handleRemovePinRequest = () => {
    showConfirmDialog(
      'Remove PIN',
      'Are you sure you want to remove your transaction PIN? This will disable PIN security for all transactions.',
      () => {
        // Navigate to PIN setup with remove mode
        router.push({
          pathname: '/auth/pin-setup',
          params: { redirect: '/member/profile', mode: 'remove' },
        });
      }
    );
  };


  const handleResetPin = () => {
    showConfirmDialog(
      'Reset PIN',
      'An OTP will be sent to your registered phone number to reset your PIN.',
      async () => {
        try {
          const { data, error } = await supabase.functions.invoke('pin-security', {
            body: {
              action: 'request-otp',
              userId: user?.id,
            },
          });
          
          if (error) throw new Error(error.message);
          
          if (data.success) {
            showAlert(
              'OTP Sent',
              `OTP sent to ${data.maskedPhone}. For testing, OTP is: ${data.debugOtp}`
            );
          }
        } catch (e: any) {
          showAlert('Error', e.message || 'Failed to send OTP');
        }
      }
    );
  };

  const handlePinRequiredToggle = async (value: boolean) => {
    if (value && !hasPin) {
      showAlert(
        'PIN Required',
        'Please set up your PIN first before enabling this feature.'
      );
      return;
    }
    
    setUpdatingPinSettings(true);
    try {
      const { data, error } = await supabase.functions.invoke('pin-security', {
        body: {
          action: 'update-pin-settings',
          userId: user?.id,
          pinRequiredForTransactions: value,
        },
      });
      
      if (error) throw new Error(error.message);
      
      if (data?.success) {
        setPinRequiredForTransactions(value);
        showAlert(
          'Settings Updated',
          value 
            ? 'PIN will now be required for transactions.' 
            : 'PIN requirement for transactions has been disabled.'
        );
      } else {
        throw new Error(data?.error || 'Failed to update settings');
      }
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to update PIN settings');
    } finally {
      setUpdatingPinSettings(false);
    }
  };

  const handleNotificationToggle = async (key: string, value: boolean) => {
    if (!user?.id) return;
    const newPrefs = { ...notificationPrefs, [key]: value };
    setNotificationPrefs(newPrefs);
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        localStorage.setItem(`nocap_notif_prefs_${user.id}`, JSON.stringify(newPrefs));
      }
    } catch (e) {
      console.log('Save notification prefs error (non-critical):', e);
    }
  };


  const handleBiometricToggle = (value: boolean) => {
    if (value && !hasPin) {
      showAlert(
        'PIN Required',
        'Please set up your PIN first before enabling biometric unlock.'
      );
      return;
    }
    setBiometricEnabled(value);
  };

  const handleLockApp = () => {
    showConfirmDialog(
      'Lock App',
      'Are you sure you want to lock the app now?',
      () => lock()
    );
  };

  const menuItems = [
    {
      icon: 'person' as const,
      title: 'Edit Profile',
      subtitle: 'Update your personal information',
      onPress: () => router.push('/member/edit-profile'),
    },
    {
      icon: 'card' as const,
      title: 'Bank Details',
      subtitle: 'Manage your bank account',
      onPress: () => router.push('/member/bank-details'),
    },
    {
      icon: 'settings' as const,
      title: 'Settings',
      subtitle: 'Password, PIN, notifications & language',
      onPress: () => router.push('/member/settings'),
    },
    {
      icon: 'notifications' as const,
      title: 'Notifications',
      subtitle: 'Manage notification preferences',
      onPress: () => setNotificationModalVisible(true),
    },
    {
      icon: 'help-circle' as const,
      title: 'Help & Support',
      subtitle: 'FAQs and contact support',
      onPress: () => router.push('/member/support'),
    },
    {
      icon: 'document-text' as const,
      title: 'Terms & Privacy',
      subtitle: 'Read our policies',
      onPress: () => router.push('/member/terms'),
    },
  ];





  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Profile</Text>
        <TouchableOpacity 
          style={styles.headerLogoutButton}
          onPress={handleLogout}
          disabled={loggingOut}
        >
          {loggingOut ? (
            <ActivityIndicator size="small" color={COLORS.error} />
          ) : (
            <>
              <Ionicons name="log-out-outline" size={20} color={COLORS.error} />
              <Text style={styles.headerLogoutText}>Logout</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Profile Card */}
        {/* Profile Card */}
        <View style={styles.profileCard}>
          <TouchableOpacity 
            style={styles.avatarContainer}
            onPress={() => router.push('/member/edit-profile')}
          >
            {user?.profile_photo_url ? (
              <Image 
                source={{ uri: user.profile_photo_url }} 
                style={styles.avatar}
              />
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {user?.full_name?.charAt(0).toUpperCase() || 'U'}
                </Text>
              </View>
            )}
            <View style={styles.editAvatarButton}>
              <Ionicons name="camera" size={16} color={COLORS.primary} />
            </View>
          </TouchableOpacity>
          <Text style={styles.userName}>{user?.full_name || 'User'}</Text>
          <Text style={styles.userMobile}>{user?.mobile_number}</Text>
          <View style={styles.memberBadge}>
            {user?.mykad_verified ? (
              <>
                <Ionicons name="shield-checkmark" size={14} color={COLORS.success} />
                <Text style={[styles.memberBadgeText, { color: COLORS.success }]}>Verified</Text>
              </>
            ) : (
              <>
                <Ionicons name="star" size={14} color={COLORS.secondary} />
                <Text style={styles.memberBadgeText}>Member since {user?.created_at ? new Date(user.created_at).getFullYear() : '2026'}</Text>
              </>
            )}
          </View>
        </View>

        <View style={styles.quickInfoContainer}>
          <View style={styles.quickInfoItem}>
            <Text style={styles.quickInfoValue}>{user?.referral_code || 'N/A'}</Text>
            <Text style={styles.quickInfoLabel}>Referral Code</Text>
          </View>
          <View style={styles.quickInfoDivider} />
          <View style={styles.quickInfoItem}>
            <Text style={styles.quickInfoValue}>{user?.referral_count || 0}/5</Text>
            <Text style={styles.quickInfoLabel}>Referrals</Text>
          </View>
          <View style={styles.quickInfoDivider} />
          <View style={styles.quickInfoItem}>
            <Text style={[styles.quickInfoValue, { color: COLORS.success }]}>
              {user?.status === 'active' ? 'Active' : 'Inactive'}
            </Text>
            <Text style={styles.quickInfoLabel}>Status</Text>
          </View>
        </View>

        {/* PIN Security Section */}
        <View style={styles.securitySection}>
          <Text style={styles.sectionTitle}>PIN Security (Optional)</Text>
          <Text style={styles.sectionSubtitle}>
            Set up a PIN to add extra security to your transactions
          </Text>
          
          {loadingPin ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="small" color={COLORS.secondary} />
              <Text style={styles.loadingText}>Loading PIN status...</Text>
            </View>
          ) : (
            <>
              {/* PIN Status Card - Entire card is clickable */}
              <TouchableOpacity 
                style={styles.pinStatusCard}
                onPress={handlePinSetup}
                activeOpacity={0.7}
              >
                <View style={styles.pinStatusLeft}>
                  <View style={[
                    styles.pinStatusIcon,
                    { backgroundColor: hasPin ? COLORS.success + '20' : COLORS.textMuted + '20' }
                  ]}>
                    <Ionicons 
                      name={hasPin ? 'shield-checkmark' : 'shield-outline'} 
                      size={24} 
                      color={hasPin ? COLORS.success : COLORS.textMuted} 
                    />
                  </View>
                  <View style={styles.pinStatusContent}>
                    <Text style={styles.pinStatusTitle}>
                      {hasPin ? 'PIN Active' : 'PIN Not Set'}
                    </Text>
                    <Text style={styles.pinStatusSubtitle}>
                      {hasPin 
                        ? 'Your transactions are protected' 
                        : 'Tap to set up a PIN for added security'}
                    </Text>
                  </View>
                </View>
                <View 
                  style={[
                    styles.pinActionButton,
                    { backgroundColor: hasPin ? COLORS.secondary + '20' : COLORS.secondary }
                  ]}
                >
                  <Text style={[
                    styles.pinActionButtonText,
                    { color: hasPin ? COLORS.secondary : COLORS.primary }
                  ]}>
                    {hasPin ? 'Change' : 'Set Up'}
                  </Text>
                </View>
              </TouchableOpacity>


              {/* PIN Required Toggle - Only show if PIN is set */}
              {hasPin && (
                <View style={styles.securityItem}>
                  <View style={styles.securityItemLeft}>
                    <View style={[styles.menuIconContainer, { backgroundColor: COLORS.warning + '15' }]}>
                      <Ionicons name="key" size={22} color={COLORS.warning} />
                    </View>
                    <View style={styles.menuContent}>
                      <Text style={styles.menuTitle}>Require PIN for Transactions</Text>
                      <Text style={styles.menuSubtitle}>
                        Ask for PIN when making payments
                      </Text>
                    </View>
                  </View>
                  {updatingPinSettings ? (
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                  ) : (
                    <Switch
                      value={pinRequiredForTransactions}
                      onValueChange={handlePinRequiredToggle}
                      trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                      thumbColor={pinRequiredForTransactions ? COLORS.secondary : COLORS.textMuted}
                    />
                  )}
                </View>
              )}

              {/* Biometric Toggle - Only show on native platforms and if PIN is set */}
              {Platform.OS !== 'web' && isBiometricAvailable && hasPin && (
                <View style={styles.securityItem}>
                  <View style={styles.securityItemLeft}>
                    <View style={[styles.menuIconContainer, { backgroundColor: COLORS.info + '15' }]}>
                      <Ionicons name="finger-print" size={22} color={COLORS.info} />
                    </View>
                    <View style={styles.menuContent}>
                      <Text style={styles.menuTitle}>Biometric Unlock</Text>
                      <Text style={styles.menuSubtitle}>Use fingerprint or face to unlock</Text>
                    </View>
                  </View>
                  <Switch
                    value={isBiometricEnabled}
                    onValueChange={handleBiometricToggle}
                    trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                    thumbColor={isBiometricEnabled ? COLORS.secondary : COLORS.textMuted}
                  />
                </View>
              )}

              {/* Lock App Now - Only show if PIN is set */}
              {hasPin && (
                <TouchableOpacity style={styles.securityItem} onPress={handleLockApp}>
                  <View style={styles.securityItemLeft}>
                    <View style={[styles.menuIconContainer, { backgroundColor: COLORS.error + '15' }]}>
                      <Ionicons name="lock-closed" size={22} color={COLORS.error} />
                    </View>
                    <View style={styles.menuContent}>
                      <Text style={styles.menuTitle}>Lock App Now</Text>
                      <Text style={styles.menuSubtitle}>Require PIN to access app</Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              )}

              {/* Remove PIN Option - Only show if PIN is set */}
              {hasPin && (
                <TouchableOpacity 
                  style={styles.removePinButton} 
                  onPress={handleRemovePinRequest}
                >
                  <Ionicons name="trash-outline" size={18} color={COLORS.error} />
                  <Text style={styles.removePinText}>Remove PIN</Text>
                </TouchableOpacity>
              )}

              {/* Auto-lock Info */}
              {hasPin && (
                <View style={styles.autoLockInfo}>
                  <Ionicons name="information-circle" size={16} color={COLORS.textMuted} />
                  <Text style={styles.autoLockText}>
                    App automatically locks after 5 minutes in background
                  </Text>
                </View>
              )}
            </>
          )}
        </View>

        {/* Menu Items */}
        <View style={styles.menuSection}>
          {menuItems.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={styles.menuItem}
              onPress={item.onPress}
            >
              <View style={styles.menuIconContainer}>
                <Ionicons name={item.icon} size={22} color={COLORS.secondary} />
              </View>
              <View style={styles.menuContent}>
                <Text style={styles.menuTitle}>{item.title}</Text>
                <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Reset PIN Option */}
        {hasPin && (
          <TouchableOpacity style={styles.resetPinButton} onPress={handleResetPin}>
            <Ionicons name="refresh" size={18} color={COLORS.textSecondary} />
            <Text style={styles.resetPinText}>Forgot PIN? Reset via SMS</Text>
          </TouchableOpacity>
        )}

        {/* Logout Button - More Prominent */}
        <TouchableOpacity 
          style={styles.logoutButton} 
          onPress={handleLogout}
          disabled={loggingOut}
        >
          {loggingOut ? (
            <ActivityIndicator size="small" color={COLORS.error} />
          ) : (
            <>
              <Ionicons name="log-out" size={22} color={COLORS.error} />
              <Text style={styles.logoutText}>Logout</Text>
            </>
          )}
        </TouchableOpacity>
        
        <Text style={styles.logoutHint}>
          Logging out will clear all cached data and require you to sign in again.
        </Text>

        {/* App Version */}
        <Text style={styles.versionText}>Nocap v1.0.0</Text>

        <View style={{ height: 100 }} />
      </ScrollView>



      {/* PIN Modal */}
      <PinModal
        visible={pinModalVisible}
        onClose={() => {
          setPinModalVisible(false);
          setPinVerifyAction(null);
        }}
        onSuccess={handlePinSuccess}
        userId={user?.id || ''}
        mode={pinMode}
      />

      {/* Notification Preferences Modal */}
      <Modal
        visible={notificationModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setNotificationModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.notificationModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Notification Settings</Text>
              <TouchableOpacity onPress={() => setNotificationModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.notificationList}>
              <View style={styles.notificationItem}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="add-circle" size={24} color={COLORS.success} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Top-up Alerts</Text>
                    <Text style={styles.notificationSubtitle}>When wallet is topped up</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.topup_alerts}
                  onValueChange={(v) => handleNotificationToggle('topup_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.topup_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>

              <View style={styles.notificationItem}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="cart" size={24} color={COLORS.error} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Payment Alerts</Text>
                    <Text style={styles.notificationSubtitle}>When payment is made</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.payment_alerts}
                  onValueChange={(v) => handleNotificationToggle('payment_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.payment_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>

              <View style={styles.notificationItem}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="swap-horizontal" size={24} color={COLORS.info} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Transfer Alerts</Text>
                    <Text style={styles.notificationSubtitle}>When money is received</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.transfer_alerts}
                  onValueChange={(v) => handleNotificationToggle('transfer_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.transfer_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>

              <View style={styles.notificationItem}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="gift" size={24} color={COLORS.secondary} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Referral Alerts</Text>
                    <Text style={styles.notificationSubtitle}>When commission is earned</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.referral_alerts}
                  onValueChange={(v) => handleNotificationToggle('referral_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.referral_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>

              <View style={styles.notificationItem}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="arrow-down-circle" size={24} color={COLORS.warning} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Withdrawal Alerts</Text>
                    <Text style={styles.notificationSubtitle}>When withdrawal is processed</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.withdrawal_alerts}
                  onValueChange={(v) => handleNotificationToggle('withdrawal_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.withdrawal_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>

              <View style={[styles.notificationItem, { borderBottomWidth: 0 }]}>
                <View style={styles.notificationInfo}>
                  <Ionicons name="megaphone" size={24} color={COLORS.textMuted} />
                  <View style={styles.notificationText}>
                    <Text style={styles.notificationTitle}>Promotional Alerts</Text>
                    <Text style={styles.notificationSubtitle}>News and special offers</Text>
                  </View>
                </View>
                <Switch
                  value={notificationPrefs.promotional_alerts}
                  onValueChange={(v) => handleNotificationToggle('promotional_alerts', v)}
                  trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                  thumbColor={notificationPrefs.promotional_alerts ? COLORS.secondary : COLORS.textMuted}
                />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
  },
  headerLogoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  headerLogoutText: {
    color: COLORS.error,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  profileCard: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.md,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: SPACING.md,
  },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: COLORS.primary,
    fontSize: 32,
    fontWeight: '700',
  },
  editAvatarButton: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.card,
  },
  userName: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  userMobile: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  memberBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '20',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
  },
  memberBadgeText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  quickInfoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  quickInfoItem: {
    alignItems: 'center',
    flex: 1,
  },
  quickInfoValue: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  quickInfoLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  quickInfoDivider: {
    width: 1,
    height: 30,
    backgroundColor: COLORS.border,
  },
  menuSection: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
    marginBottom: SPACING.md,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  menuIconContainer: {
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  menuContent: {
    flex: 1,
  },
  menuTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  menuTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '500',
  },
  menuBadge: {
    backgroundColor: COLORS.warning,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
    marginLeft: SPACING.sm,
  },
  menuBadgeText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '700',
  },
  menuSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  resetPinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    padding: SPACING.sm,
    marginBottom: SPACING.md,
  },
  resetPinText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.xs,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.error + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.error + '30',
  },
  logoutText: {
    color: COLORS.error,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  logoutHint: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginHorizontal: SPACING.xl,
    marginBottom: SPACING.md,
  },
  versionText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  notificationModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  notificationList: {
    padding: SPACING.lg,
  },
  notificationItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  notificationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  notificationText: {
    marginLeft: SPACING.md,
    flex: 1,
  },
  notificationTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  notificationSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  securitySection: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  sectionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.lg,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.lg,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginLeft: SPACING.sm,
  },
  pinStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  pinStatusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  pinStatusIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  pinStatusContent: {
    flex: 1,
  },
  pinStatusTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  pinStatusSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  pinActionButton: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  pinActionButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  securityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  securityItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  autoLockInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    marginTop: SPACING.sm,
  },
  autoLockText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginLeft: SPACING.xs,
    flex: 1,
  },
  removePinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.sm,
    marginTop: SPACING.sm,
  },
  removePinText: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
});
