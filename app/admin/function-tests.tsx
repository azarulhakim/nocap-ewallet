import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { showAlert } from '../lib/crossPlatformAlert';



interface TestResult {
  functionName: string;
  status: 'idle' | 'loading' | 'success' | 'error';
  response: any;
  duration?: number;
  timestamp?: Date;
}

interface TestUser {
  id: string;
  full_name: string;
  mobile_number: string;
  role: string;
  push_token: string | null;
}

interface TestMerchant {
  id: string;
  business_name: string;
  manager_name: string;
  business_mobile: string;
  status: string;
}


export default function FunctionTestsScreen() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [testUsers, setTestUsers] = useState<TestUser[]>([]);
  const [testMerchants, setTestMerchants] = useState<TestMerchant[]>([]);
  
  // Test results for each function
  const [pushNotificationResult, setPushNotificationResult] = useState<TestResult>({
    functionName: 'send-push-notification',
    status: 'idle',
    response: null,
  });
  const [topupResult, setTopupResult] = useState<TestResult>({
    functionName: 'raudhahpay-topup',
    status: 'idle',
    response: null,
  });
  const [smsResult, setSmsResult] = useState<TestResult>({
    functionName: 'merchant-approval-sms',
    status: 'idle',
    response: null,
  });

  // Form states for push notification
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [notificationTitle, setNotificationTitle] = useState('Test Notification');
  const [notificationBody, setNotificationBody] = useState('This is a test notification from the admin panel.');
  const [notificationType, setNotificationType] = useState('system');

  // Form states for topup
  const [topupAmount, setTopupAmount] = useState('10');
  const [topupEmail, setTopupEmail] = useState('test@nocap.app');
  const [topupName, setTopupName] = useState('Test User');
  const [topupPhone, setTopupPhone] = useState('60123456789');

  // Form states for SMS
  const [selectedMerchantId, setSelectedMerchantId] = useState<string>('');
  const [smsAction, setSmsAction] = useState<'approved' | 'rejected'>('approved');
  const [smsPhone, setSmsPhone] = useState('');
  const [smsBusinessName, setSmsBusinessName] = useState('');

  useEffect(() => {
    fetchTestData();
  }, []);

  const fetchTestData = async () => {
    setLoading(true);
    try {
      // Fetch test users
      const { data: users, error: usersError } = await supabase
        .from('users')
        .select('id, full_name, mobile_number, role, push_token')
        .order('full_name')
        .limit(10);

      if (usersError) throw usersError;
      setTestUsers(users || []);
      if (users && users.length > 0) {
        setSelectedUserId(users[0].id);
      }

      // Fetch test merchants
      const { data: merchants, error: merchantsError } = await supabase
        .from('merchants')
        .select('id, business_name, manager_name, business_mobile, status')
        .order('business_name')
        .limit(10);

      if (merchantsError) throw merchantsError;
      setTestMerchants(merchants || []);
      if (merchants && merchants.length > 0) {
        setSelectedMerchantId(merchants[0].id);
        setSmsPhone(merchants[0].business_mobile || '');
        setSmsBusinessName(merchants[0].business_name || '');
      }
    } catch (error) {
      console.error('Error fetching test data:', error);

    } finally {
      setLoading(false);
    }
  };

  // Test send-push-notification
  const testPushNotification = async () => {
    if (!selectedUserId) {
      showAlert('Error', 'Please select a user');

      return;
    }

    setPushNotificationResult({
      functionName: 'send-push-notification',
      status: 'loading',
      response: null,
    });

    const startTime = Date.now();

    try {
      const { data, error } = await supabase.functions.invoke('send-push-notification', {
        body: {
          user_id: selectedUserId,
          title: notificationTitle,
          body: notificationBody,
          notification_type: notificationType,
          data: {
            test: true,
            timestamp: new Date().toISOString(),
          },
        },
      });

      const duration = Date.now() - startTime;

      if (error) {
        setPushNotificationResult({
          functionName: 'send-push-notification',
          status: 'error',
          response: { error: error.message, details: error },
          duration,
          timestamp: new Date(),
        });
      } else {
        setPushNotificationResult({
          functionName: 'send-push-notification',
          status: data?.success ? 'success' : 'error',
          response: data,
          duration,
          timestamp: new Date(),
        });
      }
    } catch (err: any) {
      const duration = Date.now() - startTime;
      setPushNotificationResult({
        functionName: 'send-push-notification',
        status: 'error',
        response: { error: err.message },
        duration,
        timestamp: new Date(),
      });
    }
  };

  // Test raudhahpay-topup
  const testRaudhahPayTopup = async () => {
    if (!selectedUserId) {
      showAlert('Error', 'Please select a user');

      return;
    }

    const amount = parseFloat(topupAmount);
    if (isNaN(amount) || amount < 10) {
      showAlert('Error', 'Minimum amount is RM 10');

      return;
    }

    setTopupResult({
      functionName: 'raudhahpay-topup',
      status: 'loading',
      response: null,
    });

    const startTime = Date.now();

    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'create_payment',
          userId: selectedUserId,
          amount: amount,
          email: topupEmail,
          name: topupName,
          phone: topupPhone,
        },
      });

      const duration = Date.now() - startTime;

      if (error) {
        setTopupResult({
          functionName: 'raudhahpay-topup',
          status: 'error',
          response: { error: error.message, details: error },
          duration,
          timestamp: new Date(),
        });
      } else {
        setTopupResult({
          functionName: 'raudhahpay-topup',
          status: data?.success ? 'success' : 'error',
          response: data,
          duration,
          timestamp: new Date(),
        });
      }
    } catch (err: any) {
      const duration = Date.now() - startTime;
      setTopupResult({
        functionName: 'raudhahpay-topup',
        status: 'error',
        response: { error: err.message },
        duration,
        timestamp: new Date(),
      });
    }
  };

  // Test merchant-approval-sms
  const testMerchantApprovalSms = async () => {
    if (!smsPhone) {
      showAlert('Error', 'Please enter a phone number');

      return;
    }

    setSmsResult({
      functionName: 'merchant-approval-sms',
      status: 'loading',
      response: null,
    });

    const startTime = Date.now();

    try {
      const { data, error } = await supabase.functions.invoke('merchant-approval-sms', {
        body: {
          merchant_id: selectedMerchantId || undefined,
          phone: smsPhone,
          business_name: smsBusinessName || 'Test Business',
          action: smsAction,
        },
      });

      const duration = Date.now() - startTime;

      if (error) {
        setSmsResult({
          functionName: 'merchant-approval-sms',
          status: 'error',
          response: { error: error.message, details: error },
          duration,
          timestamp: new Date(),
        });
      } else {
        setSmsResult({
          functionName: 'merchant-approval-sms',
          status: data?.success ? 'success' : 'error',
          response: data,
          duration,
          timestamp: new Date(),
        });
      }
    } catch (err: any) {
      const duration = Date.now() - startTime;
      setSmsResult({
        functionName: 'merchant-approval-sms',
        status: 'error',
        response: { error: err.message },
        duration,
        timestamp: new Date(),
      });
    }
  };

  const getStatusColor = (status: TestResult['status']) => {
    switch (status) {
      case 'success': return COLORS.success;
      case 'error': return COLORS.error;
      case 'loading': return COLORS.warning;
      default: return COLORS.textMuted;
    }
  };

  const getStatusIcon = (status: TestResult['status']): keyof typeof Ionicons.glyphMap => {
    switch (status) {
      case 'success': return 'checkmark-circle';
      case 'error': return 'close-circle';
      case 'loading': return 'hourglass';
      default: return 'ellipsis-horizontal-circle';
    }
  };

  const renderResultCard = (result: TestResult) => (
    <View style={styles.resultCard}>
      <View style={styles.resultHeader}>
        <View style={[styles.statusBadge, { backgroundColor: getStatusColor(result.status) + '20' }]}>
          {result.status === 'loading' ? (
            <ActivityIndicator size="small" color={getStatusColor(result.status)} />
          ) : (
            <Ionicons name={getStatusIcon(result.status)} size={20} color={getStatusColor(result.status)} />
          )}
        </View>
        <View style={styles.resultHeaderInfo}>
          <Text style={styles.resultFunctionName}>{result.functionName}</Text>
          <Text style={[styles.resultStatus, { color: getStatusColor(result.status) }]}>
            {result.status.toUpperCase()}
          </Text>
        </View>
        {result.duration !== undefined && (
          <Text style={styles.resultDuration}>{result.duration}ms</Text>
        )}
      </View>
      {result.response && (
        <View style={styles.responseBox}>
          <Text style={styles.responseLabel}>Response:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Text style={styles.responseText}>
              {JSON.stringify(result.response, null, 2)}
            </Text>
          </ScrollView>
        </View>
      )}
      {result.timestamp && (
        <Text style={styles.resultTimestamp}>
          Tested: {result.timestamp.toLocaleTimeString()}
        </Text>
      )}
    </View>
  );

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading test data...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edge Function Tests</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={fetchTestData}>
          <Ionicons name="refresh" size={22} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* Section 1: Push Notification Test */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="notifications" size={24} color={COLORS.secondary} />
            <Text style={styles.sectionTitle}>1. Send Push Notification</Text>
          </View>
          <Text style={styles.sectionDescription}>
            Test the send-push-notification edge function by sending a notification to a user.
          </Text>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Select User</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.userSelector}>
                {testUsers.map((user) => (
                  <TouchableOpacity
                    key={user.id}
                    style={[
                      styles.userOption,
                      selectedUserId === user.id && styles.userOptionSelected,
                    ]}
                    onPress={() => setSelectedUserId(user.id)}
                  >
                    <Text style={[
                      styles.userOptionName,
                      selectedUserId === user.id && styles.userOptionNameSelected,
                    ]}>
                      {user.full_name}
                    </Text>
                    <Text style={styles.userOptionPhone}>{user.mobile_number}</Text>
                    <View style={[
                      styles.tokenIndicator,
                      { backgroundColor: user.push_token ? COLORS.success : COLORS.warning }
                    ]} />
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Notification Title</Text>
            <TextInput
              style={styles.input}
              value={notificationTitle}
              onChangeText={setNotificationTitle}
              placeholder="Enter notification title"
              placeholderTextColor={COLORS.textMuted}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Notification Body</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={notificationBody}
              onChangeText={setNotificationBody}
              placeholder="Enter notification message"
              placeholderTextColor={COLORS.textMuted}
              multiline
              numberOfLines={3}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Notification Type</Text>
            <View style={styles.typeSelector}>
              {['system', 'payment_success', 'transfer_received', 'topup_success'].map((type) => (
                <TouchableOpacity
                  key={type}
                  style={[
                    styles.typeOption,
                    notificationType === type && styles.typeOptionSelected,
                  ]}
                  onPress={() => setNotificationType(type)}
                >
                  <Text style={[
                    styles.typeOptionText,
                    notificationType === type && styles.typeOptionTextSelected,
                  ]}>
                    {type.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <TouchableOpacity
            style={[styles.testButton, pushNotificationResult.status === 'loading' && styles.testButtonDisabled]}
            onPress={testPushNotification}
            disabled={pushNotificationResult.status === 'loading'}
          >
            {pushNotificationResult.status === 'loading' ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="send" size={20} color={COLORS.primary} />
                <Text style={styles.testButtonText}>Send Test Notification</Text>
              </>
            )}
          </TouchableOpacity>

          {pushNotificationResult.status !== 'idle' && renderResultCard(pushNotificationResult)}
        </View>

        {/* Section 2: RaudhahPay Topup Test */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="card" size={24} color={COLORS.secondary} />
            <Text style={styles.sectionTitle}>2. RaudhahPay Topup</Text>
          </View>
          <Text style={styles.sectionDescription}>
            Test the raudhahpay-topup edge function by creating a mock payment request.
          </Text>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Amount (RM)</Text>
            <TextInput
              style={styles.input}
              value={topupAmount}
              onChangeText={setTopupAmount}
              placeholder="Enter amount (min RM 10)"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="numeric"
            />
          </View>

          <View style={styles.formRow}>
            <View style={[styles.formGroup, { flex: 1, marginRight: SPACING.sm }]}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                value={topupEmail}
                onChangeText={setTopupEmail}
                placeholder="Email"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="email-address"
              />
            </View>
            <View style={[styles.formGroup, { flex: 1 }]}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                style={styles.input}
                value={topupName}
                onChangeText={setTopupName}
                placeholder="Name"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Phone</Text>
            <TextInput
              style={styles.input}
              value={topupPhone}
              onChangeText={setTopupPhone}
              placeholder="Phone number (e.g., 60123456789)"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
            />
          </View>

          <TouchableOpacity
            style={[styles.testButton, topupResult.status === 'loading' && styles.testButtonDisabled]}
            onPress={testRaudhahPayTopup}
            disabled={topupResult.status === 'loading'}
          >
            {topupResult.status === 'loading' ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="flash" size={20} color={COLORS.primary} />
                <Text style={styles.testButtonText}>Create Payment Request</Text>
              </>
            )}
          </TouchableOpacity>

          {topupResult.status !== 'idle' && renderResultCard(topupResult)}
        </View>

        {/* Section 3: Merchant Approval SMS Test */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="chatbubble-ellipses" size={24} color={COLORS.secondary} />
            <Text style={styles.sectionTitle}>3. Merchant Approval SMS</Text>
          </View>
          <Text style={styles.sectionDescription}>
            Test the merchant-approval-sms edge function by sending an approval/rejection SMS.
          </Text>

          {testMerchants.length > 0 && (
            <View style={styles.formGroup}>
              <Text style={styles.label}>Select Merchant (Optional)</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.userSelector}>
                  {testMerchants.map((merchant) => (
                    <TouchableOpacity
                      key={merchant.id}
                      style={[
                        styles.userOption,
                        selectedMerchantId === merchant.id && styles.userOptionSelected,
                      ]}
                      onPress={() => {
                        setSelectedMerchantId(merchant.id);
                        setSmsPhone(merchant.business_mobile || '');
                        setSmsBusinessName(merchant.business_name || '');
                      }}

                    >
                      <Text style={[
                        styles.userOptionName,
                        selectedMerchantId === merchant.id && styles.userOptionNameSelected,
                      ]}>
                        {merchant.business_name}
                      </Text>
                      <Text style={styles.userOptionPhone}>{merchant.business_mobile}</Text>

                      <View style={[
                        styles.statusIndicator,
                        { backgroundColor: merchant.status === 'approved' ? COLORS.success : COLORS.warning }
                      ]}>
                        <Text style={styles.statusIndicatorText}>{merchant.status}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            </View>
          )}

          <View style={styles.formGroup}>
            <Text style={styles.label}>Phone Number</Text>
            <TextInput
              style={styles.input}
              value={smsPhone}
              onChangeText={setSmsPhone}
              placeholder="Phone number (e.g., 0123456789)"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Business Name</Text>
            <TextInput
              style={styles.input}
              value={smsBusinessName}
              onChangeText={setSmsBusinessName}
              placeholder="Business name"
              placeholderTextColor={COLORS.textMuted}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Action</Text>
            <View style={styles.actionSelector}>
              <TouchableOpacity
                style={[
                  styles.actionOption,
                  smsAction === 'approved' && styles.actionOptionApproved,
                ]}
                onPress={() => setSmsAction('approved')}
              >
                <Ionicons 
                  name="checkmark-circle" 
                  size={20} 
                  color={smsAction === 'approved' ? COLORS.success : COLORS.textMuted} 
                />
                <Text style={[
                  styles.actionOptionText,
                  smsAction === 'approved' && styles.actionOptionTextApproved,
                ]}>
                  Approved
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.actionOption,
                  smsAction === 'rejected' && styles.actionOptionRejected,
                ]}
                onPress={() => setSmsAction('rejected')}
              >
                <Ionicons 
                  name="close-circle" 
                  size={20} 
                  color={smsAction === 'rejected' ? COLORS.error : COLORS.textMuted} 
                />
                <Text style={[
                  styles.actionOptionText,
                  smsAction === 'rejected' && styles.actionOptionTextRejected,
                ]}>
                  Rejected
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <TouchableOpacity
            style={[styles.testButton, smsResult.status === 'loading' && styles.testButtonDisabled]}
            onPress={testMerchantApprovalSms}
            disabled={smsResult.status === 'loading'}
          >
            {smsResult.status === 'loading' ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="paper-plane" size={20} color={COLORS.primary} />
                <Text style={styles.testButtonText}>Send Test SMS</Text>
              </>
            )}
          </TouchableOpacity>

          {smsResult.status !== 'idle' && renderResultCard(smsResult)}
        </View>

        {/* Info Section */}
        <View style={styles.infoSection}>
          <Ionicons name="information-circle" size={24} color={COLORS.info} />
          <View style={styles.infoContent}>
            <Text style={styles.infoTitle}>Testing Notes</Text>
            <Text style={styles.infoText}>
              {'\u2022'} Push notifications require a valid push token on the user{'\n'}
              {'\u2022'} RaudhahPay topup creates a real payment request (test mode){'\n'}
              {'\u2022'} SMS uses Twilio - charges may apply for real SMS{'\n'}
              {'\u2022'} Check edge function logs in Supabase Dashboard for details
            </Text>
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
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    marginTop: SPACING.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  refreshButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    padding: SPACING.lg,
  },
  section: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  sectionDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.lg,
  },
  formGroup: {
    marginBottom: SPACING.md,
  },
  formRow: {
    flexDirection: 'row',
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.xs,
    fontWeight: '500',
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  userSelector: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  userOption: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    minWidth: 120,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  userOptionSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  userOptionName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginBottom: 2,
  },
  userOptionNameSelected: {
    color: COLORS.secondary,
  },
  userOptionPhone: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  tokenIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    position: 'absolute',
    top: 8,
    right: 8,
  },
  statusIndicator: {
    marginTop: SPACING.xs,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  statusIndicatorText: {
    color: COLORS.primary,
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  typeSelector: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  typeOption: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  typeOptionSelected: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  typeOptionText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    textTransform: 'capitalize',
  },
  typeOptionTextSelected: {
    color: COLORS.primary,
  },
  actionSelector: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  actionOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.surface,
    borderWidth: 2,
    borderColor: COLORS.border,
    gap: SPACING.sm,
  },
  actionOptionApproved: {
    borderColor: COLORS.success,
    backgroundColor: COLORS.success + '10',
  },
  actionOptionRejected: {
    borderColor: COLORS.error,
    backgroundColor: COLORS.error + '10',
  },
  actionOptionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  actionOptionTextApproved: {
    color: COLORS.success,
  },
  actionOptionTextRejected: {
    color: COLORS.error,
  },
  testButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  testButtonDisabled: {
    opacity: 0.7,
  },
  testButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  resultCard: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  resultHeaderInfo: {
    flex: 1,
  },
  resultFunctionName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  resultStatus: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 2,
  },
  resultDuration: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  responseBox: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm,
    marginTop: SPACING.sm,
    maxHeight: 200,
  },
  responseLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  responseText: {
    color: COLORS.text,
    fontSize: 11,
    fontFamily: 'monospace',
    lineHeight: 16,
  },
  resultTimestamp: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: SPACING.sm,
    textAlign: 'right',
  },
  infoSection: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.info + '30',
  },
  infoContent: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  infoTitle: {
    color: COLORS.info,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
  },
});
