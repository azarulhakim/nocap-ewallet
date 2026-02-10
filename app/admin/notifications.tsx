import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, RefreshControl, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface NotificationRecord {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: string;
  read: boolean;
  created_at: string;
  users?: { full_name: string };
}

export default function AdminNotificationsScreen() {
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [typeFilter, setTypeFilter] = useState('all');

  const fetchNotifications = async () => {
    try {
      let query = supabase.from('notifications').select('*, users(full_name)', { count: 'exact' }).order('created_at', { ascending: false }).limit(50);
      if (typeFilter !== 'all') query = query.eq('type', typeFilter);
      
      const { data, count } = await query;
      if (data) { setNotifications(data); setTotalCount(count || data.length); }

      const { count: unread } = await supabase.from('notifications').select('*', { count: 'exact', head: true }).eq('read', false);
      setUnreadCount(unread || 0);
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchNotifications(); }, [typeFilter]);

  const onRefresh = async () => { setRefreshing(true); await fetchNotifications(); setRefreshing(false); };

  const getTypeIcon = (type: string): any => {
    switch (type) {
      case 'payment': return 'card';
      case 'commission': return 'cash';
      case 'topup': return 'wallet';
      case 'transfer': return 'swap-horizontal';
      default: return 'notifications';
    }
  };

  const getTypeColor = (type: string) => {
    switch (type) {
      case 'payment': return COLORS.success;
      case 'commission': return COLORS.warning;
      case 'topup': return COLORS.info;
      case 'transfer': return COLORS.secondary;
      default: return COLORS.textMuted;
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Text style={styles.title}>System Notifications</Text>
        <Text style={styles.subtitle}>{totalCount} total, {unreadCount} unread</Text>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Ionicons name="notifications" size={20} color={COLORS.info} />
          <Text style={styles.statValue}>{totalCount}</Text>
          <Text style={styles.statLabel}>Total</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="mail-unread" size={20} color={COLORS.warning} />
          <Text style={styles.statValue}>{unreadCount}</Text>
          <Text style={styles.statLabel}>Unread</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="checkmark-done" size={20} color={COLORS.success} />
          <Text style={styles.statValue}>{totalCount - unreadCount}</Text>
          <Text style={styles.statLabel}>Read</Text>
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filterRow}>
        {['all', 'payment', 'commission', 'topup', 'transfer'].map(type => (
          <TouchableOpacity key={type} style={[styles.filterChip, typeFilter === type && styles.filterChipActive]} onPress={() => setTypeFilter(type)}>
            <Text style={[styles.filterChipText, typeFilter === type && styles.filterChipTextActive]}>
              {type === 'all' ? 'All' : type.charAt(0).toUpperCase() + type.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}>
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.secondary} style={{ marginTop: SPACING.xl }} />
        ) : notifications.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="notifications-off-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No notifications found</Text>
          </View>
        ) : (
          notifications.map(notif => (
            <View key={notif.id} style={[styles.notifCard, !notif.read && styles.notifUnread]}>
              <View style={[styles.notifIcon, { backgroundColor: getTypeColor(notif.type) + '20' }]}>
                <Ionicons name={getTypeIcon(notif.type)} size={20} color={getTypeColor(notif.type)} />
              </View>
              <View style={styles.notifContent}>
                <Text style={styles.notifTitle}>{notif.title}</Text>
                <Text style={styles.notifMessage} numberOfLines={2}>{notif.message}</Text>
                <View style={styles.notifMeta}>
                  <Text style={styles.notifUser}>{notif.users?.full_name || 'System'}</Text>
                  <Text style={styles.notifDate}>{new Date(notif.created_at).toLocaleString()}</Text>
                </View>
              </View>
              {!notif.read && <View style={styles.unreadDot} />}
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
  statsRow: { flexDirection: 'row', paddingHorizontal: SPACING.lg, marginBottom: SPACING.md, gap: SPACING.sm },
  statCard: { flex: 1, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, alignItems: 'center' },
  statValue: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginTop: 4 },
  statLabel: { color: COLORS.textSecondary, fontSize: 10, marginTop: 2 },
  filterScroll: { maxHeight: 44, marginBottom: SPACING.sm },
  filterRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  filterChip: { paddingHorizontal: SPACING.md, paddingVertical: 6, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.full },
  filterChipActive: { backgroundColor: COLORS.secondary },
  filterChipText: { color: COLORS.textSecondary, fontSize: 13 },
  filterChipTextActive: { color: COLORS.primary, fontWeight: '600' },
  notifCard: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: COLORS.card, marginHorizontal: SPACING.lg, marginBottom: SPACING.sm, borderRadius: BORDER_RADIUS.md, padding: SPACING.md },
  notifUnread: { borderLeftWidth: 3, borderLeftColor: COLORS.secondary },
  notifIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md },
  notifContent: { flex: 1 },
  notifTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  notifMessage: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 18 },
  notifMeta: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  notifUser: { color: COLORS.textMuted, fontSize: 10 },
  notifDate: { color: COLORS.textMuted, fontSize: 10 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.secondary, marginLeft: SPACING.sm },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl },
  emptyText: { color: COLORS.textSecondary, fontSize: 16, marginTop: SPACING.md },
});
