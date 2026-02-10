import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  StatusBar,
  Platform,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, BANKS } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';

const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

export default function BankDetailsScreen() {
  const router = useRouter();
  const { user, setUser } = useAppStore();
  
  const [bankName, setBankName] = useState(user?.bank_name || '');
  const [accountNumber, setAccountNumber] = useState(user?.bank_account_number || '');
  const [saving, setSaving] = useState(false);
  const [bankModalVisible, setBankModalVisible] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  const hasBankDetails = !!(user?.bank_name && user?.bank_account_number);

  const handleSave = async () => {
    if (!bankName.trim()) {
      showAlert('Missing Information', 'Please select a bank.');
      return;
    }
    if (!accountNumber.trim() || accountNumber.trim().length < 8) {
      showAlert('Invalid Account Number', 'Please enter a valid bank account number (at least 8 digits).');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('users')
        .update({ 
          bank_name: bankName.trim(),
          bank_account_number: accountNumber.trim(),
        })
        .eq('id', user?.id);

      if (error) throw error;

      if (user) {
        setUser({
          ...user,
          bank_name: bankName.trim(),
          bank_account_number: accountNumber.trim(),
        });
      }

      setIsEditing(false);
      showAlert('Success', 'Bank details updated successfully.');
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to update bank details.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = () => {
    const doRemove = async () => {
      setSaving(true);
      try {
        const { error } = await supabase
          .from('users')
          .update({ bank_name: null, bank_account_number: null })
          .eq('id', user?.id);

        if (error) throw error;

        if (user) {
          setUser({ ...user, bank_name: undefined, bank_account_number: undefined });
        }
        setBankName('');
        setAccountNumber('');
        setIsEditing(false);
        showAlert('Success', 'Bank details removed.');
      } catch (e: any) {
        showAlert('Error', e.message || 'Failed to remove bank details.');
      } finally {
        setSaving(false);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm('Remove Bank Details\n\nAre you sure you want to remove your bank details?')) {
        doRemove();
      }
    } else {
      Alert.alert('Remove Bank Details', 'Are you sure you want to remove your bank details?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: doRemove },
      ]);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Bank Details</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        {/* Info Banner */}
        <View style={styles.infoBanner}>
          <Ionicons name="information-circle" size={22} color={COLORS.info} />
          <Text style={styles.infoBannerText}>
            Your bank details are used for withdrawals. Ensure the information is accurate to avoid delays.
          </Text>
        </View>

        {hasBankDetails && !isEditing ? (
          /* Display Mode */
          <View style={styles.detailsCard}>
            <View style={styles.cardHeader}>
              <View style={styles.bankIconContainer}>
                <Ionicons name="business" size={28} color={COLORS.secondary} />
              </View>
              <View style={styles.cardHeaderText}>
                <Text style={styles.bankNameDisplay}>{user?.bank_name}</Text>
                <Text style={styles.accountLabel}>Savings Account</Text>
              </View>
              <View style={styles.verifiedBadge}>
                <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
                <Text style={styles.verifiedText}>Saved</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Account Number</Text>
              <Text style={styles.detailValue}>
                {'*'.repeat(Math.max(0, (user?.bank_account_number?.length || 4) - 4))}
                {user?.bank_account_number?.slice(-4)}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Account Holder</Text>
              <Text style={styles.detailValue}>{user?.full_name || 'N/A'}</Text>
            </View>

            <View style={styles.actionButtons}>
              <TouchableOpacity 
                style={styles.editButton}
                onPress={() => setIsEditing(true)}
              >
                <Ionicons name="create-outline" size={18} color={COLORS.secondary} />
                <Text style={styles.editButtonText}>Edit</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.removeButton}
                onPress={handleRemove}
              >
                <Ionicons name="trash-outline" size={18} color={COLORS.error} />
                <Text style={styles.removeButtonText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          /* Edit/Add Mode */
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>
              {hasBankDetails ? 'Update Bank Details' : 'Add Bank Account'}
            </Text>

            <Text style={styles.inputLabel}>Bank Name *</Text>
            <TouchableOpacity 
              style={styles.bankSelector}
              onPress={() => setBankModalVisible(true)}
            >
              <Text style={[styles.bankSelectorText, !bankName && styles.placeholderText]}>
                {bankName || 'Select your bank'}
              </Text>
              <Ionicons name="chevron-down" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>

            <Text style={styles.inputLabel}>Account Number *</Text>
            <TextInput
              style={styles.input}
              placeholder="Enter your account number"
              placeholderTextColor={COLORS.textMuted}
              value={accountNumber}
              onChangeText={setAccountNumber}
              keyboardType="number-pad"
              maxLength={20}
            />

            <Text style={styles.inputLabel}>Account Holder Name</Text>
            <View style={styles.readOnlyInput}>
              <Text style={styles.readOnlyText}>{user?.full_name || 'N/A'}</Text>
              <Ionicons name="lock-closed" size={16} color={COLORS.textMuted} />
            </View>
            <Text style={styles.helperText}>Account holder name is taken from your profile.</Text>

            <TouchableOpacity 
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={COLORS.primary} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                  <Text style={styles.saveButtonText}>Save Bank Details</Text>
                </>
              )}
            </TouchableOpacity>

            {isEditing && (
              <TouchableOpacity 
                style={styles.cancelButton}
                onPress={() => {
                  setIsEditing(false);
                  setBankName(user?.bank_name || '');
                  setAccountNumber(user?.bank_account_number || '');
                }}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Security Note */}
        <View style={styles.securityNote}>
          <Ionicons name="shield-checkmark" size={20} color={COLORS.success} />
          <View style={styles.securityNoteContent}>
            <Text style={styles.securityNoteTitle}>Your data is secure</Text>
            <Text style={styles.securityNoteText}>
              Bank details are encrypted and stored securely. We never share your financial information with third parties.
            </Text>
          </View>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Bank Selection Modal */}
      <Modal
        visible={bankModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setBankModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.bankModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Bank</Text>
              <TouchableOpacity onPress={() => setBankModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.bankList}>
              {BANKS.map((bank) => (
                <TouchableOpacity
                  key={bank.code}
                  style={[
                    styles.bankItem,
                    bankName === bank.name && styles.bankItemSelected,
                  ]}
                  onPress={() => {
                    setBankName(bank.name);
                    setBankModalVisible(false);
                  }}
                >
                  <View style={[
                    styles.bankItemIcon,
                    bankName === bank.name && styles.bankItemIconSelected,
                  ]}>
                    <Ionicons 
                      name="business" 
                      size={20} 
                      color={bankName === bank.name ? COLORS.primary : COLORS.secondary} 
                    />
                  </View>
                  <Text style={[
                    styles.bankItemText,
                    bankName === bank.name && styles.bankItemTextSelected,
                  ]}>
                    {bank.name}
                  </Text>
                  {bankName === bank.name && (
                    <Ionicons name="checkmark-circle" size={22} color={COLORS.secondary} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.card,
    justifyContent: 'center', alignItems: 'center',
  },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
  infoBanner: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  infoBannerText: {
    color: COLORS.textSecondary, fontSize: 13, flex: 1, marginLeft: SPACING.sm, lineHeight: 18,
  },
  detailsCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md },
  bankIconContainer: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  cardHeaderText: { flex: 1 },
  bankNameDisplay: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  accountLabel: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  verifiedBadge: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.success + '15',
    paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
  },
  verifiedText: { color: COLORS.success, fontSize: 11, fontWeight: '600', marginLeft: 4 },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.md },
  detailRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', paddingVertical: SPACING.sm,
  },
  detailLabel: { color: COLORS.textSecondary, fontSize: 14 },
  detailValue: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  actionButtons: {
    flexDirection: 'row', justifyContent: 'center', gap: SPACING.md, marginTop: SPACING.lg,
  },
  editButton: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  editButtonText: { color: COLORS.secondary, fontSize: 14, fontWeight: '600', marginLeft: SPACING.xs },
  removeButton: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  removeButtonText: { color: COLORS.error, fontSize: 14, fontWeight: '600', marginLeft: SPACING.xs },
  formCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  formTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginBottom: SPACING.lg },
  inputLabel: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  bankSelector: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border,
  },
  bankSelectorText: { color: COLORS.text, fontSize: 15 },
  placeholderText: { color: COLORS.textMuted },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, color: COLORS.text, fontSize: 15,
    borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.lg,
  },
  readOnlyInput: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.border + '50', borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.xs,
  },
  readOnlyText: { color: COLORS.textSecondary, fontSize: 15 },
  helperText: { color: COLORS.textMuted, fontSize: 12, marginBottom: SPACING.lg },
  saveButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, gap: SPACING.sm, marginBottom: SPACING.sm,
  },
  saveButtonDisabled: { opacity: 0.7 },
  saveButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  cancelButton: {
    alignItems: 'center', padding: SPACING.md,
  },
  cancelButtonText: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '500' },
  securityNote: {
    flexDirection: 'row',
    backgroundColor: COLORS.success + '10',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  securityNoteContent: { flex: 1, marginLeft: SPACING.sm },
  securityNoteTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
  securityNoteText: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.8)', justifyContent: 'flex-end',
  },
  bankModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: SPACING.lg, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  modalTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  bankList: { padding: SPACING.lg },
  bankItem: {
    flexDirection: 'row', alignItems: 'center',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm, backgroundColor: COLORS.card,
  },
  bankItemSelected: {
    backgroundColor: COLORS.secondary + '20',
    borderWidth: 1, borderColor: COLORS.secondary,
  },
  bankItemIcon: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  bankItemIconSelected: { backgroundColor: COLORS.secondary },
  bankItemText: { color: COLORS.text, fontSize: 15, fontWeight: '500', flex: 1 },
  bankItemTextSelected: { color: COLORS.secondary },
});
