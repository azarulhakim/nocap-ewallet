import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  Alert,
  StatusBar,
  ActivityIndicator,
  RefreshControl,
  Dimensions,
  Vibration,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Branch } from '../lib/store';
import QRCodeGenerator from '../components/QRCodeGenerator';
import { safeShare } from '../lib/shareUtils';
import { 
  usePaymentRequestRealtime, 
  useMerchantTransactionsRealtime,
  useMerchantBalanceRealtime 
} from '../lib/useRealtimeSubscription';

const { width } = Dimensions.get('window');

interface PaymentRequest {
  id: string;
  branch_id: string;
  amount: number;
  description: string;
  status: 'pending' | 'completed' | 'expired' | 'paid';
  qr_code: string;
  expires_at: string;
  created_at: string;
  transaction_id?: string;
  payer_name?: string;
  paid_by?: string;
  paid_at?: string;
}

export default function MerchantQRPaymentScreen() {
  const { user, merchant, branches, setBranches, setMerchant } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  
  // QR Generation states
  const [generateModalVisible, setGenerateModalVisible] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  
  // Generated QR states
  const [qrModalVisible, setQrModalVisible] = useState(false);
  const [generatedQR, setGeneratedQR] = useState<PaymentRequest | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [paymentReceived, setPaymentReceived] = useState(false);
  
  // Payment requests history
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [recentPayments, setRecentPayments] = useState<any[]>([]);

  // Real-time subscriptions for merchant
  usePaymentRequestRealtime(merchant?.id, (paymentRequest) => {
    console.log('Real-time: Payment received for request:', paymentRequest.id);
    
    // Check if this is the currently displayed QR
    if (generatedQR && paymentRequest.id === generatedQR.id) {
      setPaymentReceived(true);
      setCheckingPayment(false);
      setGeneratedQR(paymentRequest);
      Vibration.vibrate([0, 200, 100, 200]); // Vibrate on payment received
    }
    
    // Update payment requests list
    setPaymentRequests(prev => 
      prev.map(pr => pr.id === paymentRequest.id ? paymentRequest : pr)
    );
    
    // Refresh recent payments
    fetchRecentPayments();
  });

  useMerchantTransactionsRealtime(merchant?.id, (transaction) => {
    console.log('Real-time: New payment transaction:', transaction.id);
    // Add to recent payments
    setRecentPayments(prev => [transaction, ...prev.slice(0, 9)]);
  });

  useMerchantBalanceRealtime(merchant?.id, (updatedMerchant) => {
    console.log('Real-time: Merchant balance updated:', updatedMerchant.available_balance);
  });



  const fetchBranches = async () => {
    if (!merchant?.id) return;
    
    const { data } = await supabase
      .from('branches')
      .select('*')
      .eq('merchant_id', merchant.id)
      .eq('is_active', true);
    
    if (data) {
      setBranches(data);
      if (data.length > 0 && !selectedBranch) {
        setSelectedBranch(data[0]);
      }
    }
  };

  const fetchPaymentRequests = async () => {
    if (!merchant?.id) return;
    
    const { data } = await supabase
      .from('payment_requests')
      .select('*')
      .eq('merchant_id', merchant.id)
      .order('created_at', { ascending: false })
      .limit(20);
    
    if (data) {
      setPaymentRequests(data);
    }
  };

  const fetchRecentPayments = async () => {
    if (!merchant?.id) return;
    
    const { data } = await supabase
      .from('transactions')
      .select('*, users(full_name), branches(branch_name)')
      .eq('merchant_id', merchant.id)
      .eq('transaction_type', 'payment')
      .eq('status', 'completed')
      .order('created_at', { ascending: false })
      .limit(10);
    
    if (data) {
      setRecentPayments(data);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchBranches(), fetchPaymentRequests(), fetchRecentPayments()]);
    setRefreshing(false);
  }, [merchant?.id]);

  const handleGenerateQR = async () => {
    if (!selectedBranch) {
      Alert.alert('Select Branch', 'Please select a branch first');
      return;
    }

    const paymentAmount = parseFloat(amount);
    if (isNaN(paymentAmount) || paymentAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    if (paymentAmount < 1) {
      Alert.alert('Minimum Amount', 'Minimum amount is RM 1.00');
      return;
    }

    setLoading(true);

    try {
      // Generate unique QR code
      const qrCode = `PAY-${merchant?.id?.substring(0, 8)}-${selectedBranch.id.substring(0, 8)}-${Date.now().toString(36).toUpperCase()}`;
      
      // Set expiry to 30 minutes from now
      const expiresAt = new Date();
      expiresAt.setMinutes(expiresAt.getMinutes() + 30);

      // Create payment request in database
      const { data, error } = await supabase
        .from('payment_requests')
        .insert({
          merchant_id: merchant?.id,
          branch_id: selectedBranch.id,
          amount: paymentAmount,
          description: description || `Payment at ${selectedBranch.branch_name}`,
          status: 'pending',
          qr_code: qrCode,
          expires_at: expiresAt.toISOString(),
        })
        .select()
        .single();

      if (error) throw error;

      setGeneratedQR(data);
      setGenerateModalVisible(false);
      setQrModalVisible(true);
      setPaymentReceived(false);
      
      // Start checking for payment
      startPaymentCheck(data.id);

    } catch (error: any) {
      console.error('Generate QR error:', error);
      Alert.alert('Error', error.message || 'Failed to generate QR code');
    } finally {
      setLoading(false);
    }
  };

  const startPaymentCheck = (requestId: string) => {
    setCheckingPayment(true);
    
    // Poll for payment status every 3 seconds
    const interval = setInterval(async () => {
      try {
        const { data } = await supabase
          .from('payment_requests')
          .select('*, transactions(id, amount, reference_number, users(full_name))')
          .eq('id', requestId)
          .single();

        if (data?.status === 'completed') {
          clearInterval(interval);
          setCheckingPayment(false);
          setPaymentReceived(true);
          setGeneratedQR(data);
          
          // Refresh data
          fetchPaymentRequests();
          fetchRecentPayments();
        } else if (data?.status === 'expired') {
          clearInterval(interval);
          setCheckingPayment(false);
        }
      } catch (e) {
        console.error('Payment check error:', e);
      }
    }, 3000);

    // Stop checking after 30 minutes
    setTimeout(() => {
      clearInterval(interval);
      setCheckingPayment(false);
    }, 30 * 60 * 1000);
  };

  const handleShareQR = async () => {
    if (!generatedQR) return;

    await safeShare({
      message: `Payment Request\nAmount: ${formatCurrency(generatedQR.amount)}\nMerchant: ${merchant?.business_name}\nQR Code: ${generatedQR.qr_code}\n\nScan this QR code in the NoCap app to pay.`,
      title: 'Payment QR Code',
      fallbackMessage: 'Payment details have been copied to your clipboard.',
    });
  };


  const handleCloseQRModal = () => {
    setQrModalVisible(false);
    setGeneratedQR(null);
    setCheckingPayment(false);
    setPaymentReceived(false);
    setAmount('');
    setDescription('');
  };

  const handleQuickAmount = (quickAmount: number) => {
    setAmount(quickAmount.toString());
  };

  const getQRValue = () => {
    if (!generatedQR || !selectedBranch) return '';
    
    // Create a JSON payload for the QR code
    return JSON.stringify({
      type: 'NOCAP_PAYMENT',
      code: generatedQR.qr_code,
      branchId: selectedBranch.id,
      amount: generatedQR.amount,
      merchantName: merchant?.business_name,
      branchName: selectedBranch.branch_name,
      description: generatedQR.description,
      expiresAt: generatedQR.expires_at,
    });
  };

  const quickAmounts = [10, 20, 50, 100, 200, 500];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Receive Payment</Text>
        <Text style={styles.subtitle}>Generate QR codes to receive payments</Text>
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
      >
        {/* Generate QR Card */}
        <TouchableOpacity
          style={styles.generateCard}
          onPress={() => setGenerateModalVisible(true)}
        >
          <View style={styles.generateIconContainer}>
            <Ionicons name="qr-code" size={48} color={COLORS.secondary} />
          </View>
          <Text style={styles.generateTitle}>Generate Payment QR</Text>
          <Text style={styles.generateSubtitle}>
            Create a QR code with a specific amount for customers to scan and pay
          </Text>
          <View style={styles.generateButton}>
            <Text style={styles.generateButtonText}>Generate QR Code</Text>
            <Ionicons name="arrow-forward" size={18} color={COLORS.primary} />
          </View>
        </TouchableOpacity>

        {/* Branch QR Codes */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Static Branch QR Codes</Text>
          <Text style={styles.sectionSubtitle}>
            Customers can scan these to pay any amount
          </Text>
          
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.branchScroll}
          >
            {branches.map((branch) => (
              <TouchableOpacity
                key={branch.id}
                style={styles.branchCard}
                onPress={() => {
                  setSelectedBranch(branch);
                  setGenerateModalVisible(true);
                }}
              >
                <View style={styles.branchQRContainer}>
                  <QRCodeGenerator
                    value={JSON.stringify({
                      type: 'NOCAP_PAYMENT',
                      code: branch.qr_code,
                      branchId: branch.id,
                    })}
                    size={100}
                    backgroundColor={COLORS.text}
                    foregroundColor={COLORS.primary}
                  />
                </View>
                <Text style={styles.branchName}>{branch.branch_name}</Text>
                <Text style={styles.branchAddress} numberOfLines={1}>
                  {branch.address || 'No address'}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Recent Payments */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Recent Payments</Text>
            <TouchableOpacity>
              <Text style={styles.seeAllText}>See All</Text>
            </TouchableOpacity>
          </View>
          
          {recentPayments.length > 0 ? (
            recentPayments.slice(0, 5).map((payment) => (
              <View key={payment.id} style={styles.paymentItem}>
                <View style={styles.paymentIcon}>
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.success} />
                </View>
                <View style={styles.paymentDetails}>
                  <Text style={styles.paymentCustomer}>
                    {payment.users?.full_name || 'Customer'}
                  </Text>
                  <Text style={styles.paymentBranch}>
                    {payment.branches?.branch_name} • {new Date(payment.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
                <Text style={styles.paymentAmount}>
                  +{formatCurrency(payment.merchant_amount)}
                </Text>
              </View>
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="receipt-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No payments yet</Text>
            </View>
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Generate QR Modal */}
      <Modal
        visible={generateModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setGenerateModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.generateModal}>
            <View style={styles.modalHandle} />
            
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Generate Payment QR</Text>
              <TouchableOpacity onPress={() => setGenerateModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Branch Selection */}
              <Text style={styles.inputLabel}>Select Branch</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.branchSelectScroll}
              >
                {branches.map((branch) => (
                  <TouchableOpacity
                    key={branch.id}
                    style={[
                      styles.branchSelectItem,
                      selectedBranch?.id === branch.id && styles.branchSelectItemActive,
                    ]}
                    onPress={() => setSelectedBranch(branch)}
                  >
                    <Ionicons
                      name="storefront"
                      size={20}
                      color={selectedBranch?.id === branch.id ? COLORS.secondary : COLORS.textSecondary}
                    />
                    <Text
                      style={[
                        styles.branchSelectText,
                        selectedBranch?.id === branch.id && styles.branchSelectTextActive,
                      ]}
                    >
                      {branch.branch_name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              {/* Amount Input */}
              <Text style={styles.inputLabel}>Payment Amount</Text>
              <View style={styles.amountInputContainer}>
                <Text style={styles.currencySymbol}>RM</Text>
                <TextInput
                  style={styles.amountInput}
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={10}
                />
              </View>

              {/* Quick Amounts */}
              <View style={styles.quickAmounts}>
                {quickAmounts.map((quickAmount) => (
                  <TouchableOpacity
                    key={quickAmount}
                    style={[
                      styles.quickAmountButton,
                      amount === quickAmount.toString() && styles.quickAmountButtonActive,
                    ]}
                    onPress={() => handleQuickAmount(quickAmount)}
                  >
                    <Text
                      style={[
                        styles.quickAmountText,
                        amount === quickAmount.toString() && styles.quickAmountTextActive,
                      ]}
                    >
                      RM {quickAmount}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Description */}
              <Text style={styles.inputLabel}>Description (Optional)</Text>
              <TextInput
                style={styles.descriptionInput}
                value={description}
                onChangeText={setDescription}
                placeholder="e.g., Coffee, Lunch, etc."
                placeholderTextColor={COLORS.textMuted}
                maxLength={100}
              />

              {/* Info */}
              <View style={styles.infoContainer}>
                <Ionicons name="information-circle-outline" size={18} color={COLORS.textMuted} />
                <Text style={styles.infoText}>
                  QR code will expire in 30 minutes. Customer must scan and pay before expiry.
                </Text>
              </View>

              {/* Generate Button */}
              <TouchableOpacity
                style={[
                  styles.generateQRButton,
                  (!amount || parseFloat(amount) < 1) && styles.generateQRButtonDisabled,
                ]}
                onPress={handleGenerateQR}
                disabled={!amount || parseFloat(amount) < 1 || loading}
              >
                {loading ? (
                  <ActivityIndicator color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="qr-code" size={20} color={COLORS.primary} />
                    <Text style={styles.generateQRButtonText}>
                      Generate QR Code
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* QR Display Modal */}
      <Modal
        visible={qrModalVisible}
        animationType="fade"
        transparent
        onRequestClose={handleCloseQRModal}
      >
        <View style={styles.qrModalOverlay}>
          <View style={styles.qrModal}>
            {paymentReceived ? (
              // Payment Success View
              <View style={styles.successContainer}>
                <View style={styles.successIconContainer}>
                  <Ionicons name="checkmark-circle" size={80} color={COLORS.success} />
                </View>
                <Text style={styles.successTitle}>Payment Received!</Text>
                <Text style={styles.successAmount}>
                  {formatCurrency(generatedQR?.amount || 0)}
                </Text>
                {generatedQR?.payer_name && (
                  <Text style={styles.successPayer}>
                    From: {generatedQR.payer_name}
                  </Text>
                )}
                <TouchableOpacity
                  style={styles.doneButton}
                  onPress={handleCloseQRModal}
                >
                  <Text style={styles.doneButtonText}>Done</Text>
                </TouchableOpacity>
              </View>
            ) : (
              // QR Code Display View
              <>
                <View style={styles.qrModalHeader}>
                  <Text style={styles.qrModalTitle}>Scan to Pay</Text>
                  <TouchableOpacity onPress={handleCloseQRModal}>
                    <Ionicons name="close" size={24} color={COLORS.text} />
                  </TouchableOpacity>
                </View>

                <View style={styles.qrContainer}>
                  <View style={styles.qrWrapper}>
                    <QRCodeGenerator
                      value={getQRValue()}
                      size={220}
                      backgroundColor="#FFFFFF"
                      foregroundColor="#000000"
                    />
                  </View>
                  
                  <View style={styles.amountDisplay}>
                    <Text style={styles.amountDisplayLabel}>Amount</Text>
                    <Text style={styles.amountDisplayValue}>
                      {formatCurrency(generatedQR?.amount || 0)}
                    </Text>
                  </View>

                  {generatedQR?.description && (
                    <Text style={styles.qrDescription}>{generatedQR.description}</Text>
                  )}

                  {checkingPayment && (
                    <View style={styles.waitingContainer}>
                      <ActivityIndicator size="small" color={COLORS.secondary} />
                      <Text style={styles.waitingText}>Waiting for payment...</Text>
                    </View>
                  )}

                  <View style={styles.expiryContainer}>
                    <Ionicons name="time-outline" size={14} color={COLORS.textMuted} />
                    <Text style={styles.expiryText}>
                      Expires: {generatedQR?.expires_at ? new Date(generatedQR.expires_at).toLocaleTimeString() : ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.qrActions}>
                  <TouchableOpacity
                    style={styles.shareButton}
                    onPress={handleShareQR}
                  >
                    <Ionicons name="share-outline" size={20} color={COLORS.secondary} />
                    <Text style={styles.shareButtonText}>Share</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    style={styles.newQRButton}
                    onPress={() => {
                      handleCloseQRModal();
                      setGenerateModalVisible(true);
                    }}
                  >
                    <Ionicons name="add" size={20} color={COLORS.primary} />
                    <Text style={styles.newQRButtonText}>New QR</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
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
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
  },
  generateCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.secondary + '30',
    borderStyle: 'dashed',
    marginBottom: SPACING.lg,
  },
  generateIconContainer: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  generateTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  generateSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  generateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: BORDER_RADIUS.md,
  },
  generateButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  section: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  sectionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.md,
  },
  seeAllText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
  },
  branchScroll: {
    marginHorizontal: -SPACING.lg,
    paddingHorizontal: SPACING.lg,
  },
  branchCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginRight: SPACING.md,
    alignItems: 'center',
    width: 150,
  },
  branchQRContainer: {
    padding: SPACING.sm,
    backgroundColor: COLORS.text,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  branchName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  branchAddress: {
    color: COLORS.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 2,
  },
  paymentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  paymentIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.success + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  paymentDetails: {
    flex: 1,
  },
  paymentCustomer: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  paymentBranch: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  paymentAmount: {
    color: COLORS.success,
    fontSize: 16,
    fontWeight: '700',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  generateModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
    maxHeight: '90%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: SPACING.md,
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
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  branchSelectScroll: {
    marginBottom: SPACING.lg,
    marginHorizontal: -SPACING.lg,
    paddingHorizontal: SPACING.lg,
  },
  branchSelectItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginRight: SPACING.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  branchSelectItemActive: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '15',
  },
  branchSelectText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginLeft: SPACING.sm,
  },
  branchSelectTextActive: {
    color: COLORS.secondary,
    fontWeight: '600',
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  currencySymbol: {
    color: COLORS.textSecondary,
    fontSize: 28,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  amountInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 42,
    fontWeight: '700',
    textAlign: 'center',
  },
  quickAmounts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  quickAmountButton: {
    width: '31%',
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    marginBottom: SPACING.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  quickAmountButtonActive: {
    backgroundColor: COLORS.secondary + '20',
    borderColor: COLORS.secondary,
  },
  quickAmountText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  quickAmountTextActive: {
    color: COLORS.secondary,
  },
  descriptionInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
    marginBottom: SPACING.md,
  },
  infoContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  infoText: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginLeft: SPACING.sm,
    flex: 1,
  },
  generateQRButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  generateQRButtonDisabled: {
    backgroundColor: COLORS.border,
  },
  generateQRButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
    marginLeft: SPACING.sm,
  },
  qrModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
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
  },
  qrModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  qrModalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  qrContainer: {
    alignItems: 'center',
  },
  qrWrapper: {
    padding: SPACING.md,
    backgroundColor: '#FFFFFF',
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
  },
  amountDisplay: {
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  amountDisplayLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  amountDisplayValue: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
  },
  qrDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.md,
  },
  waitingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.full,
    marginBottom: SPACING.md,
  },
  waitingText: {
    color: COLORS.secondary,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  expiryContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  expiryText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginLeft: SPACING.xs,
  },
  qrActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  shareButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginRight: SPACING.sm,
  },
  shareButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  newQRButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginLeft: SPACING.sm,
  },
  newQRButtonText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  successContainer: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
  },
  successIconContainer: {
    marginBottom: SPACING.md,
  },
  successTitle: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  successAmount: {
    color: COLORS.success,
    fontSize: 42,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  successPayer: {
    color: COLORS.textSecondary,
    fontSize: 16,
    marginBottom: SPACING.lg,
  },
  doneButton: {
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: BORDER_RADIUS.md,
    width: '100%',
    alignItems: 'center',
  },
  doneButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
});
