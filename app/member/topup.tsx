import React, { useState, useEffect, useRef, useCallback } from 'react';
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
  Image,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate, APP_URL } from '../lib/constants';
import { getCallbackUrl, classifyError } from '../lib/raudhahpayConfig';


import { supabase, invokeEdgeFunction } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { ensureWalletExists, simulateDirectTopup } from '../lib/walletUtils';
import { showAlert, showAlertWithButtons } from '../lib/crossPlatformAlert';

const isWeb = Platform.OS === 'web';

const { height: SCREEN_HEIGHT, width: SCREEN_WIDTH } = Dimensions.get('window');
type PaymentMethod = 'fpx' | 'card' | 'paypal' | 'manual';
type TopUpStep = 'amount' | 'method' | 'details' | 'processing' | 'verifying' | 'success';

// Polling configuration
const POLL_INTERVAL_MS = 3000;
const POLL_MAX_ATTEMPTS = 30;
const POLL_MAX_DURATION_MS = 120000; // 2 minutes

interface BankOption {
  code: string;
  name: string;
  online: boolean;
  logo_url?: string;
  display_name?: string;
}

interface PlatformBankAccount {
  id: string;
  bank_name: string;
  account_number: string;
  account_holder: string;
  swift_code?: string;
}

// Fallback Malaysian FPX Banks (used when API is unavailable)
const FALLBACK_BANKS: BankOption[] = [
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
];





/**
 * Open a URL in the browser - cross-platform
 * On mobile: uses expo-web-browser (in-app browser)
 * On web: tries window.open (new tab), falls back to same-tab navigation
 */
async function openPaymentUrl(url: string): Promise<{ type: 'cancel' | 'dismiss' | 'opened' | 'same-tab' }> {
  if (isWeb) {
    try {
      if (typeof window !== 'undefined') {
        // Try opening in a new tab first
        const newWindow = window.open(url, '_blank', 'noopener,noreferrer');
        if (newWindow) {
          // New tab opened successfully
          return { type: 'opened' };
        }
        
        // Popup was blocked - navigate in the same tab
        // The payment-callback page will handle the return
        console.log('[TopUp] Popup blocked, navigating in same tab');
        window.location.href = url;
        return { type: 'same-tab' };
      } else {
        await Linking.openURL(url);
        return { type: 'opened' };
      }
    } catch (e) {
      console.error('Error opening payment URL on web:', e);
      // Last resort: navigate in same tab
      if (typeof window !== 'undefined') {
        window.location.href = url;
        return { type: 'same-tab' };
      }
      await Linking.openURL(url);
      return { type: 'opened' };
    }
  } else {
    // On mobile, use expo-web-browser
    try {
      const result = await WebBrowser.openBrowserAsync(url, {
        dismissButtonStyle: 'close',
        presentationStyle: WebBrowser.WebBrowserPresentationStyle.FULL_SCREEN,
      });
      return { type: result.type === 'cancel' ? 'cancel' : 'dismiss' };
    } catch (e) {
      console.error('Error opening WebBrowser:', e);
      // Fallback to Linking
      await Linking.openURL(url);
      return { type: 'opened' };
    }
  }
}


export default function TopUpScreen() {
  const router = useRouter();
  const { user, wallet, setWallet } = useAppStore();
  
  // States
  const [step, setStep] = useState<TopUpStep>('amount');
  const [amount, setAmount] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [selectedBank, setSelectedBank] = useState<BankOption | null>(null);
  const [loading, setLoading] = useState(false);
  const [successAmount, setSuccessAmount] = useState(0);
  const [currentReference, setCurrentReference] = useState('');
  
  // Dynamic FPX bank loading
  const [fpxBanks, setFpxBanks] = useState<BankOption[]>(FALLBACK_BANKS);
  const [fpxBanksLoading, setFpxBanksLoading] = useState(false);
  const [fpxBanksSource, setFpxBanksSource] = useState<'fallback' | 'api'>('fallback');
  
  // Inline error/status banner (works on all platforms)
  const [errorBanner, setErrorBanner] = useState<{ type: 'error' | 'warning' | 'info'; message: string; actions?: { label: string; onPress: () => void }[] } | null>(null);
  
  // Verification polling states
  const [verifyMessage, setVerifyMessage] = useState('Verifying your payment...');
  const [verifyAttempt, setVerifyAttempt] = useState(0);
  const [verifyStatus, setVerifyStatus] = useState<string>('');
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollActiveRef = useRef<boolean>(false);
  
  // Manual transfer states
  const [platformBanks, setPlatformBanks] = useState<PlatformBankAccount[]>([]);
  const [selectedPlatformBank, setSelectedPlatformBank] = useState<PlatformBankAccount | null>(null);
  const [transferReference, setTransferReference] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [receiptFilename, setReceiptFilename] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  
  // Pending transfers
  const [pendingTransfers, setPendingTransfers] = useState<any[]>([]);
  const [showPendingModal, setShowPendingModal] = useState(false);

  // Helper to dismiss error banner after a timeout
  const showErrorBanner = (type: 'error' | 'warning' | 'info', message: string, actions?: { label: string; onPress: () => void }[], autoDismissMs?: number) => {
    setErrorBanner({ type, message, actions });
    if (autoDismissMs) {
      setTimeout(() => setErrorBanner(null), autoDismissMs);
    }
  };

  const dismissErrorBanner = () => setErrorBanner(null);

  // Cleanup polling on unmount
  useEffect(() => {
    return () => {
      pollActiveRef.current = false;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    fetchWallet();
    fetchPlatformBanks();
    fetchPendingTransfers();
    fetchFpxBanks();
    // Auto-verify any pending topups from previous sessions
    verifyPendingTopups();
  }, []);



  // Listen for app coming to foreground (user returning from payment browser)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active' && currentReference && step === 'processing') {
        // User returned to app while we were in processing state
        // Start polling to verify payment
        console.log('[TopUp] App became active, starting payment verification');
        startPolling(currentReference);
      }
    });
    return () => subscription.remove();
  }, [currentReference, step]);

  // On web, listen for window focus to detect return from payment tab
  useEffect(() => {
    if (!isWeb || typeof window === 'undefined') return;
    
    const handleFocus = () => {
      if (currentReference && (step === 'processing' || step === 'verifying')) {
        console.log('[TopUp] Window focused, checking payment status');
        if (!pollActiveRef.current) {
          startPolling(currentReference);
        }
      }
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [currentReference, step]);


  const fetchWallet = async () => {
    if (!user) return;
    const walletData = await ensureWalletExists(user.id);
    if (walletData) {
      setWallet(walletData);
    }
  };

  const fetchPlatformBanks = async () => {
    try {
      const { data, error } = await invokeEdgeFunction('manual-transfer', {
        action: 'get-bank-accounts',
      });
      if (!error && data?.success && data.bankAccounts) {
        setPlatformBanks(data.bankAccounts);
        if (data.bankAccounts.length > 0) {
          setSelectedPlatformBank(data.bankAccounts[0]);
        }
      }
    } catch (e) {
      console.error('Error fetching platform banks:', e);
    }
  };

  const fetchPendingTransfers = async () => {
    if (!user) return;
    try {
      const { data, error } = await invokeEdgeFunction('manual-transfer', {
        action: 'get-user-transfers',
        userId: user.id,
        limit: 10,
      });
      if (!error && data?.success && data.transfers) {
        setPendingTransfers(data.transfers.filter((t: any) => t.status === 'pending' || t.status === 'reviewing'));
      }
    } catch (e) {
      console.error('Error fetching pending transfers:', e);
    }
  };



  // Fetch FPX banks dynamically from RaudhahPay v2 API
  const fetchFpxBanks = async () => {
    setFpxBanksLoading(true);
    try {
      console.log('[TopUp] Fetching FPX payment methods from v2 API...');
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'get-payment-methods',
      });

      if (!error && data?.success && data?.payment_methods) {
        const methods = Array.isArray(data.payment_methods) ? data.payment_methods : (data.payment_methods?.data || []);
        
        if (methods.length > 0) {
          // Parse v2 payment methods into BankOption format
          const banks: BankOption[] = methods
            .filter((m: any) => m.category === 'fpx' || m.type === 'fpx' || m.code || m.bank_code)
            .map((m: any) => ({
              code: m.code || m.bank_code || m.id?.toString() || '',
              name: m.name || m.bank_name || m.display_name || 'Unknown Bank',
              online: m.active !== false && m.status !== 'offline' && m.status !== 0,
              logo_url: m.logo_url || m.logo || m.image_url || undefined,
              display_name: m.display_name || m.name || undefined,
            }))
            .filter((b: BankOption) => b.code && b.name);

          if (banks.length > 0) {
            console.log(`[TopUp] Loaded ${banks.length} FPX banks from API`);
            setFpxBanks(banks);
            setFpxBanksSource('api');
          } else {
            // API returned data but no FPX banks found - use fallback
            console.log('[TopUp] No FPX banks in API response, using fallback');
            setFpxBanks(FALLBACK_BANKS);
            setFpxBanksSource('fallback');
          }
        } else {
          console.log('[TopUp] Empty payment methods, using fallback');
          setFpxBanks(FALLBACK_BANKS);
          setFpxBanksSource('fallback');
        }
      } else {
        console.log('[TopUp] Failed to fetch payment methods, using fallback:', error?.message || data?.error);
        setFpxBanks(FALLBACK_BANKS);
        setFpxBanksSource('fallback');
      }
    } catch (e: any) {
      console.error('[TopUp] Error fetching FPX banks:', e);
      setFpxBanks(FALLBACK_BANKS);
      setFpxBanksSource('fallback');
    } finally {
      setFpxBanksLoading(false);
    }
  };


  const quickAmounts = [10, 20, 50, 100, 200, 500];



  const handleSelectAmount = (amt: number) => {
    setAmount(amt.toString());
    dismissErrorBanner();
  };

  const handleProceedToMethod = () => {
    const topUpAmount = parseFloat(amount);
    
    if (isNaN(topUpAmount) || topUpAmount <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid amount');
      showErrorBanner('error', 'Please enter a valid amount', undefined, 5000);
      return;
    }

    if (topUpAmount < 10) {
      showAlert('Minimum Amount', 'Minimum top-up amount is RM 10.00');
      showErrorBanner('error', 'Minimum top-up amount is RM 10.00', undefined, 5000);
      return;
    }

    if (topUpAmount > 10000) {
      showAlert('Maximum Amount', 'Maximum top-up amount is RM 10,000.00');
      showErrorBanner('error', 'Maximum top-up amount is RM 10,000.00', undefined, 5000);
      return;
    }

    dismissErrorBanner();
    setStep('method');
  };

  const handleSelectMethod = (method: PaymentMethod) => {
    setSelectedMethod(method);
    dismissErrorBanner();
  };

  const handleProceedToDetails = () => {
    if (!selectedMethod) {
      showAlert('Select Method', 'Please select a payment method');
      return;
    }
    dismissErrorBanner();
    setStep('details');
  };

  const handleSelectBank = (bank: BankOption) => {
    setSelectedBank(bank);
    dismissErrorBanner();
  };

  // Simulate top-up via direct database update (fallback when gateway unavailable)
  const handleSimulateTopup = async (bankName: string) => {
    const topUpAmount = parseFloat(amount);
    setStep('processing');
    setLoading(true);
    dismissErrorBanner();

    try {
      const result = await simulateDirectTopup(
        user?.id || '',
        topUpAmount,
        bankName
      );

      if (result.success) {
        // Refresh wallet data
        await fetchWallet();
        setCurrentReference(result.reference || '');
        setSuccessAmount(topUpAmount);
        setStep('success');
      } else {
        setStep('details');
        setLoading(false);
        showAlert('Simulation Failed', result.error || 'Failed to simulate top-up. Please try again.');
        showErrorBanner('error', result.error || 'Failed to simulate top-up. Please try again.');
      }
    } catch (simError: any) {
      console.error('Simulation error:', simError);
      setStep('details');
      setLoading(false);
      showAlert('Error', simError.message || 'Failed to simulate top-up');
      showErrorBanner('error', simError.message || 'Failed to simulate top-up');
    } finally {
      setLoading(false);
    }
  };

  // FPX Payment
  const handleFPXPayment = async () => {
    if (!selectedBank) {
      showAlert('Select Bank', 'Please select your bank');
      showErrorBanner('error', 'Please select your bank', undefined, 5000);
      return;
    }

    dismissErrorBanner();
    setStep('processing');
    setLoading(true);

    try {
      console.log('[TopUp] Creating FPX bill for bank:', selectedBank.name);
      
      // Construct the callback URL dynamically based on platform
      // On web: use the current origin so it works in dev and production
      // On mobile: use the production APP_URL
      let callbackBaseUrl = APP_URL;
      if (isWeb && typeof window !== 'undefined' && window.location?.origin) {
        callbackBaseUrl = window.location.origin;
      }
      
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'create-bill',
        userId: user?.id,
        amount: parseFloat(amount),
        email: user?.email || 'customer@nocap.live',
        name: user?.full_name || 'Customer',
        phone: user?.mobile_number || '60123456789',
        bankCode: selectedBank.code,
        // Send the callback URL so RaudhahPay redirects back to our payment-callback page
        callback_url: `${callbackBaseUrl}/member/payment-callback`,
      });


      if (error) throw new Error(error.message);

      if (data?.success && data?.paymentUrl) {
        setCurrentReference(data.reference);
        
        console.log('[TopUp] Opening payment URL:', data.paymentUrl);
        
        // Open payment URL (cross-platform)

        const result = await openPaymentUrl(data.paymentUrl);
        
        if (result.type === 'same-tab') {
          // Browser is navigating to payment URL in the same tab
          // The payment-callback page will handle the return after RaudhahPay redirects back
          // No further action needed - page will unload shortly
          console.log('[TopUp] Navigating to payment URL in same tab');
          return;
        }
        
        if (isWeb) {
          // On web, the payment opened in a new tab
          // Show a verifying state with instructions
          setLoading(false);
          setStep('verifying');
          setVerifyMessage('Complete your payment in the new browser tab, then return here.');
          setVerifyStatus('waiting');
          
          // Start polling after a short delay (give user time to complete payment)
          setTimeout(() => {
            if (data.reference) {
              startPolling(data.reference);
            }
          }, 5000);
        } else {
          // On mobile, browser was dismissed
          if (result.type === 'cancel' || result.type === 'dismiss') {
            checkPaymentStatus(data.reference);
          } else {
            // 'opened' - fallback, start polling
            checkPaymentStatus(data.reference);
          }
        }

      } else {
        throw new Error(data?.error || 'Failed to create payment');
      }
    } catch (e: any) {
      console.error('FPX error:', e);
      setLoading(false);
      
      const errorMsg = e?.message || String(e) || '';
      const bankName = selectedBank?.name || 'Bank';
      
      const isGatewayError = errorMsg.includes('not deployed') || 
                             errorMsg.includes('unavailable') ||
                             errorMsg.includes('Edge function') ||
                             errorMsg.includes('Invalid response') ||
                             errorMsg.includes('HTML') ||
                             errorMsg.includes('Failed to send') || 
                             errorMsg.includes('fetch') ||
                             errorMsg.includes('network') ||
                             errorMsg.includes('timeout') ||
                             errorMsg.includes('Network request failed') ||
                             errorMsg.includes('RelayError') ||
                             errorMsg.includes('FunctionsFetchError') ||
                             errorMsg.includes('non-2xx') ||
                             errorMsg.includes('Failed to fetch');
      
      if (isGatewayError) {
        // Payment gateway is unavailable - offer simulation
        setStep('details');
        
        // Show inline banner with actions (works on all platforms)
        showErrorBanner(
          'warning',
          'The FPX payment gateway is currently unavailable. You can simulate the top-up for testing purposes, or try again later.',
          [
            { label: 'Try Again', onPress: () => { dismissErrorBanner(); } },
            { label: 'Simulate Top-up', onPress: () => { dismissErrorBanner(); handleSimulateTopup(bankName); } },
          ]
        );
        
        // Also show native alert (works on mobile, web fallback via crossPlatformAlert)
        showAlertWithButtons(
          'Payment Gateway Unavailable',
          'The FPX payment gateway is currently unavailable. You can simulate the top-up for testing purposes, or try again later.',
          [
            { 
              text: 'Cancel',
              style: 'cancel',
            },
            { 
              text: 'Try Again', 
              onPress: () => {
                dismissErrorBanner();
              }
            },
            {
              text: 'Simulate Top-up',
              onPress: () => { dismissErrorBanner(); handleSimulateTopup(bankName); },
            },
          ]
        );
      } else {
        // Other errors
        setStep('details');
        showErrorBanner('error', errorMsg || 'Failed to process payment. Please try again.');
        showAlertWithButtons(
          'Payment Error', 
          errorMsg || 'Failed to process payment. Please try again.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Try Again', onPress: () => { dismissErrorBanner(); } },
          ]
        );
      }
    }
  };


  // PayPal Payment
  const handlePayPalPayment = async () => {
    setStep('processing');
    setLoading(true);
    dismissErrorBanner();

    try {
      const usdAmount = (parseFloat(amount) / 4.5).toFixed(2);
      
      const { data, error } = await invokeEdgeFunction('paypal-topup', {
        action: 'create-order',
        userId: user?.id,
        amount: usdAmount,
        currency: 'USD',
        returnUrl: 'https://nocap.app/payment/success',
        cancelUrl: 'https://nocap.app/payment/cancel',
      });

      if (error) throw new Error(error.message);

      if (data?.success && data?.approvalUrl) {
        setCurrentReference(data.reference);
        
        const result = await openPaymentUrl(data.approvalUrl);
        
        if (isWeb) {
          setLoading(false);
          setStep('verifying');
          setVerifyMessage('Complete your PayPal payment in the new browser tab, then return here.');
          setVerifyStatus('waiting');
          
          // For PayPal, we need to capture the order when user returns
          // Start checking after delay
          setTimeout(() => {
            if (data.orderId) {
              handlePayPalCapture(data.orderId);
            }
          }, 10000);
        } else {
          if (result.type === 'cancel' || result.type === 'dismiss') {
            handlePayPalCapture(data.orderId);
          }
        }
      } else {
        throw new Error(data?.error || 'Failed to create PayPal order');
      }
    } catch (e: any) {
      console.error('PayPal error:', e);
      showAlert('Error', e.message || 'Failed to process PayPal payment');
      showErrorBanner('error', e.message || 'Failed to process PayPal payment');
      setStep('details');
    } finally {
      setLoading(false);
    }
  };

  const handlePayPalCapture = async (orderId: string) => {
    setLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('paypal-topup', {
        action: 'capture-order',
        orderId: orderId,
        userId: user?.id,
      });

      if (!error && (data?.status === 'completed' || data?.status === 'already_completed')) {
        await fetchWallet();
        setSuccessAmount(parseFloat(amount));
        setStep('success');
      } else {
        showAlertWithButtons(
          'Payment Status',
          'Your payment could not be confirmed. Please try again or contact support.',
          [{ text: 'OK', onPress: () => setStep('details') }]
        );
        showErrorBanner('warning', 'Your payment could not be confirmed. Please try again or contact support.');
      }
    } catch (e: any) {
      console.error('PayPal capture error:', e);
      showAlert('Error', e.message || 'Failed to verify payment');
      showErrorBanner('error', e.message || 'Failed to verify payment');
      setStep('details');
    } finally {
      setLoading(false);
    }
  };

  // =========================================================================
  // PAYMENT VERIFICATION WITH POLLING
  // =========================================================================

  // Start polling for payment verification
  const startPolling = (reference: string) => {
    if (pollActiveRef.current) {
      console.log('[TopUp] Polling already active, skipping');
      return;
    }

    console.log('[TopUp] Starting payment verification polling for:', reference);
    pollActiveRef.current = true;
    setStep('verifying');
    setVerifyAttempt(0);
    setVerifyMessage('Verifying your payment...');
    setVerifyStatus('');
    setLoading(true);

    // Start the polling loop
    pollOnce(reference, 0, Date.now());
  };

  // Single poll attempt
  const pollOnce = async (reference: string, attempt: number, startTime: number) => {
    if (!pollActiveRef.current) {
      console.log('[TopUp] Polling cancelled');
      setLoading(false);
      return;
    }

    const elapsed = Date.now() - startTime;
    if (attempt >= POLL_MAX_ATTEMPTS || elapsed >= POLL_MAX_DURATION_MS) {
      console.log('[TopUp] Polling timed out after', attempt, 'attempts,', elapsed, 'ms');
      pollActiveRef.current = false;
      setLoading(false);
      handlePollingTimeout(reference);
      return;
    }

    setVerifyAttempt(attempt + 1);

    // Update message based on attempt count
    if (attempt < 3) {
      setVerifyMessage('Verifying your payment...');
    } else if (attempt < 8) {
      setVerifyMessage('Checking with payment gateway...');
    } else if (attempt < 15) {
      setVerifyMessage('Still waiting for confirmation...');
    } else {
      setVerifyMessage('This is taking longer than usual...');
    }

    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'poll-verify',
        reference: reference,
        userId: user?.id,
      });

      if (!pollActiveRef.current) return; // Check again after async call

      if (error) {
        console.log('[TopUp] Poll error:', error.message);
        // Continue polling on error (might be transient)
        scheduleNextPoll(reference, attempt + 1, startTime);
        return;
      }

      const status = data?.status;
      console.log(`[TopUp] Poll attempt ${attempt + 1}: status=${status}`);

      if (status === 'completed') {
        // Payment confirmed!
        pollActiveRef.current = false;
        setLoading(false);
        setVerifyMessage('Payment confirmed!');
        setVerifyStatus('completed');

        // Refresh wallet and show success
        await fetchWallet();
        setSuccessAmount(parseFloat(amount));
        
        // Brief delay to show the "confirmed" message
        setTimeout(() => {
          setStep('success');
        }, 800);
        return;
      }

      if (status === 'failed') {
        // Payment failed
        pollActiveRef.current = false;
        setLoading(false);
        setVerifyMessage('Payment failed');
        setVerifyStatus('failed');

        setTimeout(() => {
          showAlertWithButtons(
            'Payment Failed',
            'Your payment was not successful. Please try again.',
            [{ text: 'OK', onPress: () => setStep('details') }]
          );
          showErrorBanner('error', 'Your payment was not successful. Please try again.');
        }, 500);
        return;
      }

      // Still pending or processing - continue polling
      if (data?.should_continue_polling !== false) {
        setVerifyStatus(status || 'pending');
        scheduleNextPoll(reference, attempt + 1, startTime);
      } else {
        // Server says stop polling
        pollActiveRef.current = false;
        setLoading(false);
        handlePollingTimeout(reference);
      }
    } catch (e: any) {
      console.error('[TopUp] Poll exception:', e);
      if (pollActiveRef.current) {
        scheduleNextPoll(reference, attempt + 1, startTime);
      }
    }
  };

  // Schedule next poll with delay
  const scheduleNextPoll = (reference: string, nextAttempt: number, startTime: number) => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
    }
    pollTimerRef.current = setTimeout(() => {
      pollOnce(reference, nextAttempt, startTime);
    }, POLL_INTERVAL_MS);
  };

  // Handle polling timeout
  const handlePollingTimeout = (reference: string) => {
    showErrorBanner(
      'warning',
      'We couldn\'t confirm your payment yet. Your wallet will be updated automatically once the payment is confirmed.',
      [
        { label: 'Check Again', onPress: () => { dismissErrorBanner(); startPolling(reference); } },
        { label: 'Go Back', onPress: () => { dismissErrorBanner(); router.back(); } },
      ]
    );
    
    showAlertWithButtons(
      'Payment Verification',
      'We couldn\'t confirm your payment yet. This can happen if the bank is still processing. Your wallet will be updated automatically once the payment is confirmed.\n\nReference: ' + reference,
      [
        { 
          text: 'Check Again', 
          onPress: () => startPolling(reference),
        },
        { 
          text: 'OK', 
          onPress: () => router.back(),
          style: 'cancel',
        },
      ]
    );
  };

  // Stop polling (e.g., user navigates away)
  const stopPolling = () => {
    pollActiveRef.current = false;
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setLoading(false);
  };

  // Check payment status - now uses polling
  const checkPaymentStatus = async (reference: string) => {
    startPolling(reference);
  };

  // Verify pending topups from previous sessions (runs on screen load)
  const verifyPendingTopups = async () => {
    if (!user) return;
    try {
      console.log('[TopUp] Checking for pending topups...');
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'verify-pending-topups',
        userId: user.id,
      });

      if (!error && data?.verified > 0) {
        console.log(`[TopUp] Auto-verified ${data.verified} pending topup(s)!`);
        // Refresh wallet to show updated balance
        await fetchWallet();
        
        // Notify user
        const totalVerified = data.results
          .filter((r: any) => r.status === 'completed' && !r.already_processed)
          .reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0);
        
        if (totalVerified > 0) {
          showAlert(
            'Top-up Confirmed!',
            `${formatCurrency(totalVerified)} from your previous top-up has been added to your wallet.`
          );
          showErrorBanner('info', `${formatCurrency(totalVerified)} from your previous top-up has been added to your wallet.`, undefined, 8000);
        }
      }
    } catch (e) {
      console.error('[TopUp] Error verifying pending topups:', e);
    }
  };




  // Pick receipt image
  const handlePickReceipt = async () => {
    try {
      // On web, ImagePicker works differently
      const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      
      if (!permissionResult.granted) {
        showAlert('Permission Required', 'Please allow access to your photo library to upload receipts.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
        base64: false,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setReceiptImage(asset.uri);
        setReceiptFilename(asset.fileName || `receipt_${Date.now()}.jpg`);
      }
    } catch (e) {
      console.error('Error picking image:', e);
      showAlert('Error', 'Failed to select image');
    }
  };

  // Take photo of receipt
  const handleTakePhoto = async () => {
    if (isWeb) {
      // On web, camera might not be available - use file picker instead
      handlePickReceipt();
      return;
    }
    
    try {
      const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
      
      if (!permissionResult.granted) {
        showAlert('Permission Required', 'Please allow access to your camera to take receipt photos.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setReceiptImage(asset.uri);
        setReceiptFilename(`receipt_${Date.now()}.jpg`);
      }
    } catch (e) {
      console.error('Error taking photo:', e);
      showAlert('Error', 'Failed to take photo');
    }
  };

  // Upload receipt to storage
  const uploadReceipt = async (): Promise<string | null> => {
    if (!receiptImage) return null;
    
    setUploadingReceipt(true);
    try {
      const fileExt = receiptImage.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `receipts/${user?.id}/${Date.now()}.${fileExt}`;
      
      if (isWeb) {
        // On web, fetch the blob directly
        try {
          const response = await fetch(receiptImage);
          const blob = await response.blob();
          
          const { data, error } = await supabase.storage
            .from('documents')
            .upload(fileName, blob, {
              contentType: blob.type || `image/${fileExt}`,
              upsert: true,
            });

          if (error) throw error;

          const { data: urlData } = supabase.storage
            .from('documents')
            .getPublicUrl(fileName);

          return urlData?.publicUrl || null;
        } catch (webUploadError) {
          console.error('Web upload error:', webUploadError);
          throw webUploadError;
        }
      } else {
        // On mobile, use FileSystem to read as base64
        const base64 = await FileSystem.readAsStringAsync(receiptImage, {
          encoding: FileSystem.EncodingType.Base64,
        });
        
        // Convert to array buffer
        const binaryString = atob(base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        
        const { data, error } = await supabase.storage
          .from('documents')
          .upload(fileName, bytes.buffer, {
            contentType: `image/${fileExt}`,
            upsert: true,
          });

        if (error) {
          console.error('Upload error:', error);
          throw error;
        }

        // Get public URL
        const { data: urlData } = supabase.storage
          .from('documents')
          .getPublicUrl(fileName);

        return urlData?.publicUrl || null;
      }
    } catch (e) {
      console.error('Error uploading receipt:', e);
      return null;
    } finally {
      setUploadingReceipt(false);
    }
  };

  // Manual Transfer Submit
  const handleManualTransferSubmit = async () => {
    if (!selectedPlatformBank) {
      showAlert('Select Bank', 'Please select a bank to transfer to');
      return;
    }

    if (!receiptImage) {
      showAlert('Receipt Required', 'Please upload your transfer receipt');
      return;
    }

    dismissErrorBanner();
    setStep('processing');
    setLoading(true);

    try {
      // Upload receipt first
      const receiptUrl = await uploadReceipt();
      
      if (!receiptUrl) {
        throw new Error('Failed to upload receipt');
      }

      // Submit manual transfer
      const { data, error } = await invokeEdgeFunction('manual-transfer', {
        action: 'submit',
        userId: user?.id,
        amount: parseFloat(amount),
        bankName: selectedPlatformBank.bank_name,
        accountHolderName: accountHolderName || user?.full_name,
        transferReference: transferReference || null,
        transferDate: transferDate || new Date().toISOString().split('T')[0],
        receiptUrl: receiptUrl,
        receiptFilename: receiptFilename,
      });

      if (error) throw new Error(error.message);


      if (data?.success) {
        setCurrentReference(data.reference);
        setSuccessAmount(parseFloat(amount));
        setStep('success');
        fetchPendingTransfers();
      } else {
        throw new Error(data?.error || 'Failed to submit transfer');
      }
    } catch (e: any) {
      console.error('Manual transfer error:', e);
      showAlert('Error', e.message || 'Failed to submit transfer request');
      showErrorBanner('error', e.message || 'Failed to submit transfer request');
      setStep('details');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmPayment = () => {
    if (loading) return; // Prevent double-tap
    
    if (selectedMethod === 'fpx') {
      handleFPXPayment();
    } else if (selectedMethod === 'paypal' || selectedMethod === 'card') {
      handlePayPalPayment();
    } else if (selectedMethod === 'manual') {
      handleManualTransferSubmit();
    }
  };

  const handleDone = () => {
    router.back();
  };

  const handleBack = () => {
    dismissErrorBanner();
    if (step === 'method') {
      setStep('amount');
    } else if (step === 'details') {
      setStep('method');
      setSelectedBank(null);
    } else if (step === 'verifying') {
      stopPolling();
      setStep('details');
    } else if (step === 'success') {
      router.back();
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'approved': return COLORS.success;
      case 'rejected': return COLORS.error;
      case 'reviewing': return COLORS.warning;
      default: return COLORS.textMuted;
    }
  };

  // Determine if bottom button should be visible
  const showBottomButton = step !== 'processing' && step !== 'success' && step !== 'verifying';

  // Content wrapper for manual transfer (KeyboardAvoidingView on mobile, View on web)
  const ContentWrapper = isWeb ? View : KeyboardAvoidingView;
  const contentWrapperProps = isWeb 
    ? { style: { flex: 1 } as any } 
    : { behavior: Platform.OS === 'ios' ? 'padding' as const : 'height' as const, style: { flex: 1 } };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={[styles.header, isWeb && { paddingTop: SPACING.lg }]}>
        <TouchableOpacity 
          onPress={step === 'amount' ? () => router.back() : (step === 'verifying' ? () => { stopPolling(); handleBack(); } : handleBack)} 
          style={styles.backButton}
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {step === 'amount' ? 'Top Up Wallet' :
           step === 'method' ? 'Payment Method' :
           step === 'details' ? 'Payment Details' :
           step === 'processing' ? 'Processing' :
           step === 'verifying' ? 'Verifying Payment' :
           'Success'}
        </Text>
        {pendingTransfers.length > 0 && step === 'amount' && (
          <TouchableOpacity onPress={() => setShowPendingModal(true)} style={styles.pendingBadge}>
            <Ionicons name="time" size={16} color={COLORS.warning} />
            <Text style={styles.pendingBadgeText}>{pendingTransfers.length}</Text>
          </TouchableOpacity>
        )}
        {step !== 'amount' && <View style={{ width: 40 }} />}
      </View>

      {/* Error/Status Banner */}
      {errorBanner && (
        <View style={[
          styles.errorBanner,
          errorBanner.type === 'error' && styles.errorBannerError,
          errorBanner.type === 'warning' && styles.errorBannerWarning,
          errorBanner.type === 'info' && styles.errorBannerInfo,
        ]}>
          <View style={styles.errorBannerContent}>
            <Ionicons 
              name={errorBanner.type === 'error' ? 'alert-circle' : errorBanner.type === 'warning' ? 'warning' : 'information-circle'} 
              size={20} 
              color={errorBanner.type === 'error' ? COLORS.error : errorBanner.type === 'warning' ? '#D97706' : COLORS.info} 
            />
            <Text style={[
              styles.errorBannerText,
              errorBanner.type === 'error' && { color: COLORS.error },
              errorBanner.type === 'warning' && { color: '#92400E' },
              errorBanner.type === 'info' && { color: COLORS.info },
            ]}>
              {errorBanner.message}
            </Text>
            <TouchableOpacity onPress={dismissErrorBanner} style={styles.errorBannerClose}>
              <Ionicons name="close" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
          {errorBanner.actions && errorBanner.actions.length > 0 && (
            <View style={styles.errorBannerActions}>
              {errorBanner.actions.map((action, idx) => (
                <TouchableOpacity 
                  key={idx} 
                  style={[
                    styles.errorBannerActionBtn,
                    idx === errorBanner.actions!.length - 1 && styles.errorBannerActionBtnPrimary,
                  ]} 
                  onPress={action.onPress}
                >
                  <Text style={[
                    styles.errorBannerActionText,
                    idx === errorBanner.actions!.length - 1 && styles.errorBannerActionTextPrimary,
                  ]}>
                    {action.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Step Indicator */}
      {step !== 'processing' && step !== 'verifying' && step !== 'success' && (
        <View style={styles.stepIndicator}>
          <View style={[styles.stepDot, step === 'amount' && styles.stepDotActive]} />
          <View style={styles.stepLine} />
          <View style={[styles.stepDot, step === 'method' && styles.stepDotActive]} />
          <View style={styles.stepLine} />
          <View style={[styles.stepDot, step === 'details' && styles.stepDotActive]} />
        </View>
      )}


      {step === 'amount' && (
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          {/* Current Balance */}
          <View style={styles.balanceCard}>
            <Text style={styles.balanceLabel}>Current Balance</Text>
            <Text style={styles.balanceAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
          </View>

          {/* Amount Input */}
          <Text style={styles.sectionTitle}>Enter Amount</Text>
          <View style={styles.amountInputContainer}>
            <Text style={styles.currencySymbol}>RM</Text>
            <TextInput
              style={[styles.amountInput, isWeb && { outlineStyle: 'none' } as any]}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={COLORS.textMuted}
              maxLength={8}
            />
          </View>

          {/* Quick Amounts */}
          <Text style={styles.sectionTitle}>Quick Select</Text>
          <View style={styles.quickAmounts}>
            {quickAmounts.map((amt) => (
              <TouchableOpacity
                key={amt}
                style={[
                  styles.quickAmountButton,
                  amount === amt.toString() && styles.quickAmountButtonActive,
                  isWeb && { cursor: 'pointer' } as any,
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
            <View style={styles.summaryCard}>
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

          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* Method Step */}
      {step === 'method' && (
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.amountDisplay}>
            <Text style={styles.amountDisplayLabel}>Amount to Pay</Text>
            <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount))}</Text>
          </View>

          <Text style={styles.sectionTitle}>Select Payment Method</Text>

          {/* FPX Option */}
          <TouchableOpacity
            style={[styles.methodCard, selectedMethod === 'fpx' && styles.methodCardSelected, isWeb && { cursor: 'pointer' } as any]}
            onPress={() => handleSelectMethod('fpx')}
          >
            <View style={styles.methodIconContainer}>
              <Ionicons name="business" size={28} color={selectedMethod === 'fpx' ? COLORS.secondary : COLORS.textSecondary} />
            </View>
            <View style={styles.methodInfo}>
              <Text style={[styles.methodName, selectedMethod === 'fpx' && styles.methodNameSelected]}>
                FPX Online Banking
              </Text>
              <Text style={styles.methodDescription}>Pay directly from your Malaysian bank account</Text>
              <View style={styles.methodBadge}>
                <Text style={styles.methodBadgeText}>Instant</Text>
              </View>
            </View>
            {selectedMethod === 'fpx' && (
              <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
            )}
          </TouchableOpacity>

          {/* Card Option (via PayPal) */}
          <TouchableOpacity
            style={[styles.methodCard, selectedMethod === 'card' && styles.methodCardSelected, isWeb && { cursor: 'pointer' } as any]}
            onPress={() => handleSelectMethod('card')}
          >
            <View style={[styles.methodIconContainer, { backgroundColor: COLORS.info + '20' }]}>
              <Ionicons name="card" size={28} color={selectedMethod === 'card' ? COLORS.info : COLORS.info} />
            </View>
            <View style={styles.methodInfo}>
              <Text style={[styles.methodName, selectedMethod === 'card' && styles.methodNameSelected]}>
                Credit / Debit Card
              </Text>
              <Text style={styles.methodDescription}>Visa, Mastercard, American Express</Text>
              <View style={[styles.methodBadge, { backgroundColor: COLORS.info + '20' }]}>
                <Text style={[styles.methodBadgeText, { color: COLORS.info }]}>Secure</Text>
              </View>
            </View>
            {selectedMethod === 'card' && (
              <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
            )}
          </TouchableOpacity>

          {/* PayPal Option */}
          <TouchableOpacity
            style={[styles.methodCard, selectedMethod === 'paypal' && styles.methodCardSelected, isWeb && { cursor: 'pointer' } as any]}
            onPress={() => handleSelectMethod('paypal')}
          >
            <View style={[styles.methodIconContainer, { backgroundColor: '#0070BA20' }]}>
              <Ionicons name="logo-paypal" size={28} color="#0070BA" />
            </View>
            <View style={styles.methodInfo}>
              <Text style={[styles.methodName, selectedMethod === 'paypal' && styles.methodNameSelected]}>
                PayPal
              </Text>
              <Text style={styles.methodDescription}>Pay with PayPal balance or linked accounts</Text>
              <View style={[styles.methodBadge, { backgroundColor: '#0070BA20' }]}>
                <Text style={[styles.methodBadgeText, { color: '#0070BA' }]}>International</Text>
              </View>
            </View>
            {selectedMethod === 'paypal' && (
              <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
            )}
          </TouchableOpacity>

          {/* Manual Transfer Option */}
          <TouchableOpacity
            style={[styles.methodCard, selectedMethod === 'manual' && styles.methodCardSelected, isWeb && { cursor: 'pointer' } as any]}
            onPress={() => handleSelectMethod('manual')}
          >
            <View style={[styles.methodIconContainer, { backgroundColor: COLORS.success + '20' }]}>
              <Ionicons name="receipt" size={28} color={selectedMethod === 'manual' ? COLORS.success : COLORS.success} />
            </View>
            <View style={styles.methodInfo}>
              <Text style={[styles.methodName, selectedMethod === 'manual' && styles.methodNameSelected]}>
                Manual Bank Transfer
              </Text>
              <Text style={styles.methodDescription}>Transfer to our bank account and upload receipt</Text>
              <View style={[styles.methodBadge, { backgroundColor: COLORS.success + '20' }]}>
                <Text style={[styles.methodBadgeText, { color: COLORS.success }]}>1-24 hours</Text>
              </View>
            </View>
            {selectedMethod === 'manual' && (
              <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
            )}
          </TouchableOpacity>

          {/* PayPal/Card Note */}
          {(selectedMethod === 'paypal' || selectedMethod === 'card') && (
            <View style={styles.noteCard}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.noteText}>
                Payments are processed in USD. Your RM {amount} will be converted to approximately USD {(parseFloat(amount || '0') / 4.5).toFixed(2)}.
              </Text>
            </View>
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* Details Step - FPX */}
      {step === 'details' && selectedMethod === 'fpx' && (
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.amountDisplay}>
            <Text style={styles.amountDisplayLabel}>Amount to Pay</Text>
            <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount))}</Text>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.md, marginBottom: SPACING.sm }}>
            <Text style={styles.sectionTitle}>Select Your Bank</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {fpxBanksLoading && <ActivityIndicator size="small" color={COLORS.secondary} />}
              <View style={{ 
                backgroundColor: fpxBanksSource === 'api' ? COLORS.success + '20' : COLORS.warning + '20',
                paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10,
              }}>
                <Text style={{ 
                  fontSize: 10, fontWeight: '600',
                  color: fpxBanksSource === 'api' ? COLORS.success : COLORS.warning,
                }}>
                  {fpxBanksSource === 'api' ? 'LIVE' : 'CACHED'}
                </Text>
              </View>
              <TouchableOpacity onPress={fetchFpxBanks} disabled={fpxBanksLoading}>
                <Ionicons name="refresh" size={16} color={COLORS.textMuted} />
              </TouchableOpacity>
            </View>
          </View>

          {fpxBanksLoading && fpxBanks.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: SPACING.xl * 2 }}>
              <ActivityIndicator size="large" color={COLORS.secondary} />
              <Text style={{ color: COLORS.textSecondary, marginTop: SPACING.md, fontSize: 14 }}>
                Loading FPX banks...
              </Text>
            </View>
          ) : (
            fpxBanks.map((bank) => (
              <TouchableOpacity
                key={bank.code}
                style={[
                  styles.bankOption, 
                  selectedBank?.code === bank.code && styles.bankOptionSelected,
                  !bank.online && { opacity: 0.5 },
                  isWeb && { cursor: bank.online ? 'pointer' : 'not-allowed' } as any,
                ]}
                onPress={() => {
                  if (!bank.online) {
                    showErrorBanner('warning', `${bank.display_name || bank.name} is currently offline. Please select another bank.`, undefined, 4000);
                    return;
                  }
                  handleSelectBank(bank);
                }}
                disabled={!bank.online}
              >
                <View style={styles.bankIconContainer}>
                  {bank.logo_url ? (
                    <Image 
                      source={{ uri: bank.logo_url }} 
                      style={{ width: 28, height: 28, borderRadius: 4 }}
                      resizeMode="contain"
                    />
                  ) : (
                    <Ionicons name="business" size={24} color={selectedBank?.code === bank.code ? COLORS.secondary : COLORS.textSecondary} />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.bankName, selectedBank?.code === bank.code && styles.bankNameSelected]}>
                    {bank.display_name || bank.name}
                  </Text>
                  {!bank.online && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.error }} />
                      <Text style={{ fontSize: 11, color: COLORS.error, fontWeight: '500' }}>Offline</Text>
                    </View>
                  )}
                  {bank.online && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: COLORS.success }} />
                      <Text style={{ fontSize: 11, color: COLORS.success, fontWeight: '500' }}>Online</Text>
                    </View>
                  )}
                </View>
                {selectedBank?.code === bank.code && (
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                )}
              </TouchableOpacity>
            ))
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      )}


      {/* Details Step - Card/PayPal */}
      {step === 'details' && (selectedMethod === 'card' || selectedMethod === 'paypal') && (
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.amountDisplay}>
            <Text style={styles.amountDisplayLabel}>Amount to Pay</Text>
            <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount))}</Text>
            <Text style={styles.amountDisplaySubtext}>≈ USD {(parseFloat(amount || '0') / 4.5).toFixed(2)}</Text>
          </View>

          <View style={styles.paymentInfoCard}>
            <Ionicons name={selectedMethod === 'card' ? 'card' : 'logo-paypal'} size={48} color={selectedMethod === 'card' ? COLORS.info : '#0070BA'} />
            <Text style={styles.paymentInfoTitle}>
              {selectedMethod === 'card' ? 'Credit/Debit Card Payment' : 'PayPal Payment'}
            </Text>
            <Text style={styles.paymentInfoText}>
              You will be redirected to {selectedMethod === 'card' ? 'a secure payment page' : 'PayPal'} to complete your payment.
              {isWeb ? '\n\nA new browser tab will open for payment.' : ''}
            </Text>
          </View>

          <View style={styles.securityInfo}>
            <View style={styles.securityItem}>
              <Ionicons name="shield-checkmark" size={20} color={COLORS.success} />
              <Text style={styles.securityText}>256-bit SSL Encryption</Text>
            </View>
            <View style={styles.securityItem}>
              <Ionicons name="lock-closed" size={20} color={COLORS.success} />
              <Text style={styles.securityText}>Secure Payment Processing</Text>
            </View>
            <View style={styles.securityItem}>
              <Ionicons name="checkmark-circle" size={20} color={COLORS.success} />
              <Text style={styles.securityText}>PCI DSS Compliant</Text>
            </View>
          </View>

          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* Details Step - Manual Transfer */}
      {step === 'details' && selectedMethod === 'manual' && (
        <ContentWrapper {...contentWrapperProps}>
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
            <View style={styles.amountDisplay}>
              <Text style={styles.amountDisplayLabel}>Amount to Transfer</Text>
              <Text style={styles.amountDisplayValue}>{formatCurrency(parseFloat(amount))}</Text>
            </View>

            {/* Bank Account Selection */}
            <Text style={styles.sectionTitle}>Transfer To</Text>
            {platformBanks.map((bank) => (
              <TouchableOpacity
                key={bank.id}
                style={[styles.platformBankCard, selectedPlatformBank?.id === bank.id && styles.platformBankCardSelected]}
                onPress={() => setSelectedPlatformBank(bank)}
              >
                <View style={styles.platformBankInfo}>
                  <Text style={styles.platformBankName}>{bank.bank_name}</Text>
                  <Text style={styles.platformBankAccount}>{bank.account_number}</Text>
                  <Text style={styles.platformBankHolder}>{bank.account_holder}</Text>
                </View>
                {selectedPlatformBank?.id === bank.id && (
                  <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                )}
              </TouchableOpacity>
            ))}

            {/* Transfer Details */}
            <Text style={styles.sectionTitle}>Transfer Details (Optional)</Text>
            
            <Text style={styles.inputLabel}>Your Name (as per bank)</Text>
            <TextInput
              style={[styles.textInput, isWeb && { outlineStyle: 'none' } as any]}
              value={accountHolderName}
              onChangeText={setAccountHolderName}
              placeholder={user?.full_name || "Enter your name"}
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.inputLabel}>Transfer Reference Number</Text>
            <TextInput
              style={[styles.textInput, isWeb && { outlineStyle: 'none' } as any]}
              value={transferReference}
              onChangeText={setTransferReference}
              placeholder="e.g., TRF123456789"
              placeholderTextColor={COLORS.textMuted}
            />

            {/* Receipt Upload */}
            <Text style={styles.sectionTitle}>Upload Receipt *</Text>
            
            {receiptImage ? (
              <View style={styles.receiptPreview}>
                <Image source={{ uri: receiptImage }} style={styles.receiptImage} />
                <TouchableOpacity 
                  style={styles.removeReceiptButton}
                  onPress={() => {
                    setReceiptImage(null);
                    setReceiptFilename(null);
                  }}
                >
                  <Ionicons name="close-circle" size={28} color={COLORS.error} />
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.uploadOptions}>
                <TouchableOpacity style={styles.uploadButton} onPress={handlePickReceipt}>
                  <Ionicons name="images" size={32} color={COLORS.secondary} />
                  <Text style={styles.uploadButtonText}>{isWeb ? 'Choose File' : 'Choose from Gallery'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.uploadButton} onPress={handleTakePhoto}>
                  <Ionicons name="camera" size={32} color={COLORS.secondary} />
                  <Text style={styles.uploadButtonText}>{isWeb ? 'Upload Image' : 'Take Photo'}</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.noteCard}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.noteText}>
                Please ensure your receipt clearly shows the transfer amount, date, and reference number. Your top-up will be credited within 1-24 hours after verification.
              </Text>
            </View>

            <View style={{ height: 120 }} />
          </ScrollView>
        </ContentWrapper>
      )}

      {/* Processing Step */}
      {step === 'processing' && (
        <View style={styles.processingContainer}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.processingTitle}>
            {uploadingReceipt ? 'Uploading Receipt...' : 'Processing Payment'}
          </Text>
          <Text style={styles.processingText}>Please wait while we process your request...</Text>
          <Text style={styles.processingSubtext}>Do not close this screen</Text>
        </View>
      )}

      {/* Verifying Step */}
      {step === 'verifying' && (
        <View style={styles.processingContainer}>
          {verifyStatus === 'completed' ? (
            <View style={[styles.verifyIconCircle, { backgroundColor: COLORS.success }]}>
              <Ionicons name="checkmark" size={40} color="#FFFFFF" />
            </View>
          ) : verifyStatus === 'failed' ? (
            <View style={[styles.verifyIconCircle, { backgroundColor: COLORS.error }]}>
              <Ionicons name="close" size={40} color="#FFFFFF" />
            </View>
          ) : (
            <ActivityIndicator size="large" color={COLORS.secondary} />
          )}
          <Text style={styles.processingTitle}>{verifyMessage}</Text>
          {verifyAttempt > 0 && verifyStatus !== 'completed' && verifyStatus !== 'failed' && (
            <Text style={styles.processingSubtext}>
              Attempt {verifyAttempt} of {POLL_MAX_ATTEMPTS}
            </Text>
          )}
          {currentReference && (
            <View style={[styles.referenceCard, { marginTop: SPACING.lg, width: '80%' }]}>
              <Text style={styles.referenceLabel}>Reference</Text>
              <Text style={styles.referenceValue}>{currentReference}</Text>
            </View>
          )}
          
          {/* Web-specific instructions */}
          {isWeb && verifyStatus !== 'completed' && verifyStatus !== 'failed' && (
            <View style={[styles.noteCard, { marginTop: SPACING.lg, marginHorizontal: SPACING.lg }]}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.noteText}>
                Complete your payment in the new browser tab. This page will automatically update once your payment is confirmed.
              </Text>
            </View>
          )}
          
          {/* Action buttons during verification */}
          <View style={styles.verifyActions}>
            {verifyStatus !== 'completed' && (
              <TouchableOpacity 
                style={styles.verifyActionBtn}
                onPress={() => { stopPolling(); setStep('details'); }}
              >
                <Text style={styles.verifyActionBtnText}>Cancel</Text>
              </TouchableOpacity>
            )}
            {verifyStatus !== 'completed' && verifyStatus !== 'failed' && !loading && (
              <TouchableOpacity 
                style={[styles.verifyActionBtn, styles.verifyActionBtnPrimary]}
                onPress={() => { 
                  if (currentReference) {
                    pollActiveRef.current = false;
                    startPolling(currentReference);
                  }
                }}
              >
                <Ionicons name="refresh" size={16} color={COLORS.primary} />
                <Text style={[styles.verifyActionBtnText, { color: COLORS.primary }]}>Check Again</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}

      {/* Success Step */}
      {step === 'success' && (
        <View style={styles.successContainer}>
          <View style={styles.successIconCircle}>
            <Ionicons name="checkmark" size={60} color="#FFFFFF" />
          </View>
          <Text style={styles.successTitle}>
            {selectedMethod === 'manual' ? 'Transfer Submitted!' : 'Top-up Successful!'}
          </Text>
          <Text style={styles.successAmount}>
            {selectedMethod === 'manual' ? formatCurrency(successAmount) : `+${formatCurrency(successAmount)}`}
          </Text>
          <Text style={styles.successText}>
            {selectedMethod === 'manual' 
              ? 'Your transfer is pending verification. We will credit your wallet within 1-24 hours.'
              : 'has been added to your wallet'
            }
          </Text>
          
          {currentReference && (
            <View style={styles.referenceCard}>
              <Text style={styles.referenceLabel}>Reference Number</Text>
              <Text style={styles.referenceValue}>{currentReference}</Text>
            </View>
          )}

          {selectedMethod !== 'manual' && (
            <View style={styles.newBalanceCard}>
              <Text style={styles.newBalanceLabel}>New Balance</Text>
              <Text style={styles.newBalanceAmount}>{formatCurrency(wallet?.balance || 0)}</Text>
            </View>
          )}

          <TouchableOpacity style={[styles.doneButton, isWeb && { cursor: 'pointer' } as any]} onPress={handleDone}>
            <Text style={styles.doneButtonText}>Done</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Bottom Button */}
      {showBottomButton && (
        <View style={styles.bottomContainer}>
          <TouchableOpacity
            style={[
              styles.continueButton,
              isWeb && { cursor: 'pointer' } as any,
              ((step === 'amount' && (!amount || parseFloat(amount) < 10)) ||
               (step === 'method' && !selectedMethod) ||
               (step === 'details' && selectedMethod === 'fpx' && !selectedBank) ||
               (step === 'details' && selectedMethod === 'manual' && !receiptImage)) &&
              styles.continueButtonDisabled,
            ]}
            onPress={
              step === 'amount' ? handleProceedToMethod :
              step === 'method' ? handleProceedToDetails :
              handleConfirmPayment
            }
            disabled={
              (step === 'amount' && (!amount || parseFloat(amount) < 10)) ||
              (step === 'method' && !selectedMethod) ||
              (step === 'details' && selectedMethod === 'fpx' && !selectedBank) ||
              (step === 'details' && selectedMethod === 'manual' && !receiptImage) ||
              loading
            }
          >
            {loading ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : (
              <>
                <Text style={styles.continueButtonText}>
                  {step === 'amount' ? 'Continue' :
                   step === 'method' ? 'Continue' :
                   selectedMethod === 'manual' ? 'Submit Transfer' :
                   `Pay ${formatCurrency(parseFloat(amount || '0'))}`}
                </Text>
                <Ionicons name="arrow-forward" size={20} color={COLORS.primary} />
              </>
            )}
          </TouchableOpacity>
          
          <View style={styles.secureFooter}>
            <Ionicons name="shield-checkmark" size={16} color={COLORS.success} />
            <Text style={styles.secureFooterText}>Secure Payment</Text>
          </View>
        </View>
      )}

      {/* Pending Transfers Modal */}
      <Modal
        visible={showPendingModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowPendingModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.pendingModal}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pending Transfers</Text>
              <TouchableOpacity onPress={() => setShowPendingModal(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            
            <ScrollView style={styles.pendingList}>
              {pendingTransfers.map((transfer) => (
                <View key={transfer.id} style={styles.pendingItem}>
                  <View style={styles.pendingItemHeader}>
                    <Text style={styles.pendingItemAmount}>{formatCurrency(transfer.amount)}</Text>
                    <View style={[styles.pendingItemStatus, { backgroundColor: getStatusColor(transfer.status) + '20' }]}>
                      <Text style={[styles.pendingItemStatusText, { color: getStatusColor(transfer.status) }]}>
                        {transfer.status.charAt(0).toUpperCase() + transfer.status.slice(1)}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.pendingItemBank}>{transfer.bank_name}</Text>
                  <Text style={styles.pendingItemDate}>{formatDate(transfer.created_at)}</Text>
                </View>
              ))}
              {pendingTransfers.length === 0 && (
                <View style={styles.emptyPending}>
                  <Ionicons name="checkmark-circle" size={48} color={COLORS.success} />
                  <Text style={styles.emptyPendingText}>No pending transfers</Text>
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
  headerTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warning + '20',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
    gap: 4,
  },
  pendingBadgeText: {
    color: COLORS.warning,
    fontSize: 12,
    fontWeight: '600',
  },
  // Error/Status Banner
  errorBanner: {
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderWidth: 1,
  },
  errorBannerError: {
    backgroundColor: COLORS.error + '10',
    borderColor: COLORS.error + '30',
  },
  errorBannerWarning: {
    backgroundColor: '#FEF3C7',
    borderColor: '#F59E0B40',
  },
  errorBannerInfo: {
    backgroundColor: COLORS.info + '10',
    borderColor: COLORS.info + '30',
  },
  errorBannerContent: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  errorBannerClose: {
    padding: 2,
  },
  errorBannerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: SPACING.sm,
    gap: SPACING.sm,
  },
  errorBannerActionBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  errorBannerActionBtnPrimary: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  errorBannerActionText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text,
  },
  errorBannerActionTextPrimary: {
    color: COLORS.primary,
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    gap: SPACING.xs,
  },
  stepDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: COLORS.border,
  },
  stepDotActive: {
    backgroundColor: COLORS.secondary,
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  stepLine: {
    width: 40,
    height: 2,
    backgroundColor: COLORS.border,
  },
  content: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  balanceCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  balanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: 4,
  },
  balanceAmount: {
    color: COLORS.text,
    fontSize: 32,
    fontWeight: '700',
  },
  sectionTitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
    marginTop: SPACING.md,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  currencySymbol: {
    color: COLORS.textSecondary,
    fontSize: 32,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  amountInput: {
    color: COLORS.text,
    fontSize: 48,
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
    width: '31%',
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
  summaryCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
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
    fontSize: 20,
    fontWeight: '700',
  },
  amountDisplay: {
    backgroundColor: COLORS.primary,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  amountDisplayLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  amountDisplayValue: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
  },
  amountDisplaySubtext: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: 4,
  },
  methodCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  methodCardSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  methodIconContainer: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  methodInfo: {
    flex: 1,
  },
  methodName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  methodNameSelected: {
    color: COLORS.secondary,
  },
  methodDescription: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginBottom: 6,
  },
  methodBadge: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.secondary + '20',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  methodBadgeText: {
    color: COLORS.secondary,
    fontSize: 11,
    fontWeight: '600',
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.info + '15',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.md,
    gap: SPACING.sm,
  },
  noteText: {
    flex: 1,
    color: COLORS.info,
    fontSize: 13,
    lineHeight: 18,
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
  paymentInfoCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  paymentInfoTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  paymentInfoText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
  },
  securityInfo: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  securityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  securityText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  platformBankCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.sm,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  platformBankCardSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  platformBankInfo: {
    flex: 1,
  },
  platformBankName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  platformBankAccount: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: 1,
  },
  platformBankHolder: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginBottom: SPACING.xs,
    marginTop: SPACING.sm,
  },
  textInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
  },
  uploadOptions: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  uploadButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.border,
    borderStyle: 'dashed',
  },
  uploadButtonText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: SPACING.sm,
    textAlign: 'center',
  },
  receiptPreview: {
    position: 'relative',
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
  },
  receiptImage: {
    width: '100%',
    height: 200,
    borderRadius: BORDER_RADIUS.lg,
  },
  removeReceiptButton: {
    position: 'absolute',
    top: SPACING.sm,
    right: SPACING.sm,
    backgroundColor: COLORS.background,
    borderRadius: 14,
  },
  processingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  processingTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '600',
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
    textAlign: 'center',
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
  verifyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  verifyActions: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.xl,
  },
  verifyActionBtn: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  verifyActionBtnPrimary: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  verifyActionBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  successIconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.lg,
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
  },
  successText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
    paddingHorizontal: SPACING.lg,
  },
  referenceCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    width: '100%',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  referenceLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  referenceValue: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  newBalanceCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    width: '100%',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  newBalanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  newBalanceAmount: {
    color: COLORS.secondary,
    fontSize: 32,
    fontWeight: '700',
  },
  doneButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl * 2,
  },
  doneButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  bottomContainer: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  continueButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  continueButtonDisabled: {
    backgroundColor: COLORS.border,
  },
  continueButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  secureFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.md,
    gap: SPACING.xs,
  },
  secureFooterText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  pendingModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: SCREEN_HEIGHT * 0.7,
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: SPACING.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  pendingList: {
    padding: SPACING.lg,
  },
  pendingItem: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  pendingItemHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  pendingItemAmount: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  pendingItemStatus: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  pendingItemStatusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  pendingItemBank: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: 4,
  },
  pendingItemDate: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  emptyPending: {
    alignItems: 'center',
    padding: SPACING.xl,
  },
  emptyPendingText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    marginTop: SPACING.md,
  },
});
