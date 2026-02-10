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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Branch } from '../lib/store';
import Button from '../components/Button';
import Input from '../components/Input';
import QRCodeGenerator from '../components/QRCodeGenerator';
import { safeShare, copyToClipboard } from '../lib/shareUtils';

// Generate unique QR code data for a branch
const generateQRCodeData = (merchantId: string) => {
  const timestamp = Date.now().toString(36).toUpperCase();
  const randomPart = Math.random().toString(36).substring(2, 8).toUpperCase();
  const uniqueCode = `NOCAP-${merchantId.substring(0, 8).toUpperCase()}-${timestamp}${randomPart}`;
  return uniqueCode;
};

export default function BranchesScreen() {
  const { merchant, branches, setBranches } = useAppStore();
  const [modalVisible, setModalVisible] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchAddress, setBranchAddress] = useState('');
  const [branchCommissionRate, setBranchCommissionRate] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [qrModalVisible, setQrModalVisible] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [editCommissionModalVisible, setEditCommissionModalVisible] = useState(false);
  const [editCommissionRate, setEditCommissionRate] = useState('');
  const [editCommissionBranch, setEditCommissionBranch] = useState<Branch | null>(null);
  const [savingCommission, setSavingCommission] = useState(false);


  const fetchBranches = async () => {
    if (!merchant) return;

    const { data } = await supabase
      .from('branches')
      .select('*')
      .eq('merchant_id', merchant.id)
      .order('created_at', { ascending: false });

    if (data) {
      setBranches(data);
    }
  };

  useEffect(() => {
    // Delay fetch to prevent network overload after login
    const timer = setTimeout(() => {
      fetchBranches();
    }, 2000);
    
    return () => clearTimeout(timer);
  }, [merchant?.id]);

  const handleAddBranch = async () => {
    if (!branchName.trim()) {
      Alert.alert('Error', 'Please enter a branch name');
      return;
    }

    if (!merchant) {
      Alert.alert('Error', 'Merchant information not found');
      return;
    }

    setLoading(true);
    try {
      const qrCode = generateQRCodeData(merchant.id);
      const commRate = branchCommissionRate.trim() ? parseFloat(branchCommissionRate) : null;

      const insertData: any = {
        merchant_id: merchant.id,
        branch_name: branchName.trim(),
        address: branchAddress.trim() || null,
        qr_code: qrCode,
        commission_rate: commRate,
        is_active: true,
      };

      const { data, error } = await supabase
        .from('branches')
        .insert(insertData)
        .select()
        .single();

      if (error) {
        console.error('Branch insert error:', error);
        throw error;
      }

      if (data) {
        setBranches([data, ...branches]);
        setModalVisible(false);
        setBranchName('');
        setBranchAddress('');
        setBranchCommissionRate('');
        Alert.alert('Success', 'Branch added successfully with unique QR code!');
      }
    } catch (error: any) {
      console.error('Add branch error:', error);
      Alert.alert('Error', error.message || 'Failed to add branch. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCommissionRate = async () => {
    if (!editCommissionBranch) return;
    const rate = editCommissionRate.trim() ? parseFloat(editCommissionRate) : null;
    if (rate !== null && (isNaN(rate) || rate < 0 || rate > 50)) {
      Alert.alert('Invalid Rate', 'Commission rate must be between 0% and 50%');
      return;
    }
    setSavingCommission(true);
    try {
      const { error } = await supabase
        .from('branches')
        .update({ commission_rate: rate })
        .eq('id', editCommissionBranch.id);
      if (error) throw error;
      setBranches(branches.map(b => b.id === editCommissionBranch.id ? { ...b, commission_rate: rate } : b));
      setEditCommissionModalVisible(false);
      Alert.alert('Success', rate !== null ? `Commission rate set to ${rate}%` : 'Commission rate reset to merchant default');
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to update commission rate');
    } finally {
      setSavingCommission(false);
    }
  };

  const openEditCommission = (branch: Branch) => {
    setEditCommissionBranch(branch);
    setEditCommissionRate(branch.commission_rate != null ? branch.commission_rate.toString() : '');
    setEditCommissionModalVisible(true);
  };




  const toggleBranchStatus = async (branch: Branch) => {
    try {
      const { error } = await supabase
        .from('branches')
        .update({ is_active: !branch.is_active })
        .eq('id', branch.id);

      if (error) throw error;

      setBranches(
        branches.map((b) =>
          b.id === branch.id ? { ...b, is_active: !b.is_active } : b
        )
      );
    } catch (error) {
      console.error('Toggle status error:', error);
      Alert.alert('Error', 'Failed to update branch status');
    }
  };

  const showQRCode = (branch: Branch) => {
    setSelectedBranch(branch);
    setQrModalVisible(true);
  };

  const getQRPayloadForBranch = (branch: Branch): string => {
    // Use just the QR code string for simpler, more reliable scanning
    return branch.qr_code || '';
  };

  const handleCopyQRCode = async () => {
    if (!selectedBranch) {
      Alert.alert('Error', 'No branch selected');
      return;
    }
    
    const qrCode = selectedBranch.qr_code || '';
    await copyToClipboard(qrCode, `QR code copied to clipboard:\n${qrCode}`);
  };

  const handleShareQRCode = async () => {
    if (!selectedBranch) {
      Alert.alert('Error', 'No branch selected');
      return;
    }
    
    const qrCode = selectedBranch.qr_code || '';
    const merchantName = merchant?.business_name || 'Merchant';
    const branchNameText = selectedBranch.branch_name || 'Branch';
    
    const shareMessage = `NOCAP Payment QR Code

Merchant: ${merchantName}
Branch: ${branchNameText}
QR Code: ${qrCode}

Customers can scan this QR code or enter the code manually to make payments.`;

    await safeShare({
      message: shareMessage,
      title: `${branchNameText} - Payment QR Code`,
      fallbackMessage: 'QR code details have been copied to your clipboard.',
    });
  };


  const regenerateQRCode = async (branch: Branch) => {
    if (!merchant) {
      Alert.alert('Error', 'Merchant information not found');
      return;
    }

    Alert.alert(
      'Regenerate QR Code',
      'Are you sure you want to regenerate the QR code for this branch? The old QR code will no longer work.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Regenerate',
          style: 'destructive',
          onPress: async () => {
            setRegenerating(true);
            try {
              const newQrCode = generateQRCodeData(merchant.id);
              console.log('Regenerating QR code:', newQrCode);

              const { error } = await supabase
                .from('branches')
                .update({ qr_code: newQrCode })
                .eq('id', branch.id);

              if (error) {
                console.error('Regenerate error:', error);
                throw error;
              }

              // Update local state
              const updatedBranches = branches.map((b) =>
                b.id === branch.id ? { ...b, qr_code: newQrCode } : b
              );
              setBranches(updatedBranches);

              // Update selected branch if it's the same one
              if (selectedBranch?.id === branch.id) {
                setSelectedBranch({ ...branch, qr_code: newQrCode });
              }

              Alert.alert('Success', 'QR code regenerated successfully!');
            } catch (error: any) {
              console.error('Regenerate QR error:', error);
              Alert.alert('Error', error.message || 'Failed to regenerate QR code');
            } finally {
              setRegenerating(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Branches</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setModalVisible(true)}
        >
          <Ionicons name="add" size={24} color={COLORS.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Stats */}
        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>{branches.length}</Text>
            <Text style={styles.statLabel}>Total Branches</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>
              {branches.filter((b) => b.is_active).length}
            </Text>
            <Text style={styles.statLabel}>Active</Text>
          </View>
          <View style={styles.statCard}>
            <Text style={styles.statValue}>
              {branches.filter((b) => !b.is_active).length}
            </Text>
            <Text style={styles.statLabel}>Inactive</Text>
          </View>
        </View>

        {/* Branches List */}
        <View style={styles.branchesList}>
          {branches.length > 0 ? (
            branches.map((branch) => (
              <View key={branch.id} style={styles.branchCard}>
                <View style={styles.branchHeader}>
                  <View style={styles.branchInfo}>
                    <View style={styles.branchIconContainer}>
                      <Ionicons name="storefront" size={24} color={COLORS.secondary} />
                    </View>
                    <View style={styles.branchDetails}>
                      <Text style={styles.branchName}>{branch.branch_name}</Text>
                      {branch.address && (
                        <Text style={styles.branchAddress}>{branch.address}</Text>
                      )}
                    </View>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: branch.is_active ? COLORS.success + '20' : COLORS.error + '20' },
                    ]}
                  >
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: branch.is_active ? COLORS.success : COLORS.error },
                      ]}
                    />
                    <Text
                      style={[
                        styles.statusText,
                        { color: branch.is_active ? COLORS.success : COLORS.error },
                      ]}
                    >
                      {branch.is_active ? 'Active' : 'Inactive'}
                    </Text>
                  </View>
                </View>

                {/* Commission Rate Display */}
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.secondary + '10', borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md }}
                  onPress={() => openEditCommission(branch)}
                >
                  <Ionicons name="pricetag" size={20} color={COLORS.secondary} />
                  <View style={{ flex: 1, marginLeft: SPACING.sm }}>
                    <Text style={{ color: COLORS.textSecondary, fontSize: 11 }}>Commission Rate (Cashback Pool)</Text>
                    <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '700' }}>
                      {branch.commission_rate != null ? `${branch.commission_rate}%` : `${merchant?.commission_rate || 10}% (default)`}
                    </Text>
                  </View>
                  <Ionicons name="create-outline" size={18} color={COLORS.secondary} />
                </TouchableOpacity>

                <View style={styles.branchActions}>
                  <TouchableOpacity style={styles.branchActionButton} onPress={() => showQRCode(branch)}>
                    <Ionicons name="qr-code" size={18} color={COLORS.secondary} />
                    <Text style={styles.branchActionText}>View QR</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.branchActionButton} onPress={() => openEditCommission(branch)}>
                    <Ionicons name="pricetag" size={18} color={COLORS.secondary} />
                    <Text style={styles.branchActionText}>Commission</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.branchActionButton} onPress={() => toggleBranchStatus(branch)}>
                    <Ionicons name={branch.is_active ? 'pause-circle' : 'play-circle'} size={18} color={branch.is_active ? COLORS.warning : COLORS.success} />
                    <Text style={styles.branchActionText}>{branch.is_active ? 'Deactivate' : 'Activate'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconContainer}>
                <Ionicons name="storefront" size={64} color={COLORS.secondary} />
              </View>
              <Text style={styles.emptyText}>No branches yet</Text>
              <Text style={styles.emptySubtext}>Add your first branch to start accepting payments</Text>
              <Button title="Add Your First Branch" onPress={() => setModalVisible(true)} style={{ marginTop: SPACING.lg }} />
            </View>
          )}
        </View>
        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Add Branch Modal */}
      <Modal visible={modalVisible} animationType="slide" transparent onRequestClose={() => setModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Branch</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            <Input label="Branch Name" placeholder="e.g., Main Branch" value={branchName} onChangeText={setBranchName} icon="storefront" />
            <Input label="Address (Optional)" placeholder="Enter branch address" value={branchAddress} onChangeText={setBranchAddress} icon="location" />
            <Input label="Commission Rate % (Optional)" placeholder="e.g., 10 (leave blank for merchant default)" value={branchCommissionRate} onChangeText={setBranchCommissionRate} icon="pricetag" keyboardType="decimal-pad" />
            <View style={styles.infoBox}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <View style={styles.infoBoxContent}>
                <Text style={styles.infoBoxTitle}>Commission Rate</Text>
                <Text style={styles.infoText}>This percentage of each transaction is distributed as cashback to the payer and their referral chain (up to 6 tiers).</Text>
              </View>
            </View>
            <Button title="Create Branch" onPress={handleAddBranch} loading={loading} fullWidth />
          </View>
        </View>
      </Modal>

      {/* Edit Commission Modal */}
      <Modal visible={editCommissionModalVisible} animationType="slide" transparent onRequestClose={() => setEditCommissionModalVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Branch Commission Rate</Text>
              <TouchableOpacity onPress={() => setEditCommissionModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: COLORS.textSecondary, fontSize: 14, marginBottom: SPACING.md, lineHeight: 20 }}>
              Set the commission rate for {editCommissionBranch?.branch_name}. This percentage of each payment is distributed as cashback to the payer and their referral network (up to 6 tiers). Leave blank to use the merchant default rate ({merchant?.commission_rate || 10}%).
            </Text>
            <Input label="Commission Rate (%)" placeholder={`Default: ${merchant?.commission_rate || 10}%`} value={editCommissionRate} onChangeText={setEditCommissionRate} icon="pricetag" keyboardType="decimal-pad" />
            <View style={{ flexDirection: 'row', backgroundColor: COLORS.secondary + '10', borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.lg }}>
              <Ionicons name="information-circle" size={20} color={COLORS.secondary} />
              <Text style={{ color: COLORS.textSecondary, fontSize: 12, flex: 1, marginLeft: SPACING.sm, lineHeight: 18 }}>
                Example: 10% commission on RM100 payment = RM10 cashback pool shared among the payer (Tier 0) and up to 5 levels of referrers. The platform fee is charged separately.
              </Text>
            </View>
            <Button title="Save Commission Rate" onPress={handleSaveCommissionRate} loading={savingCommission} fullWidth />
            {editCommissionRate.trim() !== '' && (
              <TouchableOpacity style={{ alignItems: 'center', marginTop: SPACING.md }} onPress={() => { setEditCommissionRate(''); }}>
                <Text style={{ color: COLORS.error, fontSize: 14 }}>Reset to Merchant Default</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>

      {/* QR Code Modal */}
      <Modal visible={qrModalVisible} animationType="fade" transparent onRequestClose={() => setQrModalVisible(false)}>
        <View style={styles.qrModalOverlay}>
          <View style={styles.qrModal}>
            <TouchableOpacity style={styles.qrModalClose} onPress={() => setQrModalVisible(false)}>
              <Ionicons name="close-circle" size={32} color={COLORS.textMuted} />
            </TouchableOpacity>
            <View style={styles.qrModalHeader}>
              <View style={styles.qrModalIconContainer}><Ionicons name="storefront" size={24} color={COLORS.secondary} /></View>
              <View>
                <Text style={styles.qrModalTitle}>{selectedBranch?.branch_name}</Text>
                <Text style={styles.qrModalSubtitle}>{merchant?.business_name}</Text>
              </View>
            </View>
            <View style={styles.qrCodeContainer}>
              <View style={styles.qrCodeWrapper}>
                {selectedBranch && <QRCodeGenerator value={getQRPayloadForBranch(selectedBranch)} size={220} backgroundColor="#FFFFFF" foregroundColor="#000000" />}
              </View>
              <View style={styles.qrCodeBranding}><Text style={styles.qrCodeBrandingText}>NOCAP</Text></View>
            </View>
            <View style={styles.qrCodeInfo}>
              <Text style={styles.qrCodeLabel}>QR Code ID</Text>
              <Text style={styles.qrCodeText}>{selectedBranch?.qr_code}</Text>
            </View>
            <Text style={styles.qrModalInfo}>Display this QR code at your payment counter</Text>
            <View style={styles.qrModalActions}>
              <TouchableOpacity style={styles.qrActionButton} onPress={handleCopyQRCode}><View style={styles.qrActionIconContainer}><Ionicons name="copy-outline" size={22} color={COLORS.secondary} /></View><Text style={styles.qrActionText}>Copy</Text></TouchableOpacity>
              <TouchableOpacity style={styles.qrActionButton} onPress={handleShareQRCode}><View style={styles.qrActionIconContainer}><Ionicons name="share-outline" size={22} color={COLORS.secondary} /></View><Text style={styles.qrActionText}>Share</Text></TouchableOpacity>
              <TouchableOpacity style={styles.qrActionButton} onPress={() => { if (selectedBranch) regenerateQRCode(selectedBranch); }} disabled={regenerating}><View style={styles.qrActionIconContainer}><Ionicons name="refresh-outline" size={22} color={regenerating ? COLORS.textMuted : COLORS.secondary} /></View><Text style={[styles.qrActionText, regenerating && { color: COLORS.textMuted }]}>{regenerating ? 'Wait...' : 'Regenerate'}</Text></TouchableOpacity>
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
  addButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginHorizontal: SPACING.xs,
  },
  statValue: {
    color: COLORS.secondary,
    fontSize: 24,
    fontWeight: '700',
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  branchesList: {
    paddingHorizontal: SPACING.lg,
  },
  branchCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  branchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.md,
  },
  branchInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  branchIconContainer: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  branchDetails: {
    flex: 1,
  },
  branchName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  branchAddress: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: SPACING.xs,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  qrPreviewSection: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  qrPreviewContainer: {
    borderRadius: BORDER_RADIUS.sm,
    overflow: 'hidden',
    marginRight: SPACING.md,
  },
  qrPreviewInfo: {
    flex: 1,
  },
  qrPreviewLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  qrPreviewCode: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 2,
  },
  qrPreviewHint: {
    color: COLORS.secondary,
    fontSize: 11,
    marginTop: 4,
  },
  branchActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
  },
  branchActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
  },
  branchActionText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginLeft: SPACING.xs,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xxl,
  },
  emptyIconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '600',
  },
  emptySubtext: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.sm,
    textAlign: 'center',
    paddingHorizontal: SPACING.xl,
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
    paddingBottom: SPACING.xl + 20,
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
  infoBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.secondary + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  infoBoxContent: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  infoBoxTitle: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  featuresList: {
    marginBottom: SPACING.lg,
  },
  featureItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  featureText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  qrModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  qrModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  qrModalClose: {
    position: 'absolute',
    top: SPACING.md,
    right: SPACING.md,
    zIndex: 1,
  },
  qrModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
    marginTop: SPACING.md,
  },
  qrModalIconContainer: {
    width: 44,
    height: 44,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  qrModalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  qrModalSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  qrCodeContainer: {
    backgroundColor: '#FFFFFF',
    padding: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    alignItems: 'center',
    marginBottom: SPACING.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  qrCodeWrapper: {
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
  },
  qrCodeBranding: {
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
    width: '100%',
    alignItems: 'center',
  },
  qrCodeBrandingText: {
    color: '#000000',
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 2,
  },
  qrCodeInfo: {
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
    alignItems: 'center',
  },
  qrCodeLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  qrCodeText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginTop: 2,
  },
  qrModalInfo: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.md,
  },
  qrModalActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.md,
  },
  qrActionButton: {
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  qrActionIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  qrActionText: {
    color: COLORS.text,
    fontSize: 12,
    marginTop: 4,
    fontWeight: '500',
  },
});
