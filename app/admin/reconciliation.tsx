
import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl,
  StatusBar, ActivityIndicator, Platform, Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDateTime } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import { showAlert, showAlertWithButtons } from '../lib/crossPlatformAlert';

const { width: SCREEN_WIDTH } = Dimensions.get('window');


type TabKey = 'summary' | 'missing_credit' | 'duplicates' | 'pending_topups' | 'wallet_mismatch' | 'history';

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'summary', label: 'Summary', icon: 'analytics' },
  { key: 'missing_credit', label: 'Missing', icon: 'card' },
  { key: 'duplicates', label: 'Dupes', icon: 'copy' },
  { key: 'pending_topups', label: 'Pending', icon: 'time' },
  { key: 'wallet_mismatch', label: 'Wallets', icon: 'wallet' },
  { key: 'history', label: 'History', icon: 'document-text' },
];

export default function ReconciliationScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('summary');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [hasRun, setHasRun] = useState(false);

  // Reconciliation data
  const [completedNoCredit, setCompletedNoCredit] = useState<any[]>([]);
  const [duplicateTransactions, setDuplicateTransactions] = useState<any[]>([]);
  const [webhookPending, setWebhookPending] = useState<any[]>([]);
  const [walletMismatches, setWalletMismatches] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [fixingId, setFixingId] = useState<string | null>(null);
  const [fixingAll, setFixingAll] = useState<string | null>(null);

  const runReconciliation = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('reconciliation', { action: 'run-reconciliation' }, { timeoutMs: 60000 });
      if (error) {
        showAlert('Error', error.message || 'Failed to run reconciliation');
      } else if (data?.success) {
        setCompletedNoCredit(data.completed_no_credit || []);
        setDuplicateTransactions(data.duplicate_transactions || []);
        setWebhookPending(data.webhook_success_topup_pending || []);
        setWalletMismatches(data.wallet_mismatches || []);
        setSummary(data.summary);
        setHasRun(true);
      }
    } catch (e: any) { showAlert('Error', e.message); }
    finally { setLoading(false); setRefreshing(false); }
  }, []);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('reconciliation', { action: 'get-history', limit: 20 });
      if (!error && data?.success) setHistory(data.history || []);
    } catch (e) { console.error('Error fetching history:', e); }
    finally { setHistoryLoading(false); }
  }, []);

  const handleFix = async (fixAction: string, params: any, itemId: string) => {
    const doFix = async () => {
      setFixingId(itemId);
      try {
        const { data, error } = await invokeEdgeFunction('reconciliation', { action: fixAction, ...params }, { timeoutMs: 30000 });
        if (error) showAlert('Fix Failed', error.message || 'Unknown error');
        else if (data?.success) {
          showAlert('Fixed', data.message || 'Discrepancy fixed successfully');
          runReconciliation();
        } else {
          showAlert('Fix Failed', data?.error || 'Unknown error');
        }
      } catch (e: any) { showAlert('Error', e.message); }
      finally { setFixingId(null); }
    };

    showAlertWithButtons('Confirm Fix', 'Apply this fix? This will modify wallet balances and/or transactions.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Apply Fix', style: 'destructive', onPress: doFix },
    ]);

  };

  const handleFixAll = async (fixType: string, items: any[]) => {
    const doFixAll = async () => {
      setFixingAll(fixType);
      try {
        const { data, error } = await invokeEdgeFunction('reconciliation', { action: 'fix-all', fixType, items }, { timeoutMs: 120000 });
        if (error) showAlert('Error', error.message);
        else if (data) {
          showAlert('Batch Fix Complete', `Fixed: ${data.fixed}/${data.total}\nErrors: ${data.errors}`);
          runReconciliation();
        }
      } catch (e: any) { showAlert('Error', e.message); }
      finally { setFixingAll(null); }
    };

    showAlertWithButtons('Fix All', `Fix all ${items.length} discrepancies? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Fix All', style: 'destructive', onPress: doFixAll },
    ]);

  };

  const onRefresh = async () => { setRefreshing(true); await runReconciliation(); };

  const formatTimeAgo = (dateStr: string) => {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000); const hrs = Math.floor(diffMs / 3600000); const days = Math.floor(diffMs / 86400000);
    if (mins < 1) return 'just now'; if (mins < 60) return `${mins}m ago`; if (hrs < 24) return `${hrs}h ago`; return `${days}d ago`;
  };

  // ============ RENDER: SUMMARY ============
  const renderSummary = () => {
    if (!hasRun) {
      return (
        <View style={st.section}>
          <View style={st.emptyState}>
            <Ionicons name="search-outline" size={64} color={COLORS.textMuted} />
            <Text style={st.emptyTitle}>Reconciliation Tool</Text>
            <Text style={st.emptySubtext}>Cross-reference topup requests, transactions, wallet balances, and webhook events to find discrepancies.</Text>
            <TouchableOpacity style={st.runButton} onPress={runReconciliation} disabled={loading}>
              {loading ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="search" size={20} color="#FFFFFF" /><Text style={st.runButtonText}>Run Reconciliation</Text></>}
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    const cards = [
      { key: 'completed_no_credit', label: 'Missing Credits', count: summary?.completed_no_credit || 0, icon: 'card', color: COLORS.error, desc: 'Completed topups without wallet credit', tab: 'missing_credit' as TabKey },
      { key: 'duplicate_transactions', label: 'Duplicates', count: summary?.duplicate_transactions || 0, icon: 'copy', color: '#F59E0B', desc: 'Duplicate transactions for same topup', tab: 'duplicates' as TabKey },
      { key: 'webhook_success_topup_pending', label: 'Pending Topups', count: summary?.webhook_success_topup_pending || 0, icon: 'time', color: COLORS.info, desc: 'Webhook succeeded but topup still pending', tab: 'pending_topups' as TabKey },
      { key: 'wallet_mismatches', label: 'Wallet Mismatches', count: summary?.wallet_mismatches || 0, icon: 'wallet', color: COLORS.primary, desc: 'Balance vs transaction history mismatch', tab: 'wallet_mismatch' as TabKey },
    ];

    const totalDiscrepancies = summary?.total_discrepancies || 0;
    const isClean = totalDiscrepancies === 0;

    return (
      <>
        <View style={st.section}>
          <View style={[st.overallCard, { borderColor: isClean ? COLORS.success + '40' : COLORS.error + '40' }]}>
            <Ionicons name={isClean ? 'checkmark-circle' : 'alert-circle'} size={40} color={isClean ? COLORS.success : COLORS.error} />
            <Text style={[st.overallTitle, { color: isClean ? COLORS.success : COLORS.error }]}>
              {isClean ? 'All Clear' : `${totalDiscrepancies} Discrepancies Found`}
            </Text>
            <Text style={st.overallSubtext}>
              {isClean ? 'No discrepancies found. All records are consistent.' : 'Review and fix the issues below.'}
            </Text>
          </View>
        </View>

        <View style={st.section}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md }}>
            <Text style={st.sectionTitle}>Discrepancy Breakdown</Text>
            <TouchableOpacity onPress={runReconciliation} disabled={loading} style={st.miniRefreshBtn}>
              {loading ? <ActivityIndicator size="small" color={COLORS.primary} /> : <Ionicons name="refresh" size={16} color={COLORS.primary} />}
            </TouchableOpacity>
          </View>
          {cards.map((card) => (
            <TouchableOpacity key={card.key} style={[st.discrepancyCard, { borderLeftColor: card.color }]} onPress={() => setActiveTab(card.tab)} activeOpacity={0.7}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flex: 1 }}>
                  <View style={[st.discrepancyIcon, { backgroundColor: card.color + '15' }]}>
                    <Ionicons name={card.icon as any} size={20} color={card.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.discrepancyLabel}>{card.label}</Text>
                    <Text style={st.discrepancyDesc}>{card.desc}</Text>
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[st.discrepancyCount, { color: card.count > 0 ? card.color : COLORS.success }]}>{card.count}</Text>
                  {card.count > 0 && <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />}
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      </>
    );
  };

  // ============ RENDER: MISSING CREDITS ============
  const renderMissingCredits = () => (
    <View style={st.section}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm }}>
        <Text style={st.sectionTitle}>Missing Wallet Credits ({completedNoCredit.length})</Text>
        {completedNoCredit.length > 0 && (
          <TouchableOpacity style={[st.fixAllBtn, fixingAll === 'completed_no_credit' && { opacity: 0.5 }]} onPress={() => handleFixAll('completed_no_credit', completedNoCredit)} disabled={fixingAll === 'completed_no_credit'}>
            {fixingAll === 'completed_no_credit' ? <ActivityIndicator size="small" color={COLORS.error} /> : <><Ionicons name="hammer" size={14} color={COLORS.error} /><Text style={st.fixAllBtnText}>Fix All</Text></>}
          </TouchableOpacity>
        )}
      </View>
      <Text style={st.sectionSubtext}>Topups marked as completed but no corresponding wallet credit transaction found.</Text>
      {completedNoCredit.length === 0 ? (
        <View style={st.emptyState}><Ionicons name="checkmark-circle" size={40} color={COLORS.success} /><Text style={[st.emptyText, { color: COLORS.success }]}>No missing credits</Text></View>
      ) : completedNoCredit.map((item, idx) => (
        <View key={item.topup_id || idx} style={st.itemCard}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={st.itemAmount}>{formatCurrency(Number(item.amount))}</Text>
              <Text style={st.itemRef} numberOfLines={1}>Ref: {item.payment_reference || 'N/A'}</Text>
              <Text style={st.itemRef}>Bill: {item.bill_code || 'N/A'}</Text>
              <Text style={st.itemTime}>{formatDateTime(item.created_at)}</Text>
              <Text style={st.itemUserId} numberOfLines={1}>User: {item.user_id?.substring(0, 12)}...</Text>
            </View>
            <TouchableOpacity style={[st.fixButton, fixingId === item.topup_id && { opacity: 0.5 }]} onPress={() => handleFix('fix-missing-credit', { topupId: item.topup_id }, item.topup_id)} disabled={fixingId === item.topup_id}>
              {fixingId === item.topup_id ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="hammer" size={14} color="#FFFFFF" /><Text style={st.fixButtonText}>Fix</Text></>}
            </TouchableOpacity>
          </View>
          <View style={st.issueBox}><Ionicons name="information-circle" size={12} color={COLORS.info} /><Text style={st.issueText}>{item.issue}</Text></View>
        </View>
      ))}
    </View>
  );

  // ============ RENDER: DUPLICATES ============
  const renderDuplicates = () => (
    <View style={st.section}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm }}>
        <Text style={st.sectionTitle}>Duplicate Transactions ({duplicateTransactions.length})</Text>
        {duplicateTransactions.length > 0 && (
          <TouchableOpacity style={[st.fixAllBtn, fixingAll === 'duplicate_transactions' && { opacity: 0.5 }]} onPress={() => handleFixAll('duplicate_transactions', duplicateTransactions)} disabled={fixingAll === 'duplicate_transactions'}>
            {fixingAll === 'duplicate_transactions' ? <ActivityIndicator size="small" color={COLORS.error} /> : <><Ionicons name="hammer" size={14} color={COLORS.error} /><Text style={st.fixAllBtnText}>Fix All</Text></>}
          </TouchableOpacity>
        )}
      </View>
      <Text style={st.sectionSubtext}>Multiple completed transactions for the same topup reference.</Text>
      {duplicateTransactions.length === 0 ? (
        <View style={st.emptyState}><Ionicons name="checkmark-circle" size={40} color={COLORS.success} /><Text style={[st.emptyText, { color: COLORS.success }]}>No duplicates</Text></View>
      ) : duplicateTransactions.map((item, idx) => (
        <View key={item.reference_number || idx} style={[st.itemCard, { borderLeftColor: '#F59E0B' }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={st.itemAmount}>{item.count}x</Text>
                <Text style={[st.itemAmount, { color: COLORS.text }]}>{formatCurrency(Number(item.expected_amount))}</Text>
              </View>
              <Text style={st.itemRef} numberOfLines={1}>Ref: {item.reference_number}</Text>
              <Text style={[st.itemRef, { color: COLORS.error }]}>Excess: {formatCurrency(Number(item.excess_amount))}</Text>
              {item.transactions?.map((tx: any, i: number) => (
                <Text key={i} style={{ fontSize: 10, color: COLORS.textMuted }}>  TX #{i + 1}: {tx.id?.substring(0, 8)}... ({formatCurrency(Number(tx.amount))})</Text>
              ))}
            </View>
            <TouchableOpacity style={[st.fixButton, { backgroundColor: '#F59E0B' }, fixingId === item.reference_number && { opacity: 0.5 }]} onPress={() => handleFix('fix-duplicate-transactions', { referenceNumber: item.reference_number }, item.reference_number)} disabled={fixingId === item.reference_number}>
              {fixingId === item.reference_number ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="hammer" size={14} color="#FFFFFF" /><Text style={st.fixButtonText}>Fix</Text></>}
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );

  // ============ RENDER: PENDING TOPUPS ============
  const renderPendingTopups = () => (
    <View style={st.section}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm }}>
        <Text style={st.sectionTitle}>Webhook OK, Topup Pending ({webhookPending.length})</Text>
        {webhookPending.length > 0 && (
          <TouchableOpacity style={[st.fixAllBtn, fixingAll === 'webhook_success_topup_pending' && { opacity: 0.5 }]} onPress={() => handleFixAll('webhook_success_topup_pending', webhookPending)} disabled={fixingAll === 'webhook_success_topup_pending'}>
            {fixingAll === 'webhook_success_topup_pending' ? <ActivityIndicator size="small" color={COLORS.error} /> : <><Ionicons name="hammer" size={14} color={COLORS.error} /><Text style={st.fixAllBtnText}>Fix All</Text></>}
          </TouchableOpacity>
        )}
      </View>
      <Text style={st.sectionSubtext}>Webhook events processed successfully but the topup record is still not completed.</Text>
      {webhookPending.length === 0 ? (
        <View style={st.emptyState}><Ionicons name="checkmark-circle" size={40} color={COLORS.success} /><Text style={[st.emptyText, { color: COLORS.success }]}>No pending topups</Text></View>
      ) : webhookPending.map((item, idx) => (
        <View key={item.topup_id || idx} style={[st.itemCard, { borderLeftColor: COLORS.info }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={st.itemAmount}>{formatCurrency(Number(item.amount))}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={st.itemRef}>Topup Status: </Text>
                <View style={[st.statusBadge, { backgroundColor: '#F59E0B20' }]}><Text style={[st.statusBadgeText, { color: '#F59E0B' }]}>{item.topup_status}</Text></View>
              </View>
              <Text style={st.itemRef} numberOfLines={1}>Ref: {item.payment_reference || 'N/A'}</Text>
              <Text style={st.itemTime}>Webhook: {formatTimeAgo(item.webhook_created_at)}</Text>
            </View>
            <TouchableOpacity style={[st.fixButton, { backgroundColor: COLORS.info }, fixingId === item.topup_id && { opacity: 0.5 }]} onPress={() => handleFix('fix-pending-topup', { topupId: item.topup_id, webhookEventId: item.webhook_event_id }, item.topup_id)} disabled={fixingId === item.topup_id}>
              {fixingId === item.topup_id ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="hammer" size={14} color="#FFFFFF" /><Text style={st.fixButtonText}>Fix</Text></>}
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );

  // ============ RENDER: WALLET MISMATCHES ============
  const renderWalletMismatches = () => (
    <View style={st.section}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm }}>
        <Text style={st.sectionTitle}>Wallet Mismatches ({walletMismatches.length})</Text>
        {walletMismatches.length > 0 && (
          <TouchableOpacity style={[st.fixAllBtn, fixingAll === 'wallet_mismatches' && { opacity: 0.5 }]} onPress={() => handleFixAll('wallet_mismatches', walletMismatches)} disabled={fixingAll === 'wallet_mismatches'}>
            {fixingAll === 'wallet_mismatches' ? <ActivityIndicator size="small" color={COLORS.error} /> : <><Ionicons name="hammer" size={14} color={COLORS.error} /><Text style={st.fixAllBtnText}>Fix All</Text></>}
          </TouchableOpacity>
        )}
      </View>
      <Text style={st.sectionSubtext}>Wallet balances that don't match the sum of completed transactions.</Text>
      {walletMismatches.length === 0 ? (
        <View style={st.emptyState}><Ionicons name="checkmark-circle" size={40} color={COLORS.success} /><Text style={[st.emptyText, { color: COLORS.success }]}>All wallets balanced</Text></View>
      ) : walletMismatches.map((item, idx) => (
        <View key={item.wallet_id || idx} style={[st.itemCard, { borderLeftColor: COLORS.primary }]}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Text style={st.itemName}>{item.user_name}</Text>
              <Text style={st.itemRef}>{item.user_mobile}</Text>
              <View style={{ flexDirection: 'row', gap: SPACING.lg, marginTop: 6 }}>
                <View>
                  <Text style={{ fontSize: 10, color: COLORS.textMuted }}>Current</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.text }}>{formatCurrency(item.current_balance)}</Text>
                </View>
                <View>
                  <Text style={{ fontSize: 10, color: COLORS.textMuted }}>Expected</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: COLORS.success }}>{formatCurrency(item.calculated_balance)}</Text>
                </View>
                <View>
                  <Text style={{ fontSize: 10, color: COLORS.textMuted }}>Diff</Text>
                  <Text style={{ fontSize: 16, fontWeight: '700', color: item.direction === 'over' ? COLORS.error : COLORS.info }}>
                    {item.direction === 'over' ? '+' : '-'}{formatCurrency(item.difference)}
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 10, color: COLORS.textMuted, marginTop: 4 }}>{item.transaction_count} transactions</Text>
            </View>
            <TouchableOpacity style={[st.fixButton, { backgroundColor: COLORS.primary }, fixingId === item.wallet_id && { opacity: 0.5 }]} onPress={() => handleFix('fix-wallet-mismatch', { userId: item.user_id, walletId: item.wallet_id }, item.wallet_id)} disabled={fixingId === item.wallet_id}>
              {fixingId === item.wallet_id ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="hammer" size={14} color="#FFFFFF" /><Text style={st.fixButtonText}>Fix</Text></>}
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );

  // ============ RENDER: HISTORY ============
  const renderHistory = () => {
    if (!historyLoading && history.length === 0 && !loading) {
      fetchHistory();
    }
    return (
      <View style={st.section}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md }}>
          <Text style={st.sectionTitle}>Reconciliation History</Text>
          <TouchableOpacity onPress={fetchHistory} style={st.miniRefreshBtn}><Ionicons name="refresh" size={16} color={COLORS.primary} /></TouchableOpacity>
        </View>
        {historyLoading ? <ActivityIndicator size="small" color={COLORS.primary} style={{ marginVertical: SPACING.lg }} /> :
        history.length === 0 ? <View style={st.emptyState}><Ionicons name="document-text-outline" size={40} color={COLORS.textMuted} /><Text style={st.emptyText}>No history yet</Text></View> :
        history.map((item, idx) => {
          const isRun = item.run_type === 'manual' || item.run_type === 'auto';
          const isFix = item.run_type === 'fix';
          return (
            <View key={item.id || idx} style={[st.historyItem, { borderLeftColor: isFix ? COLORS.success : COLORS.info }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Ionicons name={isFix ? 'hammer' : 'search'} size={14} color={isFix ? COLORS.success : COLORS.info} />
                <View style={[st.statusBadge, { backgroundColor: (isFix ? COLORS.success : COLORS.info) + '15' }]}>
                  <Text style={[st.statusBadgeText, { color: isFix ? COLORS.success : COLORS.info }]}>{item.run_type}</Text>
                </View>
                <Text style={{ fontSize: 11, color: COLORS.textMuted }}>{formatTimeAgo(item.created_at)}</Text>
              </View>
              {isRun && item.discrepancies_found && (
                <Text style={{ fontSize: 12, color: COLORS.text }}>
                  Found {item.total_discrepancies || 0} discrepancies
                  {item.discrepancies_found.completed_no_credit > 0 ? ` | Missing: ${item.discrepancies_found.completed_no_credit}` : ''}
                  {item.discrepancies_found.duplicate_transactions > 0 ? ` | Dupes: ${item.discrepancies_found.duplicate_transactions}` : ''}
                  {item.discrepancies_found.webhook_success_topup_pending > 0 ? ` | Pending: ${item.discrepancies_found.webhook_success_topup_pending}` : ''}
                  {item.discrepancies_found.wallet_mismatches > 0 ? ` | Wallets: ${item.discrepancies_found.wallet_mismatches}` : ''}
                </Text>
              )}
              {isFix && item.fixes_applied && (
                <Text style={{ fontSize: 12, color: COLORS.success }}>
                  Fixed: {item.fixes_applied.type || 'unknown'}
                  {item.fixes_applied.amount ? ` | Amount: ${formatCurrency(Number(item.fixes_applied.amount))}` : ''}
                  {item.fixes_applied.difference ? ` | Diff: ${formatCurrency(Math.abs(Number(item.fixes_applied.difference)))}` : ''}
                </Text>
              )}
              <Text style={{ fontSize: 10, color: COLORS.textMuted, marginTop: 2 }}>{formatDateTime(item.created_at)}</Text>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <View style={st.container}>
      <StatusBar barStyle="dark-content" />
      <View style={st.header}>
        <TouchableOpacity onPress={() => router.back()} style={st.backBtn}><Ionicons name="arrow-back" size={24} color={COLORS.text} /></TouchableOpacity>
        <Text style={st.headerTitle}>Reconciliation</Text>
        <TouchableOpacity onPress={runReconciliation} disabled={loading} style={st.headerActionBtn}>
          {loading ? <ActivityIndicator size="small" color={COLORS.primary} /> : <Ionicons name="search" size={20} color={COLORS.primary} />}
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={st.tabBar} contentContainerStyle={{ paddingHorizontal: SPACING.xs }}>
        {TABS.map((tab) => {
          let count = 0;
          if (tab.key === 'missing_credit') count = completedNoCredit.length;
          if (tab.key === 'duplicates') count = duplicateTransactions.length;
          if (tab.key === 'pending_topups') count = webhookPending.length;
          if (tab.key === 'wallet_mismatch') count = walletMismatches.length;
          return (
            <TouchableOpacity key={tab.key} style={[st.tab, activeTab === tab.key && st.tabActive]} onPress={() => { setActiveTab(tab.key); if (tab.key === 'history') fetchHistory(); }}>
              <Ionicons name={tab.icon as any} size={14} color={activeTab === tab.key ? COLORS.primary : COLORS.textMuted} />
              <Text style={[st.tabText, activeTab === tab.key && st.tabTextActive]}>{tab.label}</Text>
              {count > 0 && <View style={st.tabBadge}><Text style={st.tabBadgeText}>{count}</Text></View>}
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <ScrollView showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}>
        {activeTab === 'summary' && renderSummary()}
        {activeTab === 'missing_credit' && renderMissingCredits()}
        {activeTab === 'duplicates' && renderDuplicates()}
        {activeTab === 'pending_topups' && renderPendingTopups()}
        {activeTab === 'wallet_mismatch' && renderWalletMismatches()}
        {activeTab === 'history' && renderHistory()}
        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingTop: 56, paddingBottom: SPACING.sm, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  headerActionBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.primary + '15', alignItems: 'center', justifyContent: 'center' },
  tabBar: { backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border, maxHeight: 44 },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 10, gap: 3, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: COLORS.primary },
  tabText: { fontSize: 10, fontWeight: '500', color: COLORS.textMuted },
  tabTextActive: { color: COLORS.primary, fontWeight: '600' },
  tabBadge: { backgroundColor: COLORS.error, borderRadius: 8, minWidth: 16, height: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  section: { paddingHorizontal: SPACING.lg, marginTop: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  sectionSubtext: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.md, lineHeight: 18 },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: COLORS.text, marginTop: SPACING.md },
  emptySubtext: { fontSize: 14, color: COLORS.textMuted, textAlign: 'center', marginTop: SPACING.sm, lineHeight: 20, paddingHorizontal: SPACING.lg },
  emptyText: { fontSize: 14, fontWeight: '600', color: COLORS.textSecondary, marginTop: SPACING.sm },
  runButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingVertical: 14, paddingHorizontal: 32, marginTop: SPACING.xl },
  runButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '600' },
  miniRefreshBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  overallCard: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.xl, alignItems: 'center', borderWidth: 1 },
  overallTitle: { fontSize: 20, fontWeight: '700', marginTop: SPACING.md },
  overallSubtext: { fontSize: 14, color: COLORS.textMuted, marginTop: SPACING.xs, textAlign: 'center' },
  discrepancyCard: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.sm, borderLeftWidth: 4 },
  discrepancyIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  discrepancyLabel: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  discrepancyDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  discrepancyCount: { fontSize: 24, fontWeight: '800' },
  itemCard: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, borderLeftWidth: 3, borderLeftColor: COLORS.error },
  itemAmount: { fontSize: 18, fontWeight: '700', color: COLORS.error },
  itemName: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  itemRef: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  itemTime: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  itemUserId: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  fixButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.error },
  fixButtonText: { fontSize: 13, color: '#FFFFFF', fontWeight: '600' },
  fixAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.error + '15', borderWidth: 1, borderColor: COLORS.error + '30' },
  fixAllBtnText: { fontSize: 12, color: COLORS.error, fontWeight: '600' },
  issueBox: { flexDirection: 'row', gap: 6, marginTop: SPACING.sm, backgroundColor: COLORS.info + '08', padding: SPACING.sm, borderRadius: BORDER_RADIUS.sm },
  issueText: { flex: 1, fontSize: 11, color: COLORS.info, lineHeight: 15 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  statusBadgeText: { fontSize: 10, fontWeight: '600' },
  historyItem: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, borderLeftWidth: 3 },
});
