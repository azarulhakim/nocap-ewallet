import { createClient, SupabaseClient } from '@supabase/supabase-js';

// =============================================================================
// SUPABASE CONFIGURATION
// =============================================================================

// ⚠️ IMPORTANT: Update these credentials with your Supabase project details
// You can find these in your Supabase Dashboard > Settings > API

// Supabase project URL (format: https://[project-ref].supabase.co)
const SUPABASE_URL = 'https://jpxzjcjqewdckbknxdjo.supabase.co';

// =============================================================================
// ⚠️ REPLACE THESE PLACEHOLDER KEYS WITH YOUR ACTUAL SUPABASE API KEYS ⚠️
// =============================================================================
// 
// HOW TO GET YOUR API KEYS:
// 1. Go to https://supabase.com/dashboard
// 2. Select your project (jsfustiqdtasmhnerpkl)
// 3. Click Settings (gear icon) → API
// 4. Copy the "anon public" key and "service_role" key
//
// IMPORTANT: Supabase API keys are JWT tokens that look like:
// eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpzZnVzdGlxZHRhc21obmVycGtsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3MzgwNTQ0MDAsImV4cCI6MjA1MzYzMDQwMH0.REAL_SIGNATURE_HERE
//
// They should:
// - Start with "eyJ" (base64 encoded JSON)
// - Have 3 parts separated by dots (.)
// - Be about 200+ characters long
// =============================================================================

// ⚠️⚠️⚠️ THESE ARE EXAMPLE KEYS - REPLACE WITH YOUR REAL KEYS FROM SUPABASE DASHBOARD ⚠️⚠️⚠️
// The keys below have the correct format but WRONG SIGNATURE - they will NOT work!
// You MUST get your actual keys from: https://supabase.com/dashboard/project/jsfustiqdtasmhnerpkl/settings/api

// Supabase anon/public key (safe to use in client-side code)
// This key has Row Level Security (RLS) enabled
// ⚠️ REPLACE THIS WITH YOUR REAL ANON KEY FROM SUPABASE DASHBOARD
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpweHpqY2pxZXdkY2tia254ZGpvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAwODc0NDQsImV4cCI6MjA4NTY2MzQ0NH0.fARZHe8npX6m9lq6Uz_WPxcQ4PbUAySFoIlgl7s7KzA';

// Service role key (ONLY for server-side/edge functions - NEVER expose in client code in production)
// This key bypasses RLS - use with caution
// ⚠️ REPLACE THIS WITH YOUR REAL SERVICE ROLE KEY FROM SUPABASE DASHBOARD
const SUPABASE_SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpweHpqY2pxZXdkY2tia254ZGpvIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3MDA4NzQ0NCwiZXhwIjoyMDg1NjYzNDQ0fQ.n9GsRwtbsHGrrKBYNPhLbS42kVNCbHUW77Xd-yC_T00';


// Export URL and keys for edge function calls and REST API access
export const supabaseUrl = SUPABASE_URL;
export const supabaseKey = SUPABASE_ANON_KEY;
export const supabaseServiceKey = SUPABASE_SERVICE_ROLE_KEY;



// =============================================================================
// CONFIGURATION VALIDATION
// =============================================================================

/**
 * Validates if a string looks like a valid Supabase JWT key
 * Valid keys:
 * - Start with "eyJ" (base64 encoded JSON header)
 * - Have 3 parts separated by dots
 * - Are at least 100 characters long
 * - Don't contain placeholder text
 */
function isValidSupabaseKey(key: string): boolean {
  if (!key || typeof key !== 'string') return false;
  
  // Check for placeholder indicators
  const placeholderIndicators = [
    'placeholder',
    'REPLACE',
    'YOUR_KEY',
    'your_key',
    'xxx',
    'XXX',
    'REAL_SIGNATURE',
  ];
  
  for (const indicator of placeholderIndicators) {
    if (key.includes(indicator)) return false;
  }
  
  // Check if it looks like a JWT (3 parts separated by dots, starts with eyJ)
  const parts = key.split('.');
  if (parts.length !== 3) return false;
  if (!key.startsWith('eyJ')) return false;
  if (key.length < 100) return false;
  
  // Check that the signature part (3rd part) is substantial
  if (parts[2].length < 20) return false;
  
  return true;
}

// Check if using placeholder keys
export function isUsingPlaceholderKeys(): boolean {
  return !isValidSupabaseKey(SUPABASE_ANON_KEY) || 
         !isValidSupabaseKey(SUPABASE_SERVICE_ROLE_KEY);
}

// Get configuration status for display
export function getConfigStatus(): { valid: boolean; message: string; instructions: string[] } {
  const anonKeyValid = isValidSupabaseKey(SUPABASE_ANON_KEY);
  const serviceKeyValid = isValidSupabaseKey(SUPABASE_SERVICE_ROLE_KEY);
  
  if (!anonKeyValid || !serviceKeyValid) {
    const issues: string[] = [];
    if (!anonKeyValid) issues.push('Anon key is invalid or a placeholder');
    if (!serviceKeyValid) issues.push('Service role key is invalid or a placeholder');
    
    return {
      valid: false,
      message: `Supabase API keys are not properly configured:\n- ${issues.join('\n- ')}`,
      instructions: [
        '1. Go to https://supabase.com/dashboard',
        '2. Select your project: jsfustiqdtasmhnerpkl',
        '3. Click Settings (gear icon) → API',
        '4. Copy the "anon public" key (starts with eyJ...)',
        '5. Copy the "service_role" key (starts with eyJ...)',
        '6. Update app/lib/supabase.ts with these keys',
        '7. Rebuild and redeploy the app',
        '',
        'Note: Keys should be JWT tokens (~200+ chars) starting with "eyJ"',
      ],
    };
  }
  
  return {
    valid: true,
    message: 'Supabase configuration is valid',
    instructions: [],
  };
}

function validateConfig() {
  const warnings: string[] = [];
  
  if (!SUPABASE_URL || !SUPABASE_URL.includes('supabase.co')) {
    warnings.push('SUPABASE_URL appears invalid. Expected format: https://[project-ref].supabase.co');
  }
  
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    warnings.push('⚠️ SUPABASE_ANON_KEY is invalid! It should be a JWT token from Supabase Dashboard > Settings > API');
  }
  
  if (!isValidSupabaseKey(SUPABASE_SERVICE_ROLE_KEY)) {
    warnings.push('⚠️ SUPABASE_SERVICE_ROLE_KEY is invalid! It should be a JWT token from Supabase Dashboard > Settings > API');
  }
  
  if (warnings.length > 0) {
    console.warn('╔════════════════════════════════════════════════════════════════╗');
    console.warn('║           SUPABASE CONFIGURATION WARNINGS                      ║');
    console.warn('╠════════════════════════════════════════════════════════════════╣');
    warnings.forEach(w => console.warn(`║ ${w}`));
    console.warn('╠════════════════════════════════════════════════════════════════╣');
    console.warn('║ HOW TO FIX:                                                    ║');
    console.warn('║ 1. Go to https://supabase.com/dashboard                        ║');
    console.warn('║ 2. Select project: jsfustiqdtasmhnerpkl                        ║');
    console.warn('║ 3. Click Settings → API                                        ║');
    console.warn('║ 4. Copy the anon and service_role keys                         ║');
    console.warn('║ 5. Update app/lib/supabase.ts                                  ║');
    console.warn('╚════════════════════════════════════════════════════════════════╝');
  }
  
  return warnings.length === 0;
}

// Validate on load
const isConfigValid = validateConfig();



// =============================================================================
// CONNECTION CONFIGURATION
// =============================================================================

interface ConnectionConfig {
  defaultTimeout: number;
  edgeFunctionTimeout: number;
  maxRetries: number;
  retryDelay: number;
  enableLogging: boolean;
  useDirectDbFallback: boolean; // Always use direct DB when edge functions fail
}

const config: ConnectionConfig = {
  defaultTimeout: 10000,      // 10 seconds for regular queries
  edgeFunctionTimeout: 15000, // 15 seconds for edge functions
  maxRetries: 2,              // Reduced retries for faster fallback
  retryDelay: 1000,           // Base delay between retries (ms)
  enableLogging: __DEV__ ?? true, // Enable logging in development
  useDirectDbFallback: true,  // Enable direct database fallback
};

// =============================================================================
// LOGGING UTILITY
// =============================================================================

const log = {
  info: (message: string, ...args: any[]) => {
    if (config.enableLogging) {
      console.log(`[Supabase] ${message}`, ...args);
    }
  },
  warn: (message: string, ...args: any[]) => {
    if (config.enableLogging) {
      console.warn(`[Supabase] ${message}`, ...args);
    }
  },
  error: (message: string, ...args: any[]) => {
    console.error(`[Supabase] ${message}`, ...args);
  },
};

// =============================================================================
// SUPABASE CLIENT INITIALIZATION
// =============================================================================

// Create Supabase client with optimized settings for React Native
const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,      // We handle session persistence manually
    autoRefreshToken: false,    // Not using Supabase Auth
    detectSessionInUrl: false,  // Not applicable for React Native
  },
  db: {
    schema: 'public',
  },
  global: {
    headers: {
      'x-client-info': 'nocap-ewallet-app',
    },
  },
});

// Create admin client with service role key (for privileged operations)
// WARNING: In production, this should only be used server-side
const supabaseAdmin: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  db: {
    schema: 'public',
  },
  global: {
    headers: {
      'x-client-info': 'nocap-ewallet-app-admin',
    },
  },
});


// =============================================================================
// CONNECTION STATE MANAGEMENT
// =============================================================================

interface ConnectionState {
  isConnected: boolean;
  lastChecked: Date | null;
  lastError: string | null;
  consecutiveFailures: number;
}

let connectionState: ConnectionState = {
  isConnected: false,
  lastChecked: null,
  lastError: null,
  consecutiveFailures: 0,
};

export function getConnectionState(): ConnectionState {
  return { ...connectionState };
}

// =============================================================================
// EDGE FUNCTION INVOCATION
// =============================================================================

export interface EdgeFunctionResponse<T = any> {
  data: T | null;
  error: Error | null;
  status?: number;
  duration?: number;
}

export async function invokeEdgeFunction<T = any>(
  functionName: string,
  body: Record<string, any>,
  options: {
    timeoutMs?: number;
    retries?: number;
    headers?: Record<string, string>;
  } = {}
): Promise<EdgeFunctionResponse<T>> {
  const { 
    timeoutMs = config.edgeFunctionTimeout, 
    retries = config.maxRetries,
    headers = {},
  } = options;
  
  // Check for invalid API keys before making request
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      data: null,
      error: new Error('Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts'),
    };
  }
  
  let lastError: Error | null = null;
  const startTime = Date.now();
  const edgeFunctionUrl = `${SUPABASE_URL}/functions/v1/${functionName}`;
  
  log.info(`Edge function URL: ${edgeFunctionUrl}`);
  
  for (let attempt = 1; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    
    try {
      log.info(`Invoking ${functionName} (attempt ${attempt}/${retries})`);
      
      const response = await fetch(edgeFunctionUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
          ...headers,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      
      clearTimeout(timeoutId);
      
      log.info(`Response status: ${response.status}`);
      
      // Check content type BEFORE trying to parse
      const contentType = response.headers.get('content-type') || '';
      const responseText = await response.text();
      
      log.info(`Response content-type: ${contentType}`);
      log.info(`Response text (first 200 chars): ${responseText.substring(0, 200)}`);
      
      // Detect HTML response (edge function not deployed or server error)
      if (contentType.includes('text/html') || responseText.trim().startsWith('<!DOCTYPE') || responseText.trim().startsWith('<html')) {
        log.error(`Edge function "${functionName}" returned HTML - function may not be deployed`);
        throw new Error(`Edge function "${functionName}" is not deployed or unavailable. Please deploy it using: supabase functions deploy ${functionName}`);
      }
      
      let data: any = null;
      
      try {
        data = JSON.parse(responseText);
      } catch (parseError) {
        log.error(`Invalid JSON response from ${functionName}:`, responseText.substring(0, 200));
        throw new Error(`Invalid response from server. Edge function may not be deployed correctly.`);
      }
      
      if (!response.ok) {
        const errorMessage = data?.error || data?.message || `HTTP ${response.status}`;
        log.error(`Edge function error response:`, data);
        
        // Check for API key errors specifically
        if (errorMessage.includes('Invalid API key') || response.status === 401) {
          throw new Error('Invalid Supabase API key. Please check your API keys in app/lib/supabase.ts and ensure they match your Supabase Dashboard > Settings > API.');
        }
        
        throw new Error(errorMessage);
      }

      // Update connection state on success
      connectionState.isConnected = true;
      connectionState.lastChecked = new Date();
      connectionState.lastError = null;
      connectionState.consecutiveFailures = 0;
      
      const duration = Date.now() - startTime;
      log.info(`${functionName} succeeded in ${duration}ms`);
      
      return { data, error: null, status: response.status, duration };
      
    } catch (error: any) {
      clearTimeout(timeoutId);
      lastError = error;
      
      const isAbort = error.name === 'AbortError';
      const isNetwork = error.message?.includes('fetch') || 
                       error.message?.includes('network') ||
                       error.message?.includes('Failed to fetch') ||
                       error.message?.includes('Network request failed');
      const isCORS = error.message?.includes('CORS') || 
                    error.message?.includes('cross-origin');
      
      log.warn(`${functionName} attempt ${attempt} failed:`, error.message);
      
      // Update connection state on failure
      connectionState.consecutiveFailures++;
      connectionState.lastError = error.message;
      
      if (isAbort) {
        connectionState.isConnected = false;
        lastError = new Error(`Request timeout after ${timeoutMs}ms. The edge function may be slow or unavailable.`);
      } else if (isNetwork) {
        connectionState.isConnected = false;
        lastError = new Error(`Network error: Unable to reach the server. Check your internet connection and verify the Supabase URL is correct.`);
      } else if (isCORS) {
        lastError = new Error(`CORS error: The edge function may not have proper CORS headers configured.`);
      }
      
      // Only retry on network/timeout errors, not business logic errors
      if (attempt < retries && (isAbort || isNetwork)) {
        const delay = config.retryDelay * attempt;
        log.info(`Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      
      break;
    }
  }
  
  const duration = Date.now() - startTime;
  return { data: null, error: lastError, duration };
}



// =============================================================================
// DIRECT REST API CALLS (Bypass Supabase Client)
// =============================================================================

interface RestApiResponse<T = any> {
  data: T | null;
  error: Error | null;
  count?: number;
}

/**
 * Make a direct REST API call to the Supabase database
 * This bypasses the Supabase client library for more control
 */
export async function restQuery<T = any>(
  table: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    select?: string;
    filters?: Record<string, any>;
    body?: Record<string, any>;
    single?: boolean;
    limit?: number;
    order?: { column: string; ascending?: boolean };
    timeoutMs?: number;
  } = {}
): Promise<RestApiResponse<T>> {
  const {
    method = 'GET',
    select = '*',
    filters = {},
    body,
    single = false,
    limit,
    order,
    timeoutMs = config.defaultTimeout,
  } = options;
  
  // Check for invalid API keys before making request
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      data: null,
      error: new Error('Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts'),
    };
  }
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    // Build URL with query parameters
    let url = `${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(select)}`;
    
    // Add filters
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null) {
        url += `&${key}=eq.${encodeURIComponent(String(value))}`;
      }
    }
    
    // Add limit
    if (limit) {
      url += `&limit=${limit}`;
    }
    
    // Add order
    if (order) {
      url += `&order=${order.column}.${order.ascending ? 'asc' : 'desc'}`;
    }
    
    // Add single row header if needed
    const headers: Record<string, string> = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': single ? 'return=representation,count=exact' : 'return=representation',
    };
    
    if (single) {
      headers['Accept'] = 'application/vnd.pgrst.object+json';
    }
    
    log.info(`REST ${method} ${table}`, filters);
    
    const response = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.message || errorJson.error || errorMessage;
        
        // Check for API key errors
        if (errorMessage.includes('Invalid API key') || response.status === 401) {
          errorMessage = 'Invalid Supabase API key. Please check your API keys in app/lib/supabase.ts';
        }
      } catch {
        errorMessage = errorText || errorMessage;
      }
      throw new Error(errorMessage);
    }
    
    const data = await response.json();
    
    // Update connection state
    connectionState.isConnected = true;
    connectionState.lastChecked = new Date();
    connectionState.consecutiveFailures = 0;
    
    return { data, error: null };
    
  } catch (error: any) {
    clearTimeout(timeoutId);
    
    connectionState.consecutiveFailures++;
    connectionState.lastError = error.message;
    
    if (error.name === 'AbortError') {
      connectionState.isConnected = false;
      return { data: null, error: new Error('Request timeout') };
    }
    
    log.error(`REST ${table} error:`, error.message);
    return { data: null, error };
  }
}

/**
 * Insert a record using direct REST API
 */
export async function restInsert<T = any>(
  table: string,
  data: Record<string, any>,
  options: { timeoutMs?: number; returning?: boolean } = {}
): Promise<RestApiResponse<T>> {
  const { timeoutMs = config.defaultTimeout, returning = true } = options;
  
  // Check for invalid API keys before making request
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      data: null,
      error: new Error('Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts'),
    };
  }
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    const url = `${SUPABASE_URL}/rest/v1/${table}`;
    
    const headers: Record<string, string> = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': returning ? 'return=representation' : 'return=minimal',
    };
    
    log.info(`REST INSERT ${table}`);
    
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.message || errorJson.error || errorMessage;
      } catch {
        errorMessage = errorText || errorMessage;
      }
      throw new Error(errorMessage);
    }
    
    const result = returning ? await response.json() : null;
    
    connectionState.isConnected = true;
    connectionState.lastChecked = new Date();
    connectionState.consecutiveFailures = 0;
    
    return { data: Array.isArray(result) ? result[0] : result, error: null };
    
  } catch (error: any) {
    clearTimeout(timeoutId);
    connectionState.consecutiveFailures++;
    connectionState.lastError = error.message;
    log.error(`REST INSERT ${table} error:`, error.message);
    return { data: null, error };
  }
}

/**
 * Update a record using direct REST API
 */
export async function restUpdate<T = any>(
  table: string,
  filters: Record<string, any>,
  data: Record<string, any>,
  options: { timeoutMs?: number } = {}
): Promise<RestApiResponse<T>> {
  const { timeoutMs = config.defaultTimeout } = options;
  
  // Check for invalid API keys before making request
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      data: null,
      error: new Error('Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts'),
    };
  }
  
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  
  try {
    // Build URL with filters
    let url = `${SUPABASE_URL}/rest/v1/${table}?`;
    const filterParts: string[] = [];
    
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null) {
        filterParts.push(`${key}=eq.${encodeURIComponent(String(value))}`);
      }
    }
    
    url += filterParts.join('&');
    
    const headers: Record<string, string> = {
      'apikey': SUPABASE_ANON_KEY,
      'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation',
    };
    
    log.info(`REST UPDATE ${table}`, filters);
    
    const response = await fetch(url, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = `HTTP ${response.status}`;
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.message || errorJson.error || errorMessage;
      } catch {
        errorMessage = errorText || errorMessage;
      }
      throw new Error(errorMessage);
    }
    
    const result = await response.json();
    
    connectionState.isConnected = true;
    connectionState.lastChecked = new Date();
    connectionState.consecutiveFailures = 0;
    
    return { data: Array.isArray(result) ? result[0] : result, error: null };
    
  } catch (error: any) {
    clearTimeout(timeoutId);
    connectionState.consecutiveFailures++;
    connectionState.lastError = error.message;
    log.error(`REST UPDATE ${table} error:`, error.message);
    return { data: null, error };
  }
}

// =============================================================================
// QUERY WITH TIMEOUT (Using Supabase Client)
// =============================================================================

export async function queryWithTimeout<T>(
  queryFn: () => Promise<{ data: T | null; error: any }>,
  timeoutMs: number = config.defaultTimeout,
  errorMessage: string = 'Query timeout'
): Promise<{ data: T | null; error: any }> {
  return Promise.race([
    queryFn(),
    new Promise<{ data: null; error: Error }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: new Error(errorMessage) }), timeoutMs)
    ),
  ]);
}

// =============================================================================
// CONNECTION TESTING
// =============================================================================

export interface ConnectionTestResult {
  success: boolean;
  message: string;
  latency?: number;
  details?: any;
}

/**
 * Test database connection
 */
export async function testConnection(): Promise<ConnectionTestResult> {
  const startTime = Date.now();
  
  // Check for invalid API keys first
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      success: false,
      message: 'Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts',
      details: { configStatus: getConfigStatus() },
    };
  }
  
  try {
    log.info('Testing database connection...');
    
    const { data, error } = await queryWithTimeout(
      () => supabase.from('users').select('id').limit(1),
      5000,
      'Connection test timeout'
    );
    
    const latency = Date.now() - startTime;
    
    if (error) {
      log.error('Connection test failed:', error);
      connectionState.isConnected = false;
      connectionState.lastError = error.message;
      return {
        success: false,
        message: `Database error: ${error.message}`,
        latency,
        details: error,
      };
    }
    
    connectionState.isConnected = true;
    connectionState.lastChecked = new Date();
    connectionState.consecutiveFailures = 0;
    
    log.info(`Connection test succeeded in ${latency}ms`);
    return {
      success: true,
      message: 'Connection successful',
      latency,
      details: { rowCount: data?.length || 0 },
    };
  } catch (error: any) {
    const latency = Date.now() - startTime;
    log.error('Connection test error:', error);
    connectionState.isConnected = false;
    connectionState.lastError = error.message;
    return {
      success: false,
      message: error.message || 'Unknown error',
      latency,
      details: error,
    };
  }
}

/**
 * Test edge function connectivity
 */
export async function testEdgeFunction(functionName: string = 'user-login'): Promise<ConnectionTestResult> {
  const startTime = Date.now();
  
  // Check for invalid API keys first
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      success: false,
      message: 'Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts',
      details: { configStatus: getConfigStatus() },
    };
  }
  
  try {
    log.info(`Testing edge function: ${functionName}`);
    
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    
    // Try a health check first (OPTIONS request)
    const response = await fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ health_check: true }),
      signal: controller.signal,
    });
    
    clearTimeout(timeoutId);
    const latency = Date.now() - startTime;
    
    // Any response (even 400) means the function is reachable
    if (response.status < 500) {
      log.info(`Edge function ${functionName} is reachable (${latency}ms)`);
      return {
        success: true,
        message: `Edge function ${functionName} is reachable`,
        latency,
        details: { status: response.status },
      };
    }
    
    return {
      success: false,
      message: `Edge function returned status ${response.status}`,
      latency,
      details: { status: response.status },
    };
  } catch (error: any) {
    const latency = Date.now() - startTime;
    log.error(`Edge function test error:`, error);
    return {
      success: false,
      message: error.name === 'AbortError' ? 'Request timeout' : error.message,
      latency,
      details: error,
    };
  }
}

/**
 * Test REST API connectivity directly
 */
export async function testRestApi(): Promise<ConnectionTestResult> {
  const startTime = Date.now();
  
  // Check for invalid API keys first
  if (!isValidSupabaseKey(SUPABASE_ANON_KEY)) {
    return {
      success: false,
      message: 'Invalid Supabase API key. Please configure your API keys in app/lib/supabase.ts',
      details: { configStatus: getConfigStatus() },
    };
  }
  
  try {
    log.info('Testing REST API connection...');
    
    const { data, error } = await restQuery('users', {
      select: 'id',
      limit: 1,
      timeoutMs: 5000,
    });
    
    const latency = Date.now() - startTime;
    
    if (error) {
      return {
        success: false,
        message: `REST API error: ${error.message}`,
        latency,
        details: error,
      };
    }
    
    log.info(`REST API test succeeded in ${latency}ms`);
    return {
      success: true,
      message: 'REST API connection successful',
      latency,
      details: { rowCount: Array.isArray(data) ? data.length : 1 },
    };
  } catch (error: any) {
    const latency = Date.now() - startTime;
    return {
      success: false,
      message: error.message || 'Unknown error',
      latency,
      details: error,
    };
  }
}

// =============================================================================
// COMPREHENSIVE DIAGNOSTICS
// =============================================================================

export interface DiagnosticsResult {
  database: ConnectionTestResult;
  restApi: ConnectionTestResult;
  edgeFunctions: ConnectionTestResult;
  overall: boolean;
  timestamp: Date;
  connectionState: ConnectionState;
  configStatus: ReturnType<typeof getConfigStatus>;
}

/**
 * Run comprehensive diagnostics on all Supabase services
 */
export async function runDiagnostics(): Promise<DiagnosticsResult> {
  log.info('Running comprehensive diagnostics...');
  
  const configStatus = getConfigStatus();
  
  // If config is invalid, return early with helpful message
  if (!configStatus.valid) {
    const invalidResult: ConnectionTestResult = {
      success: false,
      message: configStatus.message,
      details: { instructions: configStatus.instructions },
    };
    
    return {
      database: invalidResult,
      restApi: invalidResult,
      edgeFunctions: invalidResult,
      overall: false,
      timestamp: new Date(),
      connectionState: getConnectionState(),
      configStatus,
    };
  }
  
  const [dbResult, restResult, efResult] = await Promise.all([
    testConnection(),
    testRestApi(),
    testEdgeFunction('user-login'),
  ]);
  
  const result: DiagnosticsResult = {
    database: dbResult,
    restApi: restResult,
    edgeFunctions: efResult,
    overall: dbResult.success && restResult.success && efResult.success,
    timestamp: new Date(),
    connectionState: getConnectionState(),
    configStatus,
  };
  
  log.info('Diagnostics complete:', {
    database: dbResult.success,
    restApi: restResult.success,
    edgeFunctions: efResult.success,
    overall: result.overall,
  });
  
  return result;
}

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================

/**
 * Check if we should use fallback (direct database) due to edge function issues
 */
export function shouldUseFallback(): boolean {
  return connectionState.consecutiveFailures >= 3;
}

/**
 * Reset connection state (useful after successful operations)
 */
export function resetConnectionState(): void {
  connectionState = {
    isConnected: false,
    lastChecked: null,
    lastError: null,
    consecutiveFailures: 0,
  };
}

/**
 * Update configuration at runtime
 */
export function updateConfig(updates: Partial<ConnectionConfig>): void {
  Object.assign(config, updates);
  log.info('Configuration updated:', updates);
}

/**
 * Get current configuration
 */
export function getConfig(): ConnectionConfig {
  return { ...config };
}

// =============================================================================
// EXPORTS
// =============================================================================

export { supabase, supabaseAdmin };
export default supabase;
