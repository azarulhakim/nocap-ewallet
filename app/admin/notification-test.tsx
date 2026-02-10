import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StatusBar,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import Button from '../components/Button';
import { showAlert } from '../lib/crossPlatformAlert';


interface TestUser {
  id: string;
  full_name: string;
  mobile_number: string;
  role: string;
  push_token: string | null;
}

interface NotificationLog {
  id: string;
  user_id: string;
  title: string;
  body: string;
  notification_type: string;
  is_sent: boolean;
  is_read: boolean;
  created_at: string;
  user_name?: string;
}

export default function NotificationTestScreen() {
  const router = useRouter();
  const [testUsers, setTestUsers] = useState<TestUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<TestUser | null>(null);
  const [notificationLogs, setNotificationLogs] = useState<NotificationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  
  // Custom notification form
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [customType, setCustomType] = useState<string>('system');

  const notificationTypes = [
    { value: 'payment_success', label: 'Payment Success', icon: 'card' },
    { value: 'transfer_received', label: 'Transfer Received', icon: 'swap-horizontal' },
    { value: 'topup_success', label: 'Top-up Success', icon: 'add-circle' },
    { value: 'merchant_payment', label: 'Merchant Payment', icon: 'storefront' },
    { value: 'withdrawal_status', label: 'Withdrawal Status', icon: 'cash' },
    { value: 'referral_bonus', label: 'Referral Bonus', icon: 'gift' },
    { value: 'system', label: 'System', icon: 'information-circle' },
  ];

  useEffect(() => {
    fetchTestUsers();
    fetchNotificationLogs();
  }, []);

  const fetchTestUsers = async () => {
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, full_name, mobile_number, role, push_token')
        .in('mobile_number', ['0111111111', '0122222222', '0133333333'])
        .order('full_name');

      if (error) throw error;
      setTestUsers(data || []);
      if (data && data.length > 0) {
        setSelectedUser(data[0]);
      }
    } catch (e) {
      console.error('Fetch test users error:', e);
    } finally {
      setLoading(false);
    }
  };

  const fetchNotificationLogs = async () => {
    try {
      const { data, error } = await supabase
        .from('push_notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) throw error;

      // Get user names
      const userIds = [...new Set(data?.map(n => n.user_id) || [])];
      const { data: users } = await supabase
        .from('users')
        .select('id, full_name')
        .in('id', userIds);

      const userMap = new Map(users?.map(u => [u.id, u.full_name]) || []);

      const logsWithNames = data?.map(n => ({
        ...n,
        user_name: userMap.get(n.user_id) || 'Unknown',
      })) || [];

      setNotificationLogs(logsWithNames);
    } catch (e) {
      console.error('Fetch notification logs error:', e);
    }
  };

  const sendTestNotification = async (type: string, title: string, body: string, data?: any) => {
    if (!selectedUser) {
      showAlert('Error', 'Please select a user');

      return;
    }

    setSending(true);
    try {
      const { data: result, error } = await supabase.functions.invoke('send-push-notification', {
        body: {
          user_id: selectedUser.id,
          title,
          body,
          notification_type: type,
          data: data || {},
        },
      });

      if (error) throw error;

      if (result?.success) {
        showAlert('Success', result.message || 'Notification sent successfully');
        fetchNotificationLogs();
      } else {
        showAlert('Error', result?.error || 'Failed to send notification');
      }
    } catch (e: any) {
      console.error('Send notification error:', e);
      showAlert('Error', e.message || 'Failed to send notification');

    } finally {
      setSending(false);
    }
  };

  const sendQuickNotification = (type: string) => {
    const templates: Record<string, { title: string; body: string; data?: any }> = {
      payment_success: {
        title: 'Payment Successful',
        body: `You paid RM 25.00 to Test Cafe`,
        data: { amount: 25, merchant_name: 'Test Cafe' },
      },
      transfer_received: {
        title: 'Money Received!',
        body: `You received RM 50.00 from Test User`,
        data: { amount: 50, sender_name: 'Test User' },
      },
      topup_success: {
        title: 'Top-up Successful',
        body: `Your wallet has been topped up with RM 100.00`,
        data: { amount: 100 },
      },
      merchant_payment: {
        title: 'Payment Received!',
        body: `Customer paid RM 35.00 at Main Branch`,
        data: { amount: 35, customer_name: 'Customer', branch_name: 'Main Branch' },
      },
      withdrawal_status: {
        title: 'Withdrawal Processing',
        body: `Your withdrawal of RM 200.00 is being processed`,
        data: { amount: 200, status: 'processing' },
      },
      referral_bonus: {
        title: 'Referral Bonus!',
        body: `You earned RM 5.00 from a referral`,
        data: { amount: 5, referred_user_name: 'New User' },
      },
      system: {
        title: 'System Notification',
        body: `This is a test system notification`,
        data: {},
      },
    };

    const template = templates[type];
    if (template) {
      sendTestNotification(type, template.title, template.body, template.data);
    }
  };

  const sendCustomNotification = () => {
    if (!customTitle.trim() || !customBody.trim()) {
      showAlert('Error', 'Please enter title and body');

      return;
    }
    sendTestNotification(customType, customTitle, customBody);
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString('en-MY', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading...</Text>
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
        <Text style={styles.headerTitle}>Notification Testing</Text>
        <TouchableOpacity style={styles.refreshButton} onPress={fetchNotificationLogs}>
          <Ionicons name="refresh" size={22} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* User Selection */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Select Test User</Text>
          <View style={styles.userList}>
            {testUsers.map((user) => (
              <TouchableOpacity
                key={user.id}
                style={[
                  styles.userCard,
                  selectedUser?.id === user.id && styles.userCardSelected,
                ]}
                onPress={() => setSelectedUser(user)}
              >
                <View style={styles.userInfo}>
                  <Text style={styles.userName}>{user.full_name}</Text>
                  <Text style={styles.userPhone}>{user.mobile_number}</Text>
                  <Text style={styles.userRole}>{user.role}</Text>
                </View>
                <View style={styles.userStatus}>
                  <View
                    style={[
                      styles.pushTokenStatus,
                      { backgroundColor: user.push_token ? COLORS.success : COLORS.warning },
                    ]}
                  />
                  <Text style={styles.pushTokenText}>
                    {user.push_token ? 'Has Token' : 'No Token'}
                  </Text>
                </View>
                {selectedUser?.id === user.id && (
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Quick Send Notifications */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Quick Send</Text>
          <Text style={styles.sectionSubtitle}>Tap to send a pre-configured notification</Text>
          <View style={styles.quickSendGrid}>
            {notificationTypes.map((type) => (
              <TouchableOpacity
                key={type.value}
                style={styles.quickSendCard}
                onPress={() => sendQuickNotification(type.value)}
                disabled={sending}
              >
                <View style={[styles.quickSendIcon, { backgroundColor: COLORS.secondary + '20' }]}>
                  <Ionicons name={type.icon as any} size={24} color={COLORS.secondary} />
                </View>
                <Text style={styles.quickSendLabel}>{type.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Custom Notification */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Custom Notification</Text>
          <View style={styles.customForm}>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Title</Text>
              <TextInput
                style={styles.input}
                value={customTitle}
                onChangeText={setCustomTitle}
                placeholder="Notification title"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Body</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                value={customBody}
                onChangeText={setCustomBody}
                placeholder="Notification message"
                placeholderTextColor={COLORS.textMuted}
                multiline
                numberOfLines={3}
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Type</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.typeSelector}>
                  {notificationTypes.map((type) => (
                    <TouchableOpacity
                      key={type.value}
                      style={[
                        styles.typeOption,
                        customType === type.value && styles.typeOptionSelected,
                      ]}
                      onPress={() => setCustomType(type.value)}
                    >
                      <Text
                        style={[
                          styles.typeOptionText,
                          customType === type.value && styles.typeOptionTextSelected,
                        ]}
                      >
                        {type.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>
            </View>
            <Button
              title={sending ? 'Sending...' : 'Send Custom Notification'}
              onPress={sendCustomNotification}
              loading={sending}
              fullWidth
            />
          </View>
        </View>

        {/* Notification Logs */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Notifications</Text>
          <View style={styles.logList}>
            {notificationLogs.length === 0 ? (
              <View style={styles.emptyLogs}>
                <Ionicons name="notifications-off-outline" size={48} color={COLORS.textMuted} />
                <Text style={styles.emptyLogsText}>No notifications yet</Text>
              </View>
            ) : (
              notificationLogs.map((log) => (
                <View key={log.id} style={styles.logItem}>
                  <View style={styles.logHeader}>
                    <Text style={styles.logTitle} numberOfLines={1}>
                      {log.title}
                    </Text>
                    <View style={styles.logStatus}>
                      <View
                        style={[
                          styles.statusDot,
                          { backgroundColor: log.is_sent ? COLORS.success : COLORS.warning },
                        ]}
                      />
                      <Text style={styles.statusText}>
                        {log.is_sent ? 'Sent' : 'Pending'}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.logBody} numberOfLines={2}>
                    {log.body}
                  </Text>
                  <View style={styles.logMeta}>
                    <Text style={styles.logUser}>{log.user_name}</Text>
                    <Text style={styles.logType}>{log.notification_type}</Text>
                    <Text style={styles.logTime}>{formatTime(log.created_at)}</Text>
                  </View>
                  {log.is_read && (
                    <View style={styles.readBadge}>
                      <Ionicons name="checkmark-done" size={12} color={COLORS.success} />
                      <Text style={styles.readBadgeText}>Read</Text>
                    </View>
                  )}
                </View>
              ))
            )}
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
  section: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  sectionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.md,
  },
  userList: {
    gap: SPACING.sm,
  },
  userCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  userCardSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  userPhone: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  userRole: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
    textTransform: 'capitalize',
  },
  userStatus: {
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  pushTokenStatus: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginBottom: 4,
  },
  pushTokenText: {
    color: COLORS.textMuted,
    fontSize: 10,
  },
  quickSendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  quickSendCard: {
    width: '31%',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
  },
  quickSendIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  quickSendLabel: {
    color: COLORS.text,
    fontSize: 11,
    textAlign: 'center',
  },
  customForm: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  inputGroup: {
    marginBottom: SPACING.md,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.xs,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 15,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  typeSelector: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  typeOption: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.surface,
  },
  typeOptionSelected: {
    backgroundColor: COLORS.secondary,
  },
  typeOptionText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
  },
  typeOptionTextSelected: {
    color: COLORS.primary,
  },
  logList: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
  },
  emptyLogs: {
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyLogsText: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  logItem: {
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  logTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
    marginRight: SPACING.sm,
  },
  logStatus: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 4,
  },
  statusText: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  logBody: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.sm,
  },
  logMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  logUser: {
    color: COLORS.secondary,
    fontSize: 11,
    fontWeight: '500',
  },
  logType: {
    color: COLORS.textMuted,
    fontSize: 11,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  logTime: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  readBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
  },
  readBadgeText: {
    color: COLORS.success,
    fontSize: 10,
    marginLeft: 2,
  },
});
