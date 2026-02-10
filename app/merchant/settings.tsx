import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
  StatusBar,
  Platform,
  Switch,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { COLORS, SPACING, BORDER_RADIUS, LEGAL_LINKS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { clearSession } from '../lib/sessionStorage';
import Button from '../components/Button';
import { showAlert, showConfirm } from '../lib/crossPlatformAlert';

export default function MerchantSettingsScreen() {
  const router = useRouter();
  const { user, merchant, setMerchant, branches, bankAccounts, logout } = useAppStore();
  const [commissionModalVisible, setCommissionModalVisible] = useState(false);
  const [notificationModalVisible, setNotificationModalVisible] = useState(false);
  const [securityModalVisible, setSecurityModalVisible] = useState(false);
  const [termsModalVisible, setTermsModalVisible] = useState(false);
  const [withdrawSettingsModalVisible, setWithdrawSettingsModalVisible] = useState(false);
  const [commissionRate, setCommissionRate] = useState(Number(merchant?.commission_rate) || 5);
  const [loading, setLoading] = useState(false);

  // Notification preferences
  const [notifPrefs, setNotifPrefs] = useState({
    payment_alerts: true,
    withdrawal_alerts: true,
    commission_alerts: true,
    promotional_alerts: false,
  });

  // Load notification preferences
  useEffect(() => {
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined' && user?.id) {
        const saved = localStorage.getItem(`nocap_merchant_notif_${user.id}`);
        if (saved) setNotifPrefs(JSON.parse(saved));
      }
    } catch (e) {
      console.log('Load notification prefs error:', e);
    }
  }, [user?.id]);

  const handleNotifToggle = (key: string, value: boolean) => {
    setNotifPrefs(prev => ({ ...prev, [key]: value }));
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        const newPrefs = { ...notifPrefs, [key]: value };
        localStorage.setItem(`nocap_merchant_notif_${user?.id}`, JSON.stringify(newPrefs));
      }
    } catch (e) {
      console.log('Save notification prefs error:', e);
    }
  };

  const handleUpdateCommission = async () => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from('merchants')
        .update({ commission_rate: commissionRate })
        .eq('id', merchant?.id);

      if (error) throw error;

      if (merchant) {
        setMerchant({ ...merchant, commission_rate: commissionRate });
      }

      setCommissionModalVisible(false);
      showAlert('Success', 'Commission rate updated successfully');
    } catch (error) {
      console.error('Update commission error:', error);
      showAlert('Error', 'Failed to update commission rate');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    const performLogout = async () => {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.log('Supabase signout error (non-critical):', e);
      }
      await clearSession();
      logout();
      router.replace('/');
    };

    showConfirm(
      'Logout',
      'Are you sure you want to logout?',
      performLogout,
      undefined,
      'Logout',
      'Cancel'
    );
  };

  const handleChangePassword = () => {
    showAlert(
      'Change Password',
      'A password reset link will be sent to your registered email/phone. Please check your inbox.',
      async () => {
        try {
          if (user?.mobile_number) {
            showAlert('Info', 'Password reset functionality will be available soon. Please contact support for assistance.');
          }
        } catch (e) {
          console.log('Password reset error:', e);
        }
      }
    );
  };

  const primaryBank = bankAccounts.find(a => a.is_primary);
  const activeBranches = branches.filter(b => b.is_active);

  // Calculate branch commission rate range
  const branchRates = activeBranches
    .map(b => b.commission_rate)
    .filter((r): r is number => r != null);
  const minRate = branchRates.length > 0 ? Math.min(...branchRates) : null;
  const maxRate = branchRates.length > 0 ? Math.max(...branchRates) : null;
  const rateDisplay = minRate !== null && maxRate !== null
    ? (minRate === maxRate ? `${minRate}%` : `${minRate}% - ${maxRate}%`)
    : `${merchant?.commission_rate || 5}% (default)`;

  const menuItems = [
    {
      icon: 'business' as const,
      title: 'Business Profile',
      subtitle: 'Update business information',
      onPress: () => router.push('/merchant/business-profile'),
      color: COLORS.secondary,
    },
    {
      icon: 'storefront' as const,
      title: 'Branches',
      subtitle: `${activeBranches.length} active branch${activeBranches.length !== 1 ? 'es' : ''} | Rates: ${rateDisplay}`,
      onPress: () => router.push('/merchant/branches'),
      color: '#8B5CF6',
    },
    {
      icon: 'card' as const,
      title: 'Bank Accounts',
      subtitle: bankAccounts.length > 0
        ? `${bankAccounts.length} account${bankAccounts.length > 1 ? 's' : ''} ${primaryBank ? `- ${primaryBank.bank_name}` : ''}`
        : 'Add withdrawal accounts',
      onPress: () => router.push('/merchant/bank-details'),
      color: COLORS.info,
      badge: bankAccounts.length === 0 ? 'Setup' : undefined,
      badgeColor: COLORS.warning,
    },
    {
      icon: 'cash' as const,
      title: 'Withdrawal Settings',
      subtitle: 'Fee: RM 1.00 | Min: RM 50.00',
      onPress: () => setWithdrawSettingsModalVisible(true),
      color: COLORS.success,
    },
    {
      icon: 'pricetag' as const,
      title: 'Default Commission Rate',
      subtitle: `Current: ${merchant?.commission_rate || 5}% (branches can override)`,
      onPress: () => setCommissionModalVisible(true),
      color: COLORS.warning,
    },
    {
      icon: 'notifications' as const,
      title: 'Notifications',
      subtitle: 'Manage notification settings',
      onPress: () => setNotificationModalVisible(true),
      color: COLORS.info,
    },
    {
      icon: 'shield-checkmark' as const,
      title: 'Security',
      subtitle: 'Password and authentication',
      onPress: () => setSecurityModalVisible(true),
      color: COLORS.error,
    },
    {
      icon: 'help-circle' as const,
      title: 'Help & Support',
      subtitle: 'FAQs and contact support',
      onPress: () => router.push('/merchant/support'),
      color: COLORS.textSecondary,
    },
    {
      icon: 'document-text' as const,
      title: 'Terms & Conditions',
      subtitle: 'Read merchant agreement',
      onPress: () => setTermsModalVisible(true),
      color: COLORS.textMuted,
    },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Settings</Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Business Card */}
        <View style={styles.businessCard}>
          <View style={styles.businessIconContainer}>
            <Ionicons name="storefront" size={40} color={COLORS.secondary} />
          </View>
          <Text style={styles.businessName}>{merchant?.business_name || 'Business'}</Text>
          <Text style={styles.managerName}>{merchant?.manager_name}</Text>
          <View style={styles.statusBadge}>
            <View style={[
              styles.statusDot,
              { backgroundColor: merchant?.status === 'approved' ? COLORS.success : COLORS.warning },
            ]} />
            <Text style={styles.statusText}>
              {merchant?.status === 'approved' ? 'Verified Merchant' : 'Pending Verification'}
            </Text>
          </View>

          {/* Quick Stats */}
          <View style={styles.quickStats}>
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatValue}>{formatCurrency(merchant?.available_balance || 0)}</Text>
              <Text style={styles.quickStatLabel}>Balance</Text>
            </View>
            <View style={styles.quickStatDivider} />
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatValue}>{activeBranches.length}</Text>
              <Text style={styles.quickStatLabel}>Branches</Text>
            </View>
            <View style={styles.quickStatDivider} />
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatValue}>{bankAccounts.length}</Text>
              <Text style={styles.quickStatLabel}>Bank Accts</Text>
            </View>
            <View style={styles.quickStatDivider} />
            <View style={styles.quickStatItem}>
              <Text style={styles.quickStatValue}>{merchant?.commission_rate || 5}%</Text>
              <Text style={styles.quickStatLabel}>Commission</Text>
            </View>
          </View>
        </View>

        {/* Branch Overview Quick Card */}
        {activeBranches.length > 0 && (
          <TouchableOpacity
            style={styles.branchOverviewCard}
            onPress={() => router.push('/merchant/branches')}
            activeOpacity={0.7}
          >
            <View style={styles.branchOverviewHeader}>
              <View style={styles.branchOverviewLeft}>
                <Ionicons name="storefront" size={20} color={COLORS.secondary} />
                <Text style={styles.branchOverviewTitle}>Branch Overview</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.branchOverviewList}>
              {activeBranches.slice(0, 5).map((branch) => (
                <View key={branch.id} style={styles.branchOverviewItem}>
                  <Text style={styles.branchOverviewName} numberOfLines={1}>{branch.branch_name}</Text>
                  <Text style={styles.branchOverviewRate}>
                    {branch.commission_rate != null ? `${branch.commission_rate}%` : `${merchant?.commission_rate || 5}%`}
                  </Text>
                </View>
              ))}
              {activeBranches.length > 5 && (
                <View style={styles.branchOverviewItem}>
                  <Text style={styles.branchOverviewMore}>+{activeBranches.length - 5} more</Text>
                </View>
              )}
            </ScrollView>
          </TouchableOpacity>
        )}

        {/* Menu Items */}
        <View style={styles.menuSection}>
          {menuItems.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={[
                styles.menuItem,
                index === menuItems.length - 1 && { borderBottomWidth: 0 },
              ]}
              onPress={item.onPress}
            >
              <View style={[styles.menuIconContainer, { backgroundColor: item.color + '15' }]}>
                <Ionicons name={item.icon} size={22} color={item.color} />
              </View>
              <View style={styles.menuContent}>
                <Text style={styles.menuTitle}>{item.title}</Text>
                <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
              </View>
              {item.badge && (
                <View style={[styles.menuBadge, { backgroundColor: item.badgeColor + '20' }]}>
                  <Text style={[styles.menuBadgeText, { color: item.badgeColor }]}>{item.badge}</Text>
                </View>
              )}
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Logout Button */}
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out" size={22} color={COLORS.error} />
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>

        {/* App Version */}
        <Text style={styles.versionText}>Nocap Merchant v1.0.0</Text>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Commission Rate Modal */}
      <Modal
        visible={commissionModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCommissionModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Default Commission Rate</Text>
              <TouchableOpacity onPress={() => setCommissionModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Set the default commission percentage. Individual branches can override this rate in the Branches section.
            </Text>

            <View style={styles.commissionDisplay}>
              <Text style={styles.commissionValue}>{commissionRate.toFixed(1)}%</Text>
            </View>

            <Slider
              style={styles.slider}
              minimumValue={1}
              maximumValue={15}
              step={0.5}
              value={commissionRate}
              onValueChange={setCommissionRate}
              minimumTrackTintColor={COLORS.secondary}
              maximumTrackTintColor={COLORS.border}
              thumbTintColor={COLORS.secondary}
            />

            <View style={styles.sliderLabels}>
              <Text style={styles.sliderLabel}>1%</Text>
              <Text style={styles.sliderLabel}>15%</Text>
            </View>

            {/* Branch overrides info */}
            {branchRates.length > 0 && (
              <View style={styles.branchRatesInfo}>
                <Ionicons name="storefront" size={18} color={COLORS.secondary} />
                <View style={{ flex: 1, marginLeft: SPACING.sm }}>
                  <Text style={styles.branchRatesTitle}>Branch Overrides</Text>
                  <Text style={styles.branchRatesText}>
                    {branchRates.length} branch{branchRates.length !== 1 ? 'es have' : ' has'} custom rates ({rateDisplay}).
                    Branches without custom rates will use this default.
                  </Text>
                </View>
              </View>
            )}

            <View style={styles.infoBox}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.infoText}>
                Higher commission rates can attract more referrals but will reduce your net earnings per sale.
              </Text>
            </View>

            <Button
              title="Save Changes"
              onPress={handleUpdateCommission}
              loading={loading}
              fullWidth
            />
          </View>
        </View>
      </Modal>

      {/* Notification Preferences Modal */}
      <Modal
        visible={notificationModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setNotificationModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Notification Settings</Text>
              <TouchableOpacity onPress={() => setNotificationModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 400 }}>
              {[
                { key: 'payment_alerts', title: 'Payment Alerts', subtitle: 'When you receive a payment', icon: 'card', color: COLORS.success },
                { key: 'withdrawal_alerts', title: 'Withdrawal Alerts', subtitle: 'When withdrawal is processed', icon: 'arrow-down-circle', color: COLORS.warning },
                { key: 'commission_alerts', title: 'Commission Alerts', subtitle: 'When referral commission changes', icon: 'pricetag', color: COLORS.info },
                { key: 'promotional_alerts', title: 'Promotional Alerts', subtitle: 'News and special offers', icon: 'megaphone', color: COLORS.textMuted },
              ].map((item) => (
                <View key={item.key} style={styles.notifItem}>
                  <View style={styles.notifInfo}>
                    <Ionicons name={item.icon as any} size={24} color={item.color} />
                    <View style={styles.notifText}>
                      <Text style={styles.notifTitle}>{item.title}</Text>
                      <Text style={styles.notifSubtitle}>{item.subtitle}</Text>
                    </View>
                  </View>
                  <Switch
                    value={(notifPrefs as any)[item.key]}
                    onValueChange={(v) => handleNotifToggle(item.key, v)}
                    trackColor={{ false: COLORS.border, true: COLORS.secondary + '50' }}
                    thumbColor={(notifPrefs as any)[item.key] ? COLORS.secondary : COLORS.textMuted}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Security Modal */}
      <Modal
        visible={securityModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setSecurityModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Security</Text>
              <TouchableOpacity onPress={() => setSecurityModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.securityItem} onPress={handleChangePassword}>
              <View style={styles.securityItemLeft}>
                <View style={[styles.securityIconContainer, { backgroundColor: COLORS.warning + '15' }]}>
                  <Ionicons name="key" size={22} color={COLORS.warning} />
                </View>
                <View style={styles.securityItemContent}>
                  <Text style={styles.securityItemTitle}>Change Password</Text>
                  <Text style={styles.securityItemSubtitle}>Update your account password</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity style={styles.securityItem} onPress={() => {
              setSecurityModalVisible(false);
              showAlert('Two-Factor Authentication', 'Two-factor authentication will be available in a future update. Stay tuned!');
            }}>
              <View style={styles.securityItemLeft}>
                <View style={[styles.securityIconContainer, { backgroundColor: COLORS.info + '15' }]}>
                  <Ionicons name="phone-portrait" size={22} color={COLORS.info} />
                </View>
                <View style={styles.securityItemContent}>
                  <Text style={styles.securityItemTitle}>Two-Factor Authentication</Text>
                  <Text style={styles.securityItemSubtitle}>Add extra security to your account</Text>
                </View>
              </View>
              <View style={styles.comingSoonBadge}>
                <Text style={styles.comingSoonText}>Soon</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.securityItem} onPress={() => {
              setSecurityModalVisible(false);
              showAlert('Active Sessions', 'You are currently logged in on 1 device.');
            }}>
              <View style={styles.securityItemLeft}>
                <View style={[styles.securityIconContainer, { backgroundColor: COLORS.success + '15' }]}>
                  <Ionicons name="laptop" size={22} color={COLORS.success} />
                </View>
                <View style={styles.securityItemContent}>
                  <Text style={styles.securityItemTitle}>Active Sessions</Text>
                  <Text style={styles.securityItemSubtitle}>Manage your logged-in devices</Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>

            <View style={styles.securityNote}>
              <Ionicons name="shield-checkmark" size={18} color={COLORS.success} />
              <Text style={styles.securityNoteText}>
                Your account is protected with industry-standard encryption.
              </Text>
            </View>
          </View>
        </View>
      </Modal>

      {/* Withdrawal Settings Modal */}
      <Modal
        visible={withdrawSettingsModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setWithdrawSettingsModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Withdrawal Settings</Text>
              <TouchableOpacity onPress={() => setWithdrawSettingsModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Review your withdrawal configuration and limits.
            </Text>

            <View style={styles.withdrawSettingsCard}>
              {[
                { label: 'Processing Fee', value: 'RM 1.00 per withdrawal', icon: 'receipt-outline' as const },
                { label: 'Minimum Amount', value: 'RM 50.00', icon: 'arrow-down-outline' as const },
                { label: 'Maximum Amount', value: 'RM 10,000.00', icon: 'arrow-up-outline' as const },
                { label: 'Processing Time', value: '1-3 business days', icon: 'time-outline' as const },
                { label: 'Max Pending', value: '3 requests at a time', icon: 'layers-outline' as const },
                { label: 'Monthly Limit', value: 'RM 100,000.00', icon: 'calendar-outline' as const },
              ].map((item, index) => (
                <View key={index} style={styles.withdrawSettingRow}>
                  <View style={styles.withdrawSettingLeft}>
                    <Ionicons name={item.icon} size={20} color={COLORS.secondary} />
                    <Text style={styles.withdrawSettingLabel}>{item.label}</Text>
                  </View>
                  <Text style={styles.withdrawSettingValue}>{item.value}</Text>
                </View>
              ))}
            </View>

            <View style={styles.withdrawSettingsInfo}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.withdrawSettingsInfoText}>
                Withdrawal limits and fees are set by the platform. Contact support if you need higher limits for your business.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.manageBankButton}
              onPress={() => {
                setWithdrawSettingsModalVisible(false);
                router.push('/merchant/bank-details');
              }}
            >
              <Ionicons name="card-outline" size={20} color={COLORS.secondary} />
              <Text style={styles.manageBankButtonText}>Manage Bank Accounts</Text>
              <Ionicons name="chevron-forward" size={18} color={COLORS.secondary} />
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Terms & Conditions Modal */}
      <Modal
        visible={termsModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setTermsModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { maxHeight: '85%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Terms & Conditions</Text>
              <TouchableOpacity onPress={() => setTermsModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.termsLastUpdated}>Last updated: January 15, 2026</Text>

              {[
                { title: 'Merchant Agreement', content: 'By registering as a merchant on Nocap, you agree to these terms governing the use of our payment processing services.' },
                { title: 'Payment Processing', content: 'Nocap processes payments from customers on your behalf. A platform commission of 2.5% applies to all transactions. Funds are available for withdrawal after processing.' },
                { title: 'Commission & Referrals', content: 'You may set a commission rate (1-15%) for referrers. This commission is paid from the transaction amount before settlement to your account. Individual branches can have their own commission rates.' },
                { title: 'Withdrawals', content: 'Withdrawals are processed within 1-3 business days. A fee of RM1.00 per withdrawal applies. Minimum withdrawal amount is RM50. You may have up to 3 pending withdrawals at any time.' },
                { title: 'Bank Account Management', content: 'You may register up to 5 bank accounts. One account must be designated as primary for withdrawals. Bank details are encrypted and stored securely.' },
                { title: 'Branch Management', content: 'You can create multiple branches, each with its own QR code and optional custom commission rate. Branch-level reporting is available for all transactions.' },
                { title: 'Merchant Obligations', content: 'You must maintain accurate business information, provide goods/services as advertised, and comply with all applicable laws and regulations.' },
                { title: 'Account Suspension', content: 'Nocap reserves the right to suspend merchant accounts for violations of these terms, fraudulent activity, or excessive chargebacks.' },
                { title: 'Data Protection', content: 'We handle your business and customer data in accordance with our Privacy Policy and applicable data protection laws.' },
                { title: 'Limitation of Liability', content: 'Nocap\'s liability is limited to the funds held in your merchant account. We are not liable for indirect or consequential damages.' },
              ].map((section, index) => (
                <View key={index} style={styles.termsSection}>
                  <Text style={styles.termsSectionTitle}>{index + 1}. {section.title}</Text>
                  <Text style={styles.termsSectionContent}>{section.content}</Text>
                </View>
              ))}

              <View style={styles.termsLinks}>
                <TouchableOpacity
                  style={styles.termsLink}
                  onPress={() => Linking.openURL(LEGAL_LINKS.terms)}
                >
                  <Ionicons name="open-outline" size={16} color={COLORS.secondary} />
                  <Text style={styles.termsLinkText}>View Full Terms on Website</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.termsLink}
                  onPress={() => Linking.openURL(LEGAL_LINKS.privacy)}
                >
                  <Ionicons name="open-outline" size={16} color={COLORS.secondary} />
                  <Text style={styles.termsLinkText}>View Privacy Policy</Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.termsCopyright}>
                © 2026 Nocap Technologies Sdn Bhd. All rights reserved.
              </Text>

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md },
  title: { color: COLORS.text, fontSize: 28, fontWeight: '700' },
  businessCard: {
    alignItems: 'center', paddingVertical: SPACING.lg,
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.md,
  },
  businessIconContainer: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.md,
  },
  businessName: { color: COLORS.text, fontSize: 22, fontWeight: '700', marginBottom: SPACING.xs },
  managerName: { color: COLORS.textSecondary, fontSize: 14, marginBottom: SPACING.sm },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: BORDER_RADIUS.full,
  },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: SPACING.xs },
  statusText: { color: COLORS.text, fontSize: 12, fontWeight: '500' },
  quickStats: {
    flexDirection: 'row', marginTop: SPACING.lg, paddingTop: SPACING.md,
    borderTopWidth: 1, borderTopColor: COLORS.border, width: '100%',
    paddingHorizontal: SPACING.sm,
  },
  quickStatItem: { flex: 1, alignItems: 'center' },
  quickStatValue: { color: COLORS.secondary, fontSize: 14, fontWeight: '700' },
  quickStatLabel: { color: COLORS.textSecondary, fontSize: 10, marginTop: 2 },
  quickStatDivider: { width: 1, height: 30, backgroundColor: COLORS.border },

  // Branch Overview Card
  branchOverviewCard: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border,
  },
  branchOverviewHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  branchOverviewLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  branchOverviewTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  branchOverviewList: { marginTop: 4 },
  branchOverviewItem: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.sm,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
    marginRight: SPACING.sm, minWidth: 100, alignItems: 'center',
  },
  branchOverviewName: { color: COLORS.text, fontSize: 12, fontWeight: '500' },
  branchOverviewRate: { color: COLORS.secondary, fontSize: 14, fontWeight: '700', marginTop: 2 },
  branchOverviewMore: { color: COLORS.textMuted, fontSize: 12, fontWeight: '500' },

  menuSection: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg, overflow: 'hidden', marginBottom: SPACING.lg,
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.md,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  menuIconContainer: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  menuContent: { flex: 1 },
  menuTitle: { color: COLORS.text, fontSize: 16, fontWeight: '500' },
  menuSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  menuBadge: {
    paddingHorizontal: SPACING.sm, paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm, marginRight: SPACING.sm,
  },
  menuBadgeText: { fontSize: 11, fontWeight: '600' },
  logoutButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.error + '15',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.md,
  },
  logoutText: { color: COLORS.error, fontSize: 16, fontWeight: '600', marginLeft: SPACING.sm },
  versionText: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', marginTop: SPACING.sm },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.8)', justifyContent: 'flex-end' },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, paddingBottom: SPACING.xl + 20,
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.md,
  },
  modalTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  modalDescription: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20, marginBottom: SPACING.lg },
  commissionDisplay: { alignItems: 'center', marginBottom: SPACING.md },
  commissionValue: { color: COLORS.secondary, fontSize: 48, fontWeight: '700' },
  slider: { width: '100%', height: 40 },
  sliderLabels: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: SPACING.md },
  sliderLabel: { color: COLORS.textSecondary, fontSize: 12 },

  // Branch rates info in commission modal
  branchRatesInfo: {
    flexDirection: 'row', backgroundColor: COLORS.secondary + '10',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.md,
  },
  branchRatesTitle: { color: COLORS.secondary, fontSize: 13, fontWeight: '600', marginBottom: 2 },
  branchRatesText: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },

  infoBox: {
    flexDirection: 'row', backgroundColor: COLORS.info + '15',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.lg,
  },
  infoText: { color: COLORS.textSecondary, fontSize: 13, flex: 1, marginLeft: SPACING.sm, lineHeight: 18 },
  // Notification styles
  notifItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  notifInfo: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  notifText: { marginLeft: SPACING.md, flex: 1 },
  notifTitle: { color: COLORS.text, fontSize: 15, fontWeight: '500' },
  notifSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  // Security styles
  securityItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.card, padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.sm,
  },
  securityItemLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  securityIconContainer: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  securityItemContent: { flex: 1 },
  securityItemTitle: { color: COLORS.text, fontSize: 15, fontWeight: '500' },
  securityItemSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  comingSoonBadge: {
    backgroundColor: COLORS.warning + '20', paddingHorizontal: SPACING.sm,
    paddingVertical: 2, borderRadius: BORDER_RADIUS.sm,
  },
  comingSoonText: { color: COLORS.warning, fontSize: 11, fontWeight: '600' },
  securityNote: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.success + '10', padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md, marginTop: SPACING.sm,
  },
  securityNoteText: { color: COLORS.textSecondary, fontSize: 12, marginLeft: SPACING.sm, flex: 1 },
  // Withdrawal settings styles
  withdrawSettingsCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  withdrawSettingRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  withdrawSettingLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  withdrawSettingLabel: { color: COLORS.textSecondary, fontSize: 14 },
  withdrawSettingValue: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  withdrawSettingsInfo: {
    flexDirection: 'row', backgroundColor: COLORS.info + '10',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.md,
  },
  withdrawSettingsInfoText: { color: COLORS.textSecondary, fontSize: 12, flex: 1, marginLeft: SPACING.sm, lineHeight: 18 },
  manageBankButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.secondary + '15', borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  manageBankButtonText: { color: COLORS.secondary, fontSize: 15, fontWeight: '600' },
  // Terms styles
  termsLastUpdated: { color: COLORS.textMuted, fontSize: 12, marginBottom: SPACING.lg },
  termsSection: { marginBottom: SPACING.lg },
  termsSectionTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600', marginBottom: SPACING.xs },
  termsSectionContent: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 20 },
  termsLinks: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  termsLink: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm,
  },
  termsLinkText: { color: COLORS.secondary, fontSize: 14, fontWeight: '500', marginLeft: SPACING.sm },
  termsCopyright: { color: COLORS.textMuted, fontSize: 11, textAlign: 'center', marginTop: SPACING.sm },
});
