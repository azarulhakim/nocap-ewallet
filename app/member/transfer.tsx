import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Modal,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Animated,
  Image,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { invokeEdgeFunction } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import Button from '../components/Button';
import QRScanner from '../components/QRScanner';
import QRCodeGenerator from '../components/QRCodeGenerator';

interface Recipient {
  id: string;
  full_name: string;
  mobile_number: string | null;
  email: string | null;
  profile_photo_url: string | null;
}

type ActiveModal = 'none' | 'scanner' | 'confirm' | 'pin' | 'success' | 'my-qr';

export default function TransferScreen() {
  const router = useRouter();
  const { user, wallet, setWallet, addTransaction } = useAppStore();

  // Search states
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Recipient[]>([]);
  const [recentRecipients, setRecentRecipients] = useState<Recipient[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Selected recipient
  const [selectedRecipient, setSelectedRecipient] = useState<Recipient | null>(null);
  const [verifying, setVerifying] = useState(false);

  // Transfer states
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastTransaction, setLastTransaction] = useState<any>(null);

  // Modal states
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [myQrData, setMyQrData] = useState<string>('');

  // PIN states
  const [hasPin, setHasPin] = useState(false);
  const [pinRequiredAmount, setPinRequiredAmount] = useState(50);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const pendingTransferAmount = useRef<number>(0);

  useEffect(() => {
    if (user?.id) {
      fetchRecentRecipients();
      checkPinStatus();
      generateMyQR();
    }
  }, [user?.id]);

  const fetchRecentRecipients = async () => {
    try {
      // Direct DB query: find recent transfer recipients from transactions table
      const { data: txns } = await supabase
        .from('transactions')
        .select('metadata')
        .eq('user_id', user?.id)
        .eq('transaction_type', 'transfer')
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(10);

      if (txns && txns.length > 0) {
        const recipientIds = new Set<string>();
        const recipients: Recipient[] = [];
        for (const tx of txns) {
          const rid = tx.metadata?.recipient_id;
          if (rid && !recipientIds.has(rid) && recipients.length < 5) {
            recipientIds.add(rid);
          }
        }
        if (recipientIds.size > 0) {
          const { data: users } = await supabase
            .from('users')
            .select('id, full_name, mobile_number, email, profile_photo_url')
            .in('id', Array.from(recipientIds));
          if (users) setRecentRecipients(users);
        }
      }
    } catch (e) {
      console.error('Fetch recent recipients error:', e);
    }
  };

  const checkPinStatus = async () => {
    try {
      // Direct DB: check if user has a PIN set
      const { data: userData } = await supabase
        .from('users')
        .select('transaction_pin')
        .eq('id', user?.id)
        .single();
      if (userData) {
        setHasPin(!!userData.transaction_pin);
      }
    } catch (e) {
      console.error('Check PIN status error:', e);
    }
  };

  const generateMyQR = () => {
    // Generate QR data locally from user info
    if (user?.id) {
      const qrPayload = JSON.stringify({
        type: 'nocap-transfer',
        userId: user.id,
        name: user.full_name,
        referralCode: user.referral_code || '',
      });
      setMyQrData(qrPayload);
    }
  };

  const handleSearch = async () => {
    if (!searchQuery.trim() || searchQuery.trim().length < 3) {
      setSearchError('Enter at least 3 characters');
      return;
    }

    setSearching(true);
    setSearchError('');
    setSearchResults([]);

    try {
      const q = searchQuery.trim();
      // Search by mobile_number, email, referral_code, or full_name
      let query = supabase
        .from('users')
        .select('id, full_name, mobile_number, email, profile_photo_url')
        .neq('id', user?.id)
        .eq('role', 'member')
        .limit(10);

      // Try phone first, then referral code, then name search
      if (/^\d+$/.test(q) || q.startsWith('+') || q.startsWith('0')) {
        query = query.ilike('mobile_number', `%${q}%`);
      } else if (q.length <= 8 && /^[A-Za-z0-9]+$/.test(q)) {
        // Could be referral code - search both referral_code and name
        const { data: byCode } = await supabase
          .from('users')
          .select('id, full_name, mobile_number, email, profile_photo_url')
          .neq('id', user?.id)
          .ilike('referral_code', q)
          .limit(5);
        
        const { data: byName } = await supabase
          .from('users')
          .select('id, full_name, mobile_number, email, profile_photo_url')
          .neq('id', user?.id)
          .eq('role', 'member')
          .ilike('full_name', `%${q}%`)
          .limit(5);

        const combined = [...(byCode || []), ...(byName || [])];
        const unique = combined.filter((v, i, a) => a.findIndex(t => t.id === v.id) === i);
        
        if (unique.length === 0) {
          setSearchError('No users found');
        } else {
          setSearchResults(unique.slice(0, 10));
        }
        setSearching(false);
        return;
      } else {
        query = query.ilike('full_name', `%${q}%`);
      }

      const { data, error } = await query;
      if (error) throw new Error(error.message);

      if (!data || data.length === 0) {
        setSearchError('No users found');
      } else {
        setSearchResults(data);
      }
    } catch (e: any) {
      console.error('Search error:', e);
      setSearchError(e.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  };

  const handleSelectRecipient = async (recipient: Recipient) => {
    // Direct selection - no need for edge function verification
    setSelectedRecipient(recipient);
    setSearchQuery('');
    setSearchResults([]);
    setSearchError('');
  };

  const handleScanQR = async (qrData: string) => {
    setActiveModal('none');
    setVerifying(true);

    try {
      let parsed: any;
      try {
        parsed = JSON.parse(qrData);
      } catch {
        parsed = null;
      }

      let recipientId = parsed?.userId || parsed?.user_id || null;
      let referralCode = parsed?.referralCode || parsed?.referral_code || null;

      // If not JSON, treat as referral code or user ID
      if (!recipientId && !referralCode) {
        if (qrData.length > 20) recipientId = qrData;
        else referralCode = qrData;
      }

      let query = supabase
        .from('users')
        .select('id, full_name, mobile_number, email, profile_photo_url');

      if (recipientId) {
        query = query.eq('id', recipientId);
      } else if (referralCode) {
        query = query.ilike('referral_code', referralCode);
      } else {
        throw new Error('Invalid QR code');
      }

      const { data, error } = await query.single();
      if (error || !data) throw new Error('User not found for this QR code');

      if (data.id === user?.id) {
        Alert.alert('Error', 'Cannot transfer to yourself');
        return;
      }

      setSelectedRecipient(data);
      setSearchQuery('');
      setSearchResults([]);
      setSearchError('');
    } catch (e: any) {
      Alert.alert('Error', e.message || 'Failed to scan QR code');
    } finally {
      setVerifying(false);
    }
  };

  const handleTransfer = () => {
    const transferAmount = parseFloat(amount);

    if (!selectedRecipient) {
      Alert.alert('Error', 'Please select a recipient');
      return;
    }

    if (isNaN(transferAmount) || transferAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    if (transferAmount < 1) {
      Alert.alert('Minimum Amount', 'Minimum transfer amount is RM 1.00');
      return;
    }

    if (!wallet || transferAmount > wallet.balance) {
      Alert.alert(
        'Insufficient Balance',
        `You do not have enough balance.\n\nYour balance: ${formatCurrency(wallet?.balance || 0)}\nTransfer amount: ${formatCurrency(transferAmount)}`
      );
      return;
    }

    // Check if PIN is required
    if (transferAmount >= pinRequiredAmount && hasPin) {
      pendingTransferAmount.current = transferAmount;
      setPin('');
      setPinError('');
      setActiveModal('pin');
    } else {
      setActiveModal('confirm');
    }
  };

  const processTransfer = async (transferAmount?: number) => {
    const finalAmount = transferAmount || parseFloat(amount);
    setLoading(true);

    try {
      // Try wallet-transfer edge function first
      const { data, error } = await invokeEdgeFunction('wallet-transfer', {
        sender_id: user?.id,
        recipient_id: selectedRecipient?.id,
        recipient_mobile: selectedRecipient?.mobile_number,
        amount: finalAmount,
        note: note.trim() || null,
        description: note.trim() || `Transfer to ${selectedRecipient?.full_name}`,
      }, { timeoutMs: 15000, retries: 1 });

      if (error) {
        // Fallback: direct DB transfer
        console.log('Edge function failed, using direct DB transfer:', error.message);
        await processTransferDirectDB(finalAmount);
        return;
      }

      if (data?.success) {
        setWallet({
          ...wallet!,
          balance: data.new_balance,
          total_spent: (wallet?.total_spent || 0) + finalAmount,
        });

        addTransaction({
          id: data.reference_number || data.transaction?.id,
          user_id: user?.id,
          amount: finalAmount,
          platform_commission: 0,
          referral_commission: 0,
          merchant_amount: 0,
          transaction_type: 'transfer',
          status: 'completed',
          reference_number: data.reference_number || data.transaction?.reference,
          description: `Transfer to ${selectedRecipient?.full_name}`,
          metadata: {
            type: 'outgoing',
            recipient_id: selectedRecipient?.id,
            recipient_name: selectedRecipient?.full_name,
            note: note.trim() || null,
          },
          created_at: new Date().toISOString(),
        });

        setLastTransaction({
          amount: finalAmount,
          recipientName: data.recipient?.full_name || selectedRecipient?.full_name,
          reference: data.reference_number || data.transaction?.reference,
          newBalance: data.new_balance,
          note: note.trim() || null,
        });

        setAmount('');
        setNote('');
        setSelectedRecipient(null);
        pendingTransferAmount.current = 0;
        setActiveModal('success');
        fetchRecentRecipients();
      } else {
        throw new Error(data?.error || 'Transfer failed');
      }
    } catch (e: any) {
      Alert.alert('Transfer Failed', e.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  // Direct DB fallback for transfer
  const processTransferDirectDB = async (finalAmount: number) => {
    try {
      // Get sender wallet
      const { data: senderWallet } = await supabase
        .from('wallets').select('*').eq('user_id', user?.id).single();
      if (!senderWallet) throw new Error('Sender wallet not found');
      if (Number(senderWallet.balance) < finalAmount) throw new Error('Insufficient balance');

      // Get recipient wallet
      const { data: recipientWallet } = await supabase
        .from('wallets').select('*').eq('user_id', selectedRecipient?.id).single();
      if (!recipientWallet) throw new Error('Recipient wallet not found');

      const newSenderBalance = Number(senderWallet.balance) - finalAmount;
      const newRecipientBalance = Number(recipientWallet.balance) + finalAmount;

      // Update wallets
      await supabase.from('wallets').update({ balance: newSenderBalance, updated_at: new Date().toISOString() }).eq('id', senderWallet.id);
      await supabase.from('wallets').update({ balance: newRecipientBalance, updated_at: new Date().toISOString() }).eq('id', recipientWallet.id);

      const refNumber = `TRF${Date.now()}`;

      // Create transaction records
      await supabase.from('transactions').insert([
        {
          user_id: user?.id, amount: finalAmount, transaction_type: 'transfer', status: 'completed',
          reference_number: refNumber,
          description: note.trim() || `Transfer to ${selectedRecipient?.full_name}`,
          metadata: { type: 'outgoing', recipient_id: selectedRecipient?.id, recipient_name: selectedRecipient?.full_name, sender_name: user?.full_name, note: note.trim() || null },
        },
        {
          user_id: selectedRecipient?.id, amount: finalAmount, transaction_type: 'transfer', status: 'completed',
          reference_number: `${refNumber}R`,
          description: note.trim() || `Received from ${user?.full_name}`,
          metadata: { type: 'incoming', sender_id: user?.id, sender_name: user?.full_name, recipient_name: selectedRecipient?.full_name, note: note.trim() || null },
        },
      ]);

      setWallet({ ...wallet!, balance: newSenderBalance, total_spent: (wallet?.total_spent || 0) + finalAmount });
      addTransaction({
        id: refNumber, user_id: user?.id, amount: finalAmount, platform_commission: 0, referral_commission: 0, merchant_amount: 0,
        transaction_type: 'transfer', status: 'completed', reference_number: refNumber,
        description: `Transfer to ${selectedRecipient?.full_name}`,
        metadata: { type: 'outgoing', recipient_id: selectedRecipient?.id, recipient_name: selectedRecipient?.full_name, note: note.trim() || null },
        created_at: new Date().toISOString(),
      });

      setLastTransaction({ amount: finalAmount, recipientName: selectedRecipient?.full_name, reference: refNumber, newBalance: newSenderBalance, note: note.trim() || null });
      setAmount(''); setNote(''); setSelectedRecipient(null); pendingTransferAmount.current = 0;
      setActiveModal('success');
      fetchRecentRecipients();
    } catch (e: any) {
      Alert.alert('Transfer Failed', e.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };



  // PIN verification
  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const handlePinChange = (value: string) => {
    if (value.length <= 6 && /^\d*$/.test(value)) {
      setPin(value);
      setPinError('');
      if (value.length === 6) {
        verifyPin(value);
      }
    }
  };

  const verifyPin = async (pinValue: string) => {
    setPinLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('pin-security', {
        body: {
          action: 'verify-pin',
          userId: user?.id,
          pin: pinValue,
        },
      });

      if (error) throw new Error(error.message);

      if (data.verified) {
        setActiveModal('none');
        setPin('');
        setTimeout(() => {
          processTransfer(pendingTransferAmount.current);
        }, 100);
      } else if (data.locked) {
        setPinError(`PIN locked. Try again in ${data.remainingMinutes} minutes.`);
        shake();
      } else {
        setPinError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
        setPin('');
        shake();
      }
    } catch (e: any) {
      setPinError(e.message || 'Verification failed');
      shake();
    } finally {
      setPinLoading(false);
    }
  };

  const handlePinKeyPress = (key: string) => {
    if (key === 'delete') {
      setPin(prev => prev.slice(0, -1));
      setPinError('');
    } else if (pin.length < 6) {
      handlePinChange(pin + key);
    }
  };

  const renderPinDots = () => (
    <Animated.View style={[styles.pinDotsContainer, { transform: [{ translateX: shakeAnimation }] }]}>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <View
          key={index}
          style={[
            styles.pinDot,
            pin.length > index && styles.pinDotFilled,
            pinError && styles.pinDotError,
          ]}
        />
      ))}
    </Animated.View>
  );

  const renderKeypad = () => {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'];
    return (
      <View style={styles.keypad}>
        {keys.map((key, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.keypadButton, key === '' && styles.keypadButtonEmpty]}
            onPress={() => key !== '' && handlePinKeyPress(key)}
            disabled={key === '' || pinLoading}
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={24} color={COLORS.text} />
            ) : (
              <Text style={styles.keypadButtonText}>{key}</Text>
            )}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  const transferAmount = parseFloat(amount) || 0;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Send Money</Text>
        <TouchableOpacity onPress={() => setActiveModal('my-qr')} style={styles.qrButton}>
          <Ionicons name="qr-code" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.content}
      >
        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Balance Card */}
          <View style={styles.balanceCard}>
            <Text style={styles.balanceLabel}>Available Balance</Text>
            <Text style={styles.balanceAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
          </View>

          {/* Selected Recipient */}
          {selectedRecipient ? (
            <View style={styles.selectedRecipientCard}>
              <View style={styles.recipientHeader}>
                <Text style={styles.recipientHeaderText}>Sending to</Text>
                <TouchableOpacity onPress={() => setSelectedRecipient(null)}>
                  <Ionicons name="close-circle" size={24} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
              <View style={styles.recipientInfo}>
                <View style={styles.recipientAvatar}>
                  {selectedRecipient.profile_photo_url ? (
                    <Image
                      source={{ uri: selectedRecipient.profile_photo_url }}
                      style={styles.avatarImage}
                    />
                  ) : (
                    <Ionicons name="person" size={32} color={COLORS.secondary} />
                  )}
                </View>
                <View style={styles.recipientDetails}>
                  <Text style={styles.recipientName}>{selectedRecipient.full_name}</Text>
                  <Text style={styles.recipientContact}>
                    {selectedRecipient.mobile_number || selectedRecipient.email || 'User'}
                  </Text>
                </View>
                <View style={styles.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.success} />
                </View>
              </View>

              {/* Amount Input */}
              <View style={styles.amountSection}>
                <Text style={styles.amountLabel}>Amount</Text>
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
              </View>

              {/* Quick Amounts */}
              <View style={styles.quickAmounts}>
                {['10', '20', '50', '100'].map((quickAmount) => (
                  <TouchableOpacity
                    key={quickAmount}
                    style={[
                      styles.quickAmountButton,
                      amount === quickAmount && styles.quickAmountButtonActive,
                    ]}
                    onPress={() => setAmount(quickAmount)}
                  >
                    <Text
                      style={[
                        styles.quickAmountText,
                        amount === quickAmount && styles.quickAmountTextActive,
                      ]}
                    >
                      RM {quickAmount}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Note Input */}
              <View style={styles.noteSection}>
                <Text style={styles.noteLabel}>Note (optional)</Text>
                <TextInput
                  style={styles.noteInput}
                  value={note}
                  onChangeText={setNote}
                  placeholder="Add a message..."
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={100}
                  multiline
                />
              </View>

              {/* Transfer Button */}
              <Button
                title={loading ? 'Processing...' : `Send ${formatCurrency(transferAmount)}`}
                onPress={handleTransfer}
                loading={loading}
                fullWidth
                disabled={!amount || transferAmount <= 0 || loading}
              />
            </View>
          ) : (
            <>
              {/* Search Section */}
              <View style={styles.searchSection}>
                <Text style={styles.sectionTitle}>Find Recipient</Text>
                <View style={styles.searchRow}>
                  <View style={styles.searchInputContainer}>
                    <Ionicons name="search" size={20} color={COLORS.textMuted} />
                    <TextInput
                      style={styles.searchInput}
                      value={searchQuery}
                      onChangeText={(text) => {
                        setSearchQuery(text);
                        setSearchError('');
                      }}
                      placeholder="Phone number or email"
                      placeholderTextColor={COLORS.textMuted}
                      keyboardType="default"
                      autoCapitalize="none"
                      onSubmitEditing={handleSearch}
                    />
                    {searchQuery.length > 0 && (
                      <TouchableOpacity onPress={() => setSearchQuery('')}>
                        <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
                      </TouchableOpacity>
                    )}
                  </View>
                  <TouchableOpacity
                    style={styles.searchButton}
                    onPress={handleSearch}
                    disabled={searching}
                  >
                    {searching ? (
                      <ActivityIndicator size="small" color={COLORS.primary} />
                    ) : (
                      <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
                    )}
                  </TouchableOpacity>
                </View>

                {searchError ? (
                  <Text style={styles.searchError}>{searchError}</Text>
                ) : null}

                {/* Search Results */}
                {searchResults.length > 0 && (
                  <View style={styles.searchResults}>
                    {searchResults.map((recipient) => (
                      <TouchableOpacity
                        key={recipient.id}
                        style={styles.recipientItem}
                        onPress={() => handleSelectRecipient(recipient)}
                        disabled={verifying}
                      >
                        <View style={styles.recipientItemAvatar}>
                          {recipient.profile_photo_url ? (
                            <Image
                              source={{ uri: recipient.profile_photo_url }}
                              style={styles.avatarImageSmall}
                            />
                          ) : (
                            <Ionicons name="person" size={24} color={COLORS.secondary} />
                          )}
                        </View>
                        <View style={styles.recipientItemInfo}>
                          <Text style={styles.recipientItemName}>{recipient.full_name}</Text>
                          <Text style={styles.recipientItemContact}>
                            {recipient.mobile_number || recipient.email}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              {/* Scan QR Button */}
              <TouchableOpacity
                style={styles.scanQRButton}
                onPress={() => setActiveModal('scanner')}
              >
                <View style={styles.scanQRIcon}>
                  <Ionicons name="scan" size={28} color={COLORS.secondary} />
                </View>
                <View style={styles.scanQRText}>
                  <Text style={styles.scanQRTitle}>Scan QR Code</Text>
                  <Text style={styles.scanQRSubtitle}>Scan recipient's QR to send money</Text>
                </View>
                <Ionicons name="chevron-forward" size={24} color={COLORS.textMuted} />
              </TouchableOpacity>

              {/* Recent Recipients */}
              {recentRecipients.length > 0 && (
                <View style={styles.recentSection}>
                  <Text style={styles.sectionTitle}>Recent</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {recentRecipients.map((recipient) => (
                      <TouchableOpacity
                        key={recipient.id}
                        style={styles.recentItem}
                        onPress={() => handleSelectRecipient(recipient)}
                        disabled={verifying}
                      >
                        <View style={styles.recentAvatar}>
                          {recipient.profile_photo_url ? (
                            <Image
                              source={{ uri: recipient.profile_photo_url }}
                              style={styles.avatarImageSmall}
                            />
                          ) : (
                            <Ionicons name="person" size={24} color={COLORS.secondary} />
                          )}
                        </View>
                        <Text style={styles.recentName} numberOfLines={1}>
                          {recipient.full_name.split(' ')[0]}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                </View>
              )}
            </>
          )}

          {verifying && (
            <View style={styles.verifyingOverlay}>
              <ActivityIndicator size="large" color={COLORS.secondary} />
              <Text style={styles.verifyingText}>Verifying recipient...</Text>
            </View>
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* QR Scanner Modal */}
      <QRScanner
        visible={activeModal === 'scanner'}
        onClose={() => setActiveModal('none')}
        onScan={handleScanQR}
      />

      {/* Confirmation Modal */}
      <Modal
        visible={activeModal === 'confirm'}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveModal('none')}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModal}>
            <View style={styles.confirmHeader}>
              <Text style={styles.confirmTitle}>Confirm Transfer</Text>
              <TouchableOpacity onPress={() => setActiveModal('none')}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.confirmContent}>
              <View style={styles.confirmRecipient}>
                <View style={styles.confirmAvatar}>
                  {selectedRecipient?.profile_photo_url ? (
                    <Image
                      source={{ uri: selectedRecipient.profile_photo_url }}
                      style={styles.avatarImage}
                    />
                  ) : (
                    <Ionicons name="person" size={32} color={COLORS.secondary} />
                  )}
                </View>
                <Text style={styles.confirmRecipientName}>{selectedRecipient?.full_name}</Text>
                <Text style={styles.confirmRecipientContact}>
                  {selectedRecipient?.mobile_number || selectedRecipient?.email}
                </Text>
              </View>

              <View style={styles.confirmAmount}>
                <Text style={styles.confirmAmountLabel}>Amount</Text>
                <Text style={styles.confirmAmountValue}>{formatCurrency(transferAmount)}</Text>
              </View>

              {note.trim() && (
                <View style={styles.confirmNote}>
                  <Text style={styles.confirmNoteLabel}>Note</Text>
                  <Text style={styles.confirmNoteValue}>{note}</Text>
                </View>
              )}

              <View style={styles.confirmSummary}>
                <View style={styles.confirmSummaryRow}>
                  <Text style={styles.confirmSummaryLabel}>Transfer Amount</Text>
                  <Text style={styles.confirmSummaryValue}>{formatCurrency(transferAmount)}</Text>
                </View>
                <View style={styles.confirmSummaryRow}>
                  <Text style={styles.confirmSummaryLabel}>Fee</Text>
                  <Text style={styles.confirmSummaryValueFree}>FREE</Text>
                </View>
                <View style={[styles.confirmSummaryRow, styles.confirmSummaryTotal]}>
                  <Text style={styles.confirmSummaryTotalLabel}>Total</Text>
                  <Text style={styles.confirmSummaryTotalValue}>{formatCurrency(transferAmount)}</Text>
                </View>
              </View>
            </View>

            <Button
              title={loading ? 'Processing...' : 'Confirm & Send'}
              onPress={() => {
                setActiveModal('none');
                processTransfer();
              }}
              loading={loading}
              fullWidth
            />

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => setActiveModal('none')}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* PIN Modal */}
      <Modal
        visible={activeModal === 'pin'}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveModal('none')}
      >
        <View style={styles.pinModalOverlay}>
          <View style={styles.pinModal}>
            <View style={styles.pinModalHeader}>
              <TouchableOpacity onPress={() => setActiveModal('none')} style={styles.pinCloseButton}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.pinContent}>
              <View style={styles.pinIconContainer}>
                <Ionicons name="lock-closed" size={32} color={COLORS.secondary} />
              </View>

              <Text style={styles.pinTitle}>Enter PIN</Text>
              <Text style={styles.pinSubtitle}>
                Verify your identity to complete this transfer
              </Text>

              <Text style={styles.pinAmountText}>
                Sending {formatCurrency(pendingTransferAmount.current)} to {selectedRecipient?.full_name}
              </Text>

              {renderPinDots()}

              {pinError ? (
                <Text style={styles.pinErrorText}>{pinError}</Text>
              ) : (
                <View style={styles.pinErrorPlaceholder} />
              )}

              {renderKeypad()}

              {pinLoading && (
                <View style={styles.pinLoadingOverlay}>
                  <ActivityIndicator size="large" color={COLORS.secondary} />
                  <Text style={styles.pinLoadingText}>Verifying PIN...</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Success Modal */}
      <Modal
        visible={activeModal === 'success'}
        animationType="fade"
        transparent
        onRequestClose={() => setActiveModal('none')}
      >
        <View style={styles.successModalOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark-circle" size={80} color={COLORS.success} />
            </View>
            <Text style={styles.successTitle}>Transfer Successful!</Text>
            {lastTransaction && (
              <>
                <Text style={styles.successAmount}>
                  {formatCurrency(lastTransaction.amount)}
                </Text>
                <Text style={styles.successRecipient}>
                  Sent to {lastTransaction.recipientName}
                </Text>
                {lastTransaction.note && (
                  <Text style={styles.successNote}>"{lastTransaction.note}"</Text>
                )}

                <View style={styles.successDetails}>
                  <View style={styles.successDetailRow}>
                    <Text style={styles.successDetailLabel}>Reference</Text>
                    <Text style={styles.successDetailValue}>{lastTransaction.reference}</Text>
                  </View>
                  <View style={styles.successDetailRow}>
                    <Text style={styles.successDetailLabel}>New Balance</Text>
                    <Text style={styles.successDetailValueHighlight}>
                      {formatCurrency(lastTransaction.newBalance)}
                    </Text>
                  </View>
                </View>
              </>
            )}
            <Button
              title="Done"
              onPress={() => {
                setActiveModal('none');
                router.back();
              }}
              fullWidth
              style={{ marginTop: SPACING.lg }}
            />
          </View>
        </View>
      </Modal>

      {/* My QR Code Modal */}
      <Modal
        visible={activeModal === 'my-qr'}
        animationType="slide"
        transparent
        onRequestClose={() => setActiveModal('none')}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.myQrModal}>
            <View style={styles.myQrHeader}>
              <Text style={styles.myQrTitle}>My QR Code</Text>
              <TouchableOpacity onPress={() => setActiveModal('none')}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.myQrContent}>
              <Text style={styles.myQrSubtitle}>
                Let others scan this code to send you money
              </Text>

              <View style={styles.qrContainer}>
                {myQrData ? (
                  <QRCodeGenerator
                    value={myQrData}
                    size={200}
                    backgroundColor="#FFFFFF"
                    foregroundColor="#000000"
                  />
                ) : (
                  <ActivityIndicator size="large" color={COLORS.secondary} />
                )}
              </View>

              <Text style={styles.myQrName}>{user?.full_name}</Text>
              <Text style={styles.myQrCode}>{user?.referral_code}</Text>
            </View>

            <Button
              title="Close"
              onPress={() => setActiveModal('none')}
              fullWidth
              variant="secondary"
            />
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  qrButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
  },
  balanceCard: {
    marginHorizontal: SPACING.md,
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
  searchSection: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  searchRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md,
    gap: SPACING.sm,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 16,
    paddingVertical: SPACING.md,
  },
  searchButton: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchError: {
    color: COLORS.error,
    fontSize: 13,
    marginTop: SPACING.sm,
  },
  searchResults: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    overflow: 'hidden',
  },
  recipientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  recipientItemAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  recipientItemInfo: {
    flex: 1,
  },
  recipientItemName: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  recipientItemContact: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  avatarImageSmall: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  scanQRButton: {
    marginHorizontal: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  scanQRIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  scanQRText: {
    flex: 1,
  },
  scanQRTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  scanQRSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  recentSection: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.lg,
  },
  recentItem: {
    alignItems: 'center',
    marginRight: SPACING.md,
    width: 70,
  },
  recentAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  recentName: {
    color: COLORS.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  selectedRecipientCard: {
    marginHorizontal: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  recipientHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  recipientHeaderText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  recipientInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
    paddingBottom: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  recipientAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  avatarImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  recipientDetails: {
    flex: 1,
  },
  recipientName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  recipientContact: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  verifiedBadge: {
    marginLeft: SPACING.sm,
  },
  amountSection: {
    marginBottom: SPACING.md,
  },
  amountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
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
  quickAmounts: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.lg,
  },
  quickAmountButton: {
    flex: 1,
    backgroundColor: COLORS.surface,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickAmountButtonActive: {
    backgroundColor: COLORS.secondary + '20',
    borderColor: COLORS.secondary,
  },
  quickAmountText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  quickAmountTextActive: {
    color: COLORS.secondary,
  },
  noteSection: {
    marginBottom: SPACING.lg,
  },
  noteLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  noteInput: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 15,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  verifyingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  verifyingText: {
    color: COLORS.text,
    fontSize: 16,
    marginTop: SPACING.md,
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  confirmModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
  },
  confirmHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  confirmContent: {
    marginBottom: SPACING.lg,
  },
  confirmRecipient: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  confirmAvatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  confirmRecipientName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  confirmRecipientContact: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  confirmAmount: {
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  confirmAmountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  confirmAmountValue: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
  },
  confirmNote: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  confirmNoteLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  confirmNoteValue: {
    color: COLORS.text,
    fontSize: 14,
  },
  confirmSummary: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  confirmSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  confirmSummaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  confirmSummaryValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  confirmSummaryValueFree: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmSummaryTotal: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
    marginTop: SPACING.xs,
    marginBottom: 0,
  },
  confirmSummaryTotalLabel: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  confirmSummaryTotalValue: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
    marginTop: SPACING.sm,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  // PIN Modal styles
  pinModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'flex-end',
  },
  pinModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
  },
  pinModalHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: SPACING.md,
  },
  pinCloseButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinContent: {
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
  },
  pinIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  pinTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  pinSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  pinAmountText: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.lg,
    textAlign: 'center',
  },
  pinDotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  pinDotError: {
    borderColor: COLORS.error,
  },
  pinErrorText: {
    color: COLORS.error,
    fontSize: 13,
    textAlign: 'center',
    height: 20,
    marginBottom: SPACING.sm,
  },
  pinErrorPlaceholder: {
    height: 20,
    marginBottom: SPACING.sm,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 300,
  },
  keypadButton: {
    width: '33.33%',
    aspectRatio: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadButtonEmpty: {
    backgroundColor: 'transparent',
  },
  keypadButtonText: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '500',
  },
  pinLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  pinLoadingText: {
    color: COLORS.text,
    fontSize: 16,
    marginTop: SPACING.md,
  },
  // Success Modal styles
  successModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  successModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  successIcon: {
    marginBottom: SPACING.md,
  },
  successTitle: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.md,
  },
  successAmount: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  successRecipient: {
    color: COLORS.text,
    fontSize: 16,
    marginBottom: SPACING.xs,
  },
  successNote: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontStyle: 'italic',
    marginBottom: SPACING.md,
  },
  successDetails: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
  },
  successDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  successDetailLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  successDetailValue: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
  },
  successDetailValueHighlight: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '700',
  },
  // My QR Modal styles
  myQrModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
  },
  myQrHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  myQrTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  myQrContent: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  myQrSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  qrContainer: {
    backgroundColor: '#FFFFFF',
    padding: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
  },
  myQrName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  myQrCode: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: SPACING.xs,
  },
});
