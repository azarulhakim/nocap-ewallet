// =============================================================================
// NOCAP E-WALLET - APPLICATION CONSTANTS
// =============================================================================

// =============================================================================
// DOMAIN & URL CONFIGURATION
// =============================================================================

export const APP_DOMAIN = 'nocap.life';

export const APP_URL = `https://${APP_DOMAIN}`;
export const APP_SCHEME = 'nocap';

// Deep link URLs
export const DEEP_LINK_PREFIXES = [
  `${APP_SCHEME}://`,
  `https://${APP_DOMAIN}`,
  `https://www.${APP_DOMAIN}`,
];

// =============================================================================
// APP INFORMATION
// =============================================================================

export const APP_NAME = 'Nocap';
export const APP_VERSION = '1.0.0';
export const APP_BUNDLE_ID = {
  ios: 'life.nocap.ewallet',
  android: 'life.nocap.ewallet',
};


// =============================================================================
// COLORS - BLACK PRIMARY / YELLOW SECONDARY
// =============================================================================

export const COLORS = {
  // Primary colors (Black)
  primary: '#0A0A0A',
  primaryDark: '#000000',
  primaryLight: '#1A1A1A',
  
  // Secondary colors (Yellow/Gold)
  secondary: '#F5C518',
  secondaryDark: '#D4A017',
  secondaryLight: '#FFD84D',
  
  // Accent colors
  accent: '#F5C518',
  accentDark: '#D4A017',
  accentLight: '#FFD84D',
  
  // Status colors
  success: '#22C55E',
  warning: '#F59E0B',
  error: '#EF4444',
  info: '#3B82F6',
  
  // Neutral colors
  white: '#FFFFFF',
  black: '#000000',
  gray: {
    50: '#18181B',
    100: '#1C1C1F',
    200: '#27272A',
    300: '#3F3F46',
    400: '#52525B',
    500: '#71717A',
    600: '#A1A1AA',
    700: '#D4D4D8',
    800: '#E4E4E7',
    900: '#F4F4F5',
  },
  
  // Background colors
  background: '#0A0A0A',
  backgroundDark: '#000000',
  surface: '#141414',
  surfaceDark: '#0A0A0A',
  
  // Card color
  card: '#141414',
  
  // Text colors
  text: '#FAFAFA',
  textSecondary: '#A1A1AA',
  textLight: '#71717A',
  textMuted: '#52525B',
  textDark: '#FAFAFA',
  
  // Border colors
  border: '#27272A',
  borderDark: '#1C1C1F',
  
  // Gradient colors
  gradientStart: '#0A0A0A',
  gradientEnd: '#1A1A1A',
};

// =============================================================================
// TYPOGRAPHY
// =============================================================================

export const FONTS = {
  regular: 'System',
  medium: 'System',
  bold: 'System',
  sizes: {
    xs: 10,
    sm: 12,
    base: 14,
    md: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
  },
  lineHeights: {
    tight: 1.2,
    normal: 1.5,
    relaxed: 1.75,
  },
};

// =============================================================================
// SPACING
// =============================================================================

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 20,
  xl: 24,
  '2xl': 32,
  '3xl': 40,
  '4xl': 48,
};

// =============================================================================
// BORDER RADIUS
// =============================================================================

export const RADIUS = {
  none: 0,
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  '2xl': 20,
  full: 9999,
};

// Alias for backward compatibility
export const BORDER_RADIUS = RADIUS;

// =============================================================================
// SHADOWS
// =============================================================================

export const SHADOWS = {
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.3,
    shadowRadius: 2,
    elevation: 1,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
    elevation: 2,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 4,
  },
  xl: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.6,
    shadowRadius: 16,
    elevation: 8,
  },
};

// =============================================================================
// WALLET CONFIGURATION
// =============================================================================

export const WALLET_CONFIG = {
  minTopup: 10,
  maxTopup: 10000,
  minTransfer: 1,
  maxTransfer: 5000,
  minWithdrawal: 50,
  maxWithdrawal: 10000,
  topupFee: 0,
  transferFee: 0,
  withdrawalFee: 1,
  merchantCommission: 0.02,
  dailyTransferLimit: 10000,
  dailyTopupLimit: 50000,
  monthlyWithdrawalLimit: 100000,
};

// =============================================================================
// TRANSACTION TYPES
// =============================================================================

export const TRANSACTION_TYPES = {
  TOPUP: 'topup',
  TRANSFER_IN: 'transfer_in',
  TRANSFER_OUT: 'transfer_out',
  PAYMENT: 'payment',
  REFUND: 'refund',
  WITHDRAWAL: 'withdrawal',
  COMMISSION: 'commission',
  SPLIT_BILL: 'split_bill',
} as const;

export const TRANSACTION_STATUS = {
  PENDING: 'pending',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
} as const;

// =============================================================================
// USER ROLES
// =============================================================================

export const USER_ROLES = {
  ADMIN: 'admin',
  MEMBER: 'member',
  MERCHANT: 'merchant',
} as const;

export const USER_STATUS = {
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  BANNED: 'banned',
  PENDING: 'pending',
} as const;

// =============================================================================
// VALIDATION RULES
// =============================================================================

export const VALIDATION = {
  mobileRegex: /^0[1-9][0-9]{7,9}$/,
  mobileMinLength: 9,
  mobileMaxLength: 11,
  passwordMinLength: 6,
  passwordMaxLength: 50,
  pinLength: 6,
  pinRegex: /^[0-9]{6}$/,
  mykadRegex: /^[0-9]{12}$/,
  mykadLength: 12,
  nameMinLength: 2,
  nameMaxLength: 100,
  emailRegex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  amountRegex: /^\d+(\.\d{1,2})?$/,
  referralCodeLength: 8,
  referralCodeRegex: /^[A-Z0-9]{8}$/,
};

// =============================================================================
// API ENDPOINTS
// =============================================================================

export const API_ENDPOINTS = {
  login: 'user-login',
  register: 'user-register',
  resetPassword: 'reset-password',
  transfer: 'wallet-transfer',
  topup: 'raudhahpay-topup',
  qrPayment: 'qr-payment',
  splitBill: 'split-bill',
  withdrawal: 'process-withdrawal',
  pushNotification: 'send-push-notification',
};

// =============================================================================
// STORAGE KEYS
// =============================================================================

export const STORAGE_KEYS = {
  USER_SESSION: 'nocap_user_session',
  USER_DATA: 'nocap_user_data',
  WALLET_DATA: 'nocap_wallet_data',
  MERCHANT_DATA: 'nocap_merchant_data',
  PIN_HASH: 'nocap_pin_hash',
  PUSH_TOKEN: 'nocap_push_token',
  THEME: 'nocap_theme',
  LANGUAGE: 'nocap_language',
  ONBOARDING_COMPLETE: 'nocap_onboarding_complete',
  RECENT_TRANSFERS: 'nocap_recent_transfers',
  BIOMETRIC_ENABLED: 'nocap_biometric_enabled',
};

// =============================================================================
// DATE FORMATS
// =============================================================================

export const DATE_FORMATS = {
  display: 'DD MMM YYYY',
  displayWithTime: 'DD MMM YYYY, HH:mm',
  api: 'YYYY-MM-DD',
  apiWithTime: 'YYYY-MM-DDTHH:mm:ss',
  time: 'HH:mm',
  timeWithSeconds: 'HH:mm:ss',
};

// =============================================================================
// CURRENCY
// =============================================================================

export const CURRENCY = {
  code: 'MYR',
  symbol: 'RM',
  name: 'Malaysian Ringgit',
  decimalPlaces: 2,
};

export function formatCurrency(amount: number | null | undefined): string {
  const safeAmount = (amount != null && !isNaN(Number(amount))) ? Number(amount) : 0;
  return `${CURRENCY.symbol} ${safeAmount.toFixed(CURRENCY.decimalPlaces)}`;
}


// =============================================================================
// DATE FORMATTING
// =============================================================================

export function formatDate(dateString: string | Date): string {
  const date = typeof dateString === 'string' ? new Date(dateString) : dateString;
  return date.toLocaleDateString('en-MY', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(dateString: string | Date | null | undefined): string {
  if (!dateString) return '-';
  try {
    const date = typeof dateString === 'string' ? new Date(dateString) : dateString;
    if (isNaN(date.getTime())) return '-';
    return date.toLocaleString('en-MY', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}


// =============================================================================
// REFERRAL CONFIGURATION
// =============================================================================

export const MAX_REFERRALS = 100;

export function generateReferralCode(name?: string): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  
  // Add first letter of name if provided
  if (name && name.length > 0) {
    code = name.charAt(0).toUpperCase();
  }
  
  // Generate remaining characters to make 8 total
  const remainingLength = 8 - code.length;
  for (let i = 0; i < remainingLength; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  
  return code;
}



// =============================================================================
// SUPPORT
// =============================================================================
export const SUPPORT = {
  email: 'support@nocap.life',
  phone: '+60123456789',
  whatsapp: '+60123456789',
  website: 'https://nocap.life/support',
  hours: '9:00 AM - 6:00 PM (Mon-Fri)',
};

// =============================================================================
// IMAGES
// =============================================================================

export const IMAGES = {
  hero: 'https://d64gsuwffb70l.cloudfront.net/6978897c188e2e1e9d8a356a_1769656522379_ed59e7ce.jpg',
  logo: 'https://nocap.life/assets/logo.png',
  placeholder: 'https://via.placeholder.com/150',
};

// =============================================================================
// SOCIAL LINKS
// =============================================================================

export const SOCIAL_LINKS = {
  facebook: 'https://facebook.com/nocaplife',
  instagram: 'https://instagram.com/nocaplife',
  twitter: 'https://twitter.com/nocaplife',
  telegram: 'https://t.me/nocaplife',
};

// =============================================================================
// LEGAL LINKS
// =============================================================================

export const LEGAL_LINKS = {
  terms: 'https://nocap.life/terms',
  privacy: 'https://nocap.life/privacy',
  refund: 'https://nocap.life/refund-policy',
};


// =============================================================================
// BANKS (Malaysian)
// =============================================================================

export const BANKS = [
  { code: 'MBB', name: 'Maybank' },
  { code: 'CIMB', name: 'CIMB Bank' },
  { code: 'PBB', name: 'Public Bank' },
  { code: 'RHB', name: 'RHB Bank' },
  { code: 'HLB', name: 'Hong Leong Bank' },
  { code: 'AMB', name: 'AmBank' },
  { code: 'UOB', name: 'UOB Malaysia' },
  { code: 'OCBC', name: 'OCBC Bank' },
  { code: 'SCB', name: 'Standard Chartered' },
  { code: 'HSBC', name: 'HSBC Bank' },
  { code: 'BSN', name: 'Bank Simpanan Nasional' },
  { code: 'BIMB', name: 'Bank Islam' },
  { code: 'BMMB', name: 'Bank Muamalat' },
  { code: 'AFFIN', name: 'Affin Bank' },
  { code: 'ALLIANCE', name: 'Alliance Bank' },
  { code: 'AGRO', name: 'Agrobank' },
];

export default {
  APP_DOMAIN,
  APP_URL,
  APP_SCHEME,
  APP_NAME,
  APP_VERSION,
  COLORS,
  FONTS,
  SPACING,
  RADIUS,
  BORDER_RADIUS,
  SHADOWS,
  WALLET_CONFIG,
  TRANSACTION_TYPES,
  TRANSACTION_STATUS,
  USER_ROLES,
  USER_STATUS,
  VALIDATION,
  API_ENDPOINTS,
  STORAGE_KEYS,
  DATE_FORMATS,
  CURRENCY,
  SUPPORT,
  IMAGES,
  SOCIAL_LINKS,
  LEGAL_LINKS,
  BANKS,
  MAX_REFERRALS,
  formatCurrency,
  formatDate,
  formatDateTime,
  generateReferralCode,
};
