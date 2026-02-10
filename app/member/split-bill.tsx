import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Share,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import Button from '../components/Button';
import QRScanner from '../components/QRScanner';
import QRCodeGenerator from '../components/QRCodeGenerator';

interface ScannedBranch {
  id: string;
  branch_name: string;
  qr_code: string;
  merchant_id: string;
  merchants: {
    id: string;
    business_name: string;
    status: string;
  };
}

interface Participant {
  id: string;
  name: string;
  mobile_number?: string;
  amount: number;
  status: 'pending' | 'paid' | 'declined';
  user_id?: string;
  paid_at?: string;
}

interface SplitBill {
  id: string;
  creator_id: string;
  total_amount: number;
  split_count: number;
  amount_per_person: number;
  description?: string;
  status: string;
  share_code: string;
  expires_at: string;
  created_at: string;
  participants: Participant[];
  merchant?: { business_name: string };
  branch?: { branch_name: string; address?: string };
  creator?: { full_name: string };
  paidCount?: number;
  totalPaid?: number;
  remainingAmount?: number;
}

type ActiveView = 'main' | 'scanner' | 'create' | 'details' | 'join';

export default function SplitBillScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { user, wallet, setWallet } = useAppStore();

  const [activeView, setActiveView] = useState<ActiveView>('main');
  const [loading, setLoading] = useState(false);
  const [scannedBranch, setScannedBranch] = useState<ScannedBranch | null>(null);
  
  // Create split bill states
  const [totalAmount, setTotalAmount] = useState('');
  const [splitCount, setSplitCount] = useState(2);
  const [description, setDescription] = useState('');
  
  // Split bill data
  const [createdSplitBill, setCreatedSplitBill] = useState<SplitBill | null>(null);
  const [mySplitBills, setMySplitBills] = useState<SplitBill[]>([]);
  const [participatingBills, setParticipatingBills] = useState<SplitBill[]>([]);
  const [loadingBills, setLoadingBills] = useState(true);
  
  // Join split bill states
  const [joinCode, setJoinCode] = useState('');
  const [joinedBill, setJoinedBill] = useState<SplitBill | null>(null);
  const [payingShare, setPayingShare] = useState(false);

  useEffect(() => {
    loadMySplitBills();
    
    // Check if we have a share code from params
    if (params.code) {
      setJoinCode(params.code as string);
      handleJoinSplitBill(params.code as string);
    }
  }, []);

  const loadMySplitBills = async () => {
    if (!user?.id) return;
    
    setLoadingBills(true);
    try {
      const { data, error } = await supabase.functions.invoke('split-bill', {
        body: {
          action: 'get-my-split-bills',
          userId: user.id,
        },
      });

      if (data?.success) {
        setMySplitBills(data.createdBills || []);
        setParticipatingBills(data.participatingBills || []);
      }
    } catch (error) {
      console.error('Error loading split bills:', error);
    } finally {
      setLoadingBills(false);
    }
  };

  const handleScan = async (qrData: string) => {
    setActiveView('main');
    setLoading(true);
    
    try {
      let qrCode = qrData.trim();
      
      // Try to parse as JSON
      try {
        const parsed = JSON.parse(qrData);
        if (parsed.code) qrCode = parsed.code;
        else if (parsed.branchId) qrCode = parsed.branchId;
      } catch {}

      // Verify QR code
      const { data: verifyData, error: verifyError } = await supabase.functions.invoke('qr-payment', {
        body: {
          action: 'verify-qr',
          qrData: qrCode,
        },
      });

      if (verifyError || !verifyData?.success) {
        throw new Error(verifyData?.error || 'Invalid QR code');
      }

      // Fetch branch data
      const { data: branchData } = await supabase
        .from('branches')
        .select('*, merchants(*)')
        .eq('id', verifyData.branch.id)
        .single();

      if (branchData) {
        setScannedBranch(branchData as ScannedBranch);
        setDescription(`Split bill at ${branchData.merchants?.business_name || 'Merchant'}`);
        setActiveView('create');
      }
    } catch (error: any) {
      Alert.alert('Scan Failed', error.message || 'Failed to scan QR code');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateSplitBill = async () => {
    const amount = parseFloat(totalAmount);
    
    if (isNaN(amount) || amount < 2) {
      Alert.alert('Invalid Amount', 'Minimum amount is RM 2.00');
      return;
    }

    if (splitCount < 2 || splitCount > 20) {
      Alert.alert('Invalid Split', 'Split count must be between 2 and 20');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('split-bill', {
        body: {
          action: 'create-split-bill',
          creatorId: user?.id,
          merchantId: scannedBranch?.merchant_id,
          branchId: scannedBranch?.id,
          totalAmount: amount,
          splitCount,
          description,
        },
      });

      if (error || !data?.success) {
        throw new Error(data?.error || 'Failed to create split bill');
      }

      setCreatedSplitBill(data.splitBill);
      setActiveView('details');
      
      // Offer to share
      setTimeout(() => {
        handleShareSplitBill(data.shareCode, data.shareMessage);
      }, 500);
      
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to create split bill');
    } finally {
      setLoading(false);
    }
  };

  const handleShareSplitBill = async (shareCode: string, shareMessage: string) => {
    try {
      await Share.share({
        message: shareMessage,
        title: 'Split Bill Request',
      });
    } catch (error) {
      console.error('Share error:', error);
    }
  };

  const handleJoinSplitBill = async (code?: string) => {
    const codeToUse = code || joinCode.trim().toUpperCase();
    
    if (!codeToUse) {
      Alert.alert('Enter Code', 'Please enter a split bill code');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('split-bill', {
        body: {
          action: 'get-split-bill',
          shareCode: codeToUse,
        },
      });

      if (error || !data?.success) {
        throw new Error(data?.error || 'Split bill not found');
      }

      setJoinedBill(data.splitBill);
      setActiveView('join');
    } catch (error: any) {
      Alert.alert('Not Found', error.message || 'Split bill not found');
    } finally {
      setLoading(false);
    }
  };

  const handlePayMyShare = async () => {
    if (!joinedBill || !user?.id) return;

    const amountToPay = joinedBill.amount_per_person;
    
    if (!wallet || wallet.balance < amountToPay) {
      Alert.alert(
        'Insufficient Balance',
        `You need ${formatCurrency(amountToPay)} but only have ${formatCurrency(wallet?.balance || 0)}`
      );
      return;
    }

    Alert.alert(
      'Confirm Payment',
      `Pay ${formatCurrency(amountToPay)} for your share of the split bill?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pay Now',
          onPress: async () => {
            setPayingShare(true);
            try {
              const { data, error } = await supabase.functions.invoke('split-bill', {
                body: {
                  action: 'pay-split-bill',
                  userId: user.id,
                  splitBillId: joinedBill.id,
                },
              });

              if (error || !data?.success) {
                throw new Error(data?.error || 'Payment failed');
              }

              // Update wallet
              setWallet({
                ...wallet!,
                balance: data.newBalance,
              });

              Alert.alert(
                'Payment Successful',
                data.message || 'Your share has been paid!',
                [
                  {
                    text: 'OK',
                    onPress: () => {
                      setActiveView('main');
                      setJoinedBill(null);
                      loadMySplitBills();
                    },
                  },
                ]
              );
            } catch (error: any) {
              Alert.alert('Payment Failed', error.message || 'Failed to pay your share');
            } finally {
              setPayingShare(false);
            }
          },
        },
      ]
    );
  };

  const handleViewSplitBill = async (bill: SplitBill) => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('split-bill', {
        body: {
          action: 'get-split-bill',
          splitBillId: bill.id,
        },
      });

      if (data?.success) {
        setCreatedSplitBill(data.splitBill);
        setActiveView('details');
      }
    } catch (error) {
      console.error('Error loading split bill:', error);
    } finally {
      setLoading(false);
    }
  };

  const amountPerPerson = splitCount > 0 ? Math.ceil((parseFloat(totalAmount) || 0) / splitCount * 100) / 100 : 0;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return COLORS.success;
      case 'partial': return COLORS.warning;
      case 'pending': return COLORS.info;
      case 'expired': return COLORS.textMuted;
      case 'cancelled': return COLORS.error;
      default: return COLORS.textMuted;
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'completed': return 'Fully Paid';
      case 'partial': return 'Partially Paid';
      case 'pending': return 'Pending';
      case 'expired': return 'Expired';
      case 'cancelled': return 'Cancelled';
      default: return status;
    }
  };

  // Main view
  const renderMainView = () => (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Split Bill</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Balance Card */}
      <View style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>Your Balance</Text>
        <Text style={styles.balanceAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionButtons}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => setActiveView('scanner')}
        >
          <View style={[styles.actionIcon, { backgroundColor: COLORS.secondary + '20' }]}>
            <Ionicons name="qr-code" size={28} color={COLORS.secondary} />
          </View>
          <Text style={styles.actionTitle}>Scan & Split</Text>
          <Text style={styles.actionSubtitle}>Scan merchant QR to create split</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => {
            setScannedBranch(null);
            setDescription('');
            setTotalAmount('');
            setSplitCount(2);
            setActiveView('create');
          }}
        >
          <View style={[styles.actionIcon, { backgroundColor: COLORS.info + '20' }]}>
            <Ionicons name="add-circle" size={28} color={COLORS.info} />
          </View>
          <Text style={styles.actionTitle}>Quick Split</Text>
          <Text style={styles.actionSubtitle}>Create split without merchant</Text>
        </TouchableOpacity>
      </View>

      {/* Join Split Bill */}
      <View style={styles.joinSection}>
        <Text style={styles.sectionTitle}>Join a Split Bill</Text>
        <View style={styles.joinInputContainer}>
          <TextInput
            style={styles.joinInput}
            value={joinCode}
            onChangeText={setJoinCode}
            placeholder="Enter split code (e.g., SPLIT-ABCD1234)"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="characters"
          />
          <TouchableOpacity
            style={styles.joinButton}
            onPress={() => handleJoinSplitBill()}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* My Split Bills */}
      <View style={styles.billsSection}>
        <Text style={styles.sectionTitle}>My Split Bills</Text>
        
        {loadingBills ? (
          <ActivityIndicator size="large" color={COLORS.secondary} style={{ marginTop: 20 }} />
        ) : mySplitBills.length === 0 && participatingBills.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="receipt-outline" size={48} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No split bills yet</Text>
            <Text style={styles.emptySubtext}>Create or join a split bill to get started</Text>
          </View>
        ) : (
          <>
            {/* Created by me */}
            {mySplitBills.length > 0 && (
              <>
                <Text style={styles.subsectionTitle}>Created by me</Text>
                {mySplitBills.slice(0, 5).map((bill) => (
                  <TouchableOpacity
                    key={bill.id}
                    style={styles.billCard}
                    onPress={() => handleViewSplitBill(bill)}
                  >
                    <View style={styles.billHeader}>
                      <View style={styles.billInfo}>
                        <Text style={styles.billAmount}>{formatCurrency(bill.total_amount)}</Text>
                        <Text style={styles.billDescription} numberOfLines={1}>
                          {bill.description || `Split with ${bill.split_count} people`}
                        </Text>
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: getStatusColor(bill.status) + '20' }]}>
                        <Text style={[styles.statusText, { color: getStatusColor(bill.status) }]}>
                          {getStatusText(bill.status)}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.billFooter}>
                      <Text style={styles.billCode}>{bill.share_code}</Text>
                      <Text style={styles.billDate}>
                        {new Date(bill.created_at).toLocaleDateString()}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </>
            )}

            {/* Participating in */}
            {participatingBills.length > 0 && (
              <>
                <Text style={styles.subsectionTitle}>Participating in</Text>
                {participatingBills.slice(0, 5).map((bill) => (
                  <TouchableOpacity
                    key={bill.id}
                    style={styles.billCard}
                    onPress={() => {
                      setJoinedBill(bill);
                      setActiveView('join');
                    }}
                  >
                    <View style={styles.billHeader}>
                      <View style={styles.billInfo}>
                        <Text style={styles.billAmount}>
                          {formatCurrency(bill.amount_per_person)}
                          <Text style={styles.billAmountLabel}> your share</Text>
                        </Text>
                        <Text style={styles.billDescription} numberOfLines={1}>
                          {bill.description || `Split with ${bill.split_count} people`}
                        </Text>
                      </View>
                      <View style={[styles.statusBadge, { backgroundColor: getStatusColor(bill.status) + '20' }]}>
                        <Text style={[styles.statusText, { color: getStatusColor(bill.status) }]}>
                          {getStatusText(bill.status)}
                        </Text>
                      </View>
                    </View>
                  </TouchableOpacity>
                ))}
              </>
            )}
          </>
        )}
      </View>
    </ScrollView>
  );

  // Create split bill view
  const renderCreateView = () => (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      <View style={styles.header}>
        <TouchableOpacity onPress={() => setActiveView('main')} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Create Split Bill</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.createContent} showsVerticalScrollIndicator={false}>
        {/* Merchant Info */}
        {scannedBranch && (
          <View style={styles.merchantCard}>
            <View style={styles.merchantIcon}>
              <Ionicons name="storefront" size={32} color={COLORS.secondary} />
            </View>
            <Text style={styles.merchantName}>
              {scannedBranch.merchants?.business_name || 'Merchant'}
            </Text>
            <Text style={styles.branchName}>{scannedBranch.branch_name}</Text>
            <View style={styles.verifiedBadge}>
              <Ionicons name="shield-checkmark" size={14} color={COLORS.success} />
              <Text style={styles.verifiedText}>Verified Merchant</Text>
            </View>
          </View>
        )}

        {/* Total Amount */}
        <View style={styles.inputSection}>
          <Text style={styles.inputLabel}>Total Bill Amount</Text>
          <View style={styles.amountInputContainer}>
            <Text style={styles.currencySymbol}>RM</Text>
            <TextInput
              style={styles.amountInput}
              value={totalAmount}
              onChangeText={setTotalAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={COLORS.textMuted}
            />
          </View>
        </View>

        {/* Split Count */}
        <View style={styles.inputSection}>
          <Text style={styles.inputLabel}>Number of People</Text>
          <View style={styles.splitCountContainer}>
            <TouchableOpacity
              style={styles.countButton}
              onPress={() => setSplitCount(Math.max(2, splitCount - 1))}
            >
              <Ionicons name="remove" size={24} color={COLORS.text} />
            </TouchableOpacity>
            <View style={styles.countDisplay}>
              <Text style={styles.countNumber}>{splitCount}</Text>
              <Text style={styles.countLabel}>people</Text>
            </View>
            <TouchableOpacity
              style={styles.countButton}
              onPress={() => setSplitCount(Math.min(20, splitCount + 1))}
            >
              <Ionicons name="add" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Quick Split Buttons */}
        <View style={styles.quickSplitContainer}>
          {[2, 3, 4, 5, 6].map((count) => (
            <TouchableOpacity
              key={count}
              style={[
                styles.quickSplitButton,
                splitCount === count && styles.quickSplitButtonActive,
              ]}
              onPress={() => setSplitCount(count)}
            >
              <Text
                style={[
                  styles.quickSplitText,
                  splitCount === count && styles.quickSplitTextActive,
                ]}
              >
                {count}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Description */}
        <View style={styles.inputSection}>
          <Text style={styles.inputLabel}>Description (Optional)</Text>
          <TextInput
            style={styles.descriptionInput}
            value={description}
            onChangeText={setDescription}
            placeholder="e.g., Dinner at Restaurant"
            placeholderTextColor={COLORS.textMuted}
            multiline
          />
        </View>

        {/* Summary */}
        {parseFloat(totalAmount) > 0 && (
          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>Split Summary</Text>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Total Amount</Text>
              <Text style={styles.summaryValue}>{formatCurrency(parseFloat(totalAmount))}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Split Between</Text>
              <Text style={styles.summaryValue}>{splitCount} people</Text>
            </View>
            <View style={[styles.summaryRow, styles.summaryHighlight]}>
              <Text style={styles.summaryLabelHighlight}>Each Person Pays</Text>
              <Text style={styles.summaryValueHighlight}>{formatCurrency(amountPerPerson)}</Text>
            </View>
          </View>
        )}

        <Button
          title={loading ? 'Creating...' : 'Create Split Bill'}
          onPress={handleCreateSplitBill}
          loading={loading}
          fullWidth
          disabled={!totalAmount || parseFloat(totalAmount) < 2 || loading}
          style={{ marginTop: SPACING.lg, marginBottom: SPACING.xl }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );

  // Split bill details view
  const renderDetailsView = () => {
    if (!createdSplitBill) return null;

    const paidCount = createdSplitBill.participants?.filter(p => p.status === 'paid').length || 0;
    
    return (
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
        
        <View style={styles.header}>
          <TouchableOpacity onPress={() => {
            setActiveView('main');
            setCreatedSplitBill(null);
            loadMySplitBills();
          }} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.title}>Split Bill Details</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* QR Code */}
        <View style={styles.qrSection}>
          <QRCodeGenerator
            value={JSON.stringify({
              type: 'NOCAP_SPLIT_BILL',
              code: createdSplitBill.share_code,
            })}
            size={180}
          />
          <Text style={styles.shareCode}>{createdSplitBill.share_code}</Text>
          <Text style={styles.shareCodeHint}>Share this code with friends to split the bill</Text>
        </View>

        {/* Status Badge */}
        <View style={styles.statusSection}>
          <View style={[styles.statusBadgeLarge, { backgroundColor: getStatusColor(createdSplitBill.status) + '20' }]}>
            <Ionicons
              name={createdSplitBill.status === 'completed' ? 'checkmark-circle' : 'time'}
              size={20}
              color={getStatusColor(createdSplitBill.status)}
            />
            <Text style={[styles.statusTextLarge, { color: getStatusColor(createdSplitBill.status) }]}>
              {getStatusText(createdSplitBill.status)}
            </Text>
          </View>
          <Text style={styles.paidProgress}>
            {paidCount} of {createdSplitBill.split_count} paid
          </Text>
        </View>

        {/* Amount Info */}
        <View style={styles.amountSection}>
          <View style={styles.amountBox}>
            <Text style={styles.amountBoxLabel}>Total</Text>
            <Text style={styles.amountBoxValue}>{formatCurrency(createdSplitBill.total_amount)}</Text>
          </View>
          <View style={styles.amountDivider}>
            <Ionicons name="arrow-forward" size={20} color={COLORS.textMuted} />
          </View>
          <View style={styles.amountBox}>
            <Text style={styles.amountBoxLabel}>Per Person</Text>
            <Text style={styles.amountBoxValueHighlight}>{formatCurrency(createdSplitBill.amount_per_person)}</Text>
          </View>
        </View>

        {/* Merchant Info */}
        {createdSplitBill.merchant && (
          <View style={styles.detailCard}>
            <View style={styles.detailRow}>
              <Ionicons name="storefront-outline" size={20} color={COLORS.textSecondary} />
              <Text style={styles.detailText}>{createdSplitBill.merchant.business_name}</Text>
            </View>
            {createdSplitBill.branch && (
              <View style={styles.detailRow}>
                <Ionicons name="location-outline" size={20} color={COLORS.textSecondary} />
                <Text style={styles.detailText}>{createdSplitBill.branch.branch_name}</Text>
              </View>
            )}
          </View>
        )}

        {/* Participants */}
        <View style={styles.participantsSection}>
          <Text style={styles.sectionTitle}>Participants</Text>
          {createdSplitBill.participants?.map((participant, index) => (
            <View key={participant.id} style={styles.participantCard}>
              <View style={styles.participantInfo}>
                <View style={[
                  styles.participantAvatar,
                  participant.status === 'paid' && styles.participantAvatarPaid,
                ]}>
                  {participant.status === 'paid' ? (
                    <Ionicons name="checkmark" size={20} color={COLORS.success} />
                  ) : (
                    <Text style={styles.participantInitial}>
                      {(participant.name || `P${index + 1}`).charAt(0).toUpperCase()}
                    </Text>
                  )}
                </View>
                <View>
                  <Text style={styles.participantName}>
                    {participant.name || `Person ${index + 1}`}
                    {participant.user_id === user?.id && ' (You)'}
                  </Text>
                  <Text style={[
                    styles.participantStatus,
                    { color: participant.status === 'paid' ? COLORS.success : COLORS.warning },
                  ]}>
                    {participant.status === 'paid' ? 'Paid' : 'Pending'}
                  </Text>
                </View>
              </View>
              <Text style={styles.participantAmount}>
                {formatCurrency(participant.amount)}
              </Text>
            </View>
          ))}
        </View>

        {/* Share Button */}
        <Button
          title="Share Split Bill"
          onPress={() => handleShareSplitBill(
            createdSplitBill.share_code,
            `Hey! I've created a split bill${createdSplitBill.merchant ? ` at ${createdSplitBill.merchant.business_name}` : ''}. Total: ${formatCurrency(createdSplitBill.total_amount)}, Your share: ${formatCurrency(createdSplitBill.amount_per_person)}. Pay using code: ${createdSplitBill.share_code}`
          )}
          fullWidth
          style={{ margin: SPACING.lg }}
        />
      </ScrollView>
    );
  };

  // Join split bill view
  const renderJoinView = () => {
    if (!joinedBill) return null;

    const myParticipation = joinedBill.participants?.find(p => p.user_id === user?.id);
    const alreadyPaid = myParticipation?.status === 'paid';
    const paidCount = joinedBill.participants?.filter(p => p.status === 'paid').length || 0;

    return (
      <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
        
        <View style={styles.header}>
          <TouchableOpacity onPress={() => {
            setActiveView('main');
            setJoinedBill(null);
          }} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.title}>Split Bill</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Creator Info */}
        <View style={styles.creatorCard}>
          <Text style={styles.creatorLabel}>Created by</Text>
          <Text style={styles.creatorName}>{joinedBill.creator?.full_name || 'Someone'}</Text>
          {joinedBill.merchant && (
            <Text style={styles.creatorMerchant}>at {joinedBill.merchant.business_name}</Text>
          )}
        </View>

        {/* Your Share */}
        <View style={styles.yourShareCard}>
          <Text style={styles.yourShareLabel}>Your Share</Text>
          <Text style={styles.yourShareAmount}>{formatCurrency(joinedBill.amount_per_person)}</Text>
          <Text style={styles.yourShareTotal}>
            of {formatCurrency(joinedBill.total_amount)} total
          </Text>
          
          {alreadyPaid ? (
            <View style={styles.paidBadge}>
              <Ionicons name="checkmark-circle" size={24} color={COLORS.success} />
              <Text style={styles.paidBadgeText}>You've paid your share!</Text>
            </View>
          ) : (
            <View style={styles.pendingBadge}>
              <Ionicons name="time" size={24} color={COLORS.warning} />
              <Text style={styles.pendingBadgeText}>Payment pending</Text>
            </View>
          )}
        </View>

        {/* Progress */}
        <View style={styles.progressCard}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressTitle}>Payment Progress</Text>
            <Text style={styles.progressCount}>{paidCount}/{joinedBill.split_count}</Text>
          </View>
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                { width: `${(paidCount / joinedBill.split_count) * 100}%` },
              ]}
            />
          </View>
          <Text style={styles.progressText}>
            {formatCurrency(joinedBill.totalPaid || 0)} of {formatCurrency(joinedBill.total_amount)} collected
          </Text>
        </View>

        {/* Participants */}
        <View style={styles.participantsSection}>
          <Text style={styles.sectionTitle}>Participants</Text>
          {joinedBill.participants?.map((participant, index) => (
            <View key={participant.id} style={styles.participantCard}>
              <View style={styles.participantInfo}>
                <View style={[
                  styles.participantAvatar,
                  participant.status === 'paid' && styles.participantAvatarPaid,
                ]}>
                  {participant.status === 'paid' ? (
                    <Ionicons name="checkmark" size={20} color={COLORS.success} />
                  ) : (
                    <Text style={styles.participantInitial}>
                      {(participant.name || `P${index + 1}`).charAt(0).toUpperCase()}
                    </Text>
                  )}
                </View>
                <View>
                  <Text style={styles.participantName}>
                    {participant.name || `Person ${index + 1}`}
                    {participant.user_id === user?.id && ' (You)'}
                  </Text>
                  <Text style={[
                    styles.participantStatus,
                    { color: participant.status === 'paid' ? COLORS.success : COLORS.warning },
                  ]}>
                    {participant.status === 'paid' ? 'Paid' : 'Pending'}
                  </Text>
                </View>
              </View>
              <Text style={styles.participantAmount}>
                {formatCurrency(participant.amount)}
              </Text>
            </View>
          ))}
        </View>

        {/* Pay Button */}
        {!alreadyPaid && joinedBill.status !== 'completed' && joinedBill.status !== 'expired' && (
          <View style={styles.paySection}>
            <View style={styles.balanceInfo}>
              <Ionicons name="wallet-outline" size={16} color={COLORS.textSecondary} />
              <Text style={styles.balanceInfoText}>
                Your balance: {formatCurrency(wallet?.balance || 0)}
              </Text>
            </View>
            <Button
              title={payingShare ? 'Processing...' : `Pay ${formatCurrency(joinedBill.amount_per_person)}`}
              onPress={handlePayMyShare}
              loading={payingShare}
              fullWidth
              disabled={payingShare || (wallet?.balance || 0) < joinedBill.amount_per_person}
            />
          </View>
        )}
      </ScrollView>
    );
  };

  return (
    <View style={styles.container}>
      {activeView === 'main' && renderMainView()}
      {activeView === 'create' && renderCreateView()}
      {activeView === 'details' && renderDetailsView()}
      {activeView === 'join' && renderJoinView()}
      
      {/* QR Scanner Modal */}
      <QRScanner
        visible={activeView === 'scanner'}
        onClose={() => setActiveView('main')}
        onScan={handleScan}
      />

      {/* Loading Overlay */}
      {loading && activeView === 'main' && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.loadingText}>Processing...</Text>
        </View>
      )}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  balanceCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  balanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  balanceAmount: {
    color: COLORS.secondary,
    fontSize: 28,
    fontWeight: '700',
  },
  actionButtons: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    gap: SPACING.md,
    marginBottom: SPACING.lg,
  },
  actionButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    alignItems: 'center',
  },
  actionIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  actionTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  actionSubtitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    textAlign: 'center',
  },
  joinSection: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  joinInputContainer: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
  },
  joinInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    padding: SPACING.md,
  },
  joinButton: {
    width: 50,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
  },
  billsSection: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.xl,
  },
  subsectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
    marginBottom: SPACING.sm,
    marginTop: SPACING.md,
  },
  billCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  billHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.sm,
  },
  billInfo: {
    flex: 1,
  },
  billAmount: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  billAmountLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '400',
  },
  billDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  billFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  billCode: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  billDate: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: SPACING.xs,
  },
  // Create view styles
  createContent: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  merchantCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  merchantIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  branchName: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '15',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
    marginTop: SPACING.sm,
  },
  verifiedText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  inputSection: {
    marginBottom: SPACING.lg,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    paddingHorizontal: SPACING.md,
  },
  currencySymbol: {
    color: COLORS.textSecondary,
    fontSize: 24,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  amountInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 36,
    fontWeight: '700',
    paddingVertical: SPACING.md,
  },
  splitCountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  countButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countDisplay: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
  },
  countNumber: {
    color: COLORS.text,
    fontSize: 36,
    fontWeight: '700',
  },
  countLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  quickSplitContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  quickSplitButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickSplitButtonActive: {
    backgroundColor: COLORS.secondary + '20',
    borderColor: COLORS.secondary,
  },
  quickSplitText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  quickSplitTextActive: {
    color: COLORS.secondary,
  },
  descriptionInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
    minHeight: 80,
    textAlignVertical: 'top',
  },
  summaryCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  summaryTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  summaryValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  summaryHighlight: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
  },
  summaryLabelHighlight: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  summaryValueHighlight: {
    color: COLORS.secondary,
    fontSize: 20,
    fontWeight: '700',
  },
  // Details view styles
  qrSection: {
    alignItems: 'center',
    backgroundColor: COLORS.card,
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  shareCode: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginTop: SPACING.md,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  shareCodeHint: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  statusSection: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  statusBadgeLarge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full,
    gap: SPACING.xs,
  },
  statusTextLarge: {
    fontSize: 14,
    fontWeight: '600',
  },
  paidProgress: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.sm,
  },
  amountSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  amountBox: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    alignItems: 'center',
  },
  amountBoxLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  amountBoxValue: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  amountBoxValueHighlight: {
    color: COLORS.secondary,
    fontSize: 20,
    fontWeight: '700',
  },
  amountDivider: {
    paddingHorizontal: SPACING.sm,
  },
  detailCard: {
    backgroundColor: COLORS.card,
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: 4,
  },
  detailText: {
    color: COLORS.text,
    fontSize: 14,
  },
  participantsSection: {
    paddingHorizontal: SPACING.lg,
  },
  participantCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  participantInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  participantAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantAvatarPaid: {
    backgroundColor: COLORS.success + '20',
  },
  participantInitial: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  participantName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  participantStatus: {
    fontSize: 12,
    marginTop: 2,
  },
  participantAmount: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  // Join view styles
  creatorCard: {
    backgroundColor: COLORS.card,
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  creatorLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  creatorName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
    marginTop: 4,
  },
  creatorMerchant: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  yourShareCard: {
    backgroundColor: COLORS.secondary + '15',
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  yourShareLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  yourShareAmount: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
    marginTop: SPACING.xs,
  },
  yourShareTotal: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: SPACING.xs,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full,
    marginTop: SPACING.md,
    gap: SPACING.xs,
  },
  paidBadgeText: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warning + '20',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full,
    marginTop: SPACING.md,
    gap: SPACING.xs,
  },
  pendingBadgeText: {
    color: COLORS.warning,
    fontSize: 14,
    fontWeight: '600',
  },
  progressCard: {
    backgroundColor: COLORS.card,
    marginHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  progressHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  progressTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  progressCount: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '700',
  },
  progressBar: {
    height: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.success,
    borderRadius: 4,
  },
  progressText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.sm,
    textAlign: 'center',
  },
  paySection: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
  },
  balanceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
    gap: SPACING.xs,
  },
  balanceInfoText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: COLORS.text,
    fontSize: 16,
    marginTop: SPACING.md,
  },
});
