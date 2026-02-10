import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  Dimensions,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase, runDiagnostics, DiagnosticsResult, ConnectionTestResult } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { createWalletForNewUser } from '../lib/walletUtils';
import { showAlert, showConfirm } from '../lib/crossPlatformAlert';

const { width } = Dimensions.get('window');


export default function AdminDashboardScreen() {
  const router = useRouter();
  const { user, setPlatformCommissionRate } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [creatingTestUser, setCreatingTestUser] = useState(false);
  const [testUserExists, setTestUserExists] = useState(false);
  const [adminUserExists, setAdminUserExists] = useState(false);
  const [runningDiagnostics, setRunningDiagnostics] = useState(false);
  const [diagnosticsResult, setDiagnosticsResult] = useState<DiagnosticsResult | null>(null);
  const [stats, setStats] = useState({
    totalMembers: 0,
    totalMerchants: 0,
    pendingMerchants: 0,
    pendingWithdrawals: 0,
    totalTransactions: 0,
    totalVolume: 0,
    platformEarnings: 0,
    commissionRate: 2.5,
  });


  const checkTestUserExists = async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id')
        .eq('referral_code', 'TEST123')
        .maybeSingle();
      
      if (error) {
        console.log('Check test user error:', error);
        setTestUserExists(false);
        return;
      }
      
      setTestUserExists(!!data);
    } catch (error) {
      console.log('Check test user exception:', error);
      setTestUserExists(false);
    }
  };

  const checkAdminUserExists = async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id')
        .eq('mobile_number', '0123456789')
        .eq('role', 'admin')
        .maybeSingle();
      
      if (error) {
        console.log('Check admin user error:', error);
        setAdminUserExists(false);
        return;
      }
      
      setAdminUserExists(!!data);
    } catch (error) {
      console.log('Check admin user exception:', error);
      setAdminUserExists(false);
    }
  };

  const fetchStats = async () => {
    try {
      // Check if test users exist
      await checkTestUserExists();
      await checkAdminUserExists();

      // Get member count
      const { count: memberCount } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'member');

      // Get merchant counts
      const { count: merchantCount } = await supabase
        .from('merchants')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'approved');

      const { count: pendingMerchantCount } = await supabase
        .from('merchants')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');

      // Get pending withdrawals
      const { count: pendingWithdrawalCount } = await supabase
        .from('withdrawal_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');

      // Get transaction stats
      const { data: txData } = await supabase
        .from('transactions')
        .select('amount, platform_commission')
        .eq('transaction_type', 'payment')
        .eq('status', 'completed');

      let totalVolume = 0;
      let platformEarnings = 0;
      if (txData) {
        txData.forEach((tx) => {
          totalVolume += tx.amount || 0;
          platformEarnings += tx.platform_commission || 0;
        });
      }

      // Get platform commission rate
      const { data: settingsData } = await supabase
        .from('platform_settings')
        .select('setting_value')
        .eq('setting_key', 'platform_commission_rate')
        .single();

      const commissionRate = settingsData ? parseFloat(settingsData.setting_value) : 2.5;
      setPlatformCommissionRate(commissionRate);

      setStats({
        totalMembers: memberCount || 0,
        totalMerchants: merchantCount || 0,
        pendingMerchants: pendingMerchantCount || 0,
        pendingWithdrawals: pendingWithdrawalCount || 0,
        totalTransactions: txData?.length || 0,
        totalVolume,
        platformEarnings,
        commissionRate,
      });
    } catch (error) {
      console.error('Fetch stats error:', error);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchStats();
    setRefreshing(false);
  };
  // Create admin test user with credentials 0123456789 / admin123
  // Uses edge function for bcrypt password hashing
  const createAdminTestUser = async () => {
    console.log('=== CREATE ADMIN TEST USER BUTTON PRESSED ===');
    setCreatingTestUser(true);
    
    try {
      // Check if admin user already exists
      const { data: existingUser, error: checkError } = await supabase
        .from('users')
        .select('id, mobile_number, role')
        .eq('mobile_number', '0123456789')
        .eq('role', 'admin')
        .maybeSingle();

      if (existingUser) {
        showAlert(
          'Admin User Exists',
          'An admin test user already exists.\n\nCredentials:\nMobile: 0123456789\nPassword: admin123'
        );
        setAdminUserExists(true);
        setCreatingTestUser(false);
        return;
      }

      // Create admin user via edge function (with bcrypt password hashing)
      const { data: registerResult, error: registerError } = await supabase.functions.invoke('user-login', {
        body: {
          action: 'register',
          mobile_number: '0123456789',
          password: 'admin123',
          full_name: 'Admin User',
          role: 'admin',
        },
      });

      if (registerError) {
        console.error('Create admin user error:', registerError);
        showAlert('Error', `Failed to create admin user: ${registerError.message}`);
        setCreatingTestUser(false);
        return;
      }

      if (!registerResult?.success) {
        console.error('Create admin user failed:', registerResult?.error);
        showAlert('Error', `Failed to create admin user: ${registerResult?.error || 'Unknown error'}`);
        setCreatingTestUser(false);
        return;
      }

      // Update with additional fields
      await supabase
        .from('users')
        .update({
          mykad_number: '900101010001',
          referral_code: 'ADMIN001',
          bank_name: 'Admin Bank',
          bank_account_number: '0000000000',
        })
        .eq('id', registerResult.user.id);
      
      showAlert(
        'Success!',
        `Admin test user created with secure password!\n\nCredentials:\nMobile: 0123456789\nPassword: admin123`
      );

      setAdminUserExists(true);
      await fetchStats();
    } catch (error: any) {
      console.error('Create admin user error:', error);
      showAlert('Error', `Failed to create admin user: ${error.message || 'Unknown error'}`);
    } finally {
      setCreatingTestUser(false);
    }
  };



  const createTestUser = async () => {
    console.log('=== CREATE TEST USER BUTTON PRESSED ===');
    setCreatingTestUser(true);
    
    try {
      const { data: existingUser } = await supabase
        .from('users')
        .select('id, referral_code')
        .eq('referral_code', 'TEST123')
        .maybeSingle();

      if (existingUser) {
        showAlert(
          'Test User Exists',
          'A test user with referral code TEST123 already exists.'
        );
        setTestUserExists(true);
        setCreatingTestUser(false);
        return;
      }

      const { data: newUser, error: userError } = await supabase
        .from('users')
        .insert({
          mobile_number: '0100000000',
          mykad_number: '000000000000',
          full_name: 'Test Referrer',
          password_hash: 'test_password_hash',
          role: 'member',
          referral_code: 'TEST123',
          referral_count: 0,
          status: 'active',
          bank_name: 'Test Bank',
          bank_account_number: '1234567890',
        })
        .select()
        .single();


      if (userError) {
        showAlert('Error', `Failed to create test user: ${userError.message}`);
        setCreatingTestUser(false);
        return;
      }

      await createWalletForNewUser(newUser.id);
      showAlert('Success!', 'Test user created!\n\nReferral Code: TEST123');
      setTestUserExists(true);
      await fetchStats();
    } catch (error: any) {
      showAlert('Error', `Failed to create test user: ${error.message || 'Unknown error'}`);
    } finally {
      setCreatingTestUser(false);
    }
  };

  const deleteTestUser = async () => {
    const doDelete = async () => {
      setCreatingTestUser(true);
      try {
        const { data: testUser } = await supabase
          .from('users')
          .select('id')
          .eq('referral_code', 'TEST123')
          .single();

        if (testUser) {
          await supabase.from('wallets').delete().eq('user_id', testUser.id);
          await supabase.from('users').delete().eq('id', testUser.id);
          showAlert('Success', 'Test user deleted successfully.');
          setTestUserExists(false);
          await fetchStats();
        }
      } catch (error: any) {
        showAlert('Error', `Failed to delete test user: ${error.message}`);
      } finally {
        setCreatingTestUser(false);
      }
    };

    showConfirm(
      'Delete Test User',
      'Delete test user TEST123?',
      doDelete,
      undefined,
      'Delete',
      'Cancel'
    );

  };

  const statCards = [
    { label: 'Total Members', value: stats.totalMembers.toString(), icon: 'people' as const, color: COLORS.info },
    { label: 'Merchants', value: stats.totalMerchants.toString(), icon: 'storefront' as const, color: COLORS.success },
    { label: 'Pending Approval', value: stats.pendingMerchants.toString(), icon: 'time' as const, color: COLORS.warning },
    { label: 'Pending Withdrawals', value: stats.pendingWithdrawals.toString(), icon: 'cash' as const, color: COLORS.error },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Admin Panel</Text>
          <Text style={styles.userName}>{user?.full_name || 'Administrator'}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity 
            style={styles.headerButton}
            onPress={onRefresh}
            disabled={refreshing}
          >
            <Ionicons 
              name="refresh" 
              size={22} 
              color={refreshing ? COLORS.textMuted : COLORS.text} 
            />
          </TouchableOpacity>
          <View style={styles.adminBadge}>
            <Ionicons name="shield-checkmark" size={20} color={COLORS.secondary} />
          </View>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.secondary}
          />
        }
      >
        {/* Platform Stats */}
        <View style={styles.platformCard}>
          <View style={styles.platformHeader}>
            <Text style={styles.platformTitle}>Platform Overview</Text>
            <Text style={styles.commissionBadge}>
              {stats.commissionRate}% Commission
            </Text>
          </View>
          <View style={styles.platformStats}>
            <View style={styles.platformStat}>
              <Text style={styles.platformStatLabel}>Total Volume</Text>
              <Text style={styles.platformStatValue}>
                {formatCurrency(stats.totalVolume)}
              </Text>
            </View>
            <View style={styles.platformStatDivider} />
            <View style={styles.platformStat}>
              <Text style={styles.platformStatLabel}>Platform Earnings</Text>
              <Text style={[styles.platformStatValue, { color: COLORS.success }]}>
                {formatCurrency(stats.platformEarnings)}
              </Text>
            </View>
          </View>
          <View style={styles.transactionCount}>
            <Ionicons name="receipt" size={16} color={COLORS.textSecondary} />
            <Text style={styles.transactionCountText}>
              {stats.totalTransactions} total transactions
            </Text>
          </View>
        </View>

        {/* Stats Grid */}
        <View style={styles.statsGrid}>
          {statCards.map((stat, index) => (
            <View key={index} style={styles.statCard}>
              <View style={[styles.statIconContainer, { backgroundColor: stat.color + '20' }]}>
                <Ionicons name={stat.icon} size={24} color={stat.color} />
              </View>
              <Text style={styles.statValue}>{stat.value}</Text>
              <Text style={styles.statLabel}>{stat.label}</Text>
            </View>
          ))}
        </View>

        {/* Quick Actions */}
        <View style={styles.quickActionsSection}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.quickActionsGrid}>
            <TouchableOpacity
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/merchants')}
            >
              <View style={[styles.quickActionBadge, stats.pendingMerchants > 0 && styles.quickActionBadgeActive]}>
                <Text style={styles.quickActionBadgeText}>{stats.pendingMerchants}</Text>
              </View>
              <Ionicons name="storefront" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Review Merchants</Text>
              <Text style={styles.quickActionSubtitle}>
                {stats.pendingMerchants} pending
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/withdrawals')}
            >
              <View style={[styles.quickActionBadge, stats.pendingWithdrawals > 0 && styles.quickActionBadgeActive]}>
                <Text style={styles.quickActionBadgeText}>{stats.pendingWithdrawals}</Text>
              </View>
              <Ionicons name="cash" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Withdrawals</Text>
              <Text style={styles.quickActionSubtitle}>
                {stats.pendingWithdrawals} pending
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/settings')}
            >
              <Ionicons name="settings" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Settings</Text>
              <Text style={styles.quickActionSubtitle}>
                Commission rate
              </Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/reports')}
            >
              <Ionicons name="analytics" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Reports</Text>
              <Text style={styles.quickActionSubtitle}>
                View analytics
              </Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/topup-management')}
            >
              <Ionicons name="wallet" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Top-up Mgmt</Text>
              <Text style={styles.quickActionSubtitle}>
                Manage topups
              </Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/webhook-monitor')}
            >
              <Ionicons name="radio" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Webhooks</Text>
              <Text style={styles.quickActionSubtitle}>
                Monitor events
              </Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={styles.quickActionCard}
              onPress={() => router.push('/admin/reconciliation')}
            >
              <Ionicons name="git-compare" size={32} color={COLORS.secondary} />
              <Text style={styles.quickActionTitle}>Reconciliation</Text>
              <Text style={styles.quickActionSubtitle}>
                Fix discrepancies
              </Text>
            </TouchableOpacity>
          </View>
        </View>



        {/* Developer Tools Section */}
        <View style={styles.devToolsSection}>
          <Text style={styles.sectionTitle}>Developer Tools</Text>
          
          {/* Admin Test User Card */}
          <View style={[styles.devToolsCard, { marginBottom: SPACING.md }]}>
            <View style={styles.devToolsHeader}>
              <Ionicons name="shield" size={24} color={COLORS.secondary} />
              <Text style={styles.devToolsTitle}>Admin Test Account</Text>
            </View>
            <Text style={styles.devToolsDescription}>
              Create an admin test user to test admin login functionality.
            </Text>
            
            {adminUserExists ? (
              <View style={[styles.testUserStatus, { backgroundColor: COLORS.secondary + '15' }]}>
                <View style={styles.testUserStatusRow}>
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.secondary} />
                  <Text style={[styles.testUserStatusText, { color: COLORS.secondary }]}>Admin user exists</Text>
                </View>
                <Text style={styles.testUserCode}>Mobile: 0123456789</Text>
                <Text style={[styles.testUserCode, { marginTop: 0 }]}>Password: admin123</Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.createTestUserButton, { backgroundColor: COLORS.secondary + '20', borderColor: COLORS.secondary + '40' }]}
                onPress={createAdminTestUser}
                disabled={creatingTestUser}
              >
                {creatingTestUser ? (
                  <ActivityIndicator size="small" color={COLORS.secondary} />
                ) : (
                  <>
                    <Ionicons name="add-circle" size={20} color={COLORS.secondary} />
                    <Text style={[styles.createTestUserText, { color: COLORS.secondary }]}>Create Admin Test User</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>

          {/* Referral Test User Card */}
          <View style={styles.devToolsCard}>
            <View style={styles.devToolsHeader}>
              <Ionicons name="code-slash" size={24} color={COLORS.warning} />
              <Text style={styles.devToolsTitle}>Referral Test User</Text>
            </View>
            <Text style={styles.devToolsDescription}>
              Create a test user with referral code <Text style={styles.codeText}>TEST123</Text> to test the member registration flow.
            </Text>
            
            {testUserExists ? (
              <View style={styles.testUserStatus}>
                <View style={styles.testUserStatusRow}>
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.success} />
                  <Text style={styles.testUserStatusText}>Test user exists</Text>
                </View>
                <Text style={styles.testUserCode}>Referral Code: TEST123</Text>
                <TouchableOpacity
                  style={[styles.devButton, styles.devButtonSecondary]}
                  onPress={deleteTestUser}
                  disabled={creatingTestUser}
                >
                  {creatingTestUser ? (
                    <ActivityIndicator size="small" color={COLORS.error} />
                  ) : (
                    <>
                      <Ionicons name="trash-outline" size={18} color={COLORS.error} />
                      <Text style={[styles.devButtonText, { color: COLORS.error }]}>Delete</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.createTestUserButton}
                onPress={createTestUser}
                disabled={creatingTestUser}
              >
                {creatingTestUser ? (
                  <ActivityIndicator size="small" color={COLORS.warning} />
                ) : (
                  <>
                    <Ionicons name="add-circle" size={20} color={COLORS.warning} />
                    <Text style={styles.createTestUserText}>Create Test User (TEST123)</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>


        {/* Connection Diagnostics Section */}
        <View style={styles.devToolsSection}>
          <Text style={styles.sectionTitle}>Connection Diagnostics</Text>
          <View style={[styles.devToolsCard, { borderColor: COLORS.info + '40' }]}>
            <View style={styles.devToolsHeader}>
              <Ionicons name="pulse" size={24} color={COLORS.info} />
              <Text style={styles.devToolsTitle}>Database Connection Test</Text>
            </View>
            <Text style={styles.devToolsDescription}>
              Test the connection to the database, REST API, and Edge Functions to verify the new keys are working correctly.
            </Text>
            
            <TouchableOpacity
              style={[styles.createTestUserButton, { backgroundColor: COLORS.info + '20', borderColor: COLORS.info + '40' }]}
              onPress={async () => {
                setRunningDiagnostics(true);
                setDiagnosticsResult(null);
                try {
                  const result = await runDiagnostics();
                  setDiagnosticsResult(result);
                } catch (error: any) {
                  showAlert('Error', `Diagnostics failed: ${error.message}`);
                } finally {
                  setRunningDiagnostics(false);
                }
              }}
              disabled={runningDiagnostics}
            >
              {runningDiagnostics ? (
                <ActivityIndicator size="small" color={COLORS.info} />
              ) : (
                <>
                  <Ionicons name="play-circle" size={20} color={COLORS.info} />
                  <Text style={[styles.createTestUserText, { color: COLORS.info }]}>Run Connection Test</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Diagnostics Results */}
            {diagnosticsResult && (
              <View style={styles.diagnosticsResults}>
                {/* Overall Status */}
                <View style={[
                  styles.overallStatusBanner,
                  { backgroundColor: diagnosticsResult.overall ? COLORS.success + '20' : COLORS.error + '20' }
                ]}>
                  <Ionicons 
                    name={diagnosticsResult.overall ? 'checkmark-circle' : 'alert-circle'} 
                    size={24} 
                    color={diagnosticsResult.overall ? COLORS.success : COLORS.error} 
                  />
                  <Text style={[
                    styles.overallStatusText,
                    { color: diagnosticsResult.overall ? COLORS.success : COLORS.error }
                  ]}>
                    {diagnosticsResult.overall ? 'All Systems Operational' : 'Some Services Have Issues'}
                  </Text>
                </View>

                {/* Database Connection */}
                <View style={styles.diagnosticItem}>
                  <View style={styles.diagnosticItemHeader}>
                    <View style={[
                      styles.diagnosticDot,
                      { backgroundColor: diagnosticsResult.database.success ? COLORS.success : COLORS.error }
                    ]} />
                    <Text style={styles.diagnosticItemTitle}>Database (Supabase Client)</Text>
                    {diagnosticsResult.database.latency && (
                      <Text style={styles.diagnosticLatency}>{diagnosticsResult.database.latency}ms</Text>
                    )}
                  </View>
                  <Text style={[
                    styles.diagnosticItemMessage,
                    { color: diagnosticsResult.database.success ? COLORS.textSecondary : COLORS.error }
                  ]}>
                    {diagnosticsResult.database.message}
                  </Text>
                </View>

                {/* REST API */}
                <View style={styles.diagnosticItem}>
                  <View style={styles.diagnosticItemHeader}>
                    <View style={[
                      styles.diagnosticDot,
                      { backgroundColor: diagnosticsResult.restApi.success ? COLORS.success : COLORS.error }
                    ]} />
                    <Text style={styles.diagnosticItemTitle}>REST API (Direct)</Text>
                    {diagnosticsResult.restApi.latency && (
                      <Text style={styles.diagnosticLatency}>{diagnosticsResult.restApi.latency}ms</Text>
                    )}
                  </View>
                  <Text style={[
                    styles.diagnosticItemMessage,
                    { color: diagnosticsResult.restApi.success ? COLORS.textSecondary : COLORS.error }
                  ]}>
                    {diagnosticsResult.restApi.message}
                  </Text>
                </View>

                {/* Edge Functions */}
                <View style={styles.diagnosticItem}>
                  <View style={styles.diagnosticItemHeader}>
                    <View style={[
                      styles.diagnosticDot,
                      { backgroundColor: diagnosticsResult.edgeFunctions.success ? COLORS.success : COLORS.error }
                    ]} />
                    <Text style={styles.diagnosticItemTitle}>Edge Functions</Text>
                    {diagnosticsResult.edgeFunctions.latency && (
                      <Text style={styles.diagnosticLatency}>{diagnosticsResult.edgeFunctions.latency}ms</Text>
                    )}
                  </View>
                  <Text style={[
                    styles.diagnosticItemMessage,
                    { color: diagnosticsResult.edgeFunctions.success ? COLORS.textSecondary : COLORS.error }
                  ]}>
                    {diagnosticsResult.edgeFunctions.message}
                  </Text>
                </View>

                {/* Timestamp */}
                <Text style={styles.diagnosticTimestamp}>
                  Last tested: {diagnosticsResult.timestamp.toLocaleString()}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* System Status */}
        <View style={styles.activitySection}>
          <Text style={styles.sectionTitle}>System Status</Text>
          <View style={styles.activityCard}>
            <View style={styles.activityItem}>
              <View style={[styles.activityDot, { backgroundColor: diagnosticsResult?.database.success !== false ? COLORS.success : COLORS.error }]} />
              <Text style={styles.activityText}>Payment system {diagnosticsResult?.database.success !== false ? 'operational' : 'has issues'}</Text>
            </View>
            <View style={styles.activityItem}>
              <View style={[styles.activityDot, { backgroundColor: diagnosticsResult?.restApi.success !== false ? COLORS.success : COLORS.error }]} />
              <Text style={styles.activityText}>Database {diagnosticsResult?.restApi.success !== false ? 'connected' : 'connection issue'}</Text>
            </View>
            <View style={styles.activityItem}>
              <View style={[styles.activityDot, { backgroundColor: diagnosticsResult?.edgeFunctions.success !== false ? COLORS.success : COLORS.error }]} />
              <Text style={styles.activityText}>Edge functions {diagnosticsResult?.edgeFunctions.success !== false ? 'running' : 'have issues'}</Text>
            </View>
          </View>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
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
  greeting: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  userName: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  adminBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
  },
  platformCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  platformHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  platformTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  commissionBadge: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '600',
    backgroundColor: COLORS.secondary + '20',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  platformStats: {
    flexDirection: 'row',
    marginBottom: SPACING.md,
  },
  platformStat: {
    flex: 1,
  },
  platformStatLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 2,
  },
  platformStatValue: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
  },
  platformStatDivider: {
    width: 1,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.md,
  },
  transactionCount: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  transactionCountText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginLeft: SPACING.xs,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  statCard: {
    width: (width - SPACING.lg * 3) / 2,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginRight: SPACING.md,
    marginBottom: SPACING.md,
    alignItems: 'center',
  },
  statIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
    textAlign: 'center',
  },
  quickActionsSection: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  quickActionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  quickActionCard: {
    width: (width - SPACING.lg * 3) / 2,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    alignItems: 'center',
    position: 'relative',
  },
  quickActionBadge: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.sm,
    backgroundColor: COLORS.textMuted,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quickActionBadgeActive: {
    backgroundColor: COLORS.error,
  },
  quickActionBadgeText: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '700',
  },
  quickActionTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginTop: SPACING.sm,
  },
  quickActionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  activitySection: {
    paddingHorizontal: SPACING.lg,
  },
  activityCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  activityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: SPACING.md,
  },
  activityText: {
    color: COLORS.text,
    fontSize: 14,
  },
  devToolsSection: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  devToolsCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.warning + '40',
  },
  devToolsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  devToolsTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  devToolsDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.md,
  },
  codeText: {
    color: COLORS.warning,
    fontWeight: '700',
  },
  testUserStatus: {
    backgroundColor: COLORS.success + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  testUserStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  testUserStatusText: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  testUserCode: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginTop: SPACING.xs,
  },
  devButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: SPACING.sm,
    alignSelf: 'flex-start',
  },
  devButtonSecondary: {
    borderColor: COLORS.error + '40',
  },
  devButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  createTestUserButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning + '20',
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.warning + '40',
  },
  createTestUserText: {
    color: COLORS.warning,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  // Diagnostics styles
  diagnosticsResults: {
    marginTop: SPACING.lg,
  },
  overallStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  overallStatusText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  diagnosticItem: {
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  diagnosticItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  diagnosticDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: SPACING.sm,
  },
  diagnosticItemTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  diagnosticLatency: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    backgroundColor: COLORS.background,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  diagnosticItemMessage: {
    fontSize: 12,
    marginTop: 4,
    marginLeft: 18,
  },
  diagnosticTimestamp: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: SPACING.md,
    textAlign: 'center',
  },
});
