import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  Platform,
  TextInput,
  Modal,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { showAlert } from '../lib/crossPlatformAlert';


type Phase = 'idle' | 'snapshot' | 'confirm' | 'cleaning' | 'verifying' | 'complete' | 'error';

interface SnapshotData {
  snapshot: Record<string, { count: number; error?: string }>;
  adminUsers: Array<{ id: string; full_name: string; mobile_number: string; role: string; referral_code: string }>;
  nonAdminUserCount: number;
  platformSettings: Array<{ setting_key: string; setting_value: string }>;
  timestamp: string;
}

interface CleanupResult {
  success: boolean;
  totalDeleted: number;
  adminUsersPreserved: number;
  logs: string[];
  errors: string[];
  timestamp: string;
}

interface VerifyResult {
  allClean: boolean;
  results: Record<string, { count: number; clean: boolean; error?: string; adminCount?: number; allZeroBalance?: boolean; preserved?: boolean }>;
  timestamp: string;
}

interface LogEntry {
  time: string;
  message: string;
  type: 'info' | 'success' | 'error' | 'warning';
}

// Table display names and categories
const TABLE_CATEGORIES = [
  {
    name: 'Core User Data',
    icon: 'people' as const,
    color: COLORS.info,
    tables: ['users', 'wallets', 'merchants', 'branches'],
  },
  {
    name: 'Transactions & Payments',
    icon: 'card' as const,
    color: COLORS.success,
    tables: ['transactions', 'topup_requests', 'withdrawal_requests', 'withdrawal_history'],
  },
  {
    name: 'Communication',
    icon: 'notifications' as const,
    color: COLORS.warning,
    tables: ['push_notifications', 'notifications', 'split_bills'],
  },
  {
    name: 'Security & Monitoring',
    icon: 'shield-checkmark' as const,
    color: COLORS.error,
    tables: ['pin_attempts', 'webhook_events', 'webhook_settings', 'webhook_alert_history', 'reconciliation_history'],
  },
  {
    name: 'Referrals & Settings',
    icon: 'settings' as const,
    color: COLORS.primary,
    tables: ['referral_commissions', 'platform_settings'],
  },
];

export default function DataCleanupScreen() {
  const router = useRouter();
  const scrollRef = useRef<ScrollView>(null);

  const [phase, setPhase] = useState<Phase>('idle');
  const [snapshotData, setSnapshotData] = useState<SnapshotData | null>(null);
  const [cleanupResult, setCleanupResult] = useState<CleanupResult | null>(null);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [showSnapshotDetail, setShowSnapshotDetail] = useState(false);

  const addLog = useCallback((message: string, type: LogEntry['type'] = 'info') => {
    const entry: LogEntry = {
      time: new Date().toLocaleTimeString(),
      message,
      type,
    };
    setLogs(prev => [...prev, entry]);
  }, []);

  const clearState = () => {
    setPhase('idle');
    setSnapshotData(null);
    setCleanupResult(null);
    setVerifyResult(null);
    setLogs([]);
    setConfirmText('');
    setShowConfirmModal(false);
    setShowSnapshotDetail(false);
  };

  // =========================================================================
  // STEP 1: Take Snapshot
  // =========================================================================
  const takeSnapshot = async () => {
    setPhase('snapshot');
    setLogs([]);
    addLog('Taking pre-cleanup snapshot...', 'info');

    try {
      const { data, error } = await supabase.functions.invoke('data-cleanup', {
        body: { action: 'snapshot' },
      });

      if (error) throw new Error(error.message);
      if (!data?.success) throw new Error(data?.error || 'Snapshot failed');

      setSnapshotData(data);
      addLog('Snapshot completed successfully', 'success');

      // Calculate total records
      let totalRecords = 0;
      Object.values(data.snapshot).forEach((t: any) => {
        totalRecords += t.count || 0;
      });
      addLog(`Total records across all tables: ${totalRecords}`, 'info');
      addLog(`Admin users found: ${data.adminUsers?.length || 0}`, 'info');
      addLog(`Non-admin users to delete: ${data.nonAdminUserCount}`, 'warning');
      addLog(`Platform settings to preserve: ${data.platformSettings?.length || 0}`, 'info');

      setPhase('confirm');
    } catch (error: any) {
      addLog(`Snapshot failed: ${error.message}`, 'error');
      setPhase('error');
    }
  };

  // =========================================================================
  // STEP 2: Execute Cleanup
  // =========================================================================
  const executeCleanup = async () => {
    setShowConfirmModal(false);
    setConfirmText('');
    setPhase('cleaning');
    addLog('=== STARTING DATA CLEANUP ===', 'warning');
    addLog('Calling data-cleanup edge function...', 'info');

    try {
      const { data, error } = await supabase.functions.invoke('data-cleanup', {
        body: { action: 'cleanup' },
      });

      if (error) throw new Error(error.message);

      setCleanupResult(data);

      // Add server logs to our log
      if (data?.logs) {
        data.logs.forEach((log: string) => {
          const isError = log.includes('ERROR');
          const isSkip = log.includes('SKIP');
          addLog(log, isError ? 'error' : isSkip ? 'warning' : 'success');
        });
      }

      if (data?.errors?.length > 0) {
        addLog(`Cleanup completed with ${data.errors.length} error(s)`, 'warning');
        data.errors.forEach((err: string) => addLog(`Error: ${err}`, 'error'));
      } else {
        addLog(`Cleanup completed successfully! ${data?.totalDeleted || 0} records affected`, 'success');
      }

      addLog(`Admin users preserved: ${data?.adminUsersPreserved || 0}`, 'info');

      // Auto-verify
      addLog('Starting post-cleanup verification...', 'info');
      setPhase('verifying');
      await verifyCleanup();
    } catch (error: any) {
      addLog(`Cleanup failed: ${error.message}`, 'error');
      setPhase('error');
    }
  };

  // =========================================================================
  // STEP 3: Verify Cleanup
  // =========================================================================
  const verifyCleanup = async () => {
    try {
      const { data, error } = await supabase.functions.invoke('data-cleanup', {
        body: { action: 'verify' },
      });

      if (error) throw new Error(error.message);

      setVerifyResult(data);

      if (data?.allClean) {
        addLog('=== VERIFICATION PASSED === All tables are clean!', 'success');
      } else {
        addLog('=== VERIFICATION WARNING === Some tables still have data', 'warning');
        Object.entries(data?.results || {}).forEach(([table, info]: [string, any]) => {
          if (!info.clean) {
            addLog(`  ${table}: ${info.count} record(s) remaining`, 'warning');
          }
        });
      }

      setPhase('complete');
    } catch (error: any) {
      addLog(`Verification failed: ${error.message}`, 'error');
      setPhase('complete'); // Still mark as complete even if verify fails
    }
  };

  // =========================================================================
  // Calculate totals from snapshot
  // =========================================================================
  const getTotalRecords = () => {
    if (!snapshotData) return 0;
    let total = 0;
    Object.entries(snapshotData.snapshot).forEach(([key, val]) => {
      if (key !== 'platform_settings') {
        total += val.count || 0;
      }
    });
    return total;
  };

  const getRecordsToDelete = () => {
    if (!snapshotData) return 0;
    let total = 0;
    Object.entries(snapshotData.snapshot).forEach(([key, val]) => {
      if (key !== 'platform_settings' && key !== 'users' && key !== 'wallets') {
        total += val.count || 0;
      }
    });
    // Add non-admin users and their wallets
    total += snapshotData.nonAdminUserCount;
    return total;
  };

  const toggleCategory = (name: string) => {
    setExpandedCategories(prev => ({ ...prev, [name]: !prev[name] }));
  };

  // =========================================================================
  // RENDER: Phase Indicator
  // =========================================================================
  const renderPhaseIndicator = () => {
    const phases = [
      { key: 'snapshot', label: 'Snapshot', icon: 'camera' as const },
      { key: 'confirm', label: 'Confirm', icon: 'checkmark-circle' as const },
      { key: 'cleaning', label: 'Cleanup', icon: 'trash' as const },
      { key: 'verifying', label: 'Verify', icon: 'shield-checkmark' as const },
      { key: 'complete', label: 'Done', icon: 'flag' as const },
    ];

    const currentIndex = phases.findIndex(p => p.key === phase);

    return (
      <View style={styles.phaseIndicator}>
        {phases.map((p, i) => {
          const isActive = p.key === phase || (phase === 'confirm' && p.key === 'snapshot');
          const isComplete = i < currentIndex || phase === 'complete';
          const isCurrent = p.key === phase;

          return (
            <View key={p.key} style={styles.phaseStep}>
              <View style={[
                styles.phaseCircle,
                isComplete && styles.phaseCircleComplete,
                isCurrent && styles.phaseCircleCurrent,
              ]}>
                <Ionicons
                  name={isComplete ? 'checkmark' : p.icon}
                  size={16}
                  color={isComplete || isCurrent ? '#fff' : COLORS.textMuted}
                />
              </View>
              <Text style={[
                styles.phaseLabel,
                (isComplete || isCurrent) && styles.phaseLabelActive,
              ]}>
                {p.label}
              </Text>
              {i < phases.length - 1 && (
                <View style={[
                  styles.phaseLine,
                  isComplete && styles.phaseLineComplete,
                ]} />
              )}
            </View>
          );
        })}
      </View>
    );
  };

  // =========================================================================
  // RENDER: Snapshot Results
  // =========================================================================
  const renderSnapshotResults = () => {
    if (!snapshotData) return null;

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeaderLeft}>
            <Ionicons name="camera" size={22} color={COLORS.info} />
            <Text style={styles.sectionTitle}>Pre-Cleanup Snapshot</Text>
          </View>
          <Text style={styles.sectionTimestamp}>
            {new Date(snapshotData.timestamp).toLocaleTimeString()}
          </Text>
        </View>

        {/* Summary Cards */}
        <View style={styles.summaryGrid}>
          <View style={[styles.summaryCard, { borderLeftColor: COLORS.info }]}>
            <Text style={styles.summaryValue}>{getTotalRecords()}</Text>
            <Text style={styles.summaryLabel}>Total Records</Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: COLORS.error }]}>
            <Text style={[styles.summaryValue, { color: COLORS.error }]}>{getRecordsToDelete()}</Text>
            <Text style={styles.summaryLabel}>To Delete</Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: COLORS.success }]}>
            <Text style={[styles.summaryValue, { color: COLORS.success }]}>{snapshotData.adminUsers.length}</Text>
            <Text style={styles.summaryLabel}>Admin Preserved</Text>
          </View>
          <View style={[styles.summaryCard, { borderLeftColor: COLORS.warning }]}>
            <Text style={[styles.summaryValue, { color: COLORS.warning }]}>{snapshotData.platformSettings.length}</Text>
            <Text style={styles.summaryLabel}>Settings Kept</Text>
          </View>
        </View>

        {/* Admin Users to Preserve */}
        <View style={styles.preserveCard}>
          <View style={styles.preserveHeader}>
            <Ionicons name="shield" size={18} color={COLORS.success} />
            <Text style={styles.preserveTitle}>Users to Preserve</Text>
          </View>
          {snapshotData.adminUsers.length === 0 ? (
            <View style={styles.warningBanner}>
              <Ionicons name="warning" size={18} color={COLORS.warning} />
              <Text style={styles.warningText}>No admin users found! All users will be deleted.</Text>
            </View>
          ) : (
            snapshotData.adminUsers.map((user, i) => (
              <View key={user.id} style={styles.adminUserRow}>
                <View style={styles.adminUserAvatar}>
                  <Ionicons name="person" size={16} color={COLORS.success} />
                </View>
                <View style={styles.adminUserInfo}>
                  <Text style={styles.adminUserName}>{user.full_name}</Text>
                  <Text style={styles.adminUserMobile}>{user.mobile_number} | {user.role}</Text>
                </View>
                <View style={styles.preserveBadge}>
                  <Ionicons name="lock-closed" size={12} color={COLORS.success} />
                  <Text style={styles.preserveBadgeText}>KEEP</Text>
                </View>
              </View>
            ))
          )}
        </View>

        {/* Table Details Toggle */}
        <TouchableOpacity
          style={styles.detailToggle}
          onPress={() => setShowSnapshotDetail(!showSnapshotDetail)}
        >
          <Text style={styles.detailToggleText}>
            {showSnapshotDetail ? 'Hide' : 'Show'} Table Details
          </Text>
          <Ionicons
            name={showSnapshotDetail ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={COLORS.secondary}
          />
        </TouchableOpacity>

        {showSnapshotDetail && (
          <View style={styles.tableDetails}>
            {TABLE_CATEGORIES.map((cat) => (
              <View key={cat.name} style={styles.categorySection}>
                <TouchableOpacity
                  style={styles.categoryHeader}
                  onPress={() => toggleCategory(cat.name)}
                >
                  <View style={[styles.categoryIcon, { backgroundColor: cat.color + '15' }]}>
                    <Ionicons name={cat.icon} size={16} color={cat.color} />
                  </View>
                  <Text style={styles.categoryName}>{cat.name}</Text>
                  <Text style={styles.categorySummary}>
                    {cat.tables.reduce((sum, t) => sum + (snapshotData.snapshot[t]?.count || 0), 0)} records
                  </Text>
                  <Ionicons
                    name={expandedCategories[cat.name] ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={COLORS.textMuted}
                  />
                </TouchableOpacity>

                {expandedCategories[cat.name] && (
                  <View style={styles.categoryTables}>
                    {cat.tables.map((table) => {
                      const info = snapshotData.snapshot[table];
                      const isPreserved = table === 'platform_settings';
                      return (
                        <View key={table} style={styles.tableRow}>
                          <View style={[
                            styles.tableCountBadge,
                            { backgroundColor: (info?.count || 0) > 0 ? (isPreserved ? COLORS.success + '20' : COLORS.error + '20') : COLORS.background },
                          ]}>
                            <Text style={[
                              styles.tableCount,
                              { color: (info?.count || 0) > 0 ? (isPreserved ? COLORS.success : COLORS.error) : COLORS.textMuted },
                            ]}>
                              {info?.count || 0}
                            </Text>
                          </View>
                          <Text style={styles.tableName}>{table}</Text>
                          {isPreserved && (
                            <View style={styles.preserveTag}>
                              <Text style={styles.preserveTagText}>PRESERVE</Text>
                            </View>
                          )}
                          {info?.error && (
                            <Ionicons name="alert-circle" size={14} color={COLORS.warning} />
                          )}
                        </View>
                      );
                    })}
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  // =========================================================================
  // RENDER: Cleanup Results
  // =========================================================================
  const renderCleanupResults = () => {
    if (!cleanupResult) return null;

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeaderLeft}>
            <Ionicons name="trash" size={22} color={cleanupResult.success ? COLORS.success : COLORS.error} />
            <Text style={styles.sectionTitle}>Cleanup Results</Text>
          </View>
        </View>

        <View style={[
          styles.resultBanner,
          { backgroundColor: cleanupResult.success ? COLORS.success + '15' : COLORS.error + '15' },
        ]}>
          <Ionicons
            name={cleanupResult.success ? 'checkmark-circle' : 'alert-circle'}
            size={28}
            color={cleanupResult.success ? COLORS.success : COLORS.error}
          />
          <View style={styles.resultBannerContent}>
            <Text style={[
              styles.resultBannerTitle,
              { color: cleanupResult.success ? COLORS.success : COLORS.error },
            ]}>
              {cleanupResult.success ? 'Cleanup Successful' : 'Cleanup Completed with Errors'}
            </Text>
            <Text style={styles.resultBannerSubtitle}>
              {cleanupResult.totalDeleted} records deleted | {cleanupResult.adminUsersPreserved} admin(s) preserved
            </Text>
          </View>
        </View>

        {cleanupResult.errors.length > 0 && (
          <View style={styles.errorsCard}>
            <Text style={styles.errorsTitle}>
              <Ionicons name="warning" size={16} color={COLORS.error} /> Errors ({cleanupResult.errors.length})
            </Text>
            {cleanupResult.errors.map((err, i) => (
              <Text key={i} style={styles.errorItem}>{err}</Text>
            ))}
          </View>
        )}
      </View>
    );
  };

  // =========================================================================
  // RENDER: Verification Results
  // =========================================================================
  const renderVerifyResults = () => {
    if (!verifyResult) return null;

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeaderLeft}>
            <Ionicons name="shield-checkmark" size={22} color={verifyResult.allClean ? COLORS.success : COLORS.warning} />
            <Text style={styles.sectionTitle}>Verification Results</Text>
          </View>
        </View>

        <View style={[
          styles.resultBanner,
          { backgroundColor: verifyResult.allClean ? COLORS.success + '15' : COLORS.warning + '15' },
        ]}>
          <Ionicons
            name={verifyResult.allClean ? 'checkmark-done-circle' : 'alert-circle'}
            size={28}
            color={verifyResult.allClean ? COLORS.success : COLORS.warning}
          />
          <View style={styles.resultBannerContent}>
            <Text style={[
              styles.resultBannerTitle,
              { color: verifyResult.allClean ? COLORS.success : COLORS.warning },
            ]}>
              {verifyResult.allClean ? 'All Tables Clean' : 'Some Tables Have Remaining Data'}
            </Text>
            <Text style={styles.resultBannerSubtitle}>
              {Object.values(verifyResult.results).filter((r: any) => r.clean).length} / {Object.keys(verifyResult.results).length} tables verified clean
            </Text>
          </View>
        </View>

        <View style={styles.verifyGrid}>
          {Object.entries(verifyResult.results).map(([table, info]: [string, any]) => (
            <View key={table} style={[
              styles.verifyItem,
              { borderLeftColor: info.clean ? COLORS.success : (info.preserved ? COLORS.info : COLORS.warning) },
            ]}>
              <View style={styles.verifyItemHeader}>
                <Ionicons
                  name={info.clean ? 'checkmark-circle' : (info.preserved ? 'information-circle' : 'alert-circle')}
                  size={16}
                  color={info.clean ? COLORS.success : (info.preserved ? COLORS.info : COLORS.warning)}
                />
                <Text style={styles.verifyTableName}>{table}</Text>
              </View>
              <Text style={styles.verifyCount}>
                {info.count || 0} record{(info.count || 0) !== 1 ? 's' : ''}
                {info.adminCount !== undefined ? ` (${info.adminCount} admin)` : ''}
                {info.allZeroBalance !== undefined ? ` | Balance: ${info.allZeroBalance ? 'Reset' : 'NOT reset'}` : ''}
                {info.preserved ? ' (preserved)' : ''}
              </Text>
            </View>
          ))}
        </View>
      </View>
    );
  };

  // =========================================================================
  // RENDER: Execution Logs
  // =========================================================================
  const renderLogs = () => {
    if (logs.length === 0) return null;

    return (
      <View style={styles.section}>
        <TouchableOpacity
          style={styles.logsToggle}
          onPress={() => setShowLogs(!showLogs)}
        >
          <View style={styles.sectionHeaderLeft}>
            <Ionicons name="terminal" size={22} color={COLORS.textSecondary} />
            <Text style={styles.sectionTitle}>Execution Logs ({logs.length})</Text>
          </View>
          <Ionicons
            name={showLogs ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={COLORS.textMuted}
          />
        </TouchableOpacity>

        {showLogs && (
          <View style={styles.logsContainer}>
            {logs.map((log, i) => (
              <View key={i} style={styles.logEntry}>
                <Text style={styles.logTime}>{log.time}</Text>
                <View style={[
                  styles.logDot,
                  {
                    backgroundColor:
                      log.type === 'success' ? COLORS.success :
                      log.type === 'error' ? COLORS.error :
                      log.type === 'warning' ? COLORS.warning :
                      COLORS.info,
                  },
                ]} />
                <Text style={[
                  styles.logMessage,
                  {
                    color:
                      log.type === 'success' ? COLORS.success :
                      log.type === 'error' ? COLORS.error :
                      log.type === 'warning' ? COLORS.warning :
                      COLORS.textSecondary,
                  },
                ]}>
                  {log.message}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  // =========================================================================
  // RENDER: Action Buttons
  // =========================================================================
  const renderActions = () => {
    if (phase === 'idle') {
      return (
        <View style={styles.actionsContainer}>
          <View style={styles.dangerZone}>
            <View style={styles.dangerHeader}>
              <Ionicons name="nuclear" size={24} color={COLORS.error} />
              <Text style={styles.dangerTitle}>Data Cleanup</Text>
            </View>
            <Text style={styles.dangerDescription}>
              This will permanently delete all user data, transactions, logs, and other non-essential records. Only admin user accounts and platform settings will be preserved.
            </Text>

            <View style={styles.whatWillHappen}>
              <Text style={styles.whatWillHappenTitle}>What will be deleted:</Text>
              <View style={styles.deleteItem}>
                <Ionicons name="close-circle" size={14} color={COLORS.error} />
                <Text style={styles.deleteItemText}>All non-admin users and their wallets</Text>
              </View>
              <View style={styles.deleteItem}>
                <Ionicons name="close-circle" size={14} color={COLORS.error} />
                <Text style={styles.deleteItemText}>All merchants, branches, and bank accounts</Text>
              </View>
              <View style={styles.deleteItem}>
                <Ionicons name="close-circle" size={14} color={COLORS.error} />
                <Text style={styles.deleteItemText}>All transactions, top-ups, and withdrawals</Text>
              </View>
              <View style={styles.deleteItem}>
                <Ionicons name="close-circle" size={14} color={COLORS.error} />
                <Text style={styles.deleteItemText}>All notifications, webhooks, and logs</Text>
              </View>
              <View style={styles.deleteItem}>
                <Ionicons name="close-circle" size={14} color={COLORS.error} />
                <Text style={styles.deleteItemText}>All split bills and referral commissions</Text>
              </View>
            </View>

            <View style={styles.whatWillPreserve}>
              <Text style={styles.whatWillPreserveTitle}>What will be preserved:</Text>
              <View style={styles.preserveItem}>
                <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                <Text style={styles.preserveItemText}>Admin user accounts</Text>
              </View>
              <View style={styles.preserveItem}>
                <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                <Text style={styles.preserveItemText}>Platform settings (commission rates, etc.)</Text>
              </View>
              <View style={styles.preserveItem}>
                <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                <Text style={styles.preserveItemText}>Admin wallets (reset to RM 0.00)</Text>
              </View>
            </View>

            <TouchableOpacity
              style={styles.startButton}
              onPress={takeSnapshot}
            >
              <Ionicons name="camera" size={20} color="#fff" />
              <Text style={styles.startButtonText}>Take Snapshot & Review</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (phase === 'confirm') {
      return (
        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={styles.cleanupButton}
            onPress={() => setShowConfirmModal(true)}
          >
            <Ionicons name="trash" size={20} color="#fff" />
            <Text style={styles.cleanupButtonText}>Execute Cleanup</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.cancelButton}
            onPress={clearState}
          >
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (phase === 'cleaning' || phase === 'verifying' || phase === 'snapshot') {
      return (
        <View style={styles.actionsContainer}>
          <View style={styles.progressCard}>
            <ActivityIndicator size="large" color={COLORS.secondary} />
            <Text style={styles.progressText}>
              {phase === 'snapshot' ? 'Taking snapshot...' :
               phase === 'cleaning' ? 'Cleaning up data...' :
               'Verifying cleanup...'}
            </Text>
            <Text style={styles.progressSubtext}>Please do not close this page</Text>
          </View>
        </View>
      );
    }

    if (phase === 'complete') {
      return (
        <View style={styles.actionsContainer}>
          <View style={styles.completeActions}>
            <TouchableOpacity
              style={styles.newCleanupButton}
              onPress={clearState}
            >
              <Ionicons name="refresh" size={18} color={COLORS.text} />
              <Text style={styles.newCleanupButtonText}>New Cleanup</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.testButton}
              onPress={() => router.push('/admin/payment-test')}
            >
              <Ionicons name="flask" size={18} color="#fff" />
              <Text style={styles.testButtonText}>Run Payment Test</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.dashboardButton}
            onPress={() => router.push('/admin')}
          >
            <Ionicons name="grid" size={18} color={COLORS.secondary} />
            <Text style={styles.dashboardButtonText}>Back to Dashboard</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (phase === 'error') {
      return (
        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={clearState}
          >
            <Ionicons name="refresh" size={18} color="#fff" />
            <Text style={styles.retryButtonText}>Start Over</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return null;
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.headerContent}>
          <Text style={styles.headerTitle}>Data Cleanup</Text>
          <Text style={styles.headerSubtitle}>Reset system for testing</Text>
        </View>
        <View style={[
          styles.phaseBadge,
          {
            backgroundColor:
              phase === 'idle' ? COLORS.textMuted + '20' :
              phase === 'complete' ? COLORS.success + '20' :
              phase === 'error' ? COLORS.error + '20' :
              COLORS.warning + '20',
          },
        ]}>
          <Text style={[
            styles.phaseBadgeText,
            {
              color:
                phase === 'idle' ? COLORS.textMuted :
                phase === 'complete' ? COLORS.success :
                phase === 'error' ? COLORS.error :
                COLORS.warning,
            },
          ]}>
            {phase === 'idle' ? 'Ready' :
             phase === 'snapshot' ? 'Scanning' :
             phase === 'confirm' ? 'Review' :
             phase === 'cleaning' ? 'Cleaning' :
             phase === 'verifying' ? 'Verifying' :
             phase === 'complete' ? 'Complete' :
             'Error'}
          </Text>
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Phase Indicator */}
        {phase !== 'idle' && renderPhaseIndicator()}

        {/* Snapshot Results */}
        {snapshotData && renderSnapshotResults()}

        {/* Cleanup Results */}
        {cleanupResult && renderCleanupResults()}

        {/* Verification Results */}
        {verifyResult && renderVerifyResults()}

        {/* Execution Logs */}
        {renderLogs()}

        {/* Action Buttons */}
        {renderActions()}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Confirmation Modal */}
      <Modal
        visible={showConfirmModal}
        animationType="fade"
        transparent
        onRequestClose={() => setShowConfirmModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.confirmModal}>
            <View style={styles.confirmIconContainer}>
              <Ionicons name="warning" size={48} color={COLORS.error} />
            </View>

            <Text style={styles.confirmTitle}>Confirm Data Cleanup</Text>
            <Text style={styles.confirmDescription}>
              This action is irreversible. All non-admin data will be permanently deleted.
            </Text>

            <View style={styles.confirmStats}>
              <View style={styles.confirmStatRow}>
                <Text style={styles.confirmStatLabel}>Records to delete:</Text>
                <Text style={[styles.confirmStatValue, { color: COLORS.error }]}>{getRecordsToDelete()}</Text>
              </View>
              <View style={styles.confirmStatRow}>
                <Text style={styles.confirmStatLabel}>Admin users preserved:</Text>
                <Text style={[styles.confirmStatValue, { color: COLORS.success }]}>{snapshotData?.adminUsers.length || 0}</Text>
              </View>
            </View>

            <Text style={styles.confirmInputLabel}>
              Type <Text style={{ fontWeight: '700', color: COLORS.error }}>DELETE ALL</Text> to confirm:
            </Text>
            <TextInput
              style={styles.confirmInput}
              value={confirmText}
              onChangeText={setConfirmText}
              placeholder="Type DELETE ALL"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
            />

            <View style={styles.confirmButtons}>
              <TouchableOpacity
                style={styles.confirmCancelBtn}
                onPress={() => {
                  setShowConfirmModal(false);
                  setConfirmText('');
                }}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.confirmDeleteBtn,
                  confirmText !== 'DELETE ALL' && styles.confirmDeleteBtnDisabled,
                ]}
                onPress={executeCleanup}
                disabled={confirmText !== 'DELETE ALL'}
              >
                <Ionicons name="trash" size={18} color="#fff" />
                <Text style={styles.confirmDeleteText}>Delete All Data</Text>
              </TouchableOpacity>
            </View>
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
    paddingHorizontal: SPACING.lg,
    paddingTop: Platform.OS === 'web' ? SPACING.lg : 60,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.background,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  headerContent: {
    flex: 1,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  phaseBadge: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
  },
  phaseBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  scrollContent: {
    padding: SPACING.lg,
  },

  // Phase Indicator
  phaseIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xl,
    paddingHorizontal: SPACING.sm,
  },
  phaseStep: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  phaseCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    borderWidth: 2,
    borderColor: COLORS.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  phaseCircleComplete: {
    backgroundColor: COLORS.success,
    borderColor: COLORS.success,
  },
  phaseCircleCurrent: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  phaseLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '500',
    position: 'absolute',
    top: 36,
    width: 60,
    textAlign: 'center',
    left: -14,
  },
  phaseLabelActive: {
    color: COLORS.text,
    fontWeight: '600',
  },
  phaseLine: {
    width: 30,
    height: 2,
    backgroundColor: COLORS.border,
    marginHorizontal: 4,
  },
  phaseLineComplete: {
    backgroundColor: COLORS.success,
  },

  // Section
  section: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 17,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  sectionTimestamp: {
    color: COLORS.textMuted,
    fontSize: 11,
  },

  // Summary Grid
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  summaryCard: {
    flex: 1,
    minWidth: 130,
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderLeftWidth: 3,
  },
  summaryValue: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },

  // Preserve Card
  preserveCard: {
    backgroundColor: COLORS.success + '08',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.success + '20',
  },
  preserveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  preserveTitle: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  adminUserRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.success + '15',
  },
  adminUserAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.success + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  adminUserInfo: {
    flex: 1,
  },
  adminUserName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  adminUserMobile: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  preserveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '15',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: BORDER_RADIUS.sm,
  },
  preserveBadgeText: {
    color: COLORS.success,
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 3,
  },
  warningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warning + '15',
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  warningText: {
    color: COLORS.warning,
    fontSize: 13,
    marginLeft: SPACING.sm,
    flex: 1,
  },

  // Detail Toggle
  detailToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
  },
  detailToggleText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
    marginRight: SPACING.xs,
  },

  // Table Details
  tableDetails: {
    marginTop: SPACING.sm,
  },
  categorySection: {
    marginBottom: SPACING.sm,
  },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
  },
  categoryIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  categoryName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  categorySummary: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginRight: SPACING.sm,
  },
  categoryTables: {
    paddingLeft: SPACING.xl,
    paddingTop: SPACING.xs,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  tableCountBadge: {
    minWidth: 36,
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  tableCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  tableName: {
    color: COLORS.text,
    fontSize: 12,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
    flex: 1,
  },
  preserveTag: {
    backgroundColor: COLORS.success + '15',
    paddingHorizontal: SPACING.xs,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  preserveTagText: {
    color: COLORS.success,
    fontSize: 9,
    fontWeight: '700',
  },

  // Result Banner
  resultBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  resultBannerContent: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  resultBannerTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  resultBannerSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  // Errors Card
  errorsCard: {
    backgroundColor: COLORS.error + '08',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.error,
  },
  errorsTitle: {
    color: COLORS.error,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  errorItem: {
    color: COLORS.error,
    fontSize: 12,
    marginBottom: 4,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
  },

  // Verify Grid
  verifyGrid: {
    gap: SPACING.xs,
  },
  verifyItem: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm,
    borderLeftWidth: 3,
  },
  verifyItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  verifyTableName: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  verifyCount: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: 2,
    marginLeft: 22,
  },

  // Logs
  logsToggle: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logsContainer: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.sm,
    maxHeight: 400,
  },
  logEntry: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 3,
  },
  logTime: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
    width: 70,
    marginRight: SPACING.xs,
  },
  logDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 5,
    marginRight: SPACING.xs,
  },
  logMessage: {
    fontSize: 11,
    flex: 1,
    lineHeight: 16,
    fontFamily: Platform.OS === 'web' ? 'monospace' : undefined,
  },

  // Actions
  actionsContainer: {
    marginTop: SPACING.md,
  },

  // Danger Zone
  dangerZone: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.error + '30',
  },
  dangerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  dangerTitle: {
    color: COLORS.error,
    fontSize: 20,
    fontWeight: '700',
    marginLeft: SPACING.sm,
  },
  dangerDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.lg,
  },
  whatWillHappen: {
    backgroundColor: COLORS.error + '08',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  whatWillHappenTitle: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  deleteItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  deleteItemText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  whatWillPreserve: {
    backgroundColor: COLORS.success + '08',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  whatWillPreserveTitle: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  preserveItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  preserveItemText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  startButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.info,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  startButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },

  // Cleanup Button
  cleanupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.error,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  cleanupButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },

  // Progress
  progressCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  progressText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  progressSubtext: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: SPACING.xs,
  },

  // Complete Actions
  completeActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  newCleanupButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  newCleanupButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  testButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  testButtonText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  dashboardButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
  },
  dashboardButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },

  // Retry
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.error,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  retryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },

  // Confirmation Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  confirmModal: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
  },
  confirmIconContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.error + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  confirmDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  confirmStats: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
    marginBottom: SPACING.lg,
  },
  confirmStatRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  confirmStatLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  confirmStatValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  confirmInputLabel: {
    color: COLORS.text,
    fontSize: 13,
    marginBottom: SPACING.sm,
    alignSelf: 'flex-start',
  },
  confirmInput: {
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    fontSize: 16,
    fontWeight: '600',
    textAlign: 'center',
    width: '100%',
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    letterSpacing: 2,
  },
  confirmButtons: {
    flexDirection: 'row',
    width: '100%',
    gap: SPACING.md,
  },
  confirmCancelBtn: {
    flex: 1,
    backgroundColor: COLORS.background,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
  },
  confirmCancelText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    fontWeight: '600',
  },
  confirmDeleteBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: COLORS.error,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDeleteBtnDisabled: {
    backgroundColor: COLORS.error + '40',
  },
  confirmDeleteText: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
});
