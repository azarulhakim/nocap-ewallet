// =============================================================================
// RAUDHAHPAY PAYMENT GATEWAY CONFIGURATION - API v2.0
// =============================================================================
// 
// RaudhahPay is a Malaysian payment gateway supporting FPX, Credit/Debit cards.
// API v2.0 Documentation: https://api.raudhahpay.com/docs/2.0/overview
//
// API v2.0 INTEGRATION:
// - Login:           POST /api/v2/login
// - Collections:     GET/POST /api/v2/collections
// - Create Bill:     POST /api/v2/collections/{code}/bills
// - Get Bill:        GET  /api/v2/collections/{code}/bills/{bill_no}
// - Get Transactions:GET  /api/v2/collections/{code}/bills/{bill_no}/transactions
// - Quick Pay:       POST /api/v2/quick-pays
// - Payment Methods: GET  /api/v2/payment-methods
// - Auth: Bearer Token (from /api/v2/login or RAUDHAHPAY_API_KEY)
// - Webhook Signature: HMAC-SHA256(bill_code|order_id|status_id, secret_key)
// - Sandbox: Set RAUDHAHPAY_SANDBOX=true to use stg-api.raudhahpay.com
//
// SETUP INSTRUCTIONS:
// 1. Register at https://www.raudhahpay.com (Production) or https://stg.raudhahpay.com (Sandbox)
// 2. Get your API Key and Signature Key from the RaudhahPay dashboard
// 3. Create a Collection in RaudhahPay to group your payments
// 4. Set the following Supabase secrets:
//    supabase secrets set RAUDHAHPAY_API_KEY=your_api_key
//    supabase secrets set RAUDHAHPAY_SECRET_KEY=your_signature_key  
//    supabase secrets set RAUDHAHPAY_COLLECTION_CODE=your_collection_code
//    supabase secrets set RAUDHAHPAY_MERCHANT_ID=your_organization_id
//    supabase secrets set RAUDHAHPAY_SANDBOX=true  (for testing)
//    (Optional) supabase secrets set RAUDHAHPAY_EMAIL=your_login_email
//    (Optional) supabase secrets set RAUDHAHPAY_PASSWORD=your_login_password
// 5. Deploy the raudhahpay-topup edge function:
//    supabase functions deploy raudhahpay-topup
// =============================================================================

import { Platform } from 'react-native';
import { APP_URL } from './constants';

const isWeb = Platform.OS === 'web';

// =============================================================================
// RAUDHAHPAY API v2.0 ENDPOINTS
// =============================================================================

export const RAUDHAHPAY_CONFIG = {
  // API Version
  apiVersion: '2.0',
  
  // API Base URLs
  productionApiUrl: 'https://api.raudhahpay.com',
  sandboxApiUrl: 'https://stg-api.raudhahpay.com',
  
  // Dashboard URLs (for registration/management)
  productionDashboard: 'https://www.raudhahpay.com',
  sandboxDashboard: 'https://stg.raudhahpay.com',
  sandboxRegister: 'https://stg.raudhahpay.com/user/register',
  
  // API Documentation
  apiDocs: 'https://api.raudhahpay.com/docs/2.0/overview',
  apiDocsBill: 'https://api.raudhahpay.com/docs/2.0/bill',
  apiDocsCollection: 'https://api.raudhahpay.com/docs/2.0/collection',
  apiDocsQuickPay: 'https://api.raudhahpay.com/docs/2.0/quickpay',
  apiDocsErrors: 'https://api.raudhahpay.com/docs/2.0/errors',
  apiDocsPaymentMethods: 'https://api.raudhahpay.com/docs/2.0/payment-methods',
  apiDocsLogin: 'https://api.raudhahpay.com/docs/2.0/login',
  apiDocsBillTransaction: 'https://api.raudhahpay.com/docs/2.0/bill_transaction',
  
  // API v2.0 Endpoints (relative to base URL)
  endpoints: {
    login: '/api/v2/login',
    collections: '/api/v2/collections',
    createCollection: '/api/v2/collections',
    getCollection: '/api/v2/collections/{collection_code}',
    updateCollection: '/api/v2/collections/{collection_id}',
    createBill: '/api/v2/collections/{collection_code}/bills',
    getBill: '/api/v2/collections/{collection_code}/bills/{bill_no}',
    updateBill: '/api/v2/collections/{collection_code}/bills/{bill_no}',
    getBills: '/api/v2/collections/{collection_code}/bills',
    getTransactions: '/api/v2/collections/{collection_code}/bills/{bill_no}/transactions',
    getTransaction: '/api/v2/collections/{collection_code}/bills/{bill_no}/transactions/{ref_id}',
    quickPays: '/api/v2/quick-pays',
    paymentMethods: '/api/v2/payment-methods',
  },
  
  // Supabase Edge Function
  edgeFunctionName: 'raudhahpay-topup',
  webhookFunctionName: 'raudhahpay-webhook',
  
  // Webhook Signature
  signatureAlgorithm: 'HMAC-SHA256',
  signatureFormat: 'bill_code|order_id|status_id',

  // Required Headers for v2.0
  requiredHeaders: {
    'Accept': 'application/json',
    'Content-Type': 'application/json',
    'Authorization': 'Bearer {ACCESS-TOKEN}',
  },

  // Required Supabase Secrets
  requiredSecrets: [
    {
      key: 'RAUDHAHPAY_API_KEY',
      description: 'API Key / Bearer Token from RaudhahPay Dashboard',
      required: true,
    },
    {
      key: 'RAUDHAHPAY_SECRET_KEY', 
      description: 'Signature/Secret Key for webhook verification',
      required: true,
    },
    {
      key: 'RAUDHAHPAY_COLLECTION_CODE',
      description: 'Collection Code to group bills under',
      required: true,
    },
    {
      key: 'RAUDHAHPAY_MERCHANT_ID',
      description: 'Organization/Merchant ID for v2 API (used in customer & product objects)',
      required: true,
    },
    {
      key: 'RAUDHAHPAY_SANDBOX',
      description: 'Set to "true" for sandbox/testing mode',
      required: false,
    },
    {
      key: 'RAUDHAHPAY_EMAIL',
      description: 'Login email for v2 token-based auth (optional, falls back to API key)',
      required: false,
    },
    {
      key: 'RAUDHAHPAY_PASSWORD',
      description: 'Login password for v2 token-based auth (optional)',
      required: false,
    },
  ],
  
  // v2.0 Transaction Status Codes
  statusCodes: {
    '0': 'created_by_api',
    '1': 'created',
    '2': 'pending', 
    '3': 'failed',
    '4': 'success',   // Paid successfully
    '5': 'unknown',
    '6': 'not_found',
  } as Record<string, string>,

  // v2.0 HTTP Error Codes
  httpErrors: {
    200: 'OK - Everything worked as expected',
    400: 'Bad Request - Missing required parameter',
    401: 'Unauthorized - Invalid API key/token',
    402: 'Request Failed - Valid parameters but request failed',
    403: 'Forbidden - Insufficient permissions',
    404: 'Not Found - Resource does not exist',
    409: 'Conflict - Duplicate request',
    429: 'Too Many Requests - Rate limited',
    500: 'Server Error - RaudhahPay internal error',
  } as Record<number, string>,
  
  // Supported Payment Methods
  paymentMethods: ['fpx', 'card'] as const,
  
  // Minimum/Maximum amounts (in MYR)
  minAmount: 1.00,
  maxAmount: 30000.00,

  // v2.0 Bill Required Fields
  billRequiredFields: ['due', 'ref1', 'ref2', 'currency', 'customer', 'product'],
  
  // v2.0 Customer Required Fields
  customerRequiredFields: ['acc_no', 'first_name', 'last_name', 'address', 'email', 'mobile', 'organization_id'],
  
  // v2.0 Product Required Fields
  productRequiredFields: ['title', 'price', 'quantity', 'organization_id'],

  // v2.0 Quick Pay Required Fields
  quickPayRequiredFields: ['title', 'collection_id', 'email', 'mobile', 'currency', 'amount'],
};

// =============================================================================
// CALLBACK URL CONSTRUCTION
// =============================================================================

/**
 * Constructs the callback URL for RaudhahPay payment redirects.
 * On web: uses the current origin (works in dev and production)
 * On mobile: uses the production APP_URL
 */
export function getCallbackUrl(): string {
  let baseUrl = APP_URL;
  
  if (isWeb && typeof window !== 'undefined' && window.location?.origin) {
    baseUrl = window.location.origin;
  }
  
  return `${baseUrl}/member/payment-callback`;
}

/**
 * Constructs the webhook URL for RaudhahPay server-to-server callbacks.
 * This should point to the Supabase edge function.
 */
export function getWebhookUrl(supabaseUrl: string): string {
  return `${supabaseUrl}/functions/v1/${RAUDHAHPAY_CONFIG.webhookFunctionName}`;
}

// =============================================================================
// PAYMENT STATUS HELPERS
// =============================================================================

/**
 * Maps RaudhahPay v2.0 status code to human-readable status
 */
export function mapRaudhahPayStatus(statusCode: string | number): string {
  return RAUDHAHPAY_CONFIG.statusCodes[String(statusCode)] || 'unknown';
}

/**
 * Checks if a RaudhahPay status code indicates successful payment (v2: status 4)
 */
export function isPaymentSuccessful(statusCode: string | number): boolean {
  return String(statusCode) === '4';
}

/**
 * Checks if a RaudhahPay status code indicates the payment is still pending
 * v2: 0=CREATED_BY_API, 1=CREATED, 2=PENDING
 */
export function isPaymentPending(statusCode: string | number): boolean {
  const s = String(statusCode);
  return s === '0' || s === '1' || s === '2';
}

/**
 * Checks if a RaudhahPay status code indicates the payment failed
 * v2: 3=FAILED, 5=UNKNOWN, 6=NOT_FOUND
 */
export function isPaymentFailed(statusCode: string | number): boolean {
  const s = String(statusCode);
  return s === '3' || s === '5' || s === '6';
}

// =============================================================================
// REDIRECT PARAMETER PARSING
// =============================================================================

export interface RaudhahPayRedirectParams {
  billcode?: string;
  orderId?: string;
  statusId?: string;
  transactionId?: string;
  message?: string;
  hash?: string;
  reference?: string;
  amount?: string;
}

export function parseRedirectParams(): RaudhahPayRedirectParams {
  if (!isWeb || typeof window === 'undefined') {
    return {};
  }
  
  const urlParams = new URLSearchParams(window.location.search);
  
  return {
    billcode: urlParams.get('billcode') || urlParams.get('bill_code') || urlParams.get('bill_no') || undefined,
    orderId: urlParams.get('order_id') || urlParams.get('orderId') || undefined,
    statusId: urlParams.get('status_id') || urlParams.get('statusId') || urlParams.get('status') || undefined,
    transactionId: urlParams.get('transaction_id') || urlParams.get('transactionId') || urlParams.get('ref_id') || undefined,
    message: urlParams.get('msg') || urlParams.get('message') || undefined,
    hash: urlParams.get('hash') || urlParams.get('checksum') || urlParams.get('signature') || undefined,
    reference: urlParams.get('ref') || urlParams.get('reference') || urlParams.get('ref1') || undefined,
    amount: urlParams.get('amount') || undefined,
  };
}

// =============================================================================
// COMPREHENSIVE PARAMETER VALIDATION
// =============================================================================

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * Validates bill creation parameters before sending to RaudhahPay API v2.0
 */
export function validateBillParams(params: {
  amount?: number;
  email?: string;
  name?: string;
  phone?: string;
  userId?: string;
}): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Amount validation
  if (!params.amount || isNaN(params.amount)) {
    errors.push('Amount is required and must be a valid number');
  } else {
    if (params.amount < RAUDHAHPAY_CONFIG.minAmount) {
      errors.push(`Amount must be at least RM ${RAUDHAHPAY_CONFIG.minAmount.toFixed(2)}`);
    }
    if (params.amount > RAUDHAHPAY_CONFIG.maxAmount) {
      errors.push(`Amount cannot exceed RM ${RAUDHAHPAY_CONFIG.maxAmount.toFixed(2)}`);
    }
    const decimalStr = String(params.amount);
    if (decimalStr.includes('.') && decimalStr.split('.')[1].length > 2) {
      warnings.push('Amount has more than 2 decimal places - will be rounded');
    }
  }

  // Email validation
  if (!params.email) {
    errors.push('Customer email is required');
  } else {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(params.email)) {
      errors.push('Invalid email format');
    }
  }

  // Name validation
  if (!params.name || params.name.trim().length < 2) {
    errors.push('Customer name is required (minimum 2 characters)');
  } else if (params.name.length > 100) {
    warnings.push('Customer name exceeds 100 characters - may be truncated');
  }

  // Phone validation (Malaysian format)
  if (!params.phone) {
    warnings.push('Customer phone is recommended');
  } else {
    const cleanPhone = params.phone.replace(/[\s\-\(\)]/g, '');
    if (!/^(\+?60|0)[1-9]\d{7,9}$/.test(cleanPhone)) {
      warnings.push('Phone number may not be in valid Malaysian format (e.g., 60123456789)');
    }
  }

  // User ID validation
  if (!params.userId) {
    errors.push('User ID is required for wallet crediting');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates callback/webhook URL configuration
 */
export function validateUrlConfig(supabaseUrl: string): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const callbackUrl = getCallbackUrl();
  const webhookUrl = getWebhookUrl(supabaseUrl);

  if (!callbackUrl) {
    errors.push('Callback URL is not configured');
  } else {
    if (!callbackUrl.startsWith('https://')) {
      if (callbackUrl.startsWith('http://localhost') || callbackUrl.startsWith('http://192.168')) {
        warnings.push('Callback URL uses HTTP (development mode). RaudhahPay requires HTTPS in production.');
      } else {
        errors.push('Callback URL must use HTTPS for production');
      }
    }
    if (!callbackUrl.includes('/member/payment-callback')) {
      warnings.push('Callback URL should point to /member/payment-callback');
    }
  }

  if (!webhookUrl) {
    errors.push('Webhook URL is not configured');
  } else {
    if (!webhookUrl.startsWith('https://')) {
      errors.push('Webhook URL must use HTTPS');
    }
    if (!webhookUrl.includes('supabase.co') && !webhookUrl.includes('supabase.in')) {
      warnings.push('Webhook URL does not appear to point to Supabase');
    }
    if (!webhookUrl.includes('/functions/v1/')) {
      warnings.push('Webhook URL should point to a Supabase edge function');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

/**
 * Validates the security configuration
 */
export function validateSecurityConfig(): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (isWeb && typeof window !== 'undefined') {
    if (window.location.protocol !== 'https:' && !window.location.hostname.includes('localhost')) {
      errors.push('Application is not served over HTTPS. All payment data must be transmitted securely.');
    }
  }

  const callbackUrl = getCallbackUrl();
  if (callbackUrl && !callbackUrl.startsWith('https://') && !callbackUrl.includes('localhost')) {
    warnings.push('Callback URL should use HTTPS for secure data transmission');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

// =============================================================================
// DIAGNOSTIC INFORMATION
// =============================================================================

export interface RaudhahPayDiagnostics {
  callbackUrl: string;
  platform: string;
  isWeb: boolean;
  currentOrigin: string | null;
  appUrl: string;
  apiVersion: string;
  edgeFunctionName: string;
  webhookFunctionName: string;
  requiredSecrets: typeof RAUDHAHPAY_CONFIG.requiredSecrets;
  setupSteps: string[];
}

export function getDiagnostics(): RaudhahPayDiagnostics {
  return {
    callbackUrl: getCallbackUrl(),
    platform: Platform.OS,
    isWeb,
    currentOrigin: isWeb && typeof window !== 'undefined' ? window.location?.origin || null : null,
    appUrl: APP_URL,
    apiVersion: RAUDHAHPAY_CONFIG.apiVersion,
    edgeFunctionName: RAUDHAHPAY_CONFIG.edgeFunctionName,
    webhookFunctionName: RAUDHAHPAY_CONFIG.webhookFunctionName,
    requiredSecrets: RAUDHAHPAY_CONFIG.requiredSecrets,
    setupSteps: [
      '1. Register at RaudhahPay (production or sandbox)',
      '2. Get API Key and Signature Key from dashboard',
      '3. Note your Organization/Merchant ID from dashboard',
      '4. Create a Collection for your payments',
      '5. Set Supabase secrets: RAUDHAHPAY_API_KEY, RAUDHAHPAY_SECRET_KEY, RAUDHAHPAY_COLLECTION_CODE, RAUDHAHPAY_MERCHANT_ID',
      '6. (Optional) Set RAUDHAHPAY_EMAIL and RAUDHAHPAY_PASSWORD for v2 token auth',
      '7. Deploy edge function: supabase functions deploy raudhahpay-topup',
      `8. Set webhook URL in RaudhahPay collection to your edge function URL`,
      `9. Set redirect URL in RaudhahPay collection to: ${getCallbackUrl()}`,
      '10. Test with sandbox mode first (set RAUDHAHPAY_SANDBOX=true)',
      '11. Switch to production when ready',
    ],
  };
}

// =============================================================================
// EDGE FUNCTION ACTION TYPES
// =============================================================================

/**
 * Actions supported by the raudhahpay-topup edge function (v2.0)
 */
export const TOPUP_ACTIONS = {
  // Core Payment
  CREATE_BILL: 'create-bill',
  POLL_VERIFY: 'poll-verify',
  VERIFY_PENDING: 'verify-pending-topups',
  WEBHOOK: 'webhook',
  MANUAL_VERIFY: 'manual-verify',
  REDIRECT_CALLBACK: 'redirect-callback',
  CHECK_STATUS: 'check-status',
  
  // v2 API
  LOGIN: 'login',
  GET_COLLECTIONS: 'get-collections',
  GET_COLLECTION_DETAILS: 'get-collection-details',
  UPDATE_COLLECTION_WEBHOOK: 'update-collection-webhook',
  GET_PAYMENT_METHODS: 'get-payment-methods',
  GET_BILL: 'get-bill',
  GET_BILL_TRANSACTIONS: 'get-bill-transactions',
  
  // Admin
  GET_USER_TOPUPS: 'get-user-topups',
  ADMIN_TOPUP_REPORT: 'admin-topup-report',
  CLEANUP_TOPUPS: 'cleanup-topups',
  DIAGNOSE_API: 'diagnose-api',
  
  // Testing
  SIMULATE_SUCCESS: 'simulate-success',
  SIMULATE_WEBHOOK: 'simulate-webhook',
  TEST_SINGLE_FORMAT: 'test-single-format',
} as const;

// =============================================================================
// ERROR CLASSIFICATION
// =============================================================================

export interface ClassifiedError {
  type: 'gateway_unavailable' | 'api_key_invalid' | 'network_error' | 'payment_failed' | 'configuration_error' | 'rate_limited' | 'unknown';
  message: string;
  userMessage: string;
  canRetry: boolean;
  canSimulate: boolean;
  suggestedAction: string;
}

/**
 * Classifies an error from the RaudhahPay integration to provide
 * better user feedback and suggested actions.
 */
export function classifyError(error: Error | string): ClassifiedError {
  const errorMsg = typeof error === 'string' ? error : error.message || '';
  
  // Gateway not deployed
  if (errorMsg.includes('not deployed') || errorMsg.includes('unavailable') || errorMsg.includes('HTML')) {
    return {
      type: 'gateway_unavailable',
      message: errorMsg,
      userMessage: 'The payment gateway is currently unavailable. Please try again later or use manual bank transfer.',
      canRetry: true,
      canSimulate: true,
      suggestedAction: 'Deploy the raudhahpay-topup edge function or try manual transfer.',
    };
  }
  
  // API key / auth issues (v2: 401, 403)
  if (errorMsg.includes('Invalid API key') || errorMsg.includes('Unauthorized') || errorMsg.includes('401') || errorMsg.includes('403') || errorMsg.includes('Forbidden')) {
    return {
      type: 'api_key_invalid',
      message: errorMsg,
      userMessage: 'Payment gateway authentication failed. Please contact support.',
      canRetry: false,
      canSimulate: true,
      suggestedAction: 'Check RAUDHAHPAY_API_KEY secret or use login action to refresh token.',
    };
  }
  
  // Rate limiting (v2: 429)
  if (errorMsg.includes('429') || errorMsg.includes('Too Many Requests') || errorMsg.includes('rate limit')) {
    return {
      type: 'rate_limited',
      message: errorMsg,
      userMessage: 'Too many requests. Please wait a moment and try again.',
      canRetry: true,
      canSimulate: false,
      suggestedAction: 'Implement exponential backoff for API requests.',
    };
  }
  
  // Network errors
  if (errorMsg.includes('fetch') || errorMsg.includes('network') || errorMsg.includes('timeout') || 
      errorMsg.includes('Failed to fetch') || errorMsg.includes('Network request failed') ||
      errorMsg.includes('FunctionsFetchError') || errorMsg.includes('RelayError')) {
    return {
      type: 'network_error',
      message: errorMsg,
      userMessage: 'Unable to connect to the payment gateway. Please check your internet connection and try again.',
      canRetry: true,
      canSimulate: true,
      suggestedAction: 'Check internet connection and Supabase service status.',
    };
  }
  
  // Configuration errors
  if (errorMsg.includes('not configured') || errorMsg.includes('mock') || errorMsg.includes('collection') || errorMsg.includes('organization_id')) {
    return {
      type: 'configuration_error',
      message: errorMsg,
      userMessage: 'The payment gateway is not fully configured. Please contact the administrator.',
      canRetry: false,
      canSimulate: true,
      suggestedAction: 'Set RAUDHAHPAY_API_KEY, RAUDHAHPAY_SECRET_KEY, RAUDHAHPAY_COLLECTION_CODE, and RAUDHAHPAY_MERCHANT_ID secrets.',
    };
  }
  
  // Payment-specific failures
  if (errorMsg.includes('payment') || errorMsg.includes('bill') || errorMsg.includes('declined')) {
    return {
      type: 'payment_failed',
      message: errorMsg,
      userMessage: 'Your payment could not be processed. Please try again or use a different payment method.',
      canRetry: true,
      canSimulate: false,
      suggestedAction: 'Try a different bank or payment method.',
    };
  }
  
  // Unknown
  return {
    type: 'unknown',
    message: errorMsg,
    userMessage: 'An unexpected error occurred. Please try again.',
    canRetry: true,
    canSimulate: false,
    suggestedAction: 'Check the error logs for more details.',
  };
}

// =============================================================================
// VERIFICATION CHECKLIST TYPES
// =============================================================================

export interface VerificationCheck {
  id: string;
  category: string;
  name: string;
  description: string;
  status: 'idle' | 'checking' | 'pass' | 'fail' | 'warning' | 'info';
  message: string;
  details?: string;
  fixAction?: string;
  fixCommand?: string;
  duration?: number;
}

export const VERIFICATION_CATEGORIES = {
  CREDENTIALS: 'Credentials & Environment',
  ENDPOINTS: 'API v2.0 Endpoints',
  FLOW: 'Payment Flow',
  SECURITY: 'Security & Compliance',
  LOGGING: 'Logging & Monitoring',
  UX: 'User Experience',
  DATABASE: 'Database & Tables',
} as const;

/**
 * Returns the initial verification checklist with all checks for v2.0
 */
export function getVerificationChecklist(): VerificationCheck[] {
  return [
    // Credentials & Environment
    {
      id: 'edge_deployed', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'Edge Function Deployed', description: 'Verify raudhahpay-topup edge function is deployed and reachable',
      status: 'idle', message: '',
    },
    {
      id: 'api_key', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'API Key / Token', description: 'Verify RAUDHAHPAY_API_KEY or email/password login is configured',
      status: 'idle', message: '',
      fixCommand: 'supabase secrets set RAUDHAHPAY_API_KEY=your_api_key',
    },
    {
      id: 'secret_key', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'Secret Key Configured', description: 'Verify RAUDHAHPAY_SECRET_KEY is set for webhook signature verification',
      status: 'idle', message: '',
      fixCommand: 'supabase secrets set RAUDHAHPAY_SECRET_KEY=your_secret_key',
    },
    {
      id: 'collection_code', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'Collection Code Set', description: 'Verify RAUDHAHPAY_COLLECTION_CODE is configured',
      status: 'idle', message: '',
      fixCommand: 'supabase secrets set RAUDHAHPAY_COLLECTION_CODE=your_code',
    },
    {
      id: 'merchant_id', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'Merchant/Org ID', description: 'Verify RAUDHAHPAY_MERCHANT_ID (organization_id) is set for v2 API',
      status: 'idle', message: '',
      fixCommand: 'supabase secrets set RAUDHAHPAY_MERCHANT_ID=your_org_id',
    },
    {
      id: 'environment', category: VERIFICATION_CATEGORIES.CREDENTIALS,
      name: 'Environment Mode', description: 'Check if sandbox or production mode is active',
      status: 'idle', message: '',
    },
    // API v2.0 Endpoints
    {
      id: 'create_bill_api', category: VERIFICATION_CATEGORIES.ENDPOINTS,
      name: 'Create Bill (v2)', description: 'Test POST /api/v2/collections/{code}/bills endpoint',
      status: 'idle', message: '',
    },
    {
      id: 'get_bill_api', category: VERIFICATION_CATEGORIES.ENDPOINTS,
      name: 'Get Bill (v2)', description: 'Test GET /api/v2/collections/{code}/bills/{bill_no} endpoint',
      status: 'idle', message: '',
    },
    // Payment Flow
    {
      id: 'callback_url', category: VERIFICATION_CATEGORIES.FLOW,
      name: 'Callback URL', description: 'Verify redirect URL for post-payment return (set on collection)',
      status: 'idle', message: '',
    },
    {
      id: 'webhook_url', category: VERIFICATION_CATEGORIES.FLOW,
      name: 'Webhook URL', description: 'Verify server-to-server webhook endpoint (set on collection)',
      status: 'idle', message: '',
    },
    {
      id: 'redirect_logic', category: VERIFICATION_CATEGORIES.FLOW,
      name: 'Redirect Logic', description: 'Verify payment-callback page handles redirect parameters',
      status: 'idle', message: '',
    },
    // Security
    {
      id: 'https_check', category: VERIFICATION_CATEGORIES.SECURITY,
      name: 'HTTPS Enabled', description: 'Verify all data is transmitted over HTTPS',
      status: 'idle', message: '',
    },
    {
      id: 'signature_verify', category: VERIFICATION_CATEGORIES.SECURITY,
      name: 'Webhook Signature', description: 'Verify HMAC SHA256 signature verification is working',
      status: 'idle', message: '',
    },
    {
      id: 'data_validation', category: VERIFICATION_CATEGORIES.SECURITY,
      name: 'Data Validation', description: 'Verify input parameters are validated before API calls',
      status: 'idle', message: '',
    },
    // Logging
    {
      id: 'webhook_logging', category: VERIFICATION_CATEGORIES.LOGGING,
      name: 'Webhook Event Logging', description: 'Verify webhook_events table exists and is accessible',
      status: 'idle', message: '',
    },
    {
      id: 'topup_logging', category: VERIFICATION_CATEGORIES.LOGGING,
      name: 'Top-Up Request Logging', description: 'Verify topup_requests table exists and is accessible',
      status: 'idle', message: '',
    },
    {
      id: 'transaction_logging', category: VERIFICATION_CATEGORIES.LOGGING,
      name: 'Transaction Logging', description: 'Verify transactions table records top-up transactions',
      status: 'idle', message: '',
    },
    // Database
    {
      id: 'wallets_table', category: VERIFICATION_CATEGORIES.DATABASE,
      name: 'Wallets Table', description: 'Verify wallets table exists and supports balance updates',
      status: 'idle', message: '',
    },
    // UX
    {
      id: 'user_feedback', category: VERIFICATION_CATEGORIES.UX,
      name: 'User Feedback', description: 'Verify clear success/error messages are shown to users',
      status: 'idle', message: '',
    },
    {
      id: 'polling_config', category: VERIFICATION_CATEGORIES.UX,
      name: 'Payment Polling', description: 'Verify payment status polling is configured correctly',
      status: 'idle', message: '',
    },
  ];
}

export default RAUDHAHPAY_CONFIG;
