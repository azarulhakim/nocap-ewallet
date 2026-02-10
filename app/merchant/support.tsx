import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  StatusBar,
  Platform,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, SUPPORT } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';

const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

const FAQ_DATA = [
  {
    q: 'How do I receive payments?',
    a: 'Go to the "Receive" tab and show your QR code to customers. They can scan it with their Nocap app to make a payment. You can also create branch-specific QR codes.',
  },
  {
    q: 'How do I withdraw my earnings?',
    a: 'Go to the "Withdraw" tab, enter the amount you want to withdraw, and confirm. Withdrawals are processed within 1-3 business days to your registered bank account.',
  },
  {
    q: 'How do I set up branches?',
    a: 'Go to the "Branches" tab and tap "Add Branch". Each branch gets its own unique QR code for receiving payments.',
  },
  {
    q: 'How does the commission system work?',
    a: 'You set a commission rate in Settings. When a referred customer makes a payment at your store, the referrer earns that commission percentage. This helps attract more customers.',
  },
  {
    q: 'How do I update my business details?',
    a: 'Go to Settings > Business Profile to update your business name, contact information, and other details.',
  },
  {
    q: 'What are the withdrawal fees?',
    a: 'A flat fee of RM1.00 applies per withdrawal. The minimum withdrawal amount is RM50.',
  },
];

export default function MerchantSupportScreen() {
  const router = useRouter();
  const { user, merchant } = useAppStore();
  const [expandedFaq, setExpandedFaq] = useState<number | null>(null);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<'faq' | 'contact'>('faq');

  const handleSubmitTicket = async () => {
    if (!subject.trim() || !message.trim()) {
      showAlert('Missing Information', 'Please fill in all fields.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('support_tickets').insert({
        user_id: user?.id,
        category: 'merchant',
        subject: subject.trim(),
        message: `[Merchant: ${merchant?.business_name}] ${message.trim()}`,
        status: 'open',
        priority: 'normal',
      });

      if (error) throw error;

      showAlert('Ticket Submitted', 'We\'ll get back to you within 24-48 hours.', () => {
        setSubject('');
        setMessage('');
      });
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to submit ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Help & Support</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Tabs */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'faq' && styles.activeTab]}
          onPress={() => setActiveTab('faq')}
        >
          <Ionicons name="help-circle" size={18} color={activeTab === 'faq' ? COLORS.secondary : COLORS.textMuted} />
          <Text style={[styles.tabText, activeTab === 'faq' && styles.activeTabText]}>FAQs</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'contact' && styles.activeTab]}
          onPress={() => setActiveTab('contact')}
        >
          <Ionicons name="mail" size={18} color={activeTab === 'contact' ? COLORS.secondary : COLORS.textMuted} />
          <Text style={[styles.tabText, activeTab === 'contact' && styles.activeTabText]}>Contact</Text>
        </TouchableOpacity>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        {activeTab === 'faq' ? (
          <>
            <Text style={styles.sectionTitle}>Frequently Asked Questions</Text>
            {FAQ_DATA.map((faq, index) => (
              <TouchableOpacity
                key={index}
                style={styles.faqItem}
                onPress={() => setExpandedFaq(expandedFaq === index ? null : index)}
              >
                <View style={styles.faqHeader}>
                  <Text style={styles.faqQuestion}>{faq.q}</Text>
                  <Ionicons
                    name={expandedFaq === index ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={COLORS.textSecondary}
                  />
                </View>
                {expandedFaq === index && (
                  <Text style={styles.faqAnswer}>{faq.a}</Text>
                )}
              </TouchableOpacity>
            ))}
          </>
        ) : (
          <>
            <View style={styles.contactHeader}>
              <View style={styles.contactIcon}>
                <Ionicons name="mail" size={32} color={COLORS.secondary} />
              </View>
              <Text style={styles.contactTitle}>Submit a Support Ticket</Text>
              <Text style={styles.contactSubtitle}>We typically respond within 24-48 hours</Text>
            </View>

            <Text style={styles.inputLabel}>Subject *</Text>
            <TextInput
              style={styles.input}
              placeholder="Brief description"
              placeholderTextColor={COLORS.textMuted}
              value={subject}
              onChangeText={setSubject}
              maxLength={100}
            />

            <Text style={styles.inputLabel}>Message *</Text>
            <TextInput
              style={[styles.input, styles.messageInput]}
              placeholder="Describe your issue..."
              placeholderTextColor={COLORS.textMuted}
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={6}
              textAlignVertical="top"
              maxLength={1000}
            />

            <TouchableOpacity
              style={[styles.submitButton, submitting && { opacity: 0.7 }]}
              onPress={handleSubmitTicket}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.primary} />
              ) : (
                <>
                  <Ionicons name="send" size={20} color={COLORS.primary} />
                  <Text style={styles.submitButtonText}>Submit Ticket</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Contact Methods */}
            <View style={styles.contactMethods}>
              <Text style={styles.contactMethodsTitle}>Other Ways to Reach Us</Text>
              <TouchableOpacity
                style={styles.contactMethod}
                onPress={() => Linking.openURL(`mailto:${SUPPORT.email}`)}
              >
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="mail-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Email</Text>
                  <Text style={styles.contactMethodValue}>{SUPPORT.email}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.contactMethod}
                onPress={() => Linking.openURL(`tel:${SUPPORT.phone}`)}
              >
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="call-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Phone</Text>
                  <Text style={styles.contactMethodValue}>{SUPPORT.phone}</Text>
                </View>
              </TouchableOpacity>
              <View style={styles.contactMethod}>
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="time-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Business Hours</Text>
                  <Text style={styles.contactMethodValue}>{SUPPORT.hours}</Text>
                </View>
              </View>
            </View>
          </>
        )}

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
  tabText: { color: COLORS.textMuted, fontSize: 14, fontWeight: '500' },
  activeTabText: { color: COLORS.secondary },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700', marginBottom: SPACING.md },
  faqItem: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
  },
  faqHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  faqQuestion: { color: COLORS.text, fontSize: 14, fontWeight: '600', flex: 1, marginRight: SPACING.sm },
  faqAnswer: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 20, marginTop: SPACING.sm },
  contactHeader: { alignItems: 'center', marginBottom: SPACING.xl },
  contactIcon: {
    width: 72, height: 72, borderRadius: 36,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.md,
  },
  contactTitle: { color: COLORS.text, fontSize: 22, fontWeight: '700', marginBottom: SPACING.xs },
  contactSubtitle: { color: COLORS.textSecondary, fontSize: 14 },
  inputLabel: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  input: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, color: COLORS.text, fontSize: 15,
    borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.lg,
  },
  messageInput: { height: 120, marginBottom: SPACING.lg },
  submitButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, gap: SPACING.sm, marginBottom: SPACING.xl,
  },
  submitButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  contactMethods: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg,
  },
  contactMethodsTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginBottom: SPACING.lg },
  contactMethod: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md },
  contactMethodIcon: {
    width: 40, height: 40, borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  contactMethodLabel: { color: COLORS.textSecondary, fontSize: 12 },
  contactMethodValue: { color: COLORS.text, fontSize: 14, fontWeight: '500' },
});
