import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatDate } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Merchant } from '../lib/store';
import { showAlert } from '../lib/crossPlatformAlert';


export default function AdminMerchantsScreen() {
  const { user, pendingMerchants, setPendingMerchants } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [selectedMerchant, setSelectedMerchant] = useState<Merchant | null>(null);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmModalVisible, setConfirmModalVisible] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'approve' | 'reject' | 'suspend' | null>(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [smsStatus, setSmsStatus] = useState<string>('');

  const fetchMerchants = async () => {
    try {
      let query = supabase
        .from('merchants')
        .select('*, users(full_name, mobile_number)')
        .order('created_at', { ascending: false });

      if (filter !== 'all') {
        query = query.eq('status', filter);
      }

      const { data, error } = await query;

      if (error) {
        console.error('Error fetching merchants:', error);
        return;
      }

      if (data) {
        setMerchants(data as Merchant[]);
        if (filter === 'pending') {
          setPendingMerchants(data as Merchant[]);
        }
      }
    } catch (error) {
      console.error('Fetch merchants error:', error);
    }
  };

  useEffect(() => {
    fetchMerchants();
  }, [filter]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchMerchants();
    setRefreshing(false);
  };

  const showConfirmModal = (action: 'approve' | 'reject' | 'suspend') => {
    setConfirmAction(action);
    setRejectionReason('');
    setSmsStatus('');
    setConfirmModalVisible(true);
  };

  // Send SMS notification via edge function (non-blocking)
  const sendSmsNotification = async (merchantId: string, action: string, reason?: string) => {
    try {
      setSmsStatus('Sending SMS notification...');
      
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('SMS timeout')), 10000)
      );
      
      const smsPromise = supabase.functions.invoke('merchant-approval-sms', {
        body: {
          merchantId,
          action,
          adminId: user?.id,
          rejectionReason: reason,
        },
      });

      const result = await Promise.race([smsPromise, timeoutPromise]) as any;
      
      if (result?.data?.success && result?.data?.data?.smsResult?.sent) {
        setSmsStatus('SMS sent successfully!');
        return true;
      } else {
        setSmsStatus('SMS notification skipped (not configured)');
        return false;
      }
    } catch (error) {
      console.log('SMS notification error (non-critical):', error);
      setSmsStatus('SMS notification skipped');
      return false;
    }
  };

  const executeAction = async () => {
    if (!selectedMerchant || !confirmAction) return;

    setLoading(true);
    setSmsStatus('');

    try {
      // Determine new statuses
      let merchantStatus: string;
      let userStatus: string;

      switch (confirmAction) {
        case 'approve':
          merchantStatus = 'approved';
          userStatus = 'active';
          break;
        case 'reject':
          merchantStatus = 'rejected';
          userStatus = 'inactive';
          break;
        case 'suspend':
          merchantStatus = 'suspended';
          userStatus = 'suspended';
          break;
        default:
          return;
      }

      // Step 1: Update merchant status directly
      const { error: merchantError } = await supabase
        .from('merchants')
        .update({ status: merchantStatus, updated_at: new Date().toISOString() })
        .eq('id', selectedMerchant.id);

      if (merchantError) {
        console.error('Merchant update error:', merchantError);
        showAlert('Error', `Failed to ${confirmAction} merchant: ${merchantError.message}`);

        setLoading(false);
        return;
      }

      // Step 2: Update user status
      const { error: userError } = await supabase
        .from('users')
        .update({ status: userStatus, updated_at: new Date().toISOString() })
        .eq('id', selectedMerchant.user_id);

      if (userError) {
        console.error('User update error:', userError);
        // Don't fail completely, merchant was updated
      }

      // Step 3: Create notification record
      try {
        const notificationTitle = confirmAction === 'approve' 
          ? 'Merchant Approved!' 
          : confirmAction === 'reject' 
            ? 'Application Rejected' 
            : 'Account Suspended';
        
        const notificationBody = confirmAction === 'approve'
          ? `Congratulations! Your merchant application for ${selectedMerchant.business_name} has been approved.`
          : confirmAction === 'reject'
            ? `Your merchant application for ${selectedMerchant.business_name} has been rejected. ${rejectionReason ? `Reason: ${rejectionReason}` : ''}`
            : `Your merchant account for ${selectedMerchant.business_name} has been suspended.`;

        await supabase.from('push_notifications').insert({
          user_id: selectedMerchant.user_id,
          title: notificationTitle,
          body: notificationBody,
          notification_type: `merchant_${confirmAction}`,
          data: JSON.stringify({ 
            merchantId: selectedMerchant.id, 
            action: confirmAction, 
            adminId: user?.id,
            rejectionReason: confirmAction === 'reject' ? rejectionReason : null,
          }),
          is_sent: false,
          is_read: false,
        });
      } catch (notifError) {
        console.log('Notification creation error (non-critical):', notifError);
      }

      // Step 4: Try to send SMS (non-blocking)
      sendSmsNotification(selectedMerchant.id, confirmAction, rejectionReason);

      // Update local state
      if (confirmAction === 'approve' || confirmAction === 'reject') {
        setMerchants(prev => prev.filter((m) => m.id !== selectedMerchant.id));
        setPendingMerchants(pendingMerchants.filter((m) => m.id !== selectedMerchant.id));
      } else {
        await fetchMerchants();
      }

      setConfirmModalVisible(false);
      setDetailModalVisible(false);
      setSelectedMerchant(null);

      showAlert(
        'Success', 
        `Merchant ${confirmAction}${confirmAction === 'approve' ? 'd' : 'ed'} successfully!\n\nA notification has been created for the merchant.`
      );

    } catch (error) {
      console.error('Action error:', error);
      showAlert('Error', 'An unexpected error occurred. Please try again.');

    } finally {
      setLoading(false);
      setConfirmAction(null);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved':
        return COLORS.success;
      case 'rejected':
        return COLORS.error;
      case 'suspended':
        return COLORS.error;
      default:
        return COLORS.warning;
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'approved':
        return 'checkmark-circle';
      case 'rejected':
        return 'close-circle';
      case 'suspended':
        return 'ban';
      default:
        return 'time';
    }
  };

  const getConfirmModalContent = () => {
    if (!selectedMerchant || !confirmAction) return { title: '', message: '', buttonText: '', buttonColor: COLORS.primary, icon: 'help' as const };

    switch (confirmAction) {
      case 'approve':
        return {
          title: 'Approve Merchant',
          message: `Are you sure you want to approve "${selectedMerchant.business_name}"?\n\nThey will be able to start accepting payments.`,
          buttonText: 'Approve',
          buttonColor: COLORS.success,
          icon: 'checkmark-circle' as const,
        };
      case 'reject':
        return {
          title: 'Reject Merchant',
          message: `Are you sure you want to reject "${selectedMerchant.business_name}"?`,
          buttonText: 'Reject',
          buttonColor: COLORS.error,
          icon: 'close-circle' as const,
        };
      case 'suspend':
        return {
          title: 'Suspend Merchant',
          message: `Are you sure you want to suspend "${selectedMerchant.business_name}"?\n\nThey will no longer be able to accept payments.`,
          buttonText: 'Suspend',
          buttonColor: COLORS.error,
          icon: 'ban' as const,
        };
      default:
        return { title: '', message: '', buttonText: '', buttonColor: COLORS.primary, icon: 'help' as const };
    }
  };

  const confirmContent = getConfirmModalContent();

  const renderMerchantCard = (merchant: Merchant) => (
    <TouchableOpacity
      key={merchant.id}
      style={styles.merchantCard}
      onPress={() => {
        setSelectedMerchant(merchant);
        setDetailModalVisible(true);
      }}
    >
      <View style={styles.merchantHeader}>
        <View style={styles.merchantIcon}>
          <Ionicons name="storefront" size={24} color={COLORS.secondary} />
        </View>
        <View style={styles.merchantInfo}>
          <Text style={styles.merchantName}>{merchant.business_name}</Text>
          <Text style={styles.merchantManager}>{merchant.manager_name}</Text>
        </View>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: getStatusColor(merchant.status) + '20' },
          ]}
        >
          <Ionicons 
            name={getStatusIcon(merchant.status)} 
            size={12} 
            color={getStatusColor(merchant.status)} 
            style={{ marginRight: 4 }}
          />
          <Text
            style={[styles.statusText, { color: getStatusColor(merchant.status) }]}
          >
            {merchant.status.toUpperCase()}
          </Text>
        </View>
      </View>
      
      <View style={styles.merchantDetails}>
        <View style={styles.detailItem}>
          <Ionicons name="call" size={14} color={COLORS.textSecondary} />
          <Text style={styles.merchantDetail}>{merchant.business_mobile}</Text>
        </View>
        <View style={styles.detailItem}>
          <Ionicons name="calendar" size={14} color={COLORS.textSecondary} />
          <Text style={styles.merchantDetail}>{formatDate(merchant.created_at)}</Text>
        </View>
      </View>

      {/* Quick action buttons for pending merchants */}
      {merchant.status === 'pending' && (
        <View style={styles.quickActions}>
          <TouchableOpacity
            style={[styles.quickActionBtn, styles.approveBtn]}
            onPress={(e) => {
              e.stopPropagation();
              setSelectedMerchant(merchant);
              showConfirmModal('approve');
            }}
          >
            <Ionicons name="checkmark" size={16} color="#fff" />
            <Text style={styles.quickActionText}>Approve</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.quickActionBtn, styles.rejectBtn]}
            onPress={(e) => {
              e.stopPropagation();
              setSelectedMerchant(merchant);
              showConfirmModal('reject');
            }}
          >
            <Ionicons name="close" size={16} color="#fff" />
            <Text style={styles.quickActionText}>Reject</Text>
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Merchant Approvals</Text>
        <Text style={styles.subtitle}>Review and manage merchant applications</Text>
      </View>

      {/* Stats Cards */}
      <View style={styles.statsContainer}>
        <View style={[styles.statCard, { backgroundColor: COLORS.warning + '20' }]}>
          <Ionicons name="time" size={20} color={COLORS.warning} />
          <Text style={[styles.statNumber, { color: COLORS.warning }]}>
            {merchants.filter(m => m.status === 'pending').length}
          </Text>
          <Text style={styles.statLabel}>Pending</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: COLORS.success + '20' }]}>
          <Ionicons name="checkmark-circle" size={20} color={COLORS.success} />
          <Text style={[styles.statNumber, { color: COLORS.success }]}>
            {merchants.filter(m => m.status === 'approved').length}
          </Text>
          <Text style={styles.statLabel}>Approved</Text>
        </View>
        <View style={[styles.statCard, { backgroundColor: COLORS.error + '20' }]}>
          <Ionicons name="close-circle" size={20} color={COLORS.error} />
          <Text style={[styles.statNumber, { color: COLORS.error }]}>
            {merchants.filter(m => m.status === 'rejected').length}
          </Text>
          <Text style={styles.statLabel}>Rejected</Text>
        </View>
      </View>

      {/* Filters */}
      <View style={styles.filterContainer}>
        {[
          { key: 'pending', label: 'Pending', icon: 'time' },
          { key: 'approved', label: 'Approved', icon: 'checkmark-circle' },
          { key: 'rejected', label: 'Rejected', icon: 'close-circle' },
          { key: 'all', label: 'All', icon: 'list' },
        ].map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[
              styles.filterChip,
              filter === item.key && styles.filterChipActive,
            ]}
            onPress={() => setFilter(item.key as any)}
          >
            <Ionicons 
              name={item.icon as any} 
              size={14} 
              color={filter === item.key ? COLORS.primary : COLORS.textSecondary} 
            />
            <Text
              style={[
                styles.filterChipText,
                filter === item.key && styles.filterChipTextActive,
              ]}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        ))}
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
        style={styles.merchantsList}
      >
        <Text style={styles.merchantsCount}>
          {merchants.length} merchant{merchants.length !== 1 ? 's' : ''} found
        </Text>

        {merchants.length > 0 ? (
          merchants.map(renderMerchantCard)
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="storefront" size={64} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No merchants found</Text>
            <Text style={styles.emptySubtext}>
              {filter === 'pending' 
                ? 'No pending applications to review' 
                : `No ${filter} merchants`}
            </Text>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Detail Modal */}
      <Modal
        visible={detailModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDetailModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Merchant Details</Text>
              <TouchableOpacity 
                onPress={() => setDetailModalVisible(false)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {selectedMerchant && (
              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Status Banner */}
                <View style={[styles.statusBanner, { backgroundColor: getStatusColor(selectedMerchant.status) + '15' }]}>
                  <Ionicons 
                    name={getStatusIcon(selectedMerchant.status)} 
                    size={24} 
                    color={getStatusColor(selectedMerchant.status)} 
                  />
                  <View style={styles.statusBannerText}>
                    <Text style={[styles.statusBannerTitle, { color: getStatusColor(selectedMerchant.status) }]}>
                      {selectedMerchant.status.charAt(0).toUpperCase() + selectedMerchant.status.slice(1)}
                    </Text>
                    <Text style={styles.statusBannerSubtitle}>
                      Applied on {formatDate(selectedMerchant.created_at)}
                    </Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Business Information</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Business Name</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.business_name}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Company Name</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.company_name || '-'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>SSM Number</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.company_registration_number || '-'}</Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Manager Information</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Name</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.manager_name}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>MyKad</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.manager_mykad || '-'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Mobile</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.business_mobile}</Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Bank Details</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Bank</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.bank_name || '-'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Account Number</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.bank_account_number || '-'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Account Name</Text>
                    <Text style={styles.detailValue}>{selectedMerchant.business_account_name || '-'}</Text>
                  </View>
                </View>

                {selectedMerchant.status === 'pending' && (
                  <View style={styles.actionButtons}>
                    <TouchableOpacity
                      style={[styles.actionButton, styles.approveButton]}
                      onPress={() => showConfirmModal('approve')}
                      disabled={loading}
                    >
                      <Ionicons name="checkmark-circle" size={20} color="#fff" />
                      <Text style={styles.actionButtonText}>Approve Merchant</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.actionButton, styles.rejectButton]}
                      onPress={() => showConfirmModal('reject')}
                      disabled={loading}
                    >
                      <Ionicons name="close-circle" size={20} color="#fff" />
                      <Text style={styles.actionButtonText}>Reject Merchant</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {selectedMerchant.status === 'approved' && (
                  <TouchableOpacity
                    style={[styles.actionButton, styles.suspendButton]}
                    onPress={() => showConfirmModal('suspend')}
                    disabled={loading}
                  >
                    <Ionicons name="ban" size={20} color="#fff" />
                    <Text style={styles.actionButtonText}>Suspend Merchant</Text>
                  </TouchableOpacity>
                )}

                <View style={{ height: 20 }} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Confirmation Modal */}
      <Modal
        visible={confirmModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => !loading && setConfirmModalVisible(false)}
      >
        <View style={styles.confirmOverlay}>
          <View style={styles.confirmModal}>
            <View style={[styles.confirmIconContainer, { backgroundColor: confirmContent.buttonColor + '15' }]}>
              <Ionicons 
                name={confirmContent.icon} 
                size={48} 
                color={confirmContent.buttonColor} 
              />
            </View>
            <Text style={styles.confirmTitle}>{confirmContent.title}</Text>
            <Text style={styles.confirmMessage}>{confirmContent.message}</Text>
            
            {/* Rejection reason input */}
            {confirmAction === 'reject' && (
              <View style={styles.rejectionReasonContainer}>
                <Text style={styles.rejectionReasonLabel}>Rejection Reason (optional)</Text>
                <TextInput
                  style={styles.rejectionReasonInput}
                  placeholder="e.g., Incomplete documents, Invalid SSM number..."
                  placeholderTextColor={COLORS.textMuted}
                  value={rejectionReason}
                  onChangeText={setRejectionReason}
                  multiline
                  numberOfLines={3}
                />
              </View>
            )}

            {/* SMS notification info */}
            <View style={styles.smsInfoContainer}>
              <Ionicons name="notifications" size={16} color={COLORS.secondary} />
              <Text style={styles.smsInfoText}>
                A notification will be sent to the merchant
              </Text>
            </View>

            {/* SMS Status */}
            {smsStatus ? (
              <View style={styles.smsStatusContainer}>
                <ActivityIndicator size="small" color={COLORS.secondary} />
                <Text style={styles.smsStatusText}>{smsStatus}</Text>
              </View>
            ) : null}
            
            <View style={styles.confirmButtons}>
              <TouchableOpacity
                style={[styles.confirmBtn, styles.cancelBtn]}
                onPress={() => setConfirmModalVisible(false)}
                disabled={loading}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.confirmBtn, { backgroundColor: confirmContent.buttonColor }]}
                onPress={executeAction}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color="#fff" size="small" />
                ) : (
                  <Text style={styles.confirmBtnText}>{confirmContent.buttonText}</Text>
                )}
              </TouchableOpacity>
            </View>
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
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 4,
  },
  statsContainer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  statCard: {
    flex: 1,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: 24,
    fontWeight: '700',
    marginTop: 4,
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 2,
  },
  filterContainer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.full,
    gap: 6,
  },
  filterChipActive: {
    backgroundColor: COLORS.secondary,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  filterChipTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  merchantsList: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  merchantsCount: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.md,
  },
  merchantCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  merchantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  merchantIcon: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  merchantManager: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  merchantDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  merchantDetail: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  quickActions: {
    flexDirection: 'row',
    marginTop: SPACING.md,
    paddingTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: SPACING.sm,
  },
  quickActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    gap: 6,
  },
  approveBtn: {
    backgroundColor: COLORS.success,
  },
  rejectBtn: {
    backgroundColor: COLORS.error,
  },
  quickActionText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xxl,
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  closeButton: {
    padding: SPACING.xs,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
    gap: SPACING.md,
  },
  statusBannerText: {
    flex: 1,
  },
  statusBannerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  statusBannerSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  detailSection: {
    marginBottom: SPACING.lg,
  },
  detailSectionTitle: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  detailValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    maxWidth: '60%',
    textAlign: 'right',
  },
  actionButtons: {
    marginTop: SPACING.lg,
    gap: SPACING.sm,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
    gap: SPACING.sm,
  },
  approveButton: {
    backgroundColor: COLORS.success,
  },
  rejectButton: {
    backgroundColor: COLORS.error,
  },
  suspendButton: {
    backgroundColor: COLORS.error,
    marginTop: SPACING.lg,
  },
  actionButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  confirmOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  confirmModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  confirmIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  confirmMessage: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: SPACING.md,
  },
  rejectionReasonContainer: {
    width: '100%',
    marginBottom: SPACING.md,
  },
  rejectionReasonLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.xs,
  },
  rejectionReasonInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 14,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  smsInfoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
    gap: SPACING.sm,
    width: '100%',
  },
  smsInfoText: {
    color: COLORS.secondary,
    fontSize: 12,
    flex: 1,
  },
  smsStatusContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  smsStatusText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  confirmButtons: {
    flexDirection: 'row',
    gap: SPACING.sm,
    width: '100%',
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  cancelBtn: {
    backgroundColor: COLORS.card,
  },
  cancelBtnText: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  confirmBtnText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});
