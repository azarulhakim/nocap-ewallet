import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, LEGAL_LINKS, APP_NAME, APP_VERSION } from '../lib/constants';

const SECTIONS = {
  terms: [
    {
      title: '1. Acceptance of Terms',
      content: 'By accessing and using the Nocap E-Wallet application, you agree to be bound by these Terms of Service. If you do not agree to these terms, please do not use our services.',
    },
    {
      title: '2. Account Registration',
      content: 'You must provide accurate and complete information when creating an account. You are responsible for maintaining the confidentiality of your account credentials and for all activities under your account. You must be at least 18 years old to use this service.',
    },
    {
      title: '3. E-Wallet Services',
      content: 'Nocap provides digital wallet services including top-up, peer-to-peer transfers, QR code payments, and merchant payments. All transactions are subject to applicable limits and fees as displayed in the application.',
    },
    {
      title: '4. Transaction Limits',
      content: 'Daily transaction limits apply: Top-up limit of RM50,000, Transfer limit of RM10,000, and Withdrawal limit of RM100,000 per month. These limits may be adjusted based on account verification status.',
    },
    {
      title: '5. Fees and Charges',
      content: 'Top-up and transfer services are currently free of charge. Withdrawal fees of RM1.00 per transaction apply. Merchant commission rates are set by individual merchants. Platform commission of 2.5% applies to merchant transactions.',
    },
    {
      title: '6. Referral Program',
      content: 'Members may earn commissions through the referral program. Commission rates are determined by merchant settings. Referral earnings are subject to the terms of the referral program and may be modified at any time.',
    },
    {
      title: '7. Prohibited Activities',
      content: 'Users must not use the service for illegal activities, money laundering, fraud, or any activity that violates applicable laws. Nocap reserves the right to suspend or terminate accounts engaged in prohibited activities.',
    },
    {
      title: '8. Limitation of Liability',
      content: 'Nocap shall not be liable for any indirect, incidental, or consequential damages arising from the use of our services. Our total liability shall not exceed the amount held in your wallet at the time of the claim.',
    },
    {
      title: '9. Modifications',
      content: 'We reserve the right to modify these terms at any time. Users will be notified of significant changes via the application or email. Continued use of the service constitutes acceptance of modified terms.',
    },
    {
      title: '10. Governing Law',
      content: 'These terms are governed by the laws of Malaysia. Any disputes shall be resolved through the courts of Malaysia.',
    },
  ],
  privacy: [
    {
      title: '1. Information We Collect',
      content: 'We collect personal information including your name, mobile number, MyKad number, email address, bank details, and transaction history. We also collect device information and usage data to improve our services.',
    },
    {
      title: '2. How We Use Your Information',
      content: 'Your information is used to provide and improve our services, process transactions, verify your identity, prevent fraud, comply with legal obligations, and communicate with you about your account and our services.',
    },
    {
      title: '3. Data Security',
      content: 'We implement industry-standard security measures including encryption, secure servers, and access controls to protect your personal information. However, no method of transmission over the internet is 100% secure.',
    },
    {
      title: '4. Information Sharing',
      content: 'We do not sell your personal information. We may share information with: payment processors for transaction processing, regulatory authorities as required by law, and service providers who assist in operating our platform.',
    },
    {
      title: '5. Data Retention',
      content: 'We retain your personal information for as long as your account is active or as needed to provide services. Transaction records are kept for a minimum of 7 years as required by financial regulations.',
    },
    {
      title: '6. Your Rights',
      content: 'You have the right to access, correct, or delete your personal information. You may request a copy of your data or ask us to restrict processing. Contact our support team to exercise these rights.',
    },
    {
      title: '7. Cookies and Tracking',
      content: 'We use cookies and similar technologies to enhance your experience, analyze usage patterns, and personalize content. You can manage cookie preferences through your device settings.',
    },
    {
      title: '8. Children\'s Privacy',
      content: 'Our services are not intended for users under 18 years of age. We do not knowingly collect personal information from children.',
    },
    {
      title: '9. Changes to Privacy Policy',
      content: 'We may update this privacy policy periodically. We will notify you of any material changes through the application or via email.',
    },
    {
      title: '10. Contact Us',
      content: 'If you have questions about this privacy policy, please contact us at support@nocap.live or through the Help & Support section in the app.',
    },
  ],
};

export default function TermsScreen() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'terms' | 'privacy'>('terms');
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null);

  const currentSections = SECTIONS[activeTab];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Terms & Privacy</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Tab Navigation */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'terms' && styles.activeTab]}
          onPress={() => { setActiveTab('terms'); setExpandedIndex(null); }}
        >
          <Ionicons
            name="document-text"
            size={18}
            color={activeTab === 'terms' ? COLORS.secondary : COLORS.textMuted}
          />
          <Text style={[styles.tabText, activeTab === 'terms' && styles.activeTabText]}>
            Terms of Service
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'privacy' && styles.activeTab]}
          onPress={() => { setActiveTab('privacy'); setExpandedIndex(null); }}
        >
          <Ionicons
            name="shield-checkmark"
            size={18}
            color={activeTab === 'privacy' ? COLORS.secondary : COLORS.textMuted}
          />
          <Text style={[styles.tabText, activeTab === 'privacy' && styles.activeTabText]}>
            Privacy Policy
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        {/* Last Updated */}
        <View style={styles.lastUpdated}>
          <Ionicons name="time-outline" size={14} color={COLORS.textMuted} />
          <Text style={styles.lastUpdatedText}>Last updated: January 15, 2026</Text>
        </View>

        {/* Sections */}
        {currentSections.map((section, index) => (
          <TouchableOpacity
            key={index}
            style={styles.sectionCard}
            onPress={() => setExpandedIndex(expandedIndex === index ? null : index)}
            activeOpacity={0.7}
          >
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              <Ionicons
                name={expandedIndex === index ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={COLORS.textSecondary}
              />
            </View>
            {expandedIndex === index && (
              <Text style={styles.sectionContent}>{section.content}</Text>
            )}
          </TouchableOpacity>
        ))}

        {/* External Links */}
        <View style={styles.linksCard}>
          <Text style={styles.linksTitle}>External Links</Text>
          <TouchableOpacity
            style={styles.linkItem}
            onPress={() => Linking.openURL(LEGAL_LINKS.terms)}
          >
            <Ionicons name="open-outline" size={18} color={COLORS.secondary} />
            <Text style={styles.linkText}>View Terms on Website</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkItem}
            onPress={() => Linking.openURL(LEGAL_LINKS.privacy)}
          >
            <Ionicons name="open-outline" size={18} color={COLORS.secondary} />
            <Text style={styles.linkText}>View Privacy Policy on Website</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.linkItem}
            onPress={() => Linking.openURL(LEGAL_LINKS.refund)}
          >
            <Ionicons name="open-outline" size={18} color={COLORS.secondary} />
            <Text style={styles.linkText}>View Refund Policy</Text>
          </TouchableOpacity>
        </View>

        {/* App Info */}
        <Text style={styles.appInfo}>{APP_NAME} v{APP_VERSION}</Text>
        <Text style={styles.copyright}>© 2026 Nocap Technologies Sdn Bhd. All rights reserved.</Text>

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.card, justifyContent: 'center', alignItems: 'center',
  },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  tabContainer: {
    flexDirection: 'row', marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xs, marginBottom: SPACING.md,
  },
  tab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    paddingVertical: SPACING.sm, borderRadius: BORDER_RADIUS.md, gap: SPACING.xs,
  },
  activeTab: { backgroundColor: COLORS.secondary + '20' },
  tabText: { color: COLORS.textMuted, fontSize: 13, fontWeight: '500' },
  activeTabText: { color: COLORS.secondary },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
  lastUpdated: {
    flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md,
  },
  lastUpdatedText: { color: COLORS.textMuted, fontSize: 12, marginLeft: SPACING.xs },
  sectionCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
  },
  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', flex: 1, marginRight: SPACING.sm },
  sectionContent: {
    color: COLORS.textSecondary, fontSize: 13, lineHeight: 20, marginTop: SPACING.md,
  },
  linksCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginTop: SPACING.md,
  },
  linksTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginBottom: SPACING.md },
  linkItem: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  linkText: { color: COLORS.secondary, fontSize: 14, fontWeight: '500', marginLeft: SPACING.sm },
  appInfo: {
    color: COLORS.textMuted, fontSize: 12, textAlign: 'center', marginTop: SPACING.lg,
  },
  copyright: {
    color: COLORS.textMuted, fontSize: 11, textAlign: 'center', marginTop: SPACING.xs,
  },
});
