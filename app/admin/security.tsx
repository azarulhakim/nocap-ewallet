import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, StatusBar, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';

export default function AdminSecurityScreen() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pinAttempts, setPinAttempts] = useState<any[]>([]);
  const [stats, setStats] = useState({ totalAttempts: 0, failedAttempts: 0, lockedAccounts: 0, activeUsers: 0 });

  const fetchData = async () => {
    try {
      // Fetch recent PIN attempts
      const { data: attempts } = await supabase.from('pin_attempts').select('*, users(full_name)').order('created_at', { ascending: false }).limit(30);
      if (attempts) setPinAttempts(attempts);

      // Count stats
      const { count: totalAttempts } = await supabase.from('pin_attempts').select('*', { count: 'exact', head: true });
      const { count: failedAttempts } = await supabase.from('pin_attempts').select('*', { count: 'exact', head: true }).eq('success', false);
      const { count: lockedAccounts } = await supabase.from('users').select('*', { count: 'exact', head: true }).eq('status', 'locked');
      const { count: activeUsers } = await supabase.from('users').select('*', { count: 'exact', head: true }).eq('status', 'active');

      setStats({
        totalAttempts: totalAttempts || 0,
        failedAttempts: failedAttempts || 0,
        lockedAccounts: lockedAccounts || 0,
        activeUsers: activeUsers || 0,
      });
    } catch (error) {
      console.error('Error fetching security data:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  const onRefresh = async () => { setRefreshing(true); await fetchData(); setRefreshing(false); };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Text style={styles.title}>Security</Text>
        <Text style={styles.subtitle}>Admin security overview</Text>
      </View>

      <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}>
        {/* Security Stats */}
        <View style={styles.statsGrid}>
          <View style={styles.statCard}>
            <Ionicons name="shield-checkmark" size={24} color={COLORS.success} />
            <Text style={styles.statValue}>{stats.activeUsers}</Text>
            <Text style={styles.statLabel}>Active Users</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="lock-closed" size={24} color={COLORS.error} />
            <Text style={styles.statValue}>{stats.lockedAccounts}</Text>
            <Text style={styles.statLabel}>Locked Accounts</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="key" size={24} color={COLORS.info} />
            <Text style={styles.statValue}>{stats.totalAttempts}</Text>
            <Text style={styles.statLabel}>PIN Attempts</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="alert-circle" size={24} color={COLORS.warning} />
            <Text style={styles.statValue}>{stats.failedAttempts}</Text>
            <Text style={styles.statLabel}>Failed Attempts</Text>
          </View>
        </View>

        {/* Security Policies */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Security Policies</Text>
          <View style={styles.policyCard}>
            {[
              { icon: 'key', label: '6-digit PIN required', status: 'Active', color: COLORS.success },
              { icon: 'lock-closed', label: 'Account lockout after 5 failed attempts', status: 'Active', color: COLORS.success },
              { icon: 'timer', label: 'PIN required for payments > RM 50', status: 'Active', color: COLORS.success },
              { icon: 'shield', label: 'Encrypted wallet transactions', status: 'Active', color: COLORS.success },
              { icon: 'eye-off', label: 'Masked sensitive data in logs', status: 'Active', color: COLORS.success },
            ].map((policy, idx) => (
              <View key={idx} style={styles.policyRow}>
                <Ionicons name={policy.icon as any} size={18} color={COLORS.textSecondary} />
                <Text style={styles.policyLabel}>{policy.label}</Text>
                <View style={[styles.policyStatus, { backgroundColor: policy.color + '20' }]}>
                  <Text style={[styles.policyStatusText, { color: policy.color }]}>{policy.status}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Recent PIN Attempts */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent PIN Attempts</Text>
          {loading ? (
            <ActivityIndicator size="large" color={COLORS.secondary} />
          ) : pinAttempts.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="shield-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No PIN attempts recorded</Text>
            </View>
          ) : (
            pinAttempts.map((attempt, idx) => (
              <View key={attempt.id || idx} style={styles.attemptCard}>
                <View style={[styles.attemptIcon, { backgroundColor: attempt.success ? COLORS.success + '20' : COLORS.error + '20' }]}>
                  <Ionicons name={attempt.success ? 'checkmark' : 'close'} size={16} color={attempt.success ? COLORS.success : COLORS.error} />
                </View>
                <View style={styles.attemptInfo}>
                  <Text style={styles.attemptUser}>{attempt.users?.full_name || 'Unknown User'}</Text>
                  <Text style={styles.attemptAction}>{attempt.action || 'PIN verification'}</Text>
                </View>
                <Text style={styles.attemptDate}>{new Date(attempt.created_at).toLocaleString()}</Text>
              </View>
            ))
          )}
        </View>
        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.sm },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700' },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, marginTop: 2 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: SPACING.lg, marginBottom: SPACING.md, gap: SPACING.sm },
  statCard: { width: '47%', backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, alignItems: 'center' },
  statValue: { color: COLORS.text, fontSize: 22, fontWeight: '700', marginTop: 4 },
  statLabel: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  section: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: '600', marginBottom: SPACING.md },
  policyCard: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md },
  policyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  policyLabel: { flex: 1, color: COLORS.text, fontSize: 13, marginLeft: SPACING.sm },
  policyStatus: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 4 },
  policyStatusText: { fontSize: 10, fontWeight: '600' },
  attemptCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm },
  attemptIcon: { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm },
  attemptInfo: { flex: 1 },
  attemptUser: { color: COLORS.text, fontSize: 13, fontWeight: '500' },
  attemptAction: { color: COLORS.textSecondary, fontSize: 11, marginTop: 1 },
  attemptDate: { color: COLORS.textMuted, fontSize: 10 },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg },
  emptyText: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.md },
});
