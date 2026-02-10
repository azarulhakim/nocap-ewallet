import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { 
  supabase, 
  supabaseUrl, 
  supabaseKey,
  supabaseServiceKey,
  invokeEdgeFunction,
  testConnection,
  testEdgeFunction,
  testRestApi,
  runDiagnostics,
  getConnectionState,
  restQuery,
} from '../lib/supabase';


interface TestResult {
  name: string;
  status: 'pending' | 'success' | 'error' | 'warning';
  message: string;
  details?: any;
  duration?: number;
}

export default function EdgeFunctionTestScreen() {
  const router = useRouter();
  const [results, setResults] = useState<TestResult[]>([]);
  const [isRunning, setIsRunning] = useState(false);

  const addResult = (result: TestResult) => {
    setResults(prev => {
      const existing = prev.findIndex(r => r.name === result.name);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = result;
        return updated;
      }
      return [...prev, result];
    });
  };

  const runAllTests = async () => {
    setIsRunning(true);
    setResults([]);

    // Test 1: Direct Database Query (Supabase Client)
    await testDirectDatabase();
    
    // Test 2: REST API Direct Query
    await testRestApiDirect();
    
    // Test 3: Find Test User
    await testFindUser();
    
    // Test 4: Edge Function Health Check
    await testEdgeFunctionHealth();
    
    // Test 5: Edge Function Login
    await testEdgeFunctionLogin();
    
    // Test 6: Run Full Diagnostics
    await testDiagnostics();
    
    // Test 7: Connection State
    await testConnectionState();

    setIsRunning(false);
  };

  const testDirectDatabase = async () => {
    addResult({ name: 'Supabase Client Query', status: 'pending', message: 'Testing...' });
    const startTime = Date.now();
    
    try {
      const { data, error } = await supabase
        .from('users')
        .select('id, mobile_number, full_name, role')
        .limit(5);

      const duration = Date.now() - startTime;

      if (error) {
        addResult({
          name: 'Supabase Client Query',
          status: 'error',
          message: `Error: ${error.message}`,
          details: error,
          duration,
        });
      } else {
        addResult({
          name: 'Supabase Client Query',
          status: 'success',
          message: `Found ${data?.length || 0} users`,
          details: data?.map(u => ({ id: u.id, mobile: u.mobile_number, role: u.role })),
          duration,
        });
      }
    } catch (e: any) {
      addResult({
        name: 'Supabase Client Query',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };

  const testRestApiDirect = async () => {
    addResult({ name: 'REST API Direct Query', status: 'pending', message: 'Testing...' });
    const startTime = Date.now();
    
    try {
      const { data, error } = await restQuery('users', {
        select: 'id,mobile_number,full_name,role',
        limit: 5,
        timeoutMs: 10000,
      });

      const duration = Date.now() - startTime;

      if (error) {
        addResult({
          name: 'REST API Direct Query',
          status: 'error',
          message: `Error: ${error.message}`,
          details: error,
          duration,
        });
      } else {
        const users = Array.isArray(data) ? data : [];
        addResult({
          name: 'REST API Direct Query',
          status: 'success',
          message: `Found ${users.length} users via REST API`,
          details: users.map((u: any) => ({ id: u.id, mobile: u.mobile_number, role: u.role })),
          duration,
        });
      }
    } catch (e: any) {
      addResult({
        name: 'REST API Direct Query',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };

  const testFindUser = async () => {
    addResult({ name: 'Find Test User (0111111111)', status: 'pending', message: 'Testing...' });
    const startTime = Date.now();
    
    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('mobile_number', '0111111111')
        .maybeSingle();

      const duration = Date.now() - startTime;

      if (error) {
        addResult({
          name: 'Find Test User (0111111111)',
          status: 'error',
          message: `Error: ${error.message}`,
          details: error,
          duration,
        });
      } else if (data) {
        addResult({
          name: 'Find Test User (0111111111)',
          status: 'success',
          message: `Found: ${data.full_name} (${data.role})`,
          details: {
            id: data.id,
            mobile: data.mobile_number,
            name: data.full_name,
            role: data.role,
            status: data.status,
            hasPassword: !!data.password_hash,
            passwordType: data.password_hash?.startsWith('$2') ? 'bcrypt' : 
                         data.password_hash?.startsWith('sha256:') ? 'sha256' : 'plain',
          },
          duration,
        });
      } else {
        addResult({
          name: 'Find Test User (0111111111)',
          status: 'warning',
          message: 'User not found in database',
          duration,
        });
      }
    } catch (e: any) {
      addResult({
        name: 'Find Test User (0111111111)',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };

  const testEdgeFunctionHealth = async () => {
    addResult({ name: 'Edge Function Health Check', status: 'pending', message: 'Testing...' });
    const startTime = Date.now();
    
    try {
      const result = await testEdgeFunction('user-login');
      const duration = Date.now() - startTime;

      addResult({
        name: 'Edge Function Health Check',
        status: result.success ? 'success' : 'error',
        message: result.message,
        details: { ...result.details, latency: result.latency },
        duration,
      });
    } catch (e: any) {
      addResult({
        name: 'Edge Function Health Check',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };

  const testEdgeFunctionLogin = async () => {
    addResult({ name: 'Edge Function Login Test', status: 'pending', message: 'Testing...' });
    const startTime = Date.now();
    
    try {
      // Use correct test credentials: 0111111111 / 111111
      const { data, error, duration: apiDuration } = await invokeEdgeFunction('user-login', {
        mobile_number: '0111111111',
        password: '111111',
      }, {
        timeoutMs: 15000,
        retries: 1,
      });

      const duration = Date.now() - startTime;

      if (error) {
        addResult({
          name: 'Edge Function Login Test',
          status: 'error',
          message: `Error: ${error.message}`,
          details: error,
          duration,
        });
      } else if (data?.success) {
        addResult({
          name: 'Edge Function Login Test',
          status: 'success',
          message: `Login successful: ${data.user?.full_name}`,
          details: {
            userId: data.user?.id,
            role: data.user?.role,
            hasWallet: !!data.wallet,
            walletBalance: data.wallet?.balance,
            apiDuration,
          },
          duration,
        });
      } else {
        addResult({
          name: 'Edge Function Login Test',
          status: 'warning',
          message: data?.error || 'Login failed - check credentials',
          details: data,
          duration,
        });
      }
    } catch (e: any) {
      addResult({
        name: 'Edge Function Login Test',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };



  const testDiagnostics = async () => {
    addResult({ name: 'Full Diagnostics', status: 'pending', message: 'Running...' });
    const startTime = Date.now();
    
    try {
      const result = await runDiagnostics();
      const duration = Date.now() - startTime;

      addResult({
        name: 'Full Diagnostics',
        status: result.overall ? 'success' : 'warning',
        message: result.overall ? 'All systems operational' : 'Some issues detected',
        details: {
          database: { success: result.database.success, latency: result.database.latency },
          restApi: { success: result.restApi.success, latency: result.restApi.latency },
          edgeFunctions: { success: result.edgeFunctions.success, latency: result.edgeFunctions.latency },
        },
        duration,
      });
    } catch (e: any) {
      addResult({
        name: 'Full Diagnostics',
        status: 'error',
        message: e.message,
        duration: Date.now() - startTime,
      });
    }
  };

  const testConnectionState = async () => {
    const state = getConnectionState();
    addResult({
      name: 'Connection State',
      status: state.isConnected ? 'success' : 'warning',
      message: state.isConnected ? 'Connected' : 'Not connected or unknown',
      details: {
        isConnected: state.isConnected,
        lastChecked: state.lastChecked?.toISOString() || 'Never',
        lastError: state.lastError,
        consecutiveFailures: state.consecutiveFailures,
      },
    });
  };

  const getStatusColor = (status: TestResult['status']) => {
    switch (status) {
      case 'success': return COLORS.success;
      case 'error': return COLORS.error;
      case 'warning': return COLORS.warning;
      default: return COLORS.textMuted;
    }
  };

  const getStatusIcon = (status: TestResult['status']): keyof typeof Ionicons.glyphMap => {
    switch (status) {
      case 'success': return 'checkmark-circle';
      case 'error': return 'close-circle';
      case 'warning': return 'warning';
      default: return 'ellipsis-horizontal';
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
        <Text style={styles.title}>Supabase Connectivity Test</Text>
        <Text style={styles.subtitle}>
          Comprehensive testing for database, REST API, and edge functions
        </Text>
      </View>

      {/* Configuration Info */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Configuration</Text>
        <View style={styles.configItem}>
          <Text style={styles.configLabel}>Supabase URL:</Text>
          <Text style={styles.configValue}>{supabaseUrl}</Text>
        </View>
        <View style={styles.configItem}>
          <Text style={styles.configLabel}>Anon Key:</Text>
          <Text style={styles.configValue}>{supabaseKey.substring(0, 30)}...</Text>
        </View>
        <View style={styles.configItem}>
          <Text style={styles.configLabel}>Service Role Key:</Text>
          <Text style={styles.configValue}>{supabaseServiceKey.substring(0, 30)}...</Text>
        </View>
      </View>


      {/* Run Tests Button */}
      <TouchableOpacity
        style={[styles.runButton, isRunning && styles.runButtonDisabled]}
        onPress={runAllTests}
        disabled={isRunning}
      >
        {isRunning ? (
          <View style={styles.runButtonContent}>
            <ActivityIndicator color={COLORS.primary} size="small" />
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Running Tests...</Text>
          </View>
        ) : (
          <View style={styles.runButtonContent}>
            <Ionicons name="play-circle" size={20} color={COLORS.primary} />
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Run All Tests</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* Test Results */}
      {results.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Test Results ({results.filter(r => r.status === 'success').length}/{results.length} passed)</Text>
          {results.map((result, index) => (
            <View key={index} style={styles.resultItem}>
              <View style={styles.resultHeader}>
                <View style={[styles.statusBadge, { backgroundColor: getStatusColor(result.status) + '20' }]}>
                  <Ionicons 
                    name={getStatusIcon(result.status)} 
                    size={16} 
                    color={getStatusColor(result.status)} 
                  />
                </View>
                <View style={styles.resultInfo}>
                  <Text style={styles.resultName}>{result.name}</Text>
                  <Text style={[styles.resultMessage, { color: getStatusColor(result.status) }]}>
                    {result.message}
                  </Text>
                </View>
                {result.duration !== undefined && (
                  <Text style={styles.duration}>{result.duration}ms</Text>
                )}
              </View>
              {result.details && (
                <View style={styles.detailsBox}>
                  <Text style={styles.detailsText}>
                    {JSON.stringify(result.details, null, 2)}
                  </Text>
                </View>
              )}
            </View>
          ))}
        </View>
      )}

      {/* Connection Methods */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Connection Methods</Text>
        
        <View style={styles.methodItem}>
          <View style={styles.methodHeader}>
            <Ionicons name="server" size={18} color={COLORS.secondary} />
            <Text style={styles.methodTitle}>Supabase Client</Text>
          </View>
          <Text style={styles.methodText}>
            Uses @supabase/supabase-js library for database queries. Recommended for most operations.
          </Text>
        </View>

        <View style={styles.methodItem}>
          <View style={styles.methodHeader}>
            <Ionicons name="code-slash" size={18} color={COLORS.secondary} />
            <Text style={styles.methodTitle}>REST API Direct</Text>
          </View>
          <Text style={styles.methodText}>
            Direct HTTP calls to Supabase REST API. Useful for debugging and when client library has issues.
          </Text>
        </View>

        <View style={styles.methodItem}>
          <View style={styles.methodHeader}>
            <Ionicons name="flash" size={18} color={COLORS.secondary} />
            <Text style={styles.methodTitle}>Edge Functions</Text>
          </View>
          <Text style={styles.methodText}>
            Server-side functions for secure operations like authentication and payment processing.
          </Text>
        </View>
      </View>

      {/* Troubleshooting Guide */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Troubleshooting Guide</Text>
        
        <View style={styles.troubleItem}>
          <Text style={styles.troubleTitle}>Database Connection Issues</Text>
          <Text style={styles.troubleText}>
            {'\u2022'} Verify Supabase URL is correct{'\n'}
            {'\u2022'} Check if anon key has proper permissions{'\n'}
            {'\u2022'} Ensure RLS policies allow access{'\n'}
            {'\u2022'} Check network connectivity
          </Text>
        </View>

        <View style={styles.troubleItem}>
          <Text style={styles.troubleTitle}>Edge Function Issues</Text>
          <Text style={styles.troubleText}>
            {'\u2022'} Check Edge Function logs in Supabase Dashboard{'\n'}
            {'\u2022'} Verify SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set{'\n'}
            {'\u2022'} Ensure function is deployed and active{'\n'}
            {'\u2022'} Check for CORS issues
          </Text>
        </View>

        <View style={styles.troubleItem}>
          <Text style={styles.troubleTitle}>Login Failures</Text>
          <Text style={styles.troubleText}>
            {'\u2022'} Check if user exists in database{'\n'}
            {'\u2022'} Verify password matches (sha256 or plain text){'\n'}
            {'\u2022'} Ensure user status is 'active'{'\n'}
            {'\u2022'} Check for account suspension
          </Text>
        </View>
      </View>

      {/* Test Credentials */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Test Credentials</Text>
        <View style={styles.credentialBox}>
          <Text style={styles.credentialLabel}>Member Account:</Text>
          <Text style={styles.credentialValue}>Mobile: 0111111111</Text>
          <Text style={styles.credentialValue}>Password: 111111</Text>
        </View>
        <View style={styles.credentialBox}>
          <Text style={styles.credentialLabel}>Admin Account:</Text>
          <Text style={styles.credentialValue}>Mobile: 0123456789</Text>
          <Text style={styles.credentialValue}>Password: 123456</Text>
        </View>
      </View>

    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: SPACING.lg,
    paddingTop: 60,
    paddingBottom: 40,
  },
  header: {
    marginBottom: SPACING.xl,
  },
  backButton: {
    marginBottom: SPACING.md,
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  title: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  section: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  configItem: {
    marginBottom: SPACING.sm,
  },
  configLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 2,
  },
  configValue: {
    color: COLORS.text,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  runButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  runButtonDisabled: {
    opacity: 0.7,
  },
  runButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  runButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  resultItem: {
    marginBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: SPACING.md,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  resultInfo: {
    flex: 1,
  },
  resultName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  resultMessage: {
    fontSize: 12,
    marginTop: 2,
  },
  duration: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontFamily: 'monospace',
  },
  detailsBox: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm,
    marginTop: SPACING.sm,
  },
  detailsText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontFamily: 'monospace',
    lineHeight: 14,
  },
  methodItem: {
    marginBottom: SPACING.md,
    paddingBottom: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  methodHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  methodTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  methodText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginLeft: 26,
  },
  troubleItem: {
    marginBottom: SPACING.md,
  },
  troubleTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  troubleText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 20,
  },
  credentialBox: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  credentialLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.xs,
  },
  credentialValue: {
    color: COLORS.text,
    fontSize: 13,
    fontFamily: 'monospace',
  },
});
