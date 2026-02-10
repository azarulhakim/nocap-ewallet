import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  StatusBar,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Dimensions,
  Linking,
  FlatList,
  RefreshControl,
  Image,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate } from '../lib/constants';
import { supabase, invokeEdgeFunction } from '../lib/supabase';
import { useAppStore, Transaction, User } from '../lib/store';

import { useWalletRealtime, useTransactionsRealtime } from '../lib/useRealtimeSubscription';
import { ensureWalletExists, simulateDirectTopup } from '../lib/walletUtils';
import WalletCard from '../components/WalletCard';
import { showAlert, showAlertWithButtons } from '../lib/crossPlatformAlert';

const isWeb = Platform.OS === 'web';

/**
 * Open a URL in the browser - cross-platform
 * On mobile: uses expo-web-browser (in-app browser)
 * On web: uses window.open (new tab) or Linking.openURL as fallback
 */
async function openPaymentUrl(url: string): Promise<{ type: 'cancel' | 'dismiss' | 'opened' }> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined') {
        const newWindow = window.open(url, '_blank', 'noopener,noreferrer');
        if (!newWindow) {
          await Linking.openURL(url);
        }
      } else {
        await Linking.openURL(url);
      }
      return { type: 'opened' };
    } catch (e) {
      console.error('Error opening payment URL on web:', e);
      await Linking.openURL(url);
      return { type: 'opened' };
    }
  } else {
    try {
      const result = await WebBrowser.openBrowserAsync(url, {
        dismissButtonStyle: 'close',
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
        controlsColor: COLORS.secondary,
        toolbarColor: COLORS.primary,
      });
      return { type: result.type === 'cancel' ? 'cancel' : 'dismiss' };
    } catch (e) {
      console.error('Error opening WebBrowser:', e);
      await Linking.openURL(url);
      return { type: 'opened' };
    }
  }
}


const { height: SCREEN_HEIGHT } = Dimensions.get('window');




interface BankOption {
  code: string;
  name: string;
  online: boolean;
}

interface Recipient {
  id: string;
  full_name: string;
  mobile_number: string | null;
  referral_code: string;
}

type PaymentGateway = 'fpx' | 'paypal';

// Complete list of Malaysian FPX Banks
const MALAYSIAN_BANKS: BankOption[] = [
  { code: 'MBB0228', name: 'Maybank2u', online: true },
  { code: 'BCBB0235', name: 'CIMB Clicks', online: true },
  { code: 'PBB0233', name: 'Public Bank', online: true },
  { code: 'RHB0218', name: 'RHB Bank', online: true },
  { code: 'HLB0224', name: 'Hong Leong Bank', online: true },
  { code: 'AMBB0209', name: 'AmBank', online: true },
  { code: 'BIMB0340', name: 'Bank Islam', online: true },
  { code: 'ABMB0212', name: 'Alliance Bank', online: true },
  { code: 'ABB0233', name: 'Affin Bank', online: true },
  { code: 'BKRM0602', name: 'Bank Rakyat', online: true },
  { code: 'BSN0601', name: 'BSN', online: true },
  { code: 'BMMB0341', name: 'Bank Muamalat', online: true },
  { code: 'AGRO01', name: 'Agrobank', online: true },
  { code: 'OCBC0229', name: 'OCBC Bank', online: true },
  { code: 'UOB0226', name: 'UOB Bank', online: true },
  { code: 'HSBC0223', name: 'HSBC Bank', online: true },
  { code: 'SCB0216', name: 'Standard Chartered', online: true },
  { code: 'CIT0219', name: 'Citibank', online: true },
  { code: 'KFH0346', name: 'Kuwait Finance House', online: true },
];

export default function WalletScreen() {
  const router = useRouter();
  const { user, wallet, setWallet, transactions, setTransactions } = useAppStore();

  // Setup real-time wallet subscription
  useWalletRealtime(user?.id, (newWallet) => {
    console.log('Wallet screen: Real-time wallet update received, balance:', newWallet.balance);
  });

  // Setup real-time transactions subscription
  useTransactionsRealtime(user?.id, (newTransaction) => {
    console.log('Wallet screen: Real-time transaction received:', newTransaction.id);
    // Show alert for completed top-ups
    if (newTransaction.transaction_type === 'topup' && newTransaction.status === 'completed') {
      showAlert(
        'Top-up Successful!',
        `RM ${newTransaction.amount.toFixed(2)} has been added to your wallet.`
      );
    }
  });


  
  // Top-up states
  const [topUpModalVisible, setTopUpModalVisible] = useState(false);
  const [gatewaySelectionVisible, setGatewaySelectionVisible] = useState(false);
  const [bankSelectionVisible, setBankSelectionVisible] = useState(false);
  const [processingModalVisible, setProcessingModalVisible] = useState(false);
  const [successModalVisible, setSuccessModalVisible] = useState(false);
  const [amount, setAmount] = useState('');
  const [selectedGateway, setSelectedGateway] = useState<PaymentGateway | null>(null);
  const [selectedBank, setSelectedBank] = useState<BankOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'payment' | 'topup' | 'commission' | 'transfer'>('all');
  const [successAmount, setSuccessAmount] = useState(0);
  const [currentReference, setCurrentReference] = useState('');
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [paymentCheckInterval, setPaymentCheckInterval] = useState<NodeJS.Timeout | null>(null);
  const [pendingBillCode, setPendingBillCode] = useState<string | null>(null);
  const [pendingPayPalOrderId, setPendingPayPalOrderId] = useState<string | null>(null);



  // Transfer states
  const [transferModalVisible, setTransferModalVisible] = useState(false);
  const [transferStep, setTransferStep] = useState<'search' | 'amount' | 'confirm' | 'processing' | 'success'>('search');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Recipient[]>([]);
  const [selectedRecipient, setSelectedRecipient] = useState<Recipient | null>(null);
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [transferLoading, setTransferLoading] = useState(false);
  const [transferSuccess, setTransferSuccess] = useState<{
    amount: number;
    recipient: string;
    reference: string;
    newBalance: number;
  } | null>(null);

  // Refresh data when screen comes into focus (e.g., after scan pay)
  useFocusEffect(
    useCallback(() => {
      if (user?.id) {
        console.log('Wallet screen focused - refreshing data for user:', user.id);
        // Add a small delay to prevent overwhelming the network right after login
        const timer = setTimeout(() => {
          fetchWallet();
          fetchTransactions();
        }, 500);
        return () => clearTimeout(timer);
      }
    }, [user?.id])
  );


  useEffect(() => {
    return () => {
      if (paymentCheckInterval) {
        clearInterval(paymentCheckInterval);
      }
    };
  }, []);


  const fetchWallet = async () => {
    if (!user?.id) {
      console.log('fetchWallet: No user ID, skipping');
      return;
    }

    console.log('fetchWallet: Fetching wallet for user:', user.id);
    
    // Use ensureWalletExists to get existing wallet or create new one
    const walletData = await ensureWalletExists(user.id);

    if (walletData) {
      // Double-check the wallet belongs to the current user
      if (walletData.user_id !== user.id) {
        console.error('fetchWallet: CRITICAL - Wallet user_id mismatch!', {
          expected: user.id,
          received: walletData.user_id,
        });
        return;
      }
      
      console.log('fetchWallet: Setting wallet with balance:', walletData.balance);
      setWallet(walletData);
    } else {
      console.error('fetchWallet: Failed to get or create wallet for user:', user.id);
    }
  };






  const fetchTransactions = async () => {
    if (!user) return;

    const { data } = await supabase
      .from('transactions')
      .select('*, merchants(business_name), branches(branch_name)')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (data) {
      setTransactions(data as Transaction[]);
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchWallet(), fetchTransactions()]);
    setRefreshing(false);
  }, [user]);

  const handleSelectAmount = (amt: number) => {
    setAmount(amt.toString());
  };

  const handleProceedToGateway = () => {
    const topUpAmount = parseFloat(amount);
    
    if (isNaN(topUpAmount) || topUpAmount <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    if (topUpAmount < 10) {
      showAlert('Minimum Amount', 'Minimum top-up amount is RM 10.00 / USD 2.00');
      return;
    }

    if (topUpAmount > 10000) {
      showAlert('Maximum Amount', 'Maximum top-up amount is RM 10,000.00');
      return;
    }

    setTopUpModalVisible(false);
    setGatewaySelectionVisible(true);
  };

  const handleSelectGateway = (gateway: PaymentGateway) => {
    setSelectedGateway(gateway);
  };

  const handleProceedFromGateway = () => {
    if (!selectedGateway) {
      showAlert('Select Payment Method', 'Please select a payment method');
      return;
    }

    setGatewaySelectionVisible(false);

    if (selectedGateway === 'fpx') {
      setBankSelectionVisible(true);
    } else if (selectedGateway === 'paypal') {
      handlePayPalPayment();
    }
  };

  const handleSelectBank = (bank: BankOption) => {
    setSelectedBank(bank);
  };

  // PayPal Payment Handler
  const handlePayPalPayment = async () => {
    const topUpAmount = parseFloat(amount);
    
    setProcessingModalVisible(true);
    setLoading(true);

    try {
      console.log('Creating PayPal order...');
      
      // Convert MYR to USD (approximate rate, in production use real exchange rate)
      const usdAmount = (topUpAmount / 4.5).toFixed(2);
      
      const { data, error } = await invokeEdgeFunction('paypal-topup', {
        action: 'create-order',
        userId: user?.id,
        amount: usdAmount,
        currency: 'USD',
        returnUrl: 'https://nocap.app/payment/success',
        cancelUrl: 'https://nocap.app/payment/cancel',
      });

      console.log('PayPal response:', JSON.stringify(data, null, 2));

      if (error) {
        console.error('Edge function error:', error);
        throw new Error(typeof error === 'string' ? error : error.message || 'Failed to connect to PayPal');
      }

      if (data?.success && data?.approvalUrl) {
        setCurrentReference(data.reference);
        setPendingPayPalOrderId(data.orderId);
        setProcessingModalVisible(false);

        try {
          const result = await openPaymentUrl(data.approvalUrl);
          
          console.log('Browser result:', result);
          
          // When user returns from browser, capture the payment
          if (result.type === 'cancel' || result.type === 'dismiss') {
            handlePayPalCapture(data.orderId, topUpAmount);
          } else if (isWeb && result.type === 'opened') {
            // On web, the payment opens in a new tab
            // Show a prompt to verify payment when they return
            showAlertWithButtons(
              'Payment Opened',
              'Your PayPal payment page has been opened in a new tab. After completing the payment, tap "Verify Payment" to confirm.',
              [
                { 
                  text: 'Cancel', 
                  style: 'cancel',
                  onPress: () => {
                    setAmount('');
                    setSelectedGateway(null);
                    setPendingPayPalOrderId(null);
                  }
                },
                { 
                  text: 'Verify Payment', 
                  onPress: () => handlePayPalCapture(data.orderId, topUpAmount) 
                },
              ]
            );
          }
        } catch (browserError) {
          console.error('Browser error:', browserError);
          await Linking.openURL(data.approvalUrl);
          // Start polling for payment status
          startPayPalStatusCheck(data.orderId, topUpAmount);
        }
      } else {
        throw new Error(data?.error || 'Failed to create PayPal order');
      }

    } catch (error: any) {
      console.error('PayPal error:', error);
      setProcessingModalVisible(false);
      showAlert('Error', error.message || 'Failed to process PayPal payment. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handlePayPalCapture = async (orderId: string, topUpAmount: number) => {
    setProcessingModalVisible(true);
    setCheckingPayment(true);

    try {
      console.log('Capturing PayPal order:', orderId);
      
      const { data, error } = await invokeEdgeFunction('paypal-topup', {
        action: 'capture-order',
        orderId: orderId,
        userId: user?.id,
      });

      console.log('PayPal capture response:', JSON.stringify(data, null, 2));

      setProcessingModalVisible(false);

      if (error) {
        throw new Error(typeof error === 'string' ? error : error.message || 'Capture failed');
      }

      if (data?.status === 'completed' || data?.status === 'already_completed') {
        // Payment successful!
        await fetchWallet();
        await fetchTransactions();
        
        setSuccessAmount(topUpAmount);
        setSuccessModalVisible(true);
        setAmount('');
        setSelectedGateway(null);
        setPendingPayPalOrderId(null);
        setCurrentReference('');
      } else if (data?.status === 'APPROVED') {
        // User approved but not captured yet, try capturing
        showAlertWithButtons(
          'Payment Approved',
          'Your payment was approved. Tap "Complete" to finish the transaction.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Complete', onPress: () => handlePayPalCapture(orderId, topUpAmount) },
          ]
        );
      } else {
        showAlertWithButtons(
          'Payment Status',
          'Your payment could not be confirmed. If you completed the payment in PayPal, tap "Verify" to check again.',
          [
            { 
              text: 'Cancel', 
              style: 'cancel',
              onPress: () => {
                setAmount('');
                setSelectedGateway(null);
                setPendingPayPalOrderId(null);
              }
            },
            {
              text: 'Verify',
              onPress: () => handlePayPalCapture(orderId, topUpAmount),
            }
          ]
        );
      }
    } catch (e: any) {
      console.error('PayPal capture error:', e);
      setProcessingModalVisible(false);
      showAlertWithButtons(
        'Verification Error',
        e.message || 'Could not verify payment. Please try again.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry', onPress: () => handlePayPalCapture(orderId, topUpAmount) }
        ]
      );
    } finally {
      setCheckingPayment(false);
    }
  };

  const startPayPalStatusCheck = (orderId: string, checkAmount: number) => {
    setCheckingPayment(true);
    
    let attempts = 0;
    const maxAttempts = 60;
    
    const interval = setInterval(async () => {
      try {
        const { data, error } = await invokeEdgeFunction('paypal-topup', {
          action: 'check-order-status',
          orderId: orderId,
        });

        if (data?.paypalStatus === 'COMPLETED' || data?.localStatus === 'paid') {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
          
          await fetchWallet();
          await fetchTransactions();
          
          setSuccessAmount(checkAmount);
          setSuccessModalVisible(true);
          setAmount('');
          setSelectedGateway(null);
          setPendingPayPalOrderId(null);
          return;
        }

        if (data?.paypalStatus === 'APPROVED') {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
          handlePayPalCapture(orderId, checkAmount);
          return;
        }

        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
          
          showAlertWithButtons(
            'Payment Status',
            'We couldn\'t confirm your payment. If you completed the payment, your balance will be updated shortly.',
            [
              { text: 'OK', onPress: () => fetchWallet() }
            ]
          );
        }
      } catch (e) {
        console.error('PayPal status check error:', e);
        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
        }
      }
    }, 3000);

    setPaymentCheckInterval(interval);
  };

  // FPX Payment Handler - uses invokeEdgeFunction for robust error handling

  const handleConfirmPayment = async () => {
    if (loading) return; // Prevent double-tap
    
    if (!selectedBank) {
      showAlert('Select Bank', 'Please select a payment method');
      return;
    }

    const topUpAmount = parseFloat(amount);
    const bankName = selectedBank?.name || 'Bank';
    
    setBankSelectionVisible(false);
    setProcessingModalVisible(true);
    setLoading(true);

    try {
      console.log('Creating bill with RaudhahPay...');
      
      // Use invokeEdgeFunction which handles non-2xx responses gracefully
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'create-bill',
        userId: user?.id,
        amount: topUpAmount,
        email: user?.email || 'customer@nocap.app',
        name: user?.full_name || 'Customer',
        phone: user?.mobile_number || '60123456789',
        bankCode: selectedBank.code,
      });

      console.log('RaudhahPay response:', JSON.stringify(data, null, 2));

      // Handle network/connection errors from invokeEdgeFunction
      if (error) {
        console.error('Edge function error:', error);
        throw error;
      }

      // Handle successful API response with payment URL
      if (data?.success && data?.paymentUrl) {
        setCurrentReference(data.reference);
        setPendingBillCode(data.billCode || data.bill_no || data.reference);

        console.log('Opening payment URL:', data.paymentUrl);
        setProcessingModalVisible(false);
        
        try {
          const result = await openPaymentUrl(data.paymentUrl);
          
          console.log('Browser result:', result);
          
          if (result.type === 'cancel' || result.type === 'dismiss') {
            checkPaymentStatusOnce(data.reference || data.billCode, topUpAmount);
          } else if (isWeb && result.type === 'opened') {
            // On web, the payment opens in a new tab
            // Show a prompt to verify payment when they return
            showAlertWithButtons(
              'Payment Opened',
              'Your FPX payment page has been opened in a new tab. After completing the payment, tap "Verify Payment" to confirm your top-up.',
              [
                { 
                  text: 'Cancel', 
                  style: 'cancel',
                  onPress: () => {
                    setAmount('');
                    setSelectedBank(null);
                    setSelectedGateway(null);
                    setPendingBillCode(null);
                  }
                },
                { 
                  text: 'Verify Payment', 
                  onPress: () => checkPaymentStatusOnce(data.reference || data.billCode, topUpAmount) 
                },
              ]
            );
            // Also start background polling
            startPaymentStatusCheck(data.reference || data.billCode, topUpAmount);
          }
        } catch (browserError) {
          console.error('Browser error:', browserError);
          await Linking.openURL(data.paymentUrl);
          startPaymentStatusCheck(data.reference || data.billCode, topUpAmount);
        }
        return; // Exit early - payment flow started successfully
      }
      
      // Handle simulated/mock mode (API key not configured)
      if (data?.success && data?.simulated) {
        setProcessingModalVisible(false);
        setCurrentReference(data.reference);
        
        showAlertWithButtons(
          'Test Mode',
          'Payment gateway is in test mode. Would you like to simulate a successful payment?',
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => {
                setAmount('');
                setSelectedBank(null);
                setSelectedGateway(null);
              }
            },
            {
              text: 'Simulate Success',
              onPress: () => simulatePayment(data.reference, topUpAmount),
            }
          ]
        );
        return;
      }

      // Handle API error with canSimulate flag (gateway returned error but we saved the request)
      if (!data?.success && (data?.canSimulate || data?.partialSuccess)) {
        setProcessingModalVisible(false);
        setCurrentReference(data.reference || '');
        
        const errorDetail = data?.error || 'The payment gateway returned an error.';
        
        showAlertWithButtons(
          'Payment Gateway Error',
          `${errorDetail}\n\nYour transaction reference has been saved. You can retry, simulate the top-up for testing, or cancel.`,
          [
            {
              text: 'Cancel',
              style: 'cancel',
            },
            {
              text: 'Try Again',
              onPress: () => {
                setBankSelectionVisible(true);
              },
            },
            {
              text: 'Simulate Top-up',
              onPress: async () => {
                setProcessingModalVisible(true);
                try {
                  const simResult = await simulateDirectTopup(
                    user?.id || '',
                    topUpAmount,
                    bankName
                  );
                  
                  setProcessingModalVisible(false);
                  
                  if (simResult.success) {
                    await fetchWallet();
                    await fetchTransactions();
                    
                    setSuccessAmount(topUpAmount);
                    setSuccessModalVisible(true);
                    setAmount('');
                    setSelectedBank(null);
                    setSelectedGateway(null);
                  } else {
                    showAlertWithButtons('Simulation Failed', simResult.error || 'Failed to simulate top-up.', [
                      { text: 'OK', onPress: () => setBankSelectionVisible(true) }
                    ]);
                  }
                } catch (simError: any) {
                  setProcessingModalVisible(false);
                  showAlertWithButtons('Error', simError.message || 'Failed to simulate top-up', [
                    { text: 'OK', onPress: () => setBankSelectionVisible(true) }
                  ]);
                }
              },
            },
          ]
        );
        return;
      }

      // Handle other non-success responses
      if (!data?.success) {
        throw new Error(data?.error || 'Failed to create payment');
      }

      // If success but no payment URL (shouldn't happen, but handle gracefully)
      throw new Error('No payment URL returned from the payment gateway');

    } catch (error: any) {
      console.error('Top-up error:', error);
      setProcessingModalVisible(false);
      
      const errorMsg = error?.message || String(error) || '';
      
      // Comprehensive error detection for gateway/network issues
      const errorLower = errorMsg.toLowerCase();
      const isGatewayOrNetworkError = 
        errorLower.includes('not deployed') || 
        errorLower.includes('unavailable') ||
        errorLower.includes('edge function') ||
        errorLower.includes('invalid response') ||
        errorLower.includes('html') ||
        errorLower.includes('failed to send') || 
        errorLower.includes('failed to fetch') || 
        errorLower.includes('fetch') ||
        errorLower.includes('network') ||
        errorLower.includes('timeout') ||
        errorLower.includes('timed out') ||
        errorLower.includes('network request failed') ||
        errorLower.includes('non-2xx') ||
        errorLower.includes('functionshttperror') ||
        errorLower.includes('functionsfetcherror') ||
        errorLower.includes('relayerror') ||
        errorLower.includes('cors') ||
        errorLower.includes('abort');
      
      if (isGatewayOrNetworkError) {
        // Payment gateway is unavailable - offer simulation or retry
        showAlertWithButtons(
          'Payment Gateway Unavailable',
          'Unable to connect to the payment gateway. You can simulate the top-up for testing, try again, or cancel.',
          [
            { 
              text: 'Cancel',
              style: 'cancel',
            },
            { 
              text: 'Try Again', 
              onPress: () => {
                setBankSelectionVisible(true);
              }
            },
            {
              text: 'Simulate Top-up',
              onPress: async () => {
                setProcessingModalVisible(true);
                try {
                  const result = await simulateDirectTopup(
                    user?.id || '',
                    topUpAmount,
                    bankName
                  );
                  
                  setProcessingModalVisible(false);
                  
                  if (result.success) {
                    await fetchWallet();
                    await fetchTransactions();
                    
                    setSuccessAmount(topUpAmount);
                    setSuccessModalVisible(true);
                    setAmount('');
                    setSelectedBank(null);
                    setSelectedGateway(null);
                  } else {
                    showAlertWithButtons('Simulation Failed', result.error || 'Failed to simulate top-up.', [
                      { text: 'OK', onPress: () => setBankSelectionVisible(true) }
                    ]);
                  }
                } catch (simError: any) {
                  setProcessingModalVisible(false);
                  showAlertWithButtons('Error', simError.message || 'Failed to simulate top-up', [
                    { text: 'OK', onPress: () => setBankSelectionVisible(true) }
                  ]);
                }
              },
            },
          ]
        );
      } else {
        // Other errors - show message and offer retry
        showAlertWithButtons(
          'Payment Error', 
          errorMsg || 'Failed to process top-up. Please try again.',
          [
            { 
              text: 'Cancel',
              style: 'cancel',
            },
            { 
              text: 'Try Again', 
              onPress: () => {
                setBankSelectionVisible(true);
              }
            },
          ]
        );
      }
    } finally {
      setLoading(false);
    }
  };



  const checkPaymentStatusOnce = async (reference: string, topUpAmount: number) => {
    setCheckingPayment(true);
    
    try {
      console.log('Checking payment status for reference:', reference, 'billCode:', pendingBillCode);
      
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'check-status',
        reference: reference,
        billCode: pendingBillCode || reference,
        userId: user?.id,
      });

      console.log('Payment status check response:', JSON.stringify(data, null, 2));

      if (error) {
        console.error('Status check error:', error);
        throw error;
      }

      if (data?.status === 'completed') {
        await fetchWallet();
        await fetchTransactions();
        
        setSuccessAmount(topUpAmount);
        setSuccessModalVisible(true);
        setAmount('');
        setSelectedBank(null);
        setSelectedGateway(null);
        setPendingBillCode(null);
        setCurrentReference('');
      } else if (data?.status === 'pending') {
        showAlertWithButtons(
          'Payment Status',
          'Your payment is still being processed. Would you like to verify it manually or wait?',
          [
            {
              text: 'Cancel',
              style: 'cancel',
              onPress: () => {
                setAmount('');
                setSelectedBank(null);
                setSelectedGateway(null);
                setPendingBillCode(null);
              }
            },
            {
              text: 'Wait',
              onPress: () => startPaymentStatusCheck(reference, topUpAmount),
            },
            {
              text: 'Verify Now',
              onPress: () => manualVerifyPayment(reference, topUpAmount),
            },
          ]
        );
      } else {
        showAlertWithButtons(
          'Payment Status',
          'Your payment could not be confirmed. If you completed the payment, tap "Verify" to check again.',
          [
            { 
              text: 'Cancel', 
              style: 'cancel',
              onPress: () => {
                setAmount('');
                setSelectedBank(null);
                setSelectedGateway(null);
                setPendingBillCode(null);
              }
            },
            {
              text: 'Verify',
              onPress: () => manualVerifyPayment(reference, topUpAmount),
            }
          ]
        );
      }
    } catch (e) {
      console.error('Status check error:', e);
      showAlertWithButtons(
        'Verification Error',
        'Could not check payment status automatically. Would you like to verify manually?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Verify', onPress: () => manualVerifyPayment(reference, topUpAmount) }
        ]
      );
    } finally {
      setCheckingPayment(false);
    }
  };

  const manualVerifyPayment = async (reference: string, topUpAmount: number) => {
    setCheckingPayment(true);
    setProcessingModalVisible(true);

    try {
      console.log('Manual verification for reference:', reference, 'billCode:', pendingBillCode);
      
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'manual-verify',
        reference: reference,
        billCode: pendingBillCode || reference,
        userId: user?.id,
      });

      console.log('Manual verify response:', JSON.stringify(data, null, 2));

      setProcessingModalVisible(false);

      if (error) {
        throw error;
      }

      if (data?.status === 'completed' || data?.status === 'already_completed') {
        await fetchWallet();
        await fetchTransactions();
        
        setSuccessAmount(topUpAmount);
        setSuccessModalVisible(true);
        setAmount('');
        setSelectedBank(null);
        setSelectedGateway(null);
        setPendingBillCode(null);
        setCurrentReference('');
      } else if (data?.status === 'pending') {
        showAlertWithButtons(
          'Payment Pending',
          data?.error || 'Your payment has not been confirmed by the bank yet. Please wait a few minutes and try again.',
          [
            { text: 'OK' },
            { text: 'Check Again', onPress: () => manualVerifyPayment(reference, topUpAmount) }
          ]
        );
      } else {
        showAlertWithButtons(
          'Verification Failed',
          data?.error || 'Could not verify payment. Please contact support if you completed the payment.',
          [{ text: 'OK' }]
        );
      }
    } catch (e: any) {
      console.error('Manual verify error:', e);
      setProcessingModalVisible(false);
      showAlert('Error', e.message || 'Verification failed. Please try again.');
    } finally {
      setCheckingPayment(false);
    }
  };

  const simulatePayment = async (reference: string, topUpAmount: number) => {
    setProcessingModalVisible(true);
    
    try {
      await new Promise(resolve => setTimeout(resolve, 1500));
      
      const { data: simData, error: simError } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'simulate-success',
        reference: reference,
        userId: user?.id,
        amount: topUpAmount,
      });

      if (simError) {
        throw new Error(typeof simError === 'string' ? simError : simError.message || 'Simulation failed');
      }

      await fetchWallet();
      await fetchTransactions();

      setProcessingModalVisible(false);
      setSuccessAmount(topUpAmount);
      setSuccessModalVisible(true);
      
      setAmount('');
      setSelectedBank(null);
      setSelectedGateway(null);
    } catch (error: any) {
      console.error('Simulation error:', error);
      setProcessingModalVisible(false);
      showAlert('Error', error.message || 'Failed to simulate payment');
    }
  };

  const startPaymentStatusCheck = (reference: string, checkAmount: number) => {
    setCheckingPayment(true);
    
    let attempts = 0;
    const maxAttempts = 60;
    
    const interval = setInterval(async () => {
      try {
        const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
          action: 'check-status',
          reference: reference,
          billCode: pendingBillCode || reference,
          userId: user?.id,
        });

        if (data?.status === 'completed') {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
          
          await fetchWallet();
          await fetchTransactions();
          
          setSuccessAmount(checkAmount);
          setSuccessModalVisible(true);
          setAmount('');
          setSelectedBank(null);
          setSelectedGateway(null);
          setPendingBillCode(null);
          return;
        }

        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
          
          showAlertWithButtons(
            'Payment Status',
            'We couldn\'t confirm your payment. If you completed the payment, your balance will be updated shortly.',
            [
              { text: 'OK', onPress: () => fetchWallet() }
            ]
          );
        }
      } catch (e) {
        console.error('Status check error:', e);
        attempts++;
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          setPaymentCheckInterval(null);
          setCheckingPayment(false);
        }
      }
    }, 3000);

    setPaymentCheckInterval(interval);
  };


  const handleCloseSuccess = () => {
    setSuccessModalVisible(false);
    setTransferSuccess(null);
  };

  const handleCancelGatewaySelection = () => {
    setGatewaySelectionVisible(false);
    setSelectedGateway(null);
    setTopUpModalVisible(true);
  };

  const handleCancelBankSelection = () => {
    setBankSelectionVisible(false);
    setSelectedBank(null);
    setGatewaySelectionVisible(true);
  };

  // ============================================
  // TRANSFER FUNCTIONS
  // ============================================

  const handleOpenTransfer = () => {
    setTransferModalVisible(true);
    setTransferStep('search');
    setSearchQuery('');
    setSearchResults([]);
    setSelectedRecipient(null);
    setTransferAmount('');
    setTransferNote('');
    setTransferSuccess(null);
  };

  const handleCloseTransfer = () => {
    setTransferModalVisible(false);
    setTransferStep('search');
    setSearchQuery('');
    setSearchResults([]);
    setSelectedRecipient(null);
    setTransferAmount('');
    setTransferNote('');
  };

  const handleSearchRecipient = async () => {
    if (searchQuery.length < 3) {
      showAlert('Search', 'Please enter at least 3 characters');
      return;
    }

    setSearchLoading(true);

    try {
      const { data, error } = await invokeEdgeFunction('wallet-transfer', {
        action: 'search-recipient',
        query: searchQuery,
        senderId: user?.id,
      });

      if (error) {
        throw new Error(typeof error === 'string' ? error : error.message || 'Search failed');
      }

      if (data?.success) {
        setSearchResults(data.recipients || []);
        if (data.recipients?.length === 0) {
          showAlert('No Results', 'No recipients found matching your search');
        }
      } else {
        throw new Error(data?.error || 'Search failed');
      }
    } catch (error: any) {
      console.error('Search error:', error);
      showAlert('Error', error.message || 'Failed to search recipients');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSelectRecipient = (recipient: Recipient) => {
    setSelectedRecipient(recipient);
    setTransferStep('amount');
  };

  const handleProceedToConfirm = () => {
    const amt = parseFloat(transferAmount);
    
    if (isNaN(amt) || amt <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    if (amt < 1) {
      showAlert('Minimum Amount', 'Minimum transfer amount is RM 1.00');
      return;
    }

    if (amt > 10000) {
      showAlert('Maximum Amount', 'Maximum transfer amount is RM 10,000.00');
      return;
    }

    if (amt > (wallet?.balance || 0)) {
      showAlert('Insufficient Balance', `Your current balance is ${formatCurrency(wallet?.balance || 0)}`);
      return;
    }

    setTransferStep('confirm');
  };

  const handleConfirmTransfer = async () => {
    if (!selectedRecipient) return;

    const amt = parseFloat(transferAmount);
    setTransferStep('processing');
    setTransferLoading(true);

    try {
      const { data, error } = await invokeEdgeFunction('wallet-transfer', {
        action: 'transfer',
        senderId: user?.id,
        recipientId: selectedRecipient.id,
        amount: amt,
        note: transferNote || null,
      });

      if (error) {
        throw new Error(typeof error === 'string' ? error : error.message || 'Transfer failed');
      }

      if (data?.success) {
        await fetchWallet();
        await fetchTransactions();

        setTransferSuccess({
          amount: amt,
          recipient: selectedRecipient.full_name,
          reference: data.reference,
          newBalance: data.newBalance,
        });
        setTransferStep('success');
      } else {
        throw new Error(data?.error || 'Transfer failed');
      }
    } catch (error: any) {
      console.error('Transfer error:', error);
      setTransferStep('confirm');
      showAlert('Transfer Failed', error.message || 'Failed to process transfer. Please try again.');
    } finally {
      setTransferLoading(false);
    }
  };



  const handleTransferBack = () => {
    if (transferStep === 'amount') {
      setTransferStep('search');
      setSelectedRecipient(null);
    } else if (transferStep === 'confirm') {
      setTransferStep('amount');
    }
  };

  const filteredTransactions = transactions.filter((tx) => {
    if (filter === 'all') return true;
    return tx.transaction_type === filter;
  });

  const quickAmounts = [10, 20, 50, 100, 200, 500];
  const transferQuickAmounts = [10, 20, 50, 100];

  const getTransactionIcon = (type: string, metadata?: any) => {
    if (type === 'transfer') {
      return metadata?.type === 'incoming' ? 'arrow-down-circle' : 'arrow-up-circle';
    }
    switch (type) {
      case 'topup':
        return 'add-circle';
      case 'payment':
        return 'cart';
      case 'commission':
        return 'gift';
      case 'withdrawal':
        return 'arrow-down-circle';
      default:
        return 'swap-horizontal';
    }
  };

  const getTransactionColor = (type: string, metadata?: any) => {
    if (type === 'transfer') {
      return metadata?.type === 'incoming' ? COLORS.success : COLORS.error;
    }
    switch (type) {
      case 'topup':
      case 'commission':
        return COLORS.success;
      case 'payment':
      case 'withdrawal':
        return COLORS.error;
      default:
        return COLORS.textSecondary;
    }
  };

  const isIncomingTransaction = (tx: Transaction) => {
    if (tx.transaction_type === 'transfer') {
      return (tx as any).metadata?.type === 'incoming';
    }
    return tx.transaction_type === 'topup' || tx.transaction_type === 'commission';
  };

  const renderRecipientItem = ({ item }: { item: Recipient }) => (
    <TouchableOpacity
      style={styles.recipientItem}
      onPress={() => handleSelectRecipient(item)}
    >
      <View style={styles.recipientAvatar}>
        <Text style={styles.recipientAvatarText}>
          {item.full_name.charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={styles.recipientInfo}>
        <Text style={styles.recipientName}>{item.full_name}</Text>
        <Text style={styles.recipientDetails}>
          {item.mobile_number || item.referral_code}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>My Wallet</Text>
        {checkingPayment && (
          <View style={styles.checkingBadge}>
            <ActivityIndicator size="small" color={COLORS.secondary} />
            <Text style={styles.checkingText}>Checking payment...</Text>
          </View>
        )}
      </View>

      <ScrollView 
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.secondary}
            colors={[COLORS.secondary]}
          />
        }
      >
        {/* Wallet Card */}
        <WalletCard
          balance={wallet?.balance || 0}
          totalEarned={wallet?.total_earned || 0}
          totalSpent={wallet?.total_spent || 0}
          onTopUp={() => setTopUpModalVisible(true)}
          onHistory={() => {}}
          showActions={false}
        />

        {/* Action Buttons */}
        <View style={styles.actionButtons}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => setTopUpModalVisible(true)}
          >
            <View style={styles.actionIconContainer}>
              <Ionicons name="add-circle" size={24} color={COLORS.secondary} />
            </View>
            <Text style={styles.actionButtonText}>Top Up</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={styles.actionButton}
            onPress={handleOpenTransfer}
          >
            <View style={styles.actionIconContainer}>
              <Ionicons name="swap-horizontal" size={24} color={COLORS.secondary} />
            </View>
            <Text style={styles.actionButtonText}>Transfer</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButton}>
            <View style={styles.actionIconContainer}>
              <Ionicons name="receipt" size={24} color={COLORS.secondary} />
            </View>
            <Text style={styles.actionButtonText}>Statement</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={styles.actionButton}
            onPress={() => router.push('/member/payment-status')}
          >
            <View style={styles.actionIconContainer}>
              <Ionicons name="time" size={24} color={COLORS.secondary} />
            </View>
            <Text style={styles.actionButtonText}>Pay Status</Text>
          </TouchableOpacity>
        </View>


        {/* Transaction Filters */}
        <View style={styles.filterSection}>
          <Text style={styles.sectionTitle}>Transaction History</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.filterScroll}
          >
            {[
              { key: 'all', label: 'All' },
              { key: 'payment', label: 'Payments' },
              { key: 'topup', label: 'Top-ups' },
              { key: 'transfer', label: 'Transfers' },
              { key: 'commission', label: 'Commissions' },
            ].map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[
                  styles.filterChip,
                  filter === item.key && styles.filterChipActive,
                ]}
                onPress={() => setFilter(item.key as any)}
              >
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
          </ScrollView>
        </View>

        {/* Transactions List */}
        <View style={styles.transactionsList}>
          {filteredTransactions.length > 0 ? (
            filteredTransactions.map((tx) => (
              <TouchableOpacity 
                key={tx.id} 
                style={styles.transactionCard}
                onPress={() => router.push(`/member/receipt?transactionId=${tx.id}`)}
                activeOpacity={0.7}
              >
                <View style={[styles.transactionIcon, { backgroundColor: getTransactionColor(tx.transaction_type, (tx as any).metadata) + '20' }]}>
                  <Ionicons 
                    name={getTransactionIcon(tx.transaction_type, (tx as any).metadata) as any} 
                    size={20} 
                    color={getTransactionColor(tx.transaction_type, (tx as any).metadata)} 
                  />
                </View>
                <View style={styles.transactionDetails}>
                  <Text style={styles.transactionTitle}>
                    {tx.transaction_type === 'topup' ? 'Wallet Top-up' :
                     tx.transaction_type === 'payment' ? (tx as any).merchants?.business_name || 'Payment' :
                     tx.transaction_type === 'commission' ? 'Referral Commission' :
                     tx.transaction_type === 'transfer' ? (
                       (tx as any).metadata?.type === 'incoming' 
                         ? `From ${(tx as any).metadata?.sender_name || 'Unknown'}`
                         : `To ${(tx as any).metadata?.recipient_name || 'Unknown'}`
                     ) :
                     tx.description || 'Transaction'}
                  </Text>
                  <Text style={styles.transactionDate}>
                    {formatDate(tx.created_at)} {tx.reference_number ? `• ${tx.reference_number.substring(0, 12)}...` : ''}
                  </Text>
                  <View style={[
                    styles.statusBadge,
                    { backgroundColor: tx.status === 'completed' ? COLORS.success + '20' : 
                                       tx.status === 'pending' ? COLORS.warning + '20' : COLORS.error + '20' }
                  ]}>
                    <Text style={[
                      styles.statusText,
                      { color: tx.status === 'completed' ? COLORS.success : 
                               tx.status === 'pending' ? COLORS.warning : COLORS.error }
                    ]}>
                      {tx.status.charAt(0).toUpperCase() + tx.status.slice(1)}
                    </Text>
                  </View>
                </View>
                <View style={styles.transactionRight}>
                  <Text style={[
                    styles.transactionAmount,
                    { color: isIncomingTransaction(tx) ? COLORS.success : COLORS.error }
                  ]}>
                    {isIncomingTransaction(tx) ? '+' : '-'}
                    {formatCurrency(tx.amount)}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} style={styles.chevronIcon} />
                </View>
              </TouchableOpacity>
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="receipt" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No transactions found</Text>
              <Text style={styles.emptySubtext}>Your transaction history will appear here</Text>
            </View>
          )}
        </View>


        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Top Up Modal - Amount Selection */}
      <Modal
        visible={topUpModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setTopUpModalVisible(false)}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.topUpModal}>

            
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Top Up Wallet</Text>
              <TouchableOpacity 
                onPress={() => setTopUpModalVisible(false)}
                style={styles.closeButton}
              >
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView 
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.modalScrollContent}
            >
              {/* Current Balance */}
              <View style={styles.currentBalanceContainer}>
                <Text style={styles.currentBalanceLabel}>Current Balance</Text>
                <Text style={styles.currentBalanceAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
              </View>

              {/* Amount Input */}
              <Text style={styles.inputLabel}>Enter Amount (RM)</Text>
              <View style={styles.amountInputContainer}>
                <Text style={styles.currencySymbol}>RM</Text>
                <TextInput
                  style={styles.amountInput}
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={8}
                />
              </View>

              {/* Quick Amounts */}
              <Text style={styles.inputLabel}>Quick Select</Text>
              <View style={styles.quickAmounts}>
                {quickAmounts.map((amt) => (
                  <TouchableOpacity
                    key={amt}
                    style={[
                      styles.quickAmountButton,
                      amount === amt.toString() && styles.quickAmountButtonActive,
                    ]}
                    onPress={() => handleSelectAmount(amt)}
                  >
                    <Text
                      style={[
                        styles.quickAmountText,
                        amount === amt.toString() && styles.quickAmountTextActive,
                      ]}
                    >
                      RM {amt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {/* Summary */}
              {amount && parseFloat(amount) >= 10 && (
                <View style={styles.summaryContainer}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Top-up Amount</Text>
                    <Text style={styles.summaryValue}>{formatCurrency(parseFloat(amount))}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryLabel}>Processing Fee</Text>
                    <Text style={styles.summaryValueFree}>FREE</Text>
                  </View>
                  <View style={[styles.summaryRow, styles.summaryTotal]}>
                    <Text style={styles.summaryTotalLabel}>Total</Text>
                    <Text style={styles.summaryTotalValue}>{formatCurrency(parseFloat(amount))}</Text>
                  </View>
                </View>
              )}

              {/* Proceed Button */}
              <TouchableOpacity
                style={[
                  styles.proceedButton,
                  (!amount || parseFloat(amount) < 10) && styles.proceedButtonDisabled,
                ]}
                onPress={handleProceedToGateway}
                disabled={!amount || parseFloat(amount) < 10}
              >
                <Text style={styles.proceedButtonText}>
                  {amount && parseFloat(amount) >= 10 
                    ? `Continue` 
                    : 'Enter Amount (Min RM 10)'}
                </Text>
                <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Gateway Selection Modal */}
      <Modal
        visible={gatewaySelectionVisible}
        animationType="slide"
        transparent
        onRequestClose={handleCancelGatewaySelection}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.gatewayModal}>
            <View style={styles.modalHandle} />
            
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={handleCancelGatewaySelection} style={styles.backButton}>
                <Ionicons name="arrow-back" size={24} color={COLORS.text} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>Select Payment Method</Text>
              <View style={{ width: 40 }} />
            </View>

            {/* Amount Display */}
            <View style={styles.amountDisplayContainer}>
              <Text style={styles.amountDisplayLabel}>Amount to Pay</Text>
              <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount) || 0)}</Text>
            </View>

            <ScrollView style={styles.gatewayList} contentContainerStyle={styles.gatewayListContent}>
              {/* FPX Option */}
              <TouchableOpacity
                style={[
                  styles.gatewayOption,
                  selectedGateway === 'fpx' && styles.gatewayOptionSelected,
                ]}
                onPress={() => handleSelectGateway('fpx')}
              >
                <View style={styles.gatewayIconContainer}>
                  <Ionicons 
                    name="business" 
                    size={32} 
                    color={selectedGateway === 'fpx' ? COLORS.secondary : COLORS.textSecondary} 
                  />
                </View>
                <View style={styles.gatewayInfo}>
                  <Text style={[
                    styles.gatewayName,
                    selectedGateway === 'fpx' && styles.gatewayNameSelected,
                  ]}>
                    FPX Online Banking
                  </Text>
                  <Text style={styles.gatewayDescription}>
                    Pay directly from your Malaysian bank account
                  </Text>
                  <View style={styles.gatewayBadge}>
                    <Text style={styles.gatewayBadgeText}>Malaysia Only</Text>
                  </View>
                </View>
                {selectedGateway === 'fpx' && (
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                )}
              </TouchableOpacity>

              {/* PayPal Option */}
              <TouchableOpacity
                style={[
                  styles.gatewayOption,
                  selectedGateway === 'paypal' && styles.gatewayOptionSelected,
                ]}
                onPress={() => handleSelectGateway('paypal')}
              >
                <View style={[styles.gatewayIconContainer, { backgroundColor: '#0070BA20' }]}>
                  <Ionicons 
                    name="logo-paypal" 
                    size={32} 
                    color={selectedGateway === 'paypal' ? '#0070BA' : '#0070BA'} 
                  />
                </View>
                <View style={styles.gatewayInfo}>
                  <Text style={[
                    styles.gatewayName,
                    selectedGateway === 'paypal' && styles.gatewayNameSelected,
                  ]}>
                    PayPal
                  </Text>
                  <Text style={styles.gatewayDescription}>
                    Pay with PayPal balance, card, or bank
                  </Text>
                  <View style={[styles.gatewayBadge, { backgroundColor: '#0070BA20' }]}>
                    <Text style={[styles.gatewayBadgeText, { color: '#0070BA' }]}>International</Text>
                  </View>
                </View>
                {selectedGateway === 'paypal' && (
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                )}
              </TouchableOpacity>

              {/* PayPal Note */}
              {selectedGateway === 'paypal' && (
                <View style={styles.paypalNote}>
                  <Ionicons name="information-circle" size={20} color={COLORS.info} />
                  <Text style={styles.paypalNoteText}>
                    PayPal payments are processed in USD. Your RM {amount} will be converted to approximately USD {(parseFloat(amount || '0') / 4.5).toFixed(2)}.
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* Confirm Button */}
            <View style={styles.gatewayModalFooter}>
              <TouchableOpacity
                style={[
                  styles.confirmButton,
                  !selectedGateway && styles.confirmButtonDisabled,
                ]}
                onPress={handleProceedFromGateway}
                disabled={!selectedGateway}
              >
                <Text style={styles.confirmButtonText}>
                  {selectedGateway 
                    ? `Continue with ${selectedGateway === 'fpx' ? 'FPX' : 'PayPal'}` 
                    : 'Select Payment Method'}
                </Text>
                <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
              </TouchableOpacity>

              <View style={styles.secureContainer}>
                <Ionicons name="shield-checkmark" size={16} color={COLORS.success} />
                <Text style={styles.secureText}>Secure Payment</Text>
              </View>
            </View>
          </View>
        </View>
      </Modal>

      {/* Bank Selection Modal (FPX) */}
      <Modal
        visible={bankSelectionVisible}
        animationType="slide"
        transparent
        onRequestClose={handleCancelBankSelection}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.bankModal}>
            <View style={styles.modalHandle} />
            
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={handleCancelBankSelection} style={styles.backButton}>
                <Ionicons name="arrow-back" size={24} color={COLORS.text} />
              </TouchableOpacity>
              <Text style={styles.modalTitle}>Select Bank</Text>
              <View style={{ width: 40 }} />
            </View>

            {/* Amount Display */}
            <View style={styles.amountDisplayContainer}>
              <Text style={styles.amountDisplayLabel}>Amount to Pay</Text>
              <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount) || 0)}</Text>
            </View>

            <Text style={styles.bankSectionTitle}>Malaysian FPX Banks ({MALAYSIAN_BANKS.length})</Text>
            
            <ScrollView 
              style={styles.bankListScroll}
              contentContainerStyle={styles.bankListContent}
              showsVerticalScrollIndicator={true}
            >
              {MALAYSIAN_BANKS.map((bank) => (
                <TouchableOpacity
                  key={bank.code}
                  style={[
                    styles.bankOption,
                    selectedBank?.code === bank.code && styles.bankOptionSelected,
                  ]}
                  onPress={() => handleSelectBank(bank)}
                >
                  <View style={styles.bankIconContainer}>
                    <Ionicons 
                      name="business" 
                      size={24} 
                      color={selectedBank?.code === bank.code ? COLORS.secondary : COLORS.textSecondary} 
                    />
                  </View>
                  <Text style={[
                    styles.bankName,
                    selectedBank?.code === bank.code && styles.bankNameSelected,
                  ]}>
                    {bank.name}
                  </Text>
                  {selectedBank?.code === bank.code && (
                    <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Confirm Button */}
            <View style={styles.bankModalFooter}>
              <TouchableOpacity
                style={[
                  styles.confirmButton,
                  !selectedBank && styles.confirmButtonDisabled,
                ]}
                onPress={handleConfirmPayment}
                disabled={!selectedBank || loading}
              >
                {loading ? (
                  <ActivityIndicator color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="lock-closed" size={18} color={COLORS.primary} />
                    <Text style={styles.confirmButtonText}>
                      {selectedBank ? `Pay with ${selectedBank.name}` : 'Select a Bank'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Processing Modal */}
      <Modal
        visible={processingModalVisible}
        animationType="fade"
        transparent
        onRequestClose={() => {}}
      >
        <View style={styles.processingOverlay}>
          <View style={styles.processingModal}>
            <ActivityIndicator size="large" color={COLORS.secondary} />
            <Text style={styles.processingTitle}>Processing Payment</Text>
            <Text style={styles.processingText}>Please wait while we process your payment...</Text>
            <Text style={styles.processingSubtext}>Do not close this screen</Text>
          </View>
        </View>
      </Modal>

      {/* Success Modal */}
      <Modal
        visible={successModalVisible}
        animationType="fade"
        transparent
        onRequestClose={handleCloseSuccess}
      >
        <View style={styles.successOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIconContainer}>
              <View style={styles.successIconCircle}>
                <Ionicons name="checkmark" size={50} color="#FFFFFF" />
              </View>
            </View>
            <Text style={styles.successTitle}>
              {transferSuccess ? 'Transfer Successful!' : 'Top-up Successful!'}
            </Text>
            <Text style={styles.successAmount}>
              {transferSuccess 
                ? `-${formatCurrency(transferSuccess.amount)}`
                : `+${formatCurrency(successAmount)}`
              }
            </Text>
            <Text style={styles.successText}>
              {transferSuccess 
                ? `Sent to ${transferSuccess.recipient}`
                : 'has been added to your wallet'
              }
            </Text>
            
            <View style={styles.newBalanceContainer}>
              <Text style={styles.newBalanceLabel}>New Balance</Text>
              <Text style={styles.newBalanceAmount}>
                {formatCurrency(transferSuccess?.newBalance ?? wallet?.balance ?? 0)}
              </Text>
            </View>

            {transferSuccess && (
              <View style={styles.referenceContainer}>
                <Text style={styles.referenceLabel}>Reference</Text>
                <Text style={styles.referenceValue}>{transferSuccess.reference}</Text>
              </View>
            )}

            <TouchableOpacity
              style={styles.doneButton}
              onPress={handleCloseSuccess}
            >
              <Text style={styles.doneButtonText}>Done</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Transfer Modal */}
      <Modal
        visible={transferModalVisible}
        animationType="slide"
        transparent
        onRequestClose={handleCloseTransfer}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.transferModal}>
            <View style={styles.modalHandle} />
            
            <View style={styles.modalHeader}>
              {transferStep !== 'search' && transferStep !== 'success' && transferStep !== 'processing' ? (
                <TouchableOpacity onPress={handleTransferBack} style={styles.backButton}>
                  <Ionicons name="arrow-back" size={24} color={COLORS.text} />
                </TouchableOpacity>
              ) : (
                <View style={{ width: 40 }} />
              )}
              <Text style={styles.modalTitle}>
                {transferStep === 'search' ? 'Transfer Money' :
                 transferStep === 'amount' ? 'Enter Amount' :
                 transferStep === 'confirm' ? 'Confirm Transfer' :
                 transferStep === 'processing' ? 'Processing' :
                 'Transfer Complete'}
              </Text>
              {transferStep !== 'processing' && transferStep !== 'success' ? (
                <TouchableOpacity onPress={handleCloseTransfer} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={COLORS.text} />
                </TouchableOpacity>
              ) : (
                <View style={{ width: 40 }} />
              )}
            </View>

            {/* Search Step */}
            {transferStep === 'search' && (
              <View style={styles.transferContent}>
                <Text style={styles.transferSubtitle}>
                  Search recipient by phone number or referral code
                </Text>
                
                <View style={styles.searchContainer}>
                  <Ionicons name="search" size={20} color={COLORS.textMuted} />
                  <TextInput
                    style={styles.searchInput}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Enter phone or referral code"
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="none"
                    onSubmitEditing={handleSearchRecipient}
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery('')}>
                      <Ionicons name="close-circle" size={20} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                <TouchableOpacity
                  style={[
                    styles.searchButton,
                    searchQuery.length < 3 && styles.searchButtonDisabled,
                  ]}
                  onPress={handleSearchRecipient}
                  disabled={searchQuery.length < 3 || searchLoading}
                >
                  {searchLoading ? (
                    <ActivityIndicator color={COLORS.primary} />
                  ) : (
                    <Text style={styles.searchButtonText}>Search</Text>
                  )}
                </TouchableOpacity>

                {searchResults.length > 0 && (
                  <View style={styles.searchResults}>
                    <Text style={styles.searchResultsTitle}>Results</Text>
                    <FlatList
                      data={searchResults}
                      keyExtractor={(item) => item.id}
                      renderItem={renderRecipientItem}
                      showsVerticalScrollIndicator={false}
                    />
                  </View>
                )}
              </View>
            )}

            {/* Amount Step */}
            {transferStep === 'amount' && selectedRecipient && (
              <ScrollView style={styles.transferContent} showsVerticalScrollIndicator={false}>
                {/* Selected Recipient */}
                <View style={styles.selectedRecipientCard}>
                  <View style={styles.recipientAvatar}>
                    <Text style={styles.recipientAvatarText}>
                      {selectedRecipient.full_name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.recipientInfo}>
                    <Text style={styles.recipientName}>{selectedRecipient.full_name}</Text>
                    <Text style={styles.recipientDetails}>
                      {selectedRecipient.mobile_number || selectedRecipient.referral_code}
                    </Text>
                  </View>
                </View>

                {/* Balance Info */}
                <View style={styles.balanceInfoContainer}>
                  <Text style={styles.balanceInfoLabel}>Available Balance</Text>
                  <Text style={styles.balanceInfoAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
                </View>

                {/* Amount Input */}
                <Text style={styles.inputLabel}>Enter Amount</Text>
                <View style={styles.amountInputContainer}>
                  <Text style={styles.currencySymbol}>RM</Text>
                  <TextInput
                    style={styles.amountInput}
                    value={transferAmount}
                    onChangeText={setTransferAmount}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    placeholderTextColor={COLORS.textMuted}
                    maxLength={8}
                  />
                </View>

                {/* Quick Amounts */}
                <View style={styles.quickAmounts}>
                  {transferQuickAmounts.map((amt) => (
                    <TouchableOpacity
                      key={amt}
                      style={[
                        styles.quickAmountButton,
                        transferAmount === amt.toString() && styles.quickAmountButtonActive,
                      ]}
                      onPress={() => setTransferAmount(amt.toString())}
                    >
                      <Text
                        style={[
                          styles.quickAmountText,
                          transferAmount === amt.toString() && styles.quickAmountTextActive,
                        ]}
                      >
                        RM {amt}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {/* Note Input */}
                <Text style={styles.inputLabel}>Note (Optional)</Text>
                <TextInput
                  style={styles.noteInput}
                  value={transferNote}
                  onChangeText={setTransferNote}
                  placeholder="Add a note"
                  placeholderTextColor={COLORS.textMuted}
                  maxLength={100}
                />

                <TouchableOpacity
                  style={[
                    styles.proceedButton,
                    (!transferAmount || parseFloat(transferAmount) < 1) && styles.proceedButtonDisabled,
                  ]}
                  onPress={handleProceedToConfirm}
                  disabled={!transferAmount || parseFloat(transferAmount) < 1}
                >
                  <Text style={styles.proceedButtonText}>Continue</Text>
                  <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
                </TouchableOpacity>
              </ScrollView>
            )}

            {/* Confirm Step */}
            {transferStep === 'confirm' && selectedRecipient && (
              <View style={styles.transferContent}>
                <View style={styles.confirmCard}>
                  <Text style={styles.confirmTitle}>Transfer Details</Text>
                  
                  <View style={styles.confirmRow}>
                    <Text style={styles.confirmLabel}>To</Text>
                    <Text style={styles.confirmValue}>{selectedRecipient.full_name}</Text>
                  </View>
                  
                  <View style={styles.confirmRow}>
                    <Text style={styles.confirmLabel}>Phone/Code</Text>
                    <Text style={styles.confirmValue}>
                      {selectedRecipient.mobile_number || selectedRecipient.referral_code}
                    </Text>
                  </View>
                  
                  <View style={styles.confirmRow}>
                    <Text style={styles.confirmLabel}>Amount</Text>
                    <Text style={styles.confirmValueAmount}>
                      {formatCurrency(parseFloat(transferAmount))}
                    </Text>
                  </View>
                  
                  {transferNote && (
                    <View style={styles.confirmRow}>
                      <Text style={styles.confirmLabel}>Note</Text>
                      <Text style={styles.confirmValue}>{transferNote}</Text>
                    </View>
                  )}

                  <View style={[styles.confirmRow, styles.confirmTotal]}>
                    <Text style={styles.confirmTotalLabel}>New Balance</Text>
                    <Text style={styles.confirmTotalValue}>
                      {formatCurrency((wallet?.balance || 0) - parseFloat(transferAmount))}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.confirmTransferButton}
                  onPress={handleConfirmTransfer}
                  disabled={transferLoading}
                >
                  {transferLoading ? (
                    <ActivityIndicator color={COLORS.primary} />
                  ) : (
                    <>
                      <Ionicons name="send" size={20} color={COLORS.primary} />
                      <Text style={styles.confirmTransferButtonText}>
                        Confirm Transfer
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {/* Processing Step */}
            {transferStep === 'processing' && (
              <View style={styles.transferProcessing}>
                <ActivityIndicator size="large" color={COLORS.secondary} />
                <Text style={styles.processingTitle}>Processing Transfer</Text>
                <Text style={styles.processingText}>Please wait...</Text>
              </View>
            )}

            {/* Success Step */}
            {transferStep === 'success' && transferSuccess && (
              <View style={styles.transferSuccess}>
                <View style={styles.successIconCircle}>
                  <Ionicons name="checkmark" size={50} color="#FFFFFF" />
                </View>
                <Text style={styles.successTitle}>Transfer Successful!</Text>
                <Text style={styles.successAmount}>-{formatCurrency(transferSuccess.amount)}</Text>
                <Text style={styles.successText}>Sent to {transferSuccess.recipient}</Text>
                
                <View style={styles.newBalanceContainer}>
                  <Text style={styles.newBalanceLabel}>New Balance</Text>
                  <Text style={styles.newBalanceAmount}>
                    {formatCurrency(transferSuccess.newBalance)}
                  </Text>
                </View>

                <View style={styles.referenceContainer}>
                  <Text style={styles.referenceLabel}>Reference</Text>
                  <Text style={styles.referenceValue}>{transferSuccess.reference}</Text>
                </View>

                <TouchableOpacity
                  style={styles.doneButton}
                  onPress={handleCloseTransfer}
                >
                  <Text style={styles.doneButtonText}>Done</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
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
  checkingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.sm,
    gap: SPACING.xs,
  },
  checkingText: {
    color: COLORS.secondary,
    fontSize: 12,
  },
  actionButtons: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  actionButton: {
    alignItems: 'center',
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.md,
    minWidth: 100,
  },
  actionIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  actionButtonText: {
    color: COLORS.text,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  filterSection: {
    paddingHorizontal: SPACING.lg,
    marginTop: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  filterScroll: {
    marginBottom: SPACING.md,
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.full,
    marginRight: SPACING.sm,
  },
  filterChipActive: {
    backgroundColor: COLORS.secondary,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  filterChipTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  transactionsList: {
    paddingHorizontal: SPACING.lg,
  },
  transactionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  transactionIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  transactionDetails: {
    flex: 1,
  },
  transactionTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  transactionDate: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginBottom: 4,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  transactionAmount: {
    fontSize: 16,
    fontWeight: '700',
  },
  transactionRight: {
    alignItems: 'flex-end',
  },
  chevronIcon: {
    marginTop: 4,
  },

  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginTop: SPACING.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  topUpModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: SCREEN_HEIGHT * 0.85,
  },
  gatewayModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: SCREEN_HEIGHT * 0.75,
  },
  bankModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: SCREEN_HEIGHT * 0.9,
    flex: 1,
    marginTop: 60,
  },
  transferModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: SCREEN_HEIGHT * 0.9,
    minHeight: SCREEN_HEIGHT * 0.6,
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalScrollContent: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 40,
  },
  currentBalanceContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  currentBalanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  currentBalanceAmount: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  currencySymbol: {
    color: COLORS.textSecondary,
    fontSize: 28,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  amountInput: {
    color: COLORS.text,
    fontSize: 42,
    fontWeight: '700',
    minWidth: 150,
    textAlign: 'center',
  },
  quickAmounts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  quickAmountButton: {
    width: '23%',
    paddingVertical: SPACING.md,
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
  summaryContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  summaryValue: {
    color: COLORS.text,
    fontSize: 14,
  },
  summaryValueFree: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
  },
  summaryTotal: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
    marginTop: SPACING.xs,
    marginBottom: 0,
  },
  summaryTotalLabel: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  summaryTotalValue: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
  },
  proceedButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  proceedButtonDisabled: {
    backgroundColor: COLORS.border,
  },
  proceedButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  secureContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.md,
    gap: SPACING.xs,
  },
  secureText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  amountDisplayContainer: {
    backgroundColor: COLORS.primary,
    padding: SPACING.lg,
    alignItems: 'center',
  },
  amountDisplayLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  amountDisplayValue: {
    color: COLORS.secondary,
    fontSize: 32,
    fontWeight: '700',
  },
  // Gateway Selection Styles
  gatewayList: {
    flex: 1,
  },
  gatewayListContent: {
    padding: SPACING.lg,
  },
  gatewayOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  gatewayOptionSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  gatewayIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  gatewayInfo: {
    flex: 1,
  },
  gatewayName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  gatewayNameSelected: {
    color: COLORS.secondary,
  },
  gatewayDescription: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginBottom: 6,
  },
  gatewayBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.secondary + '20',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  gatewayBadgeText: {
    color: COLORS.secondary,
    fontSize: 11,
    fontWeight: '600',
  },
  gatewayModalFooter: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  paypalNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.info + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
  paypalNoteText: {
    flex: 1,
    color: COLORS.info,
    fontSize: 13,
    lineHeight: 18,
  },
  // Bank Selection Styles
  bankSectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
    marginHorizontal: SPACING.lg,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  bankListScroll: {
    flex: 1,
  },
  bankListContent: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  bankOption: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  bankOptionSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '15',
  },
  bankIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  bankName: {
    flex: 1,
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  bankNameSelected: {
    color: COLORS.secondary,
    fontWeight: '600',
  },
  bankModalFooter: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  confirmButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  confirmButtonDisabled: {
    backgroundColor: COLORS.border,
  },
  confirmButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  processingOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  processingModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
    width: '85%',
  },
  processingTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  processingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  processingSubtext: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.sm,
  },
  successOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  successModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    alignItems: 'center',
    width: '85%',
  },
  successIconContainer: {
    marginBottom: SPACING.lg,
  },
  successIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  successAmount: {
    color: COLORS.success,
    fontSize: 36,
    fontWeight: '700',
  },
  successText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.lg,
  },
  newBalanceContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  newBalanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  newBalanceAmount: {
    color: COLORS.secondary,
    fontSize: 28,
    fontWeight: '700',
  },
  referenceContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  referenceLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  referenceValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  doneButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    width: '100%',
    alignItems: 'center',
  },
  doneButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  // Transfer specific styles
  transferContent: {
    flex: 1,
    padding: SPACING.lg,
  },
  transferSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
  },
  searchInput: {
    flex: 1,
    color: COLORS.text,
    fontSize: 16,
    paddingVertical: SPACING.md,
    marginLeft: SPACING.sm,
  },
  searchButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  searchButtonDisabled: {
    backgroundColor: COLORS.border,
  },
  searchButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  searchResults: {
    flex: 1,
  },
  searchResultsTitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  recipientItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  recipientAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '30',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  recipientAvatarText: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
  },
  recipientInfo: {
    flex: 1,
  },
  recipientName: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  recipientDetails: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  selectedRecipientCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary,
  },
  balanceInfoContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  balanceInfoLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  balanceInfoAmount: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  noteInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
    marginBottom: SPACING.lg,
  },
  confirmCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: SPACING.md,
    textAlign: 'center',
  },
  confirmRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  confirmLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  confirmValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    maxWidth: '60%',
    textAlign: 'right',
  },
  confirmValueAmount: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
  },
  confirmTotal: {
    borderBottomWidth: 0,
    marginTop: SPACING.sm,
  },
  confirmTotalLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmTotalValue: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  confirmTransferButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  confirmTransferButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  transferProcessing: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  transferSuccess: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
});
