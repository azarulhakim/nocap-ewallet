import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import QRCodeGenerator from '../components/QRCodeGenerator';

interface BranchQRCode {
  id: string;
  qrCode: string;
  merchantName: string;
  branchName: string;
  address: string;
}

// Hardcoded fallback QR codes matching real database entries
const FALLBACK_QR_CODES: BranchQRCode[] = [
  {
    id: 'bbb00000-0000-0000-0000-000000000001',
    qrCode: 'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000001',
    merchantName: 'Kedai Makan Ali',
    branchName: 'Cawangan Utama',
    address: '123 Jalan Makan, Taman Sedap, 50000 Kuala Lumpur',
  },
  {
    id: 'bbb00000-0000-0000-0000-000000000002',
    qrCode: 'NOCAP-MER-ccc00000-0000-0000-0000-000000000001-BR-bbb00000-0000-0000-0000-000000000002',
    merchantName: 'Kedai Makan Ali',
    branchName: 'Cawangan PJ',
    address: '456 Jalan Enak, Petaling Jaya, 46000 Selangor',
  },
  {
    id: 'bbb00000-0000-0000-0000-000000000003',
    qrCode: 'NOCAP-MER-ccc00000-0000-0000-0000-000000000002-BR-bbb00000-0000-0000-0000-000000000003',
    merchantName: 'Mini Mart Aminah',
    branchName: 'HQ',
    address: '789 Jalan Beli, Taman Jimat, 40000 Shah Alam',
  },
];

export default function TestQRScreen() {
  const router = useRouter();
  const [selectedQR, setSelectedQR] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrCodes, setQrCodes] = useState<BranchQRCode[]>(FALLBACK_QR_CODES);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadBranches();
  }, []);

  const loadBranches = async () => {
    try {
      const { data, error } = await supabase
        .from('branches')
        .select('id, branch_name, qr_code, address, merchants(business_name)')
        .eq('is_active', true)
        .not('qr_code', 'is', null)
        .order('created_at', { ascending: true });

      if (data && data.length > 0) {
        const mapped: BranchQRCode[] = data.map((b: any) => ({
          id: b.id,
          qrCode: b.qr_code,
          merchantName: b.merchants?.business_name || 'Unknown Merchant',
          branchName: b.branch_name,
          address: b.address || '',
        }));
        setQrCodes(mapped);
      }
    } catch (err) {
      console.log('Failed to load branches, using fallback:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyQRCode = async (qrCode: string, id: string) => {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(qrCode);
      } else {
        const { default: Clipboard } = await import('expo-clipboard');
        await Clipboard.setStringAsync(qrCode);
      }
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (error) {
      Alert.alert('Error', 'Failed to copy QR code');
    }
  };

  const handleManualEntry = (qrCode: string) => {
    Alert.alert(
      'Manual Entry',
      `To test this QR code:\n\n1. Go to "Scan & Pay"\n2. Tap the keypad icon for manual entry\n3. Paste or type:\n\n${qrCode}`,
      [
        { text: 'Copy Code', onPress: () => handleCopyQRCode(qrCode, 'manual') },
        { text: 'Go to Scan', onPress: () => router.push('/member/scan') },
        { text: 'OK' },
      ]
    );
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
          <Text style={styles.title}>Test QR Codes</Text>
          <Text style={styles.subtitle}>
            Scan these codes to test the payment flow
          </Text>
        </View>
      </View>

      {/* Info Banner */}
      <View style={styles.infoBanner}>
        <Ionicons name="information-circle" size={20} color={COLORS.info} />
        <Text style={styles.infoBannerText}>
          These are real merchant QR codes. Use another device to scan, or copy the code for manual entry in the Scan & Pay screen.
        </Text>
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.loadingText}>Loading merchant QR codes...</Text>
        </View>
      ) : (
        <ScrollView 
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* QR Code Cards */}
          {qrCodes.map((qr) => (
            <View key={qr.id} style={styles.qrCard}>
              <View style={styles.qrCardHeader}>
                <View style={styles.merchantIcon}>
                  <Ionicons name="storefront" size={24} color={COLORS.secondary} />
                </View>
                <View style={styles.merchantInfo}>
                  <Text style={styles.merchantName}>{qr.merchantName}</Text>
                  <Text style={styles.branchName}>{qr.branchName}</Text>
                  {qr.address ? (
                    <Text style={styles.addressText} numberOfLines={1}>{qr.address}</Text>
                  ) : null}
                </View>
              </View>

              {/* QR Code Display */}
              <TouchableOpacity 
                style={styles.qrCodeContainer}
                onPress={() => setSelectedQR(selectedQR === qr.id ? null : qr.id)}
                activeOpacity={0.8}
              >
                <View style={styles.qrCodeWrapper}>
                  <QRCodeGenerator 
                    value={qr.qrCode} 
                    size={selectedQR === qr.id ? 220 : 160}
                    backgroundColor="#FFFFFF"
                    foregroundColor="#000000"
                  />
                </View>
                <Text style={styles.tapToEnlarge}>
                  {selectedQR === qr.id ? 'Tap to shrink' : 'Tap to enlarge'}
                </Text>
              </TouchableOpacity>

              {/* QR Code Value */}
              <View style={styles.qrValueContainer}>
                <Text style={styles.qrValueLabel}>QR Code Value:</Text>
                <Text style={styles.qrValue} numberOfLines={2}>{qr.qrCode}</Text>
                <View style={styles.actionRow}>
                  <TouchableOpacity 
                    style={styles.copyButton}
                    onPress={() => handleCopyQRCode(qr.qrCode, qr.id)}
                  >
                    <Ionicons 
                      name={copiedId === qr.id ? "checkmark" : "copy-outline"} 
                      size={16} 
                      color={copiedId === qr.id ? COLORS.success : COLORS.secondary} 
                    />
                    <Text style={[
                      styles.copyButtonText,
                      copiedId === qr.id && styles.copyButtonTextSuccess
                    ]}>
                      {copiedId === qr.id ? 'Copied!' : 'Copy'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={styles.howToButton}
                    onPress={() => handleManualEntry(qr.qrCode)}
                  >
                    <Ionicons name="help-circle-outline" size={16} color={COLORS.textSecondary} />
                    <Text style={styles.howToButtonText}>How to Use</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))}

          {/* Instructions Section */}
          <View style={styles.instructionsCard}>
            <Text style={styles.instructionsTitle}>How to Test</Text>
            
            <View style={styles.instructionStep}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>1</Text>
              </View>
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Copy & Manual Entry</Text>
                <Text style={styles.stepDescription}>
                  Copy the QR code value above, go to Scan & Pay, tap the keypad icon, and paste the code.
                </Text>
              </View>
            </View>

            <View style={styles.instructionStep}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>2</Text>
              </View>
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Two Device Method</Text>
                <Text style={styles.stepDescription}>
                  Open this page on one device and use "Scan & Pay" on another device to scan the QR code.
                </Text>
              </View>
            </View>

            <View style={styles.instructionStep}>
              <View style={styles.stepNumber}>
                <Text style={styles.stepNumberText}>3</Text>
              </View>
              <View style={styles.stepContent}>
                <Text style={styles.stepTitle}>Camera Scan</Text>
                <Text style={styles.stepDescription}>
                  On mobile, use the camera scanner to scan the QR code displayed here directly.
                </Text>
              </View>
            </View>
          </View>

          {/* Quick Actions */}
          <TouchableOpacity 
            style={styles.quickActionButton}
            onPress={() => router.push('/member/scan')}
          >
            <Ionicons name="qr-code" size={24} color={COLORS.secondary} />
            <Text style={styles.quickActionText}>Go to Scan & Pay</Text>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>

          <View style={styles.bottomPadding} />
        </ScrollView>
      )}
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
    paddingTop: 60,
    paddingBottom: SPACING.md,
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
  title: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.info + '15',
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.sm,
  },
  infoBannerText: {
    flex: 1,
    color: COLORS.info,
    fontSize: 13,
    lineHeight: 18,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.lg,
  },
  qrCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  qrCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  merchantIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  branchName: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  addressText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  qrCodeContainer: {
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  qrCodeWrapper: {
    padding: SPACING.md,
    backgroundColor: '#FFFFFF',
    borderRadius: BORDER_RADIUS.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  tapToEnlarge: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.sm,
  },
  qrValueContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  qrValueLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.xs,
  },
  qrValue: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '600',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginBottom: SPACING.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
    gap: 4,
  },
  copyButtonText: {
    color: COLORS.secondary,
    fontSize: 13,
    fontWeight: '500',
  },
  copyButtonTextSuccess: {
    color: COLORS.success,
  },
  howToButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    gap: 4,
  },
  howToButtonText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  instructionsCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  instructionsTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.lg,
  },
  instructionStep: {
    flexDirection: 'row',
    marginBottom: SPACING.lg,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  stepNumberText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },
  stepDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  quickActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  quickActionText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '500',
  },
  bottomPadding: {
    height: 40,
  },
});
