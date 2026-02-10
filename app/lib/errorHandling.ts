// Comprehensive error handling utilities for the e-wallet application

export enum ErrorCode {
  // Network errors
  NETWORK_ERROR = 'NETWORK_ERROR',
  TIMEOUT_ERROR = 'TIMEOUT_ERROR',
  SERVER_ERROR = 'SERVER_ERROR',
  
  // Authentication errors
  AUTH_INVALID_CREDENTIALS = 'AUTH_INVALID_CREDENTIALS',
  AUTH_SESSION_EXPIRED = 'AUTH_SESSION_EXPIRED',
  AUTH_UNAUTHORIZED = 'AUTH_UNAUTHORIZED',
  AUTH_PIN_REQUIRED = 'AUTH_PIN_REQUIRED',
  AUTH_PIN_LOCKED = 'AUTH_PIN_LOCKED',
  
  // Transaction errors
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  INVALID_AMOUNT = 'INVALID_AMOUNT',
  MINIMUM_AMOUNT_NOT_MET = 'MINIMUM_AMOUNT_NOT_MET',
  MAXIMUM_AMOUNT_EXCEEDED = 'MAXIMUM_AMOUNT_EXCEEDED',
  DAILY_LIMIT_EXCEEDED = 'DAILY_LIMIT_EXCEEDED',
  DUPLICATE_TRANSACTION = 'DUPLICATE_TRANSACTION',
  TRANSACTION_FAILED = 'TRANSACTION_FAILED',
  TRANSACTION_PENDING = 'TRANSACTION_PENDING',
  TRANSACTION_CANCELLED = 'TRANSACTION_CANCELLED',
  
  // User errors
  USER_NOT_FOUND = 'USER_NOT_FOUND',
  USER_SUSPENDED = 'USER_SUSPENDED',
  USER_INACTIVE = 'USER_INACTIVE',
  INVALID_RECIPIENT = 'INVALID_RECIPIENT',
  SELF_TRANSFER_NOT_ALLOWED = 'SELF_TRANSFER_NOT_ALLOWED',
  
  // Merchant errors
  MERCHANT_NOT_FOUND = 'MERCHANT_NOT_FOUND',
  MERCHANT_SUSPENDED = 'MERCHANT_SUSPENDED',
  MERCHANT_NOT_APPROVED = 'MERCHANT_NOT_APPROVED',
  BRANCH_NOT_FOUND = 'BRANCH_NOT_FOUND',
  
  // Withdrawal errors
  WITHDRAWAL_MINIMUM_NOT_MET = 'WITHDRAWAL_MINIMUM_NOT_MET',
  WITHDRAWAL_INSUFFICIENT_BALANCE = 'WITHDRAWAL_INSUFFICIENT_BALANCE',
  WITHDRAWAL_PENDING_EXISTS = 'WITHDRAWAL_PENDING_EXISTS',
  WITHDRAWAL_BANK_ERROR = 'WITHDRAWAL_BANK_ERROR',
  
  // Validation errors
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  INVALID_INPUT = 'INVALID_INPUT',
  MISSING_REQUIRED_FIELD = 'MISSING_REQUIRED_FIELD',
  INVALID_QR_CODE = 'INVALID_QR_CODE',
  
  // General errors
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
  OPERATION_FAILED = 'OPERATION_FAILED',
}

export interface AppError {
  code: ErrorCode;
  message: string;
  userMessage: string;
  details?: any;
  retryable: boolean;
  suggestedAction?: string;
}

// Error messages mapping
const errorMessages: Record<ErrorCode, { message: string; userMessage: string; retryable: boolean; suggestedAction?: string }> = {
  // Network errors
  [ErrorCode.NETWORK_ERROR]: {
    message: 'Network connection failed',
    userMessage: 'Unable to connect. Please check your internet connection and try again.',
    retryable: true,
    suggestedAction: 'Check your internet connection',
  },
  [ErrorCode.TIMEOUT_ERROR]: {
    message: 'Request timed out',
    userMessage: 'The request took too long. Please try again.',
    retryable: true,
    suggestedAction: 'Try again in a few moments',
  },
  [ErrorCode.SERVER_ERROR]: {
    message: 'Server error occurred',
    userMessage: 'Something went wrong on our end. Please try again later.',
    retryable: true,
    suggestedAction: 'Try again in a few minutes',
  },
  
  // Authentication errors
  [ErrorCode.AUTH_INVALID_CREDENTIALS]: {
    message: 'Invalid credentials',
    userMessage: 'The phone number or password you entered is incorrect.',
    retryable: false,
    suggestedAction: 'Check your login details',
  },
  [ErrorCode.AUTH_SESSION_EXPIRED]: {
    message: 'Session expired',
    userMessage: 'Your session has expired. Please log in again.',
    retryable: false,
    suggestedAction: 'Log in again',
  },
  [ErrorCode.AUTH_UNAUTHORIZED]: {
    message: 'Unauthorized access',
    userMessage: 'You do not have permission to perform this action.',
    retryable: false,
  },
  [ErrorCode.AUTH_PIN_REQUIRED]: {
    message: 'PIN verification required',
    userMessage: 'Please enter your PIN to continue.',
    retryable: false,
  },
  [ErrorCode.AUTH_PIN_LOCKED]: {
    message: 'PIN locked due to too many attempts',
    userMessage: 'Your PIN has been locked due to too many incorrect attempts. Please try again later.',
    retryable: false,
    suggestedAction: 'Wait 15 minutes before trying again',
  },
  
  // Transaction errors
  [ErrorCode.INSUFFICIENT_BALANCE]: {
    message: 'Insufficient wallet balance',
    userMessage: 'You do not have enough balance to complete this transaction.',
    retryable: false,
    suggestedAction: 'Top up your wallet',
  },
  [ErrorCode.INVALID_AMOUNT]: {
    message: 'Invalid amount',
    userMessage: 'Please enter a valid amount.',
    retryable: false,
  },
  [ErrorCode.MINIMUM_AMOUNT_NOT_MET]: {
    message: 'Amount below minimum',
    userMessage: 'The amount is below the minimum required.',
    retryable: false,
  },
  [ErrorCode.MAXIMUM_AMOUNT_EXCEEDED]: {
    message: 'Amount exceeds maximum',
    userMessage: 'The amount exceeds the maximum allowed.',
    retryable: false,
  },
  [ErrorCode.DAILY_LIMIT_EXCEEDED]: {
    message: 'Daily limit exceeded',
    userMessage: 'You have reached your daily transaction limit. Please try again tomorrow.',
    retryable: false,
    suggestedAction: 'Try again tomorrow',
  },
  [ErrorCode.DUPLICATE_TRANSACTION]: {
    message: 'Duplicate transaction detected',
    userMessage: 'This transaction appears to be a duplicate. Please check your transaction history.',
    retryable: false,
    suggestedAction: 'Check transaction history',
  },
  [ErrorCode.TRANSACTION_FAILED]: {
    message: 'Transaction failed',
    userMessage: 'The transaction could not be completed. Please try again.',
    retryable: true,
  },
  [ErrorCode.TRANSACTION_PENDING]: {
    message: 'Transaction is pending',
    userMessage: 'Your transaction is being processed. Please wait.',
    retryable: false,
  },
  [ErrorCode.TRANSACTION_CANCELLED]: {
    message: 'Transaction cancelled',
    userMessage: 'The transaction has been cancelled.',
    retryable: false,
  },
  
  // User errors
  [ErrorCode.USER_NOT_FOUND]: {
    message: 'User not found',
    userMessage: 'The user could not be found. Please check the details and try again.',
    retryable: false,
  },
  [ErrorCode.USER_SUSPENDED]: {
    message: 'User account suspended',
    userMessage: 'This account has been suspended. Please contact support.',
    retryable: false,
    suggestedAction: 'Contact support',
  },
  [ErrorCode.USER_INACTIVE]: {
    message: 'User account inactive',
    userMessage: 'This account is inactive. Please contact support to reactivate.',
    retryable: false,
    suggestedAction: 'Contact support',
  },
  [ErrorCode.INVALID_RECIPIENT]: {
    message: 'Invalid recipient',
    userMessage: 'The recipient is invalid. Please check and try again.',
    retryable: false,
  },
  [ErrorCode.SELF_TRANSFER_NOT_ALLOWED]: {
    message: 'Self transfer not allowed',
    userMessage: 'You cannot transfer money to yourself.',
    retryable: false,
  },
  
  // Merchant errors
  [ErrorCode.MERCHANT_NOT_FOUND]: {
    message: 'Merchant not found',
    userMessage: 'The merchant could not be found.',
    retryable: false,
  },
  [ErrorCode.MERCHANT_SUSPENDED]: {
    message: 'Merchant suspended',
    userMessage: 'This merchant is currently suspended and cannot accept payments.',
    retryable: false,
  },
  [ErrorCode.MERCHANT_NOT_APPROVED]: {
    message: 'Merchant not approved',
    userMessage: 'This merchant is not yet approved to accept payments.',
    retryable: false,
  },
  [ErrorCode.BRANCH_NOT_FOUND]: {
    message: 'Branch not found',
    userMessage: 'The merchant branch could not be found.',
    retryable: false,
  },
  
  // Withdrawal errors
  [ErrorCode.WITHDRAWAL_MINIMUM_NOT_MET]: {
    message: 'Withdrawal minimum not met',
    userMessage: 'The minimum withdrawal amount is RM 50.00.',
    retryable: false,
  },
  [ErrorCode.WITHDRAWAL_INSUFFICIENT_BALANCE]: {
    message: 'Insufficient balance for withdrawal',
    userMessage: 'You do not have enough balance to withdraw this amount.',
    retryable: false,
  },
  [ErrorCode.WITHDRAWAL_PENDING_EXISTS]: {
    message: 'Pending withdrawal exists',
    userMessage: 'You already have a pending withdrawal request. Please wait for it to be processed.',
    retryable: false,
  },
  [ErrorCode.WITHDRAWAL_BANK_ERROR]: {
    message: 'Bank transfer error',
    userMessage: 'There was an error processing the bank transfer. Please try again.',
    retryable: true,
  },
  
  // Validation errors
  [ErrorCode.VALIDATION_ERROR]: {
    message: 'Validation error',
    userMessage: 'Please check your input and try again.',
    retryable: false,
  },
  [ErrorCode.INVALID_INPUT]: {
    message: 'Invalid input',
    userMessage: 'The input provided is invalid.',
    retryable: false,
  },
  [ErrorCode.MISSING_REQUIRED_FIELD]: {
    message: 'Missing required field',
    userMessage: 'Please fill in all required fields.',
    retryable: false,
  },
  [ErrorCode.INVALID_QR_CODE]: {
    message: 'Invalid QR code',
    userMessage: 'The QR code is invalid or has expired. Please try scanning again.',
    retryable: true,
  },
  
  // General errors
  [ErrorCode.UNKNOWN_ERROR]: {
    message: 'Unknown error',
    userMessage: 'An unexpected error occurred. Please try again.',
    retryable: true,
  },
  [ErrorCode.OPERATION_FAILED]: {
    message: 'Operation failed',
    userMessage: 'The operation could not be completed. Please try again.',
    retryable: true,
  },
};

// Create an AppError from an error code
export function createError(code: ErrorCode, details?: any): AppError {
  const errorInfo = errorMessages[code] || errorMessages[ErrorCode.UNKNOWN_ERROR];
  return {
    code,
    message: errorInfo.message,
    userMessage: errorInfo.userMessage,
    details,
    retryable: errorInfo.retryable,
    suggestedAction: errorInfo.suggestedAction,
  };
}

// Parse error from API response
export function parseApiError(error: any): AppError {
  // Check for network errors
  if (error.message?.includes('Network') || error.message?.includes('fetch')) {
    return createError(ErrorCode.NETWORK_ERROR, error);
  }
  
  // Check for timeout
  if (error.message?.includes('timeout') || error.message?.includes('Timeout')) {
    return createError(ErrorCode.TIMEOUT_ERROR, error);
  }
  
  // Check for specific error codes in response
  if (error.code) {
    const errorCode = Object.values(ErrorCode).find(c => c === error.code);
    if (errorCode) {
      return createError(errorCode as ErrorCode, error);
    }
  }
  
  // Check for common error messages
  const errorMessage = error.message?.toLowerCase() || '';
  
  if (errorMessage.includes('insufficient') || errorMessage.includes('balance')) {
    return createError(ErrorCode.INSUFFICIENT_BALANCE, error);
  }
  
  if (errorMessage.includes('duplicate')) {
    return createError(ErrorCode.DUPLICATE_TRANSACTION, error);
  }
  
  if (errorMessage.includes('not found')) {
    return createError(ErrorCode.USER_NOT_FOUND, error);
  }
  
  if (errorMessage.includes('unauthorized') || errorMessage.includes('permission')) {
    return createError(ErrorCode.AUTH_UNAUTHORIZED, error);
  }
  
  if (errorMessage.includes('invalid')) {
    return createError(ErrorCode.INVALID_INPUT, error);
  }
  
  // Check HTTP status codes
  if (error.status === 401 || error.statusCode === 401) {
    return createError(ErrorCode.AUTH_SESSION_EXPIRED, error);
  }
  
  if (error.status === 403 || error.statusCode === 403) {
    return createError(ErrorCode.AUTH_UNAUTHORIZED, error);
  }
  
  if (error.status === 404 || error.statusCode === 404) {
    return createError(ErrorCode.USER_NOT_FOUND, error);
  }
  
  if (error.status >= 500 || error.statusCode >= 500) {
    return createError(ErrorCode.SERVER_ERROR, error);
  }
  
  // Default to unknown error
  return createError(ErrorCode.UNKNOWN_ERROR, error);
}

// Validate transaction amount
export function validateTransactionAmount(
  amount: number,
  balance: number,
  options: {
    minAmount?: number;
    maxAmount?: number;
    dailyLimit?: number;
    dailySpent?: number;
  } = {}
): AppError | null {
  const { minAmount = 1, maxAmount = 10000, dailyLimit = 5000, dailySpent = 0 } = options;
  
  if (isNaN(amount) || amount <= 0) {
    return createError(ErrorCode.INVALID_AMOUNT);
  }
  
  if (amount < minAmount) {
    return createError(ErrorCode.MINIMUM_AMOUNT_NOT_MET, { minAmount });
  }
  
  if (amount > maxAmount) {
    return createError(ErrorCode.MAXIMUM_AMOUNT_EXCEEDED, { maxAmount });
  }
  
  if (amount > balance) {
    return createError(ErrorCode.INSUFFICIENT_BALANCE, { balance, amount });
  }
  
  if (dailySpent + amount > dailyLimit) {
    return createError(ErrorCode.DAILY_LIMIT_EXCEEDED, { dailyLimit, dailySpent, remaining: dailyLimit - dailySpent });
  }
  
  return null;
}

// Check for duplicate transaction
export async function checkDuplicateTransaction(
  lastTransactionTime: Date | null,
  lastTransactionAmount: number | null,
  currentAmount: number,
  recipientId: string,
  lastRecipientId: string | null,
  thresholdSeconds: number = 30
): Promise<boolean> {
  if (!lastTransactionTime || !lastTransactionAmount || !lastRecipientId) {
    return false;
  }
  
  const timeDiff = (Date.now() - lastTransactionTime.getTime()) / 1000;
  
  // Check if same amount to same recipient within threshold
  if (
    timeDiff < thresholdSeconds &&
    lastTransactionAmount === currentAmount &&
    lastRecipientId === recipientId
  ) {
    return true;
  }
  
  return false;
}

// Retry wrapper for API calls
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: {
    maxRetries?: number;
    delayMs?: number;
    backoffMultiplier?: number;
    retryableErrors?: ErrorCode[];
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    delayMs = 1000,
    backoffMultiplier = 2,
    retryableErrors = [ErrorCode.NETWORK_ERROR, ErrorCode.TIMEOUT_ERROR, ErrorCode.SERVER_ERROR],
  } = options;
  
  let lastError: any;
  let currentDelay = delayMs;
  
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      const appError = parseApiError(error);
      
      // Check if error is retryable
      if (!retryableErrors.includes(appError.code) || attempt === maxRetries) {
        throw error;
      }
      
      // Wait before retrying
      await new Promise(resolve => setTimeout(resolve, currentDelay));
      currentDelay *= backoffMultiplier;
    }
  }
  
  throw lastError;
}

// Format error for display
export function formatErrorForDisplay(error: AppError): {
  title: string;
  message: string;
  showRetry: boolean;
  action?: string;
} {
  return {
    title: 'Error',
    message: error.userMessage,
    showRetry: error.retryable,
    action: error.suggestedAction,
  };
}

// Log error for debugging
export function logError(error: AppError, context?: string): void {
  console.error(`[${context || 'Error'}]`, {
    code: error.code,
    message: error.message,
    details: error.details,
    timestamp: new Date().toISOString(),
  });
}

// Transaction state management
export interface TransactionState {
  lastTransactionTime: Date | null;
  lastTransactionAmount: number | null;
  lastRecipientId: string | null;
  dailySpent: number;
  dailySpentDate: string;
}

export function createTransactionState(): TransactionState {
  return {
    lastTransactionTime: null,
    lastTransactionAmount: null,
    lastRecipientId: null,
    dailySpent: 0,
    dailySpentDate: new Date().toISOString().split('T')[0],
  };
}

export function updateTransactionState(
  state: TransactionState,
  amount: number,
  recipientId: string
): TransactionState {
  const today = new Date().toISOString().split('T')[0];
  const dailySpent = state.dailySpentDate === today ? state.dailySpent + amount : amount;
  
  return {
    lastTransactionTime: new Date(),
    lastTransactionAmount: amount,
    lastRecipientId: recipientId,
    dailySpent,
    dailySpentDate: today,
  };
}
