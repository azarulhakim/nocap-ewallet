import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Animated,
  Alert,
  FlatList,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';

// Cross-platform alert
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

// FAQ Data
const FAQ_DATA = [
  {
    category: 'Payments',
    icon: 'card' as const,
    color: COLORS.info,
    questions: [
      {
        q: 'How do I make a payment?',
        a: 'To make a payment, go to the "Scan & Pay" tab and scan the merchant\'s QR code. Enter the amount and confirm the payment. The amount will be deducted from your wallet balance instantly.',
      },
      {
        q: 'Why did my payment fail?',
        a: 'Payment failures can occur due to insufficient balance, network issues, or merchant QR code problems. Check your wallet balance and internet connection, then try again. If the issue persists, contact support.',
      },
      {
        q: 'Can I cancel a payment?',
        a: 'Once a payment is confirmed, it cannot be cancelled. However, you can contact the merchant directly for refunds. For disputed transactions, please submit a support ticket.',
      },
      {
        q: 'Where can I see my transaction history?',
        a: 'You can view all your transactions in the "Wallet" tab. Tap on any transaction to see more details including date, time, merchant name, and reference number.',
      },
    ],
  },
  {
    category: 'Withdrawals',
    icon: 'arrow-down-circle' as const,
    color: COLORS.warning,
    questions: [
      {
        q: 'How do I withdraw money?',
        a: 'Go to Wallet > Withdraw, enter the amount, and select your bank account. Minimum withdrawal is RM10. Withdrawals are processed within 1-3 business days.',
      },
      {
        q: 'How long do withdrawals take?',
        a: 'Withdrawals typically take 1-3 business days to process. You\'ll receive a notification once the transfer is complete. Weekends and public holidays may extend processing time.',
      },
      {
        q: 'What is the minimum withdrawal amount?',
        a: 'The minimum withdrawal amount is RM10. There is no maximum limit, but large withdrawals may require additional verification for security purposes.',
      },
      {
        q: 'Why was my withdrawal rejected?',
        a: 'Withdrawals may be rejected due to incorrect bank details, insufficient balance, or account verification issues. Please verify your bank information and try again.',
      },
    ],
  },
  {
    category: 'Account Security',
    icon: 'shield-checkmark' as const,
    color: COLORS.success,
    questions: [
      {
        q: 'How do I set up a PIN?',
        a: 'Go to Profile > PIN Security and tap "Set Up". Create a 6-digit PIN that you\'ll remember. This PIN will be required for transactions when enabled.',
      },
      {
        q: 'What if I forgot my PIN?',
        a: 'If you forgot your PIN, go to Profile > PIN Security and tap "Forgot PIN? Reset via SMS". An OTP will be sent to your registered phone number to reset your PIN.',
      },
      {
        q: 'How do I enable biometric login?',
        a: 'First, set up your PIN. Then go to Profile > PIN Security and enable "Biometric Unlock". You can then use fingerprint or face recognition to unlock the app.',
      },
      {
        q: 'Is my money safe in Nocap?',
        a: 'Yes! Nocap uses bank-level encryption and security measures. Your funds are protected, and we never store your bank credentials. Enable PIN and biometric for extra security.',
      },
    ],
  },
  {
    category: 'Referrals',
    icon: 'people' as const,
    color: COLORS.secondary,
    questions: [
      {
        q: 'How does the referral program work?',
        a: 'Share your unique referral code with friends. When they sign up and make transactions, you earn 5% commission on their spending. You can refer up to 5 people.',
      },
      {
        q: 'How much commission can I earn?',
        a: 'You earn 5% commission on every transaction made by your referrals. There\'s no cap on earnings per referral, but you can only have 5 active referrals at a time.',
      },
      {
        q: 'When do I receive my commission?',
        a: 'Commissions are credited to your wallet instantly after your referral completes a transaction. You can view all commission earnings in the Referrals tab.',
      },
      {
        q: 'Where do I find my referral code?',
        a: 'Your unique referral code is displayed in the Referrals tab and also in your Profile. You can share it directly via WhatsApp, SMS, or copy to clipboard.',
      },
    ],
  },
  {
    category: 'Top-ups',
    icon: 'add-circle' as const,
    color: COLORS.info,
    questions: [
      {
        q: 'How do I top up my wallet?',
        a: 'Go to Wallet > Top Up, enter the amount, and choose your payment method (FPX via RaudhahPay or PayPal). Follow the payment instructions to complete the top-up.',
      },
      {
        q: 'What payment methods are supported?',
        a: 'We support FPX (online banking) through RaudhahPay and PayPal for international cards. More payment methods will be added soon.',
      },
      {
        q: 'My top-up failed but money was deducted',
        a: 'Don\'t worry! If your payment was deducted but not credited, it will be automatically refunded within 24-48 hours. If not, please submit a support ticket with your transaction reference.',
      },
      {
        q: 'Is there a minimum top-up amount?',
        a: 'The minimum top-up amount is RM10. There\'s no maximum limit for top-ups.',
      },
    ],
  },
];

// Ticket categories
const TICKET_CATEGORIES = [
  { id: 'payment', label: 'Payment Issues', icon: 'card' },
  { id: 'withdrawal', label: 'Withdrawal Issues', icon: 'arrow-down-circle' },
  { id: 'topup', label: 'Top-up Issues', icon: 'add-circle' },
  { id: 'account', label: 'Account & Security', icon: 'person' },
  { id: 'referral', label: 'Referral Program', icon: 'people' },
  { id: 'other', label: 'Other', icon: 'help-circle' },
];

// Chat message type
interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
}

// FAQ Accordion Item Component
const FAQAccordion = ({ category, icon, color, questions }: {
  category: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  questions: { q: string; a: string }[];
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [expandedQuestion, setExpandedQuestion] = useState<number | null>(null);
  const animatedHeight = useRef(new Animated.Value(0)).current;

  const toggleCategory = () => {
    setIsExpanded(!isExpanded);
    Animated.timing(animatedHeight, {
      toValue: isExpanded ? 0 : 1,
      duration: 300,
      useNativeDriver: false,
    }).start();
  };

  return (
    <View style={styles.faqCategory}>
      <TouchableOpacity style={styles.faqCategoryHeader} onPress={toggleCategory}>
        <View style={styles.faqCategoryLeft}>
          <View style={[styles.faqIconContainer, { backgroundColor: color + '20' }]}>
            <Ionicons name={icon} size={22} color={color} />
          </View>
          <Text style={styles.faqCategoryTitle}>{category}</Text>
        </View>
        <Ionicons 
          name={isExpanded ? 'chevron-up' : 'chevron-down'} 
          size={20} 
          color={COLORS.textSecondary} 
        />
      </TouchableOpacity>
      
      {isExpanded && (
        <View style={styles.faqQuestions}>
          {questions.map((item, index) => (
            <TouchableOpacity 
              key={index}
              style={styles.faqQuestion}
              onPress={() => setExpandedQuestion(expandedQuestion === index ? null : index)}
            >
              <View style={styles.faqQuestionHeader}>
                <Text style={styles.faqQuestionText}>{item.q}</Text>
                <Ionicons 
                  name={expandedQuestion === index ? 'remove' : 'add'} 
                  size={18} 
                  color={COLORS.secondary} 
                />
              </View>
              {expandedQuestion === index && (
                <Text style={styles.faqAnswerText}>{item.a}</Text>
              )}
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
};

export default function SupportScreen() {
  const router = useRouter();
  const { user } = useAppStore();
  const scrollViewRef = useRef<ScrollView>(null);
  const chatScrollRef = useRef<FlatList>(null);
  
  // Tab state
  const [activeTab, setActiveTab] = useState<'faq' | 'contact' | 'chat'>('faq');
  
  // Contact form state
  const [selectedCategory, setSelectedCategory] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [categoryModalVisible, setCategoryModalVisible] = useState(false);
  
  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string>('');
  const [quickAnswers, setQuickAnswers] = useState<{ id: number; question: string; category: string }[]>([]);


  // Generate UUID without crypto.randomUUID for compatibility
  const generateUUID = () => {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  };

  useEffect(() => {
    // Generate session ID for chat
    setSessionId(generateUUID());
    loadQuickAnswers();
  }, []);

  const loadQuickAnswers = async () => {
    try {
      const { data, error } = await supabase.functions.invoke('support-chatbot', {
        body: { action: 'quick-answers' },
      });
      
      if (data?.quickAnswers) {
        setQuickAnswers(data.quickAnswers);
      }
    } catch (e) {
      console.error('Failed to load quick answers:', e);
    }
  };

  const handleSubmitTicket = async () => {
    if (!selectedCategory || !subject.trim() || !message.trim()) {
      showAlert('Missing Information', 'Please fill in all fields to submit your ticket.');
      return;
    }

    setSubmitting(true);
    try {
      const { error } = await supabase.from('support_tickets').insert({
        user_id: user?.id,
        category: selectedCategory,
        subject: subject.trim(),
        message: message.trim(),
        status: 'open',
        priority: 'normal',
      });

      if (error) throw error;

      showAlert(
        'Ticket Submitted',
        'Your support ticket has been submitted successfully. We\'ll get back to you within 24-48 hours.',
        () => {
          setSelectedCategory('');
          setSubject('');
          setMessage('');
        }
      );
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to submit ticket. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendMessage = async (customMessage?: string) => {
    const messageToSend = customMessage || chatInput.trim();
    if (!messageToSend || chatLoading) return;

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content: messageToSend,
      timestamp: new Date(),
    };

    setChatMessages(prev => [...prev, userMessage]);
    setChatInput('');
    setChatLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke('support-chatbot', {
        body: {
          action: 'chat',
          userId: user?.id,
          sessionId,
          message: messageToSend,
          messages: chatMessages.map(m => ({ role: m.role, content: m.content })),
        },
      });

      if (error) throw error;

      const assistantMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: data.message || 'Sorry, I couldn\'t process your request. Please try again.',
        timestamp: new Date(),
      };

      setChatMessages(prev => [...prev, assistantMessage]);
    } catch (e: any) {
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: 'I\'m having trouble connecting right now. Please try again or submit a support ticket for assistance.',
        timestamp: new Date(),
      };
      setChatMessages(prev => [...prev, errorMessage]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleQuickAnswer = (question: string) => {
    handleSendMessage(question);
  };

  const renderChatMessage = ({ item }: { item: ChatMessage }) => (
    <View style={[
      styles.chatBubble,
      item.role === 'user' ? styles.userBubble : styles.assistantBubble
    ]}>
      {item.role === 'assistant' && (
        <View style={styles.botAvatar}>
          <Ionicons name="chatbubbles" size={16} color={COLORS.secondary} />
        </View>
      )}
      <View style={[
        styles.chatBubbleContent,
        item.role === 'user' ? styles.userBubbleContent : styles.assistantBubbleContent
      ]}>
        <Text style={[
          styles.chatBubbleText,
          item.role === 'user' ? styles.userBubbleText : styles.assistantBubbleText
        ]}>
          {item.content}
        </Text>
      </View>
    </View>
  );

  const getCategoryLabel = () => {
    const cat = TICKET_CATEGORIES.find(c => c.id === selectedCategory);
    return cat?.label || 'Select Category';
  };

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Help & Support</Text>
        <View style={{ width: 40 }} />
      </View>

      {/* Tab Navigation */}
      <View style={styles.tabContainer}>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'faq' && styles.activeTab]}
          onPress={() => setActiveTab('faq')}
        >
          <Ionicons 
            name="help-circle" 
            size={20} 
            color={activeTab === 'faq' ? COLORS.secondary : COLORS.textMuted} 
          />
          <Text style={[styles.tabText, activeTab === 'faq' && styles.activeTabText]}>
            FAQs
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'contact' && styles.activeTab]}
          onPress={() => setActiveTab('contact')}
        >
          <Ionicons 
            name="mail" 
            size={20} 
            color={activeTab === 'contact' ? COLORS.secondary : COLORS.textMuted} 
          />
          <Text style={[styles.tabText, activeTab === 'contact' && styles.activeTabText]}>
            Contact
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'chat' && styles.activeTab]}
          onPress={() => setActiveTab('chat')}
        >
          <Ionicons 
            name="chatbubbles" 
            size={20} 
            color={activeTab === 'chat' ? COLORS.secondary : COLORS.textMuted} 
          />
          <Text style={[styles.tabText, activeTab === 'chat' && styles.activeTabText]}>
            Live Chat
          </Text>
        </TouchableOpacity>
      </View>

      {/* FAQ Tab */}
      {activeTab === 'faq' && (
        <ScrollView 
          ref={scrollViewRef}
          style={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.faqHeader}>
            <Text style={styles.faqHeaderTitle}>Frequently Asked Questions</Text>
            <Text style={styles.faqHeaderSubtitle}>
              Find answers to common questions about using Nocap
            </Text>
          </View>

          {FAQ_DATA.map((category, index) => (
            <FAQAccordion
              key={index}
              category={category.category}
              icon={category.icon}
              color={category.color}
              questions={category.questions}
            />
          ))}

          <View style={styles.stillNeedHelp}>
            <Ionicons name="information-circle" size={24} color={COLORS.info} />
            <View style={styles.stillNeedHelpContent}>
              <Text style={styles.stillNeedHelpTitle}>Still need help?</Text>
              <Text style={styles.stillNeedHelpText}>
                Can't find what you're looking for? Submit a support ticket or chat with our AI assistant.
              </Text>
            </View>
          </View>

          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* Contact Tab */}
      {activeTab === 'contact' && (
        <KeyboardAvoidingView 
          style={styles.content}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={styles.contactHeader}>
              <View style={styles.contactIconContainer}>
                <Ionicons name="mail" size={32} color={COLORS.secondary} />
              </View>
              <Text style={styles.contactHeaderTitle}>Submit a Support Ticket</Text>
              <Text style={styles.contactHeaderSubtitle}>
                We typically respond within 24-48 hours
              </Text>
            </View>

            {/* Category Selection */}
            <Text style={styles.inputLabel}>Category *</Text>
            <TouchableOpacity 
              style={styles.categorySelector}
              onPress={() => setCategoryModalVisible(true)}
            >
              <Text style={[
                styles.categorySelectorText,
                !selectedCategory && styles.placeholderText
              ]}>
                {getCategoryLabel()}
              </Text>
              <Ionicons name="chevron-down" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>

            {/* Subject */}
            <Text style={styles.inputLabel}>Subject *</Text>
            <TextInput
              style={styles.input}
              placeholder="Brief description of your issue"
              placeholderTextColor={COLORS.textMuted}
              value={subject}
              onChangeText={setSubject}
              maxLength={100}
            />

            {/* Message */}
            <Text style={styles.inputLabel}>Message *</Text>
            <TextInput
              style={[styles.input, styles.messageInput]}
              placeholder="Please describe your issue in detail..."
              placeholderTextColor={COLORS.textMuted}
              value={message}
              onChangeText={setMessage}
              multiline
              numberOfLines={6}
              textAlignVertical="top"
              maxLength={1000}
            />
            <Text style={styles.charCount}>{message.length}/1000</Text>

            {/* Submit Button */}
            <TouchableOpacity 
              style={[styles.submitButton, submitting && styles.submitButtonDisabled]}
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

            {/* Contact Info */}
            <View style={styles.contactInfo}>
              <Text style={styles.contactInfoTitle}>Other Ways to Reach Us</Text>
              
              <View style={styles.contactMethod}>
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="mail-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Email</Text>
                  <Text style={styles.contactMethodValue}>support@nocap.my</Text>
                </View>
              </View>

              <View style={styles.contactMethod}>
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="call-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Phone</Text>
                  <Text style={styles.contactMethodValue}>+60 3-1234 5678</Text>
                </View>
              </View>

              <View style={styles.contactMethod}>
                <View style={styles.contactMethodIcon}>
                  <Ionicons name="time-outline" size={20} color={COLORS.secondary} />
                </View>
                <View>
                  <Text style={styles.contactMethodLabel}>Business Hours</Text>
                  <Text style={styles.contactMethodValue}>Mon-Fri, 9AM - 6PM (MYT)</Text>
                </View>
              </View>
            </View>

            <View style={{ height: 100 }} />
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* Chat Tab */}
      {activeTab === 'chat' && (
        <View style={styles.chatContainer}>
          {chatMessages.length === 0 ? (
            <ScrollView style={styles.chatWelcome} showsVerticalScrollIndicator={false}>
              <View style={styles.chatWelcomeContent}>
                <View style={styles.chatBotIcon}>
                  <Ionicons name="chatbubbles" size={48} color={COLORS.secondary} />
                </View>
                <Text style={styles.chatWelcomeTitle}>Hi! I'm NocapBot</Text>
                <Text style={styles.chatWelcomeSubtitle}>
                  Your AI-powered support assistant. Ask me anything about using Nocap!
                </Text>
              </View>

              <Text style={styles.quickAnswersTitle}>Quick Questions</Text>
              <View style={styles.quickAnswersContainer}>
                {quickAnswers.map((qa) => (
                  <TouchableOpacity
                    key={qa.id}
                    style={styles.quickAnswerButton}
                    onPress={() => handleQuickAnswer(qa.question)}
                  >
                    <Text style={styles.quickAnswerText}>{qa.question}</Text>
                    <Ionicons name="arrow-forward" size={16} color={COLORS.secondary} />
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          ) : (
            <FlatList
              ref={chatScrollRef}
              data={chatMessages}
              renderItem={renderChatMessage}
              keyExtractor={(item) => item.id}
              style={styles.chatMessages}
              contentContainerStyle={styles.chatMessagesContent}
              onContentSizeChange={() => chatScrollRef.current?.scrollToEnd()}
              showsVerticalScrollIndicator={false}
            />
          )}

          {chatLoading && (
            <View style={styles.typingIndicator}>
              <View style={styles.botAvatar}>
                <Ionicons name="chatbubbles" size={16} color={COLORS.secondary} />
              </View>
              <View style={styles.typingDots}>
                <ActivityIndicator size="small" color={COLORS.secondary} />
                <Text style={styles.typingText}>NocapBot is typing...</Text>
              </View>
            </View>
          )}

          {/* Chat Input */}
          <KeyboardAvoidingView 
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={100}
          >
            <View style={styles.chatInputContainer}>
              <TextInput
                style={styles.chatInput}
                placeholder="Type your message..."
                placeholderTextColor={COLORS.textMuted}
                value={chatInput}
                onChangeText={setChatInput}
                multiline
                maxLength={500}
                onSubmitEditing={() => handleSendMessage()}
              />
              <TouchableOpacity 
                style={[
                  styles.sendButton,
                  (!chatInput.trim() || chatLoading) && styles.sendButtonDisabled
                ]}
                onPress={() => handleSendMessage()}
                disabled={!chatInput.trim() || chatLoading}
              >
                <Ionicons 
                  name="send" 
                  size={20} 
                  color={chatInput.trim() && !chatLoading ? COLORS.primary : COLORS.textMuted} 
                />
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
      )}

      {/* Category Selection Modal */}
      <Modal
        visible={categoryModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCategoryModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.categoryModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Category</Text>
              <TouchableOpacity onPress={() => setCategoryModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.categoryList}>
              {TICKET_CATEGORIES.map((cat) => (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.categoryItem,
                    selectedCategory === cat.id && styles.categoryItemSelected
                  ]}
                  onPress={() => {
                    setSelectedCategory(cat.id);
                    setCategoryModalVisible(false);
                  }}
                >
                  <View style={styles.categoryItemLeft}>
                    <View style={[
                      styles.categoryItemIcon,
                      selectedCategory === cat.id && styles.categoryItemIconSelected
                    ]}>
                      <Ionicons 
                        name={cat.icon as keyof typeof Ionicons.glyphMap} 
                        size={20} 
                        color={selectedCategory === cat.id ? COLORS.primary : COLORS.secondary} 
                      />
                    </View>
                    <Text style={[
                      styles.categoryItemText,
                      selectedCategory === cat.id && styles.categoryItemTextSelected
                    ]}>
                      {cat.label}
                    </Text>
                  </View>
                  {selectedCategory === cat.id && (
                    <Ionicons name="checkmark-circle" size={24} color={COLORS.secondary} />
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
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
    justifyContent: 'space-between',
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
  },
  title: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  tabContainer: {
    flexDirection: 'row',
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xs,
    marginBottom: SPACING.md,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.xs,
  },
  activeTab: {
    backgroundColor: COLORS.secondary + '20',
  },
  tabText: {
    color: COLORS.textMuted,
    fontSize: 14,
    fontWeight: '500',
  },
  activeTabText: {
    color: COLORS.secondary,
  },
  content: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  // FAQ Styles
  faqHeader: {
    marginBottom: SPACING.lg,
  },
  faqHeaderTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  faqHeaderSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  faqCategory: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.md,
    overflow: 'hidden',
  },
  faqCategoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.md,
  },
  faqCategoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  faqIconContainer: {
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  faqCategoryTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  faqQuestions: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  faqQuestion: {
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  faqQuestionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  faqQuestionText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
    marginRight: SPACING.sm,
  },
  faqAnswerText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    marginTop: SPACING.sm,
  },
  stillNeedHelp: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginTop: SPACING.md,
  },
  stillNeedHelpContent: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  stillNeedHelpTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  stillNeedHelpText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  // Contact Styles
  contactHeader: {
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  contactIconContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  contactHeaderTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  contactHeaderSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  inputLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  categorySelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  categorySelectorText: {
    color: COLORS.text,
    fontSize: 15,
  },
  placeholderText: {
    color: COLORS.textMuted,
  },
  input: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.lg,
  },
  messageInput: {
    height: 150,
    marginBottom: SPACING.xs,
  },
  charCount: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'right',
    marginBottom: SPACING.lg,
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    gap: SPACING.sm,
    marginBottom: SPACING.xl,
  },
  submitButtonDisabled: {
    opacity: 0.7,
  },
  submitButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  contactInfo: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  contactInfoTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.lg,
  },
  contactMethod: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  contactMethodIcon: {
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  contactMethodLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  contactMethodValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  // Chat Styles
  chatContainer: {
    flex: 1,
  },
  chatWelcome: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  chatWelcomeContent: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
  },
  chatBotIcon: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  chatWelcomeTitle: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  chatWelcomeSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  quickAnswersTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
    marginTop: SPACING.lg,
  },
  quickAnswersContainer: {
    gap: SPACING.sm,
    paddingBottom: SPACING.xl,
  },
  quickAnswerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickAnswerText: {
    color: COLORS.text,
    fontSize: 14,
    flex: 1,
    marginRight: SPACING.sm,
  },
  chatMessages: {
    flex: 1,
  },
  chatMessagesContent: {
    padding: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  chatBubble: {
    flexDirection: 'row',
    marginBottom: SPACING.md,
  },
  userBubble: {
    justifyContent: 'flex-end',
  },
  assistantBubble: {
    justifyContent: 'flex-start',
  },
  botAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  chatBubbleContent: {
    maxWidth: '75%',
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  userBubbleContent: {
    backgroundColor: COLORS.secondary,
    borderBottomRightRadius: 4,
  },
  assistantBubbleContent: {
    backgroundColor: COLORS.card,
    borderBottomLeftRadius: 4,
  },
  chatBubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  userBubbleText: {
    color: COLORS.primary,
  },
  assistantBubbleText: {
    color: COLORS.text,
  },
  typingIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.sm,
  },
  typingDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  typingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  chatInputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  chatInput: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    color: COLORS.text,
    fontSize: 15,
    maxHeight: 100,
    marginRight: SPACING.sm,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    backgroundColor: COLORS.card,
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  categoryModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '70%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  categoryList: {
    padding: SPACING.lg,
  },
  categoryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.card,
  },
  categoryItemSelected: {
    backgroundColor: COLORS.secondary + '20',
    borderWidth: 1,
    borderColor: COLORS.secondary,
  },
  categoryItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryItemIcon: {
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  categoryItemIconSelected: {
    backgroundColor: COLORS.secondary,
  },
  categoryItemText: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  categoryItemTextSelected: {
    color: COLORS.secondary,
  },
});
