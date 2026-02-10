import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface LogEntry {
  id: string;
  type: string;
  user_name: string;
  description: string;
  amount?: number;
  status: string;
  created_at: string;
}

export default function AdminLogsScreen() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [logType, setLogType] = useState('all');

  const fetchLogs = async () => {
    try {
      // Fetch recent transactions as system activity logs
      let query = supabase.from('transactions').select('*, users(full_name)').order('created_at', { ascending: false }).limit(50);
      if (logType !== 'all') query = query.eq('transaction_type', logType);

      const { data } = await query;
      if (data) {
        const mapped: LogEntry[] = data.map((tx: any) => ({
          id: tx.id,
          type: tx.transaction_type,
          user_name: tx.users?.full_name || 'System',
          description: tx.description || `${tx.transaction_type} - ${tx.reference_number}`,
          amount: tx.amount,
          status: tx.status,
          created_at: tx.created_at,
        }));
        setLogs(mapped);
      }
    } catch (error) {
      console.error('Error fetching logs:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchLogs(); }, [logType]);

  const onRefresh = async () => { setRefreshing(true); await fetchLogs(); setRefreshing(false); };

  const getTypeIcon = (type: string): any => {
    switch (type) {
      case 'payment': return 'card';
      case 'topup': return 'wallet';
      case 'transfer': return 'swap-horizontal';
      case 'commission': return 'cash';
      case 'cashback': return 'gift';
      case 'withdrawal': return 'arrow-down';
      default: return 'document-text';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'payment': return COLORS.success;
      case 'topup': return COLORS.info;
      case 'transfer': return COLORS.secondary;
      case 'commission': return COLORS.warning;
      case 'cashback': return '#8B5CF6';
      default: return COLORS.textMuted;
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return COLORS.success;
      case 'pending': return COLORS.warning;
      case 'failed': return COLORS.error;
      default: return COLORS.textMuted;
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Text style={styles.title}>System Logs</Text>
        <Text style={styles.subtitle}>Transaction activity log</Text>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filterRow}>
        {['all', 'payment', 'topup', 'transfer', 'commission', 'cashback'].map(type => (
          <TouchableOpacity key={type} style={[styles.filterChip, logType === type && styles.filterChipActive]} onPress={() => setLogType(type)}>
            <Text style={[styles.filterChipText, logType === type && styles.filterChipTextActive]}>
              {type === 'all' ? 'All' : type.charAt(0).toUpperCase() + type.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}>
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.secondary} style={{ marginTop: SPACING.xl }} />
        ) : logs.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="document-text-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No logs found</Text>
          </View>
        ) : (
          logs.map(log => (
            <View key={log.id} style={styles.logCard}>
              <View style={[styles.logIcon, { backgroundColor: getTypeColor(log.type) + '20' }]}>
                <Ionicons name={getTypeIcon(log.type)} size={18} color={getTypeColor(log.type)} />
              </View>
              <View style={styles.logContent}>
                <View style={styles.logTopRow}>
                  <Text style={styles.logType}>{log.type.toUpperCase()}</Text>
                  <View style={[styles.logStatus, { backgroundColor: getStatusColor(log.status) + '20' }]}>
                    <Text style={[styles.logStatusText, { color: getStatusColor(log.status) }]}>{log.status}</Text>
                  </View>
                </View>
                <Text style={styles.logDescription} numberOfLines={2}>{log.description}</Text>
                <View style={styles.logBottomRow}>
                  <Text style={styles.logUser}>{log.user_name}</Text>
                  {log.amount ? <Text style={styles.logAmount}>{formatCurrency(log.amount)}</Text> : null}
                  <Text style={styles.logDate}>{new Date(log.created_at).toLocaleString()}</Text>
                </View>
              </View>
            </View>
          ))
        )}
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
  filterScroll: { maxHeight: 44, marginBottom: SPACING.sm },
  filterRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  filterChip: { paddingHorizontal: SPACING.md, paddingVertical: 6, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.full },
  filterChipActive: { backgroundColor: COLORS.secondary },
  filterChipText: { color: COLORS.textSecondary, fontSize: 13 },
  filterChipTextActive: { color: COLORS.primary, fontWeight: '600' },
  logCard: { flexDirection: 'row', backgroundColor: COLORS.card, marginHorizontal: SPACING.lg, marginBottom: SPACING.sm, borderRadius: BORDER_RADIUS.md, padding: SPACING.md },
  logIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm },
  logContent: { flex: 1 },
  logTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  logType: { color: COLORS.text, fontSize: 11, fontWeight: '700' },
  logStatus: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  logStatusText: { fontSize: 9, fontWeight: '600' },
  logDescription: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 16, marginBottom: 4 },
  logBottomRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logUser: { color: COLORS.textMuted, fontSize: 10 },
  logAmount: { color: COLORS.text, fontSize: 10, fontWeight: '600' },
  logDate: { color: COLORS.textMuted, fontSize: 10, marginLeft: 'auto' },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl },
  emptyText: { color: COLORS.textSecondary, fontSize: 16, marginTop: SPACING.md },
});
