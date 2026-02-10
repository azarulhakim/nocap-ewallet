import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, RefreshControl, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface UserRecord {
  id: string;
  full_name: string;
  mobile_number: string;
  role: string;
  status: string;
  referral_code: string;
  referral_count: number;
  created_at: string;
}

export default function AdminUsersScreen() {
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'member' | 'merchant' | 'admin'>('all');
  const [totalUsers, setTotalUsers] = useState(0);
  const [totalWalletBalance, setTotalWalletBalance] = useState(0);

  const fetchUsers = useCallback(async () => {
    try {
      let query = supabase.from('users').select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(100);
      if (roleFilter !== 'all') query = query.eq('role', roleFilter);
      if (search) query = query.or(`full_name.ilike.%${search}%,mobile_number.ilike.%${search}%,referral_code.ilike.%${search}%`);
      
      const { data, count } = await query;
      if (data) { setUsers(data); setTotalUsers(count || data.length); }

      // Get total wallet balance
      const { data: wallets } = await supabase.from('wallets').select('balance');
      if (wallets) {
        const total = wallets.reduce((sum, w) => sum + Number(w.balance || 0), 0);
        setTotalWalletBalance(total);
      }
    } catch (error) {
      console.error('Error fetching users:', error);
    } finally {
      setLoading(false);
    }
  }, [roleFilter, search]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const onRefresh = async () => { setRefreshing(true); await fetchUsers(); setRefreshing(false); };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'admin': return COLORS.error;
      case 'merchant': return COLORS.warning;
      default: return COLORS.info;
    }
  };

  const getStatusColor = (status: string) => status === 'active' ? COLORS.success : COLORS.warning;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <Text style={styles.title}>User Management</Text>
        <Text style={styles.subtitle}>{totalUsers} total users</Text>
      </View>

      {/* Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statCard}>
          <Ionicons name="people" size={20} color={COLORS.info} />
          <Text style={styles.statValue}>{users.filter(u => u.role === 'member').length}</Text>
          <Text style={styles.statLabel}>Members</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="storefront" size={20} color={COLORS.warning} />
          <Text style={styles.statValue}>{users.filter(u => u.role === 'merchant').length}</Text>
          <Text style={styles.statLabel}>Merchants</Text>
        </View>
        <View style={styles.statCard}>
          <Ionicons name="wallet" size={20} color={COLORS.success} />
          <Text style={styles.statValue}>{formatCurrency(totalWalletBalance)}</Text>
          <Text style={styles.statLabel}>Total Balance</Text>
        </View>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={18} color={COLORS.textMuted} />
        <TextInput style={styles.searchInput} placeholder="Search by name, phone, or code..." placeholderTextColor={COLORS.textMuted} value={search} onChangeText={setSearch} />
      </View>

      {/* Role Filter */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filterRow}>
        {(['all', 'member', 'merchant', 'admin'] as const).map(role => (
          <TouchableOpacity key={role} style={[styles.filterChip, roleFilter === role && styles.filterChipActive]} onPress={() => setRoleFilter(role)}>
            <Text style={[styles.filterChipText, roleFilter === role && styles.filterChipTextActive]}>
              {role === 'all' ? 'All' : role.charAt(0).toUpperCase() + role.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Users List */}
      <ScrollView style={{ flex: 1 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}>
        {loading ? (
          <ActivityIndicator size="large" color={COLORS.secondary} style={{ marginTop: SPACING.xl }} />
        ) : users.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="people-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No users found</Text>
          </View>
        ) : (
          users.map(user => (
            <View key={user.id} style={styles.userCard}>
              <View style={styles.userAvatar}>
                <Text style={styles.userAvatarText}>{user.full_name?.charAt(0)?.toUpperCase() || '?'}</Text>
              </View>
              <View style={styles.userInfo}>
                <Text style={styles.userName}>{user.full_name}</Text>
                <Text style={styles.userPhone}>{user.mobile_number}</Text>
                <View style={styles.userMeta}>
                  <View style={[styles.roleBadge, { backgroundColor: getRoleColor(user.role) + '20' }]}>
                    <Text style={[styles.roleBadgeText, { color: getRoleColor(user.role) }]}>{user.role}</Text>
                  </View>
                  <View style={[styles.statusDot, { backgroundColor: getStatusColor(user.status) }]} />
                  <Text style={styles.userCode}>{user.referral_code}</Text>
                  <Text style={styles.userReferrals}>{user.referral_count} refs</Text>
                </View>
              </View>
              <Text style={styles.userDate}>{new Date(user.created_at).toLocaleDateString()}</Text>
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
  statValue: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginTop: 4 },
  statLabel: { color: COLORS.textSecondary, fontSize: 10, marginTop: 2 },
  searchContainer: { flexDirection: 'row', alignItems: 'center', marginHorizontal: SPACING.lg, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.md, marginBottom: SPACING.sm },
  searchInput: { flex: 1, color: COLORS.text, paddingVertical: SPACING.sm, marginLeft: SPACING.sm, fontSize: 14 },
  filterScroll: { maxHeight: 44, marginBottom: SPACING.sm },
  filterRow: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  filterChip: { paddingHorizontal: SPACING.md, paddingVertical: 6, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.full },
  filterChipActive: { backgroundColor: COLORS.secondary },
  filterChipText: { color: COLORS.textSecondary, fontSize: 13 },
  filterChipTextActive: { color: COLORS.primary, fontWeight: '600' },
  userCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, marginHorizontal: SPACING.lg, marginBottom: SPACING.sm, borderRadius: BORDER_RADIUS.md, padding: SPACING.md },
  userAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.secondary + '20', justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md },
  userAvatarText: { color: COLORS.secondary, fontSize: 16, fontWeight: '700' },
  userInfo: { flex: 1 },
  userName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  userPhone: { color: COLORS.textSecondary, fontSize: 12, marginTop: 1 },
  userMeta: { flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 6 },
  roleBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  roleBadgeText: { fontSize: 10, fontWeight: '600' },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  userCode: { color: COLORS.textMuted, fontSize: 10 },
  userReferrals: { color: COLORS.textMuted, fontSize: 10 },
  userDate: { color: COLORS.textMuted, fontSize: 10 },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl },
  emptyText: { color: COLORS.textSecondary, fontSize: 16, marginTop: SPACING.md },
});
