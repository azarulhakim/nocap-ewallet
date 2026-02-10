import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  ActivityIndicator,
  Share,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Transaction } from '../lib/store';
import QRCodeGenerator from '../components/QRCodeGenerator';

interface ReferralCommission {
  id: string;
  transaction_id: string;
  earner_id: string;
  payer_id: string;
  level: number;
  amount: number;
  percentage: number;
  status: string;
  created_at: string;
  earner?: {
    full_name: string;
  };
}

interface ExtendedTransaction extends Transaction {
  merchants?: {
    id: string;
    business_name: string;
    company_name: string;
    business_mobile: string;
  };
  branches?: {
    id: string;
    branch_name: string;
    address?: string;
  };
  referral_commissions?: ReferralCommission[];
}

export default function ReceiptScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { user } = useAppStore();
  
  const transactionId = params.transactionId as string;
  
  const [transaction, setTransaction] = useState<ExtendedTransaction | null>(null);
  const [commissions, setCommissions] = useState<ReferralCommission[]>([]);
  const [selfCashback, setSelfCashback] = useState<ReferralCommission | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);

  useEffect(() => {
    if (transactionId) {
      fetchTransactionDetails();
    }
  }, [transactionId]);

  const fetchTransactionDetails = async () => {
    try {
      setLoading(true);
      
      // Fetch transaction with merchant and branch details
      const { data: txData, error: txError } = await supabase
        .from('transactions')
        .select(`
          *,
          merchants:merchant_id (
            id,
            business_name,
            company_name,
            business_mobile
          ),
          branches:branch_id (
            id,
            branch_name,
            address
          )
        `)
        .eq('id', transactionId)
        .single();

      if (txError) {
        console.error('Transaction fetch error:', txError);
        Alert.alert('Error', 'Failed to load transaction details');
        return;
      }

      setTransaction(txData);

      // Fetch referral commissions for this transaction
      if (txData.transaction_type === 'payment') {
        const { data: commData } = await supabase
          .from('referral_commissions')
          .select(`
            *,
            earner:earner_id (
              full_name
            )
          `)
          .eq('transaction_id', transactionId)
          .order('level', { ascending: true });

        if (commData) {
          // Separate self-cashback (level 0) from referral commissions
          const selfComm = commData.find(c => c.level === 0 && c.earner_id === user?.id);
          const refComms = commData.filter(c => c.level > 0);
          
          setSelfCashback(selfComm || null);
          setCommissions(refComms);
        }
      }
    } catch (error) {
      console.error('Fetch error:', error);
      Alert.alert('Error', 'Failed to load receipt');
    } finally {
      setLoading(false);
    }
  };

  const getTransactionTypeLabel = (type: string, metadata?: any): string => {
    switch (type) {
      case 'payment':
        return 'Payment';
      case 'topup':
        return 'Wallet Top-up';
      case 'commission':
        return 'Referral Commission';
      case 'withdrawal':
        return 'Withdrawal';
      case 'transfer':
        return metadata?.type === 'incoming' ? 'Transfer Received' : 'Transfer Sent';
      default:
        return 'Transaction';
    }
  };

  const getStatusColor = (status: string): string => {
    switch (status) {
      case 'completed':
        return COLORS.success;
      case 'pending':
        return COLORS.warning;
      case 'failed':
      case 'cancelled':
        return COLORS.error;
      default:
        return COLORS.textSecondary;
    }
  };

  const generateReceiptHTML = (): string => {
    if (!transaction) return '';

    const isPayment = transaction.transaction_type === 'payment';
    const isIncoming = transaction.transaction_type === 'topup' || 
                       transaction.transaction_type === 'commission' ||
                       (transaction.transaction_type === 'transfer' && (transaction as any).metadata?.type === 'incoming');

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Transaction Receipt</title>
        <style>
          * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            background: #f5f5f5;
            padding: 20px;
            color: #333;
          }
          .receipt {
            max-width: 400px;
            margin: 0 auto;
            background: white;
            border-radius: 16px;
            overflow: hidden;
            box-shadow: 0 4px 20px rgba(0,0,0,0.1);
          }
          .header {
            background: linear-gradient(135deg, #000000 0%, #1a1a1a 100%);
            color: white;
            padding: 30px 20px;
            text-align: center;
          }
          .logo {
            font-size: 28px;
            font-weight: 800;
            color: #FFD700;
            margin-bottom: 8px;
          }
          .receipt-title {
            font-size: 14px;
            opacity: 0.8;
            text-transform: uppercase;
            letter-spacing: 2px;
          }
          .status-badge {
            display: inline-block;
            padding: 6px 16px;
            border-radius: 20px;
            font-size: 12px;
            font-weight: 600;
            margin-top: 12px;
            text-transform: uppercase;
          }
          .status-completed {
            background: rgba(76, 175, 80, 0.2);
            color: #4CAF50;
          }
          .status-pending {
            background: rgba(255, 152, 0, 0.2);
            color: #FF9800;
          }
          .status-failed {
            background: rgba(244, 67, 54, 0.2);
            color: #F44336;
          }
          .amount-section {
            padding: 30px 20px;
            text-align: center;
            border-bottom: 1px dashed #e0e0e0;
          }
          .amount-label {
            font-size: 12px;
            color: #666;
            margin-bottom: 8px;
          }
          .amount {
            font-size: 42px;
            font-weight: 700;
            color: ${isIncoming ? '#4CAF50' : '#F44336'};
          }
          .amount-prefix {
            font-size: 24px;
          }
          .details-section {
            padding: 20px;
          }
          .section-title {
            font-size: 12px;
            color: #999;
            text-transform: uppercase;
            letter-spacing: 1px;
            margin-bottom: 12px;
            padding-bottom: 8px;
            border-bottom: 1px solid #f0f0f0;
          }
          .detail-row {
            display: flex;
            justify-content: space-between;
            padding: 10px 0;
            border-bottom: 1px solid #f5f5f5;
          }
          .detail-row:last-child {
            border-bottom: none;
          }
          .detail-label {
            color: #666;
            font-size: 14px;
          }
          .detail-value {
            color: #333;
            font-size: 14px;
            font-weight: 500;
            text-align: right;
            max-width: 60%;
          }
          .commission-section {
            background: #f9f9f9;
            margin: 0 20px 20px;
            border-radius: 12px;
            padding: 16px;
          }
          .commission-row {
            display: flex;
            justify-content: space-between;
            padding: 8px 0;
            font-size: 13px;
          }
          .commission-label {
            color: #666;
          }
          .commission-value {
            font-weight: 600;
          }
          .commission-value.positive {
            color: #4CAF50;
          }
          .qr-section {
            text-align: center;
            padding: 20px;
            border-top: 1px dashed #e0e0e0;
          }
          .qr-code {
            width: 120px;
            height: 120px;
            margin: 0 auto 12px;
            background: #f0f0f0;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .qr-text {
            font-size: 11px;
            color: #999;
          }
          .footer {
            text-align: center;
            padding: 20px;
            background: #fafafa;
            font-size: 11px;
            color: #999;
          }
          .footer-logo {
            font-weight: 700;
            color: #FFD700;
            margin-bottom: 4px;
          }
          .reference {
            font-family: monospace;
            font-size: 12px;
            color: #666;
            background: #f5f5f5;
            padding: 8px 12px;
            border-radius: 6px;
            margin-top: 8px;
            word-break: break-all;
          }
        </style>
      </head>
      <body>
        <div class="receipt">
          <div class="header">
            <div class="logo">NOCAP</div>
            <div class="receipt-title">Transaction Receipt</div>
            <div class="status-badge status-${transaction.status}">${transaction.status}</div>
          </div>
          
          <div class="amount-section">
            <div class="amount-label">${getTransactionTypeLabel(transaction.transaction_type, (transaction as any).metadata)}</div>
            <div class="amount">
              <span class="amount-prefix">${isIncoming ? '+' : '-'}</span>
              ${formatCurrency(transaction.amount)}
            </div>
          </div>
          
          <div class="details-section">
            <div class="section-title">Transaction Details</div>
            
            <div class="detail-row">
              <span class="detail-label">Date & Time</span>
              <span class="detail-value">${formatDate(transaction.created_at)}</span>
            </div>
            
            <div class="detail-row">
              <span class="detail-label">Reference</span>
              <span class="detail-value">${transaction.reference_number}</span>
            </div>
            
            <div class="detail-row">
              <span class="detail-label">Type</span>
              <span class="detail-value">${getTransactionTypeLabel(transaction.transaction_type, (transaction as any).metadata)}</span>
            </div>
            
            ${transaction.description ? `
            <div class="detail-row">
              <span class="detail-label">Description</span>
              <span class="detail-value">${transaction.description}</span>
            </div>
            ` : ''}
          </div>
          
          ${isPayment && transaction.merchants ? `
          <div class="details-section">
            <div class="section-title">Merchant Information</div>
            
            <div class="detail-row">
              <span class="detail-label">Business Name</span>
              <span class="detail-value">${transaction.merchants.business_name}</span>
            </div>
            
            ${transaction.branches ? `
            <div class="detail-row">
              <span class="detail-label">Branch</span>
              <span class="detail-value">${transaction.branches.branch_name}</span>
            </div>
            ` : ''}
            
            ${transaction.branches?.address ? `
            <div class="detail-row">
              <span class="detail-label">Address</span>
              <span class="detail-value">${transaction.branches.address}</span>
            </div>
            ` : ''}
          </div>
          
          <div class="commission-section">
            <div class="section-title" style="border-bottom: none; margin-bottom: 8px;">Payment Breakdown</div>
            
            <div class="commission-row">
              <span class="commission-label">Payment Amount</span>
              <span class="commission-value">${formatCurrency(transaction.amount)}</span>
            </div>
            
            ${selfCashback ? `
            <div class="commission-row">
              <span class="commission-label">Your Cashback (${selfCashback.percentage.toFixed(1)}%)</span>
              <span class="commission-value positive">+${formatCurrency(selfCashback.amount)}</span>
            </div>
            ` : ''}
            
            <div class="commission-row">
              <span class="commission-label">Platform Fee</span>
              <span class="commission-value">${formatCurrency(transaction.platform_commission || 0)}</span>
            </div>
            
            <div class="commission-row">
              <span class="commission-label">Referral Commissions</span>
              <span class="commission-value">${formatCurrency(transaction.referral_commission || 0)}</span>
            </div>
            
            <div class="commission-row" style="border-top: 1px solid #e0e0e0; padding-top: 12px; margin-top: 8px;">
              <span class="commission-label" style="font-weight: 600;">Merchant Receives</span>
              <span class="commission-value">${formatCurrency(transaction.merchant_amount || 0)}</span>
            </div>
          </div>
          ` : ''}
          
          ${transaction.transaction_type === 'transfer' ? `
          <div class="details-section">
            <div class="section-title">Transfer Details</div>
            
            ${(transaction as any).metadata?.type === 'incoming' ? `
            <div class="detail-row">
              <span class="detail-label">From</span>
              <span class="detail-value">${(transaction as any).metadata?.sender_name || 'Unknown'}</span>
            </div>
            ` : `
            <div class="detail-row">
              <span class="detail-label">To</span>
              <span class="detail-value">${(transaction as any).metadata?.recipient_name || 'Unknown'}</span>
            </div>
            `}
            
            ${(transaction as any).metadata?.note ? `
            <div class="detail-row">
              <span class="detail-label">Note</span>
              <span class="detail-value">${(transaction as any).metadata.note}</span>
            </div>
            ` : ''}
          </div>
          ` : ''}
          
          <div class="qr-section">
            <div class="qr-text">Scan to verify this transaction</div>
            <div class="reference">${transaction.reference_number}</div>
          </div>
          
          <div class="footer">
            <div class="footer-logo">NOCAP WALLET</div>
            <div>Thank you for using Nocap</div>
            <div style="margin-top: 8px;">Generated on ${new Date().toLocaleString()}</div>
          </div>
        </div>
      </body>
      </html>
    `;
  };

  const handleShareReceipt = async () => {
    if (!transaction) return;

    try {
      const message = `
NOCAP Transaction Receipt
━━━━━━━━━━━━━━━━━━━━━━

${getTransactionTypeLabel(transaction.transaction_type, (transaction as any).metadata)}
Amount: ${formatCurrency(transaction.amount)}
Status: ${transaction.status.toUpperCase()}

Date: ${formatDate(transaction.created_at)}
Reference: ${transaction.reference_number}

${transaction.merchants ? `Merchant: ${transaction.merchants.business_name}` : ''}
${transaction.branches ? `Branch: ${transaction.branches.branch_name}` : ''}

━━━━━━━━━━━━━━━━━━━━━━
Powered by NOCAP Wallet
      `.trim();

      await Share.share({
        message,
        title: 'Transaction Receipt',
      });
    } catch (error) {
      console.error('Share error:', error);
    }
  };

  const handleDownloadPDF = async () => {
    if (!transaction) return;

    try {
      setSharing(true);
      
      const html = generateReceiptHTML();
      
      // Generate PDF
      const { uri } = await Print.printToFileAsync({
        html,
        base64: false,
      });

      // Check if sharing is available
      const isAvailable = await Sharing.isAvailableAsync();
      
      if (isAvailable) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: 'Save Receipt',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('Success', 'Receipt saved successfully');
      }
    } catch (error) {
      console.error('PDF generation error:', error);
      Alert.alert('Error', 'Failed to generate PDF receipt');
    } finally {
      setSharing(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!transaction) return;

    try {
      const html = generateReceiptHTML();
      await Print.printAsync({ html });
    } catch (error) {
      console.error('Print error:', error);
      Alert.alert('Error', 'Failed to print receipt');
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading receipt...</Text>
      </View>
    );
  }

  if (!transaction) {
    return (
      <View style={styles.errorContainer}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
        <Ionicons name="receipt-outline" size={64} color={COLORS.textMuted} />
        <Text style={styles.errorText}>Receipt not found</Text>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isPayment = transaction.transaction_type === 'payment';
  const isIncoming = transaction.transaction_type === 'topup' || 
                     transaction.transaction_type === 'commission' ||
                     (transaction.transaction_type === 'transfer' && (transaction as any).metadata?.type === 'incoming');

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.headerButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Receipt</Text>
        <TouchableOpacity onPress={handleShareReceipt} style={styles.headerButton}>
          <Ionicons name="share-outline" size={24} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      <ScrollView 
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Receipt Card */}
        <View style={styles.receiptCard}>
          {/* Status Badge */}
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(transaction.status) + '20' }]}>
            <Ionicons 
              name={transaction.status === 'completed' ? 'checkmark-circle' : 
                    transaction.status === 'pending' ? 'time' : 'close-circle'} 
              size={16} 
              color={getStatusColor(transaction.status)} 
            />
            <Text style={[styles.statusText, { color: getStatusColor(transaction.status) }]}>
              {transaction.status.toUpperCase()}
            </Text>
          </View>

          {/* Amount */}
          <View style={styles.amountSection}>
            <Text style={styles.amountLabel}>
              {getTransactionTypeLabel(transaction.transaction_type, (transaction as any).metadata)}
            </Text>
            <Text style={[styles.amount, { color: isIncoming ? COLORS.success : COLORS.error }]}>
              {isIncoming ? '+' : '-'}{formatCurrency(transaction.amount)}
            </Text>
          </View>

          {/* QR Code */}
          <View style={styles.qrSection}>
            <QRCodeGenerator
              value={`nocap:tx:${transaction.reference_number}`}
              size={140}
              backgroundColor={COLORS.white}
              foregroundColor={COLORS.primary}
            />
            <Text style={styles.qrLabel}>Scan to verify transaction</Text>
          </View>

          {/* Transaction Details */}
          <View style={styles.detailsSection}>
            <Text style={styles.sectionTitle}>Transaction Details</Text>
            
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Date & Time</Text>
              <Text style={styles.detailValue}>{formatDate(transaction.created_at)}</Text>
            </View>
            
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Reference Number</Text>
              <Text style={[styles.detailValue, styles.referenceText]} numberOfLines={1}>
                {transaction.reference_number}
              </Text>
            </View>
            
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Transaction Type</Text>
              <Text style={styles.detailValue}>
                {getTransactionTypeLabel(transaction.transaction_type, (transaction as any).metadata)}
              </Text>
            </View>

            {transaction.description && (
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Description</Text>
                <Text style={styles.detailValue}>{transaction.description}</Text>
              </View>
            )}
          </View>

          {/* Merchant Info (for payments) */}
          {isPayment && transaction.merchants && (
            <View style={styles.detailsSection}>
              <Text style={styles.sectionTitle}>Merchant Information</Text>
              
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Business Name</Text>
                <Text style={styles.detailValue}>{transaction.merchants.business_name}</Text>
              </View>
              
              {transaction.branches && (
                <>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Branch</Text>
                    <Text style={styles.detailValue}>{transaction.branches.branch_name}</Text>
                  </View>
                  
                  {transaction.branches.address && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Address</Text>
                      <Text style={[styles.detailValue, styles.addressText]}>
                        {transaction.branches.address}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>
          )}

          {/* Transfer Details */}
          {transaction.transaction_type === 'transfer' && (
            <View style={styles.detailsSection}>
              <Text style={styles.sectionTitle}>Transfer Details</Text>
              
              {(transaction as any).metadata?.type === 'incoming' ? (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>From</Text>
                  <Text style={styles.detailValue}>
                    {(transaction as any).metadata?.sender_name || 'Unknown'}
                  </Text>
                </View>
              ) : (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>To</Text>
                  <Text style={styles.detailValue}>
                    {(transaction as any).metadata?.recipient_name || 'Unknown'}
                  </Text>
                </View>
              )}
              
              {(transaction as any).metadata?.note && (
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Note</Text>
                  <Text style={styles.detailValue}>{(transaction as any).metadata.note}</Text>
                </View>
              )}
            </View>
          )}

          {/* Commission Breakdown (for payments) */}
          {isPayment && (
            <View style={styles.commissionSection}>
              <Text style={styles.sectionTitle}>Payment Breakdown</Text>
              
              <View style={styles.commissionRow}>
                <Text style={styles.commissionLabel}>Payment Amount</Text>
                <Text style={styles.commissionValue}>{formatCurrency(transaction.amount)}</Text>
              </View>

              {selfCashback && (
                <View style={styles.commissionRow}>
                  <View style={styles.commissionLabelContainer}>
                    <Ionicons name="gift" size={14} color={COLORS.success} />
                    <Text style={styles.commissionLabel}>Your Cashback ({selfCashback.percentage.toFixed(1)}%)</Text>
                  </View>
                  <Text style={[styles.commissionValue, styles.positiveValue]}>
                    +{formatCurrency(selfCashback.amount)}
                  </Text>
                </View>
              )}
              
              <View style={styles.commissionRow}>
                <Text style={styles.commissionLabel}>Platform Fee</Text>
                <Text style={styles.commissionValue}>
                  {formatCurrency(transaction.platform_commission || 0)}
                </Text>
              </View>
              
              <View style={styles.commissionRow}>
                <Text style={styles.commissionLabel}>Referral Commissions</Text>
                <Text style={styles.commissionValue}>
                  {formatCurrency(transaction.referral_commission || 0)}
                </Text>
              </View>
              
              <View style={[styles.commissionRow, styles.totalRow]}>
                <Text style={styles.totalLabel}>Merchant Receives</Text>
                <Text style={styles.totalValue}>
                  {formatCurrency(transaction.merchant_amount || 0)}
                </Text>
              </View>
            </View>
          )}

          {/* Referral Commissions Distributed */}
          {isPayment && commissions.length > 0 && (
            <View style={styles.referralSection}>
              <Text style={styles.sectionTitle}>Referral Commissions Distributed</Text>
              
              {commissions.map((comm, index) => (
                <View key={comm.id} style={styles.referralRow}>
                  <View style={styles.referralInfo}>
                    <View style={styles.levelBadge}>
                      <Text style={styles.levelText}>L{comm.level}</Text>
                    </View>
                    <View>
                      <Text style={styles.referralName}>
                        {comm.earner?.full_name || 'Referrer'}
                      </Text>
                      <Text style={styles.referralPercentage}>
                        {comm.percentage.toFixed(1)}% commission
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.referralAmount}>
                    {formatCurrency(comm.amount)}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Action Buttons */}
        <View style={styles.actionsContainer}>
          <TouchableOpacity 
            style={styles.actionButton}
            onPress={handleDownloadPDF}
            disabled={sharing}
          >
            {sharing ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <>
                <Ionicons name="download-outline" size={20} color={COLORS.primary} />
                <Text style={styles.actionButtonText}>Download PDF</Text>
              </>
            )}
          </TouchableOpacity>
          
          <TouchableOpacity 
            style={[styles.actionButton, styles.secondaryActionButton]}
            onPress={handlePrintReceipt}
          >
            <Ionicons name="print-outline" size={20} color={COLORS.secondary} />
            <Text style={[styles.actionButtonText, styles.secondaryActionText]}>Print</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <Text style={styles.footerLogo}>NOCAP</Text>
          <Text style={styles.footerText}>Thank you for using Nocap Wallet</Text>
          <Text style={styles.footerDate}>
            Receipt generated on {new Date().toLocaleString()}
          </Text>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  errorText: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  backButton: {
    marginTop: SPACING.lg,
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: BORDER_RADIUS.md,
  },
  backButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.primary,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: SPACING.lg,
  },
  receiptCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.xl,
    overflow: 'hidden',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.full,
    marginTop: SPACING.lg,
    gap: SPACING.xs,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
  },
  amountSection: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    borderStyle: 'dashed',
  },
  amountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  amount: {
    fontSize: 42,
    fontWeight: '800',
  },
  qrSection: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  qrLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.sm,
  },
  detailsSection: {
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  sectionTitle: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: SPACING.md,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  detailLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  detailValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    maxWidth: '55%',
    textAlign: 'right',
  },
  referenceText: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
  },
  addressText: {
    fontSize: 13,
    lineHeight: 18,
  },
  commissionSection: {
    backgroundColor: COLORS.surface,
    margin: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  commissionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  commissionLabelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  commissionLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  commissionValue: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  positiveValue: {
    color: COLORS.success,
  },
  totalRow: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    marginTop: SPACING.sm,
    paddingTop: SPACING.md,
  },
  totalLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  totalValue: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '700',
  },
  referralSection: {
    padding: SPACING.lg,
  },
  referralRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  referralInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  levelBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.secondary + '30',
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '700',
  },
  referralName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  referralPercentage: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  referralAmount: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '600',
  },
  actionsContainer: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.lg,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.sm,
  },
  secondaryActionButton: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: COLORS.secondary,
  },
  actionButtonText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryActionText: {
    color: COLORS.secondary,
  },
  footer: {
    alignItems: 'center',
    marginTop: SPACING.xl,
    paddingTop: SPACING.lg,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  footerLogo: {
    color: COLORS.secondary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 2,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  footerDate: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: SPACING.xs,
  },
});
