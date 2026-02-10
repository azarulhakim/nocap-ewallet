import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  StatusBar,
  Platform,
  ActivityIndicator,
  Modal,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, BANKS } from '../lib/constants';
import { useAppStore, BankAccount } from '../lib/store';
import { supabase } from '../lib/supabase';
import { showAlert, showConfirm } from '../lib/crossPlatformAlert';

interface Bank {
  code: string;
  name: string;
}

export default function MerchantBankDetailsScreen() {
  const router = useRouter();
  const { merchant, setMerchant, bankAccounts, setBankAccounts } = useAppStore();

  // State
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banks, setBanksState] = useState<Bank[]>(BANKS);
  const [bankModalVisible, setBankModalVisible] = useState(false);
  const [bankSelectVisible, setBankSelectVisible] = useState(false);
  const [bankFormMode, setBankFormMode] = useState<'add' | 'edit'>('add');
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);
  const [savingBank, setSavingBank] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Bank form fields
  const [selectedBank, setSelectedBank] = useState<Bank | null>(null);
  const [accountNumber, setAccountNumber] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [showAdvancedFields, setShowAdvancedFields] = useState(false);
  const [nit, setNit] = useState('');
  const [nitName, setNitName] = useState('');
  const [swiftCode, setSwiftCode] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');

  useEffect(() => {
    if (merchant?.id) {
      fetchBankAccounts();
      fetchBanks();
    }
  }, [merchant?.id]);

  const fetchBanks = async () => {
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { action: 'get-banks' }
      });
      if (data?.success && data.banks) {
        setBanksState(data.banks);
      }
    } catch (error) {
      console.error('Error fetching banks:', error);
    }
  };

  const fetchBankAccounts = async () => {
    if (!merchant?.id) return;
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { action: 'get-bank-accounts', merchantId: merchant.id }
      });
      if (data?.success) {
        setBankAccounts(data.bankAccounts || []);
      }
    } catch (error) {
      console.error('Error fetching bank accounts:', error);
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchBankAccounts();
    setRefreshing(false);
  };

  const resetBankForm = () => {
    setSelectedBank(null);
    setAccountNumber('');
    setAccountHolderName('');
    setNit('');
    setNitName('');
    setSwiftCode('');
    setBranchCode('');
    setBranchName('');
    setIsPrimary(false);
    setShowAdvancedFields(false);
    setSearchQuery('');
  };

  const openAddBankModal = () => {
    setBankFormMode('add');
    setEditingAccount(null);
    resetBankForm();
    setAccountHolderName(merchant?.business_account_name || '');
    setIsPrimary(bankAccounts.length === 0);
    setBankModalVisible(true);
  };

  const openEditBankModal = (account: BankAccount) => {
    setBankFormMode('edit');
    setEditingAccount(account);
    const bank = banks.find(b => b.name === account.bank_name);
    setSelectedBank(bank || { code: account.bank_code || '', name: account.bank_name });
    setAccountNumber(account.account_number);
    setAccountHolderName(account.account_holder_name);
    setNit(account.nit || '');
    setNitName(account.nit_name || '');
    setSwiftCode(account.swift_code || '');
    setBranchCode(account.branch_code || '');
    setBranchName(account.branch_name || '');
    setIsPrimary(account.is_primary);
    setShowAdvancedFields(!!(account.nit || account.swift_code || account.branch_code));
    setBankModalVisible(true);
  };

  const handleSaveBankAccount = async () => {
    if (!selectedBank) {
      showAlert('Required', 'Please select a bank');
      return;
    }
    if (!accountNumber.trim() || accountNumber.trim().length < 8) {
      showAlert('Invalid Account', 'Please enter a valid account number (minimum 8 digits)');
      return;
    }
    if (!accountHolderName.trim()) {
      showAlert('Required', 'Please enter the account holder name');
      return;
    }

    setSavingBank(true);
    try {
      if (bankFormMode === 'add') {
        const { data, error } = await supabase.functions.invoke('process-withdrawal', {
          body: {
            action: 'add-bank-account',
            merchantId: merchant?.id,
            bankName: selectedBank.name,
            bankCode: selectedBank.code,
            accountNumber: accountNumber.trim(),
            accountHolderName: accountHolderName.trim(),
            nit: nit.trim() || null,
            nitName: nitName.trim() || null,
            swiftCode: swiftCode.trim() || null,
            branchCode: branchCode.trim() || null,
            branchName: branchName.trim() || null,
            isPrimary,
          }
        });

        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || 'Failed to add bank account');

        showAlert('Success', 'Bank account added successfully');
      } else {
        const { data, error } = await supabase.functions.invoke('process-withdrawal', {
          body: {
            action: 'update-bank-account',
            accountId: editingAccount?.id,
            merchantId: merchant?.id,
            updates: {
              bank_name: selectedBank.name,
              bank_code: selectedBank.code,
              account_number: accountNumber.trim(),
              account_holder_name: accountHolderName.trim(),
              nit: nit.trim() || null,
              nit_name: nitName.trim() || null,
              swift_code: swiftCode.trim() || null,
              branch_code: branchCode.trim() || null,
              branch_name: branchName.trim() || null,
              is_primary: isPrimary,
            }
          }
        });

        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || 'Failed to update bank account');

        showAlert('Success', 'Bank account updated successfully');
      }

      setBankModalVisible(false);
      resetBankForm();
      await fetchBankAccounts();

      // Refresh merchant data if primary changed
      if (isPrimary && merchant?.id) {
        const { data: updatedMerchant } = await supabase
          .from('merchants')
          .select('*')
          .eq('id', merchant.id)
          .single();
        if (updatedMerchant) setMerchant(updatedMerchant);
      }
    } catch (error: any) {
      console.error('Save bank account error:', error);
      showAlert('Error', error.message || 'Failed to save bank account');
    } finally {
      setSavingBank(false);
    }
  };

  const handleDeleteBankAccount = (account: BankAccount) => {
    showConfirm(
      'Delete Bank Account',
      `Are you sure you want to delete ${account.bank_name} account ending in ${account.account_number.slice(-4)}?\n\nThis action cannot be undone.`,
      async () => {
        try {
          const { data, error } = await supabase.functions.invoke('process-withdrawal', {
            body: {
              action: 'delete-bank-account',
              accountId: account.id,
              merchantId: merchant?.id,
            }
          });

          if (error) throw error;
          if (!data?.success) throw new Error(data?.error || 'Failed to delete bank account');

          showAlert('Success', 'Bank account deleted successfully');
          await fetchBankAccounts();
        } catch (error: any) {
          showAlert('Error', error.message || 'Failed to delete bank account');
        }
      },
      undefined,
      'Delete',
      'Cancel'
    );
  };

  const handleSetPrimary = async (account: BankAccount) => {
    if (account.is_primary) return;

    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: {
          action: 'set-primary-bank',
          accountId: account.id,
          merchantId: merchant?.id,
        }
      });

      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Failed to set primary');

      showAlert('Success', `${account.bank_name} is now your primary bank account`);
      await fetchBankAccounts();

      // Refresh merchant data
      if (merchant?.id) {
        const { data: updatedMerchant } = await supabase
          .from('merchants')
          .select('*')
          .eq('id', merchant.id)
          .single();
        if (updatedMerchant) setMerchant(updatedMerchant);
      }
    } catch (error: any) {
      showAlert('Error', error.message || 'Failed to set primary account');
    }
  };

  const filteredBanks = searchQuery
    ? banks.filter(b => b.name.toLowerCase().includes(searchQuery.toLowerCase()) || b.code.toLowerCase().includes(searchQuery.toLowerCase()))
    : banks;

  const primaryAccount = bankAccounts.find(a => a.is_primary);
  const otherAccounts = bankAccounts.filter(a => !a.is_primary);

  if (loading) {
    return (
      <View style={[styles.container, styles.centerContent]}>
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading bank accounts...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Bank Accounts</Text>
        <TouchableOpacity style={styles.addHeaderButton} onPress={openAddBankModal}>
          <Ionicons name="add" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />
        }
      >
        {/* Info Banner */}
        <View style={styles.infoBanner}>
          <Ionicons name="shield-checkmark" size={22} color={COLORS.success} />
          <Text style={styles.infoBannerText}>
            Your bank details are encrypted and stored securely. Add multiple accounts and set a primary one for withdrawals.
          </Text>
        </View>

        {/* Summary Card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <Text style={styles.summaryValue}>{bankAccounts.length}</Text>
              <Text style={styles.summaryLabel}>Total Accounts</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryValue, { color: COLORS.success }]}>
                {bankAccounts.filter(a => a.is_verified).length}
              </Text>
              <Text style={styles.summaryLabel}>Verified</Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={[styles.summaryValue, { color: COLORS.secondary }]}>
                {primaryAccount ? '1' : '0'}
              </Text>
              <Text style={styles.summaryLabel}>Primary</Text>
            </View>
          </View>
        </View>

        {/* Primary Account */}
        {primaryAccount && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Primary Account</Text>
            <View style={[styles.bankCard, styles.primaryCard]}>
              <View style={styles.primaryIndicator} />
              <View style={styles.bankCardContent}>
                <View style={styles.bankCardHeader}>
                  <View style={styles.bankIconContainer}>
                    <Ionicons name="business" size={24} color={COLORS.primary} />
                  </View>
                  <View style={styles.bankCardInfo}>
                    <View style={styles.bankNameRow}>
                      <Text style={styles.bankName}>{primaryAccount.bank_name}</Text>
                      <View style={styles.primaryBadge}>
                        <Ionicons name="star" size={10} color={COLORS.primary} />
                        <Text style={styles.primaryBadgeText}>Primary</Text>
                      </View>
                    </View>
                    <Text style={styles.accountNumber}>
                      {'*'.repeat(Math.max(0, primaryAccount.account_number.length - 4))}
                      {primaryAccount.account_number.slice(-4)}
                    </Text>
                    <Text style={styles.accountHolder}>{primaryAccount.account_holder_name}</Text>
                  </View>
                </View>

                {/* Extra details */}
                {(primaryAccount.nit || primaryAccount.swift_code || primaryAccount.branch_code) && (
                  <View style={styles.extraDetails}>
                    {primaryAccount.nit && (
                      <View style={styles.detailChip}>
                        <Ionicons name="document-text" size={12} color={COLORS.info} />
                        <Text style={styles.detailChipText}>NIT: {primaryAccount.nit}</Text>
                      </View>
                    )}
                    {primaryAccount.swift_code && (
                      <View style={styles.detailChip}>
                        <Ionicons name="globe" size={12} color={COLORS.info} />
                        <Text style={styles.detailChipText}>SWIFT: {primaryAccount.swift_code}</Text>
                      </View>
                    )}
                    {primaryAccount.branch_code && (
                      <View style={styles.detailChip}>
                        <Ionicons name="location" size={12} color={COLORS.info} />
                        <Text style={styles.detailChipText}>Branch: {primaryAccount.branch_code}</Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Verification Status */}
                <View style={styles.verificationRow}>
                  <View style={[
                    styles.verificationBadge,
                    { backgroundColor: primaryAccount.is_verified ? COLORS.success + '20' : COLORS.warning + '20' }
                  ]}>
                    <Ionicons
                      name={primaryAccount.is_verified ? 'checkmark-circle' : 'time'}
                      size={14}
                      color={primaryAccount.is_verified ? COLORS.success : COLORS.warning}
                    />
                    <Text style={[
                      styles.verificationText,
                      { color: primaryAccount.is_verified ? COLORS.success : COLORS.warning }
                    ]}>
                      {primaryAccount.is_verified ? 'Verified' : 'Pending Verification'}
                    </Text>
                  </View>
                </View>

                {/* Actions */}
                <View style={styles.bankCardActions}>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => openEditBankModal(primaryAccount)}
                  >
                    <Ionicons name="create-outline" size={18} color={COLORS.secondary} />
                    <Text style={styles.actionButtonText}>Edit</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        )}

        {/* Other Accounts */}
        {otherAccounts.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>
              Other Accounts ({otherAccounts.length})
            </Text>
            {otherAccounts.map((account) => (
              <View key={account.id} style={styles.bankCard}>
                <View style={styles.bankCardContent}>
                  <View style={styles.bankCardHeader}>
                    <View style={[styles.bankIconContainer, { backgroundColor: COLORS.card }]}>
                      <Ionicons name="business" size={24} color={COLORS.secondary} />
                    </View>
                    <View style={styles.bankCardInfo}>
                      <Text style={styles.bankName}>{account.bank_name}</Text>
                      <Text style={styles.accountNumber}>
                        {'*'.repeat(Math.max(0, account.account_number.length - 4))}
                        {account.account_number.slice(-4)}
                      </Text>
                      <Text style={styles.accountHolder}>{account.account_holder_name}</Text>
                    </View>
                  </View>

                  {(account.nit || account.swift_code) && (
                    <View style={styles.extraDetails}>
                      {account.nit && (
                        <View style={styles.detailChip}>
                          <Ionicons name="document-text" size={12} color={COLORS.info} />
                          <Text style={styles.detailChipText}>NIT: {account.nit}</Text>
                        </View>
                      )}
                      {account.swift_code && (
                        <View style={styles.detailChip}>
                          <Ionicons name="globe" size={12} color={COLORS.info} />
                          <Text style={styles.detailChipText}>SWIFT: {account.swift_code}</Text>
                        </View>
                      )}
                    </View>
                  )}

                  <View style={styles.verificationRow}>
                    <View style={[
                      styles.verificationBadge,
                      { backgroundColor: account.is_verified ? COLORS.success + '20' : COLORS.warning + '20' }
                    ]}>
                      <Ionicons
                        name={account.is_verified ? 'checkmark-circle' : 'time'}
                        size={14}
                        color={account.is_verified ? COLORS.success : COLORS.warning}
                      />
                      <Text style={[
                        styles.verificationText,
                        { color: account.is_verified ? COLORS.success : COLORS.warning }
                      ]}>
                        {account.is_verified ? 'Verified' : 'Pending Verification'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.bankCardActions}>
                    <TouchableOpacity
                      style={[styles.actionButton, styles.setPrimaryButton]}
                      onPress={() => handleSetPrimary(account)}
                    >
                      <Ionicons name="star-outline" size={16} color={COLORS.secondary} />
                      <Text style={[styles.actionButtonText, { color: COLORS.secondary }]}>Set Primary</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => openEditBankModal(account)}
                    >
                      <Ionicons name="create-outline" size={16} color={COLORS.textSecondary} />
                      <Text style={[styles.actionButtonText, { color: COLORS.textSecondary }]}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.actionButton}
                      onPress={() => handleDeleteBankAccount(account)}
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.error} />
                      <Text style={[styles.actionButtonText, { color: COLORS.error }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Empty State */}
        {bankAccounts.length === 0 && (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconContainer}>
              <Ionicons name="card-outline" size={64} color={COLORS.textMuted} />
            </View>
            <Text style={styles.emptyTitle}>No Bank Accounts</Text>
            <Text style={styles.emptySubtitle}>
              Add a bank account to receive your withdrawal payments securely.
            </Text>
            <TouchableOpacity style={styles.emptyAddButton} onPress={openAddBankModal}>
              <Ionicons name="add-circle" size={22} color={COLORS.primary} />
              <Text style={styles.emptyAddButtonText}>Add Bank Account</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Add Another Account Button */}
        {bankAccounts.length > 0 && bankAccounts.length < 5 && (
          <TouchableOpacity style={styles.addAnotherButton} onPress={openAddBankModal}>
            <Ionicons name="add-circle-outline" size={22} color={COLORS.secondary} />
            <Text style={styles.addAnotherText}>Add Another Bank Account</Text>
          </TouchableOpacity>
        )}

        {/* Security Note */}
        <View style={styles.securityNote}>
          <Ionicons name="lock-closed" size={20} color={COLORS.success} />
          <View style={styles.securityNoteContent}>
            <Text style={styles.securityNoteTitle}>Bank-Level Security</Text>
            <Text style={styles.securityNoteText}>
              All bank details are encrypted with AES-256 encryption. Withdrawals are verified by our compliance team before processing.
            </Text>
          </View>
        </View>

        {/* Tips Section */}
        <View style={styles.tipsSection}>
          <Text style={styles.tipsSectionTitle}>Tips</Text>
          {[
            { icon: 'star' as const, text: 'Set a primary account for faster withdrawals' },
            { icon: 'shield-checkmark' as const, text: 'Verified accounts are processed within 24 hours' },
            { icon: 'card' as const, text: 'You can add up to 5 bank accounts' },
            { icon: 'swap-horizontal' as const, text: 'Switch primary account anytime without fees' },
          ].map((tip, index) => (
            <View key={index} style={styles.tipItem}>
              <Ionicons name={tip.icon} size={16} color={COLORS.secondary} />
              <Text style={styles.tipText}>{tip.text}</Text>
            </View>
          ))}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Add/Edit Bank Account Modal */}
      <Modal
        visible={bankModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setBankModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {bankFormMode === 'add' ? 'Add Bank Account' : 'Edit Bank Account'}
              </Text>
              <TouchableOpacity onPress={() => setBankModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Bank Selection */}
              <Text style={styles.inputLabel}>Bank Name *</Text>
              <TouchableOpacity
                style={styles.selectInput}
                onPress={() => setBankSelectVisible(true)}
              >
                <Text style={selectedBank ? styles.selectInputText : styles.selectInputPlaceholder}>
                  {selectedBank?.name || 'Select a bank'}
                </Text>
                <Ionicons name="chevron-down" size={20} color={COLORS.textSecondary} />
              </TouchableOpacity>

              {/* Account Number */}
              <Text style={styles.inputLabel}>Account Number *</Text>
              <TextInput
                style={styles.textInput}
                value={accountNumber}
                onChangeText={setAccountNumber}
                placeholder="Enter account number"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="number-pad"
                maxLength={20}
              />

              {/* Account Holder Name */}
              <Text style={styles.inputLabel}>Account Holder Name *</Text>
              <TextInput
                style={styles.textInput}
                value={accountHolderName}
                onChangeText={setAccountHolderName}
                placeholder="Enter account holder name"
                placeholderTextColor={COLORS.textMuted}
              />

              {/* Advanced Fields Toggle */}
              <View style={styles.advancedSection}>
                <TouchableOpacity
                  style={styles.advancedToggle}
                  onPress={() => setShowAdvancedFields(!showAdvancedFields)}
                >
                  <View style={styles.advancedToggleLeft}>
                    <Ionicons name="document-text" size={20} color={COLORS.secondary} />
                    <Text style={styles.advancedToggleText}>Tax & Bank Details (Optional)</Text>
                  </View>
                  <Ionicons
                    name={showAdvancedFields ? 'chevron-up' : 'chevron-down'}
                    size={20}
                    color={COLORS.textSecondary}
                  />
                </TouchableOpacity>

                {showAdvancedFields && (
                  <View style={styles.advancedFields}>
                    <Text style={styles.inputLabel}>NIT (Tax ID Number)</Text>
                    <TextInput
                      style={styles.textInput}
                      value={nit}
                      onChangeText={setNit}
                      placeholder="Enter NIT number"
                      placeholderTextColor={COLORS.textMuted}
                    />

                    <Text style={styles.inputLabel}>NIT Registered Name</Text>
                    <TextInput
                      style={styles.textInput}
                      value={nitName}
                      onChangeText={setNitName}
                      placeholder="Name as registered with tax authority"
                      placeholderTextColor={COLORS.textMuted}
                    />

                    <Text style={styles.inputLabel}>SWIFT/BIC Code</Text>
                    <TextInput
                      style={styles.textInput}
                      value={swiftCode}
                      onChangeText={setSwiftCode}
                      placeholder="For international transfers"
                      placeholderTextColor={COLORS.textMuted}
                      autoCapitalize="characters"
                    />

                    <Text style={styles.inputLabel}>Branch Code</Text>
                    <TextInput
                      style={styles.textInput}
                      value={branchCode}
                      onChangeText={setBranchCode}
                      placeholder="Enter branch code"
                      placeholderTextColor={COLORS.textMuted}
                    />

                    <Text style={styles.inputLabel}>Branch Name</Text>
                    <TextInput
                      style={styles.textInput}
                      value={branchName}
                      onChangeText={setBranchName}
                      placeholder="Enter branch name"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                )}
              </View>

              {/* Primary Toggle */}
              <TouchableOpacity
                style={styles.toggleRow}
                onPress={() => setIsPrimary(!isPrimary)}
              >
                <View style={styles.toggleInfo}>
                  <Text style={styles.toggleLabel}>Set as Primary Account</Text>
                  <Text style={styles.toggleDescription}>
                    Default account for receiving withdrawals
                  </Text>
                </View>
                <View style={[styles.toggle, isPrimary && styles.toggleActive]}>
                  <View style={[styles.toggleKnob, isPrimary && styles.toggleKnobActive]} />
                </View>
              </TouchableOpacity>

              {/* Save Button */}
              <TouchableOpacity
                style={[styles.saveButton, savingBank && styles.saveButtonDisabled]}
                onPress={handleSaveBankAccount}
                disabled={savingBank}
              >
                {savingBank ? (
                  <ActivityIndicator color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                    <Text style={styles.saveButtonText}>
                      {bankFormMode === 'add' ? 'Add Bank Account' : 'Save Changes'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Bank Selection Modal */}
      <Modal
        visible={bankSelectVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setBankSelectVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modal, { maxHeight: '75%' }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Bank</Text>
              <TouchableOpacity onPress={() => { setBankSelectVisible(false); setSearchQuery(''); }}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {/* Search */}
            <View style={styles.searchContainer}>
              <Ionicons name="search" size={20} color={COLORS.textMuted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search banks..."
                placeholderTextColor={COLORS.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
                </TouchableOpacity>
              )}
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {filteredBanks.map((bank) => (
                <TouchableOpacity
                  key={bank.code}
                  style={[
                    styles.bankListItem,
                    selectedBank?.code === bank.code && styles.bankListItemActive,
                  ]}
                  onPress={() => {
                    setSelectedBank(bank);
                    setBankSelectVisible(false);
                    setSearchQuery('');
                  }}
                >
                  <View style={[
                    styles.bankListIcon,
                    selectedBank?.code === bank.code && styles.bankListIconActive,
                  ]}>
                    <Ionicons
                      name="business"
                      size={20}
                      color={selectedBank?.code === bank.code ? COLORS.primary : COLORS.secondary}
                    />
                  </View>
                  <View style={styles.bankListInfo}>
                    <Text style={[
                      styles.bankListName,
                      selectedBank?.code === bank.code && styles.bankListNameActive,
                    ]}>
                      {bank.name}
                    </Text>
                    <Text style={styles.bankListCode}>{bank.code}</Text>
                  </View>
                  {selectedBank?.code === bank.code && (
                    <Ionicons name="checkmark-circle" size={22} color={COLORS.secondary} />
                  )}
                </TouchableOpacity>
              ))}
              {filteredBanks.length === 0 && (
                <View style={styles.noResults}>
                  <Text style={styles.noResultsText}>No banks found</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  centerContent: { justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.md },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.card, justifyContent: 'center', alignItems: 'center',
  },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  addHeaderButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.secondary + '20', justifyContent: 'center', alignItems: 'center',
  },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
  infoBanner: {
    flexDirection: 'row', backgroundColor: COLORS.success + '10',
    borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.lg,
  },
  infoBannerText: { color: COLORS.textSecondary, fontSize: 13, flex: 1, marginLeft: SPACING.sm, lineHeight: 18 },
  summaryCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryValue: { color: COLORS.secondary, fontSize: 28, fontWeight: '700' },
  summaryLabel: { color: COLORS.textSecondary, fontSize: 12, marginTop: 4 },
  summaryDivider: { width: 1, height: 40, backgroundColor: COLORS.border },
  section: { marginBottom: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginBottom: SPACING.md },
  bankCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.sm, overflow: 'hidden',
  },
  primaryCard: { borderWidth: 1, borderColor: COLORS.secondary + '40' },
  primaryIndicator: {
    height: 3, backgroundColor: COLORS.secondary,
  },
  bankCardContent: { padding: SPACING.md },
  bankCardHeader: { flexDirection: 'row', alignItems: 'center' },
  bankIconContainer: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  bankCardInfo: { flex: 1 },
  bankNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  bankName: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginRight: SPACING.sm },
  primaryBadge: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.secondary, paddingHorizontal: SPACING.sm,
    paddingVertical: 2, borderRadius: BORDER_RADIUS.sm, gap: 3,
  },
  primaryBadgeText: { color: COLORS.primary, fontSize: 10, fontWeight: '700' },
  accountNumber: { color: COLORS.textSecondary, fontSize: 14, marginTop: 2, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  accountHolder: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  extraDetails: { flexDirection: 'row', flexWrap: 'wrap', marginTop: SPACING.sm, gap: SPACING.xs },
  detailChip: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.info + '10', paddingHorizontal: SPACING.sm,
    paddingVertical: 3, borderRadius: BORDER_RADIUS.sm, gap: 4,
  },
  detailChipText: { color: COLORS.info, fontSize: 11, fontWeight: '500' },
  verificationRow: { marginTop: SPACING.sm },
  verificationBadge: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start',
    paddingHorizontal: SPACING.sm, paddingVertical: 3,
    borderRadius: BORDER_RADIUS.sm, gap: 4,
  },
  verificationText: { fontSize: 11, fontWeight: '600' },
  bankCardActions: {
    flexDirection: 'row', marginTop: SPACING.md, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border, gap: SPACING.sm,
  },
  actionButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingVertical: SPACING.xs, paddingHorizontal: SPACING.sm,
  },
  setPrimaryButton: {
    backgroundColor: COLORS.secondary + '15', borderRadius: BORDER_RADIUS.sm,
  },
  actionButtonText: { fontSize: 13, fontWeight: '500', color: COLORS.secondary },
  emptyState: {
    alignItems: 'center', paddingVertical: SPACING.xl * 2,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
  },
  emptyIconContainer: {
    width: 100, height: 100, borderRadius: 50,
    backgroundColor: COLORS.surface, justifyContent: 'center', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  emptyTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700', marginBottom: SPACING.sm },
  emptySubtitle: { color: COLORS.textSecondary, fontSize: 14, textAlign: 'center', paddingHorizontal: SPACING.xl, lineHeight: 20 },
  emptyAddButton: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.secondary, paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md, borderRadius: BORDER_RADIUS.md, marginTop: SPACING.lg,
  },
  emptyAddButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  addAnotherButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.secondary + '30', borderStyle: 'dashed',
  },
  addAnotherText: { color: COLORS.secondary, fontSize: 14, fontWeight: '600' },
  securityNote: {
    flexDirection: 'row', backgroundColor: COLORS.success + '08',
    borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.lg,
  },
  securityNoteContent: { flex: 1, marginLeft: SPACING.sm },
  securityNoteTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
  securityNoteText: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },
  tipsSection: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  tipsSectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginBottom: SPACING.md },
  tipItem: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  tipText: { color: COLORS.textSecondary, fontSize: 13, flex: 1 },
  // Modal styles
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.8)', justifyContent: 'flex-end' },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, paddingBottom: SPACING.xl + 20, maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  modalTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  inputLabel: { color: COLORS.textSecondary, fontSize: 14, marginBottom: SPACING.sm, marginTop: SPACING.md },
  selectInput: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  selectInputText: { color: COLORS.text, fontSize: 16 },
  selectInputPlaceholder: { color: COLORS.textMuted, fontSize: 16 },
  textInput: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, color: COLORS.text, fontSize: 16,
    borderWidth: 1, borderColor: COLORS.border,
  },
  advancedSection: {
    marginTop: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md, overflow: 'hidden',
    borderWidth: 1, borderColor: COLORS.border,
  },
  advancedToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    padding: SPACING.md,
  },
  advancedToggleLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  advancedToggleText: { color: COLORS.text, fontSize: 14, fontWeight: '500' },
  advancedFields: { padding: SPACING.md, paddingTop: 0, borderTopWidth: 1, borderTopColor: COLORS.border },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginTop: SPACING.lg, paddingVertical: SPACING.sm,
  },
  toggleInfo: { flex: 1 },
  toggleLabel: { color: COLORS.text, fontSize: 16, fontWeight: '500' },
  toggleDescription: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  toggle: {
    width: 50, height: 28, borderRadius: 14,
    backgroundColor: COLORS.card, padding: 2,
    borderWidth: 1, borderColor: COLORS.border,
  },
  toggleActive: { backgroundColor: COLORS.secondary, borderColor: COLORS.secondary },
  toggleKnob: { width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.textSecondary },
  toggleKnobActive: { backgroundColor: COLORS.primary, marginLeft: 'auto' },
  saveButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginTop: SPACING.lg,
  },
  saveButtonDisabled: { opacity: 0.7 },
  saveButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  // Bank selection modal
  searchContainer: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 15, paddingVertical: SPACING.md },
  bankListItem: {
    flexDirection: 'row', alignItems: 'center',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.xs, backgroundColor: COLORS.card,
  },
  bankListItemActive: { backgroundColor: COLORS.secondary + '20', borderWidth: 1, borderColor: COLORS.secondary },
  bankListIcon: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  bankListIconActive: { backgroundColor: COLORS.secondary },
  bankListInfo: { flex: 1 },
  bankListName: { color: COLORS.text, fontSize: 15, fontWeight: '500' },
  bankListNameActive: { color: COLORS.secondary, fontWeight: '600' },
  bankListCode: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  noResults: { alignItems: 'center', paddingVertical: SPACING.xl },
  noResultsText: { color: COLORS.textMuted, fontSize: 14 },
});
