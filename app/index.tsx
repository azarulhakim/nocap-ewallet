import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  StatusBar,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from './lib/constants';
import { useResponsive } from './lib/useResponsive';

export default function LandingScreen() {
  const router = useRouter();
  const { isWeb, isLargeScreen, isMediumScreen, contentMaxWidth, padding } = useResponsive();
  const [activeRole, setActiveRole] = useState<'member' | 'merchant' | 'admin'>('member');

  const webContentStyle = isWeb ? {
    maxWidth: contentMaxWidth,
    marginHorizontal: 'auto' as any,
    width: '100%' as any,
  } : {};

  const features = [
    { icon: 'people' as const, title: 'Affiliate Network', description: 'Build your network and earn from every referral transaction' },
    { icon: 'wallet' as const, title: 'Digital Wallet', description: 'Secure wallet with instant top-up and withdrawals' },
    { icon: 'qr-code' as const, title: 'QR Payments', description: 'Scan and pay instantly at any partner merchant' },
    { icon: 'trending-up' as const, title: 'Commission Tracking', description: 'Real-time dashboard to track your affiliate earnings' },
    { icon: 'flash' as const, title: 'Instant Transfers', description: 'Send money to anyone in your network instantly' },
    { icon: 'shield-checkmark' as const, title: 'Secure Platform', description: 'Bank-level encryption for all transactions' },
  ];

  const affiliateSteps = [
    { step: '01', title: 'Join Free', desc: 'Create your account and get your unique referral code', icon: 'person-add' as const },
    { step: '02', title: 'Share & Refer', desc: 'Invite friends and merchants to join the platform', icon: 'share-social' as const },
    { step: '03', title: 'They Transact', desc: 'Your referrals make payments through the platform', icon: 'card' as const },
    { step: '04', title: 'You Earn', desc: 'Receive commissions automatically on every transaction', icon: 'cash' as const },
  ];

  const roleInfo = {
    member: {
      title: 'Affiliate Member',
      description: 'Earn passive income through your referral network',
      benefits: ['Unique referral code', 'Commission on referral transactions', 'Real-time earnings dashboard', 'Instant wallet withdrawals', 'QR code payments', 'Split bill with friends'],
    },
    merchant: {
      title: 'Partner Merchant',
      description: 'Accept payments and grow with the affiliate network',
      benefits: ['Accept QR payments', 'Multi-branch management', 'Sales analytics dashboard', 'Fast withdrawal process', 'Real-time notifications', 'Commission tracking'],
    },
    admin: {
      title: 'Platform Admin',
      description: 'Manage and monitor the entire affiliate ecosystem',
      benefits: ['Merchant approval workflow', 'Withdrawal management', 'Commission rate settings', 'User management tools', 'Security monitoring', 'System analytics'],
    },
  };

  const handleGetStarted = () => {
    if (activeRole === 'admin') {
      router.push('/auth/login?role=admin');
    } else if (activeRole === 'merchant') {
      router.push('/auth/merchant-register');
    } else {
      router.push('/auth/register');
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />
      
      {/* Header */}
      {isWeb && (
        <View style={styles.webHeader}>
          <View style={[styles.webHeaderInner, { maxWidth: contentMaxWidth }]}>
            <View style={styles.webHeaderLeft}>
              <Text style={styles.webHeaderLogo}>NOCAP</Text>
              <View style={styles.headerDot} />
              <Text style={styles.webHeaderTagline}>Affiliate Platform</Text>
            </View>
            <View style={styles.webHeaderRight}>
              <TouchableOpacity
                style={styles.webHeaderLink}
                onPress={() => router.push('/auth/login')}
              >
                <Text style={styles.webHeaderLinkText}>Sign In</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.webHeaderButton}
                onPress={() => router.push('/auth/register')}
              >
                <Text style={styles.webHeaderButtonText}>Get Started</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Hero Section */}
        <View style={[styles.heroSection, isLargeScreen && styles.heroSectionLarge]}>
          <View style={[styles.heroContent, webContentStyle, isLargeScreen && styles.heroContentLarge]}>
            {!isWeb && (
              <View style={styles.logoContainer}>
                <Text style={styles.logo}>NOCAP</Text>
                <View style={styles.logoDot} />
              </View>
            )}
            
            <View style={styles.heroBadge}>
              <Ionicons name="flash" size={12} color="#0A0A0A" />
              <Text style={styles.heroBadgeText}>Affiliate Payment Platform</Text>
            </View>
            
            <Text style={[styles.heroTitle, isLargeScreen && styles.heroTitleLarge]}>
              Earn While{'\n'}You <Text style={styles.heroHighlight}>Spend</Text>
            </Text>
            <Text style={[styles.heroSubtitle, isLargeScreen && styles.heroSubtitleLarge]}>
              Join the affiliate network that rewards you for every referral. Build your network, share your code, and earn commissions automatically.
            </Text>
            
            <View style={styles.heroCTA}>
              <TouchableOpacity
                style={styles.heroPrimaryButton}
                onPress={() => router.push('/auth/register')}
              >
                <Text style={styles.heroPrimaryButtonText}>Start Earning</Text>
                <Ionicons name="arrow-forward" size={18} color="#0A0A0A" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.heroSecondaryButton}
                onPress={() => router.push('/auth/login')}
              >
                <Text style={styles.heroSecondaryButtonText}>Sign In</Text>
              </TouchableOpacity>
            </View>

            {/* Mini Stats */}
            <View style={[styles.heroStats, isLargeScreen && styles.heroStatsLarge]}>
              <View style={styles.heroStatItem}>
                <Text style={styles.heroStatNumber}>10K+</Text>
                <Text style={styles.heroStatLabel}>Affiliates</Text>
              </View>
              <View style={styles.heroStatDivider} />
              <View style={styles.heroStatItem}>
                <Text style={styles.heroStatNumber}>500+</Text>
                <Text style={styles.heroStatLabel}>Merchants</Text>
              </View>
              <View style={styles.heroStatDivider} />
              <View style={styles.heroStatItem}>
                <Text style={styles.heroStatNumber}>RM 5M+</Text>
                <Text style={styles.heroStatLabel}>Paid Out</Text>
              </View>
            </View>
          </View>
        </View>

        {/* How Affiliate Works */}
        <View style={[styles.section, webContentStyle]}>
          <Text style={styles.sectionLabel}>HOW IT WORKS</Text>
          <Text style={[styles.sectionTitle, isLargeScreen && styles.sectionTitleLarge]}>
            Start Earning in 4 Steps
          </Text>
          <View style={[styles.stepsGrid, isLargeScreen && styles.stepsGridLarge]}>
            {affiliateSteps.map((item, index) => (
              <View key={index} style={[styles.stepCard, isLargeScreen && styles.stepCardLarge]}>
                <View style={styles.stepHeader}>
                  <Text style={styles.stepNumber}>{item.step}</Text>
                  <View style={styles.stepIconWrap}>
                    <Ionicons name={item.icon} size={20} color="#F5C518" />
                  </View>
                </View>
                <Text style={styles.stepTitle}>{item.title}</Text>
                <Text style={styles.stepDesc}>{item.desc}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Features */}
        <View style={[styles.section, webContentStyle]}>
          <Text style={styles.sectionLabel}>FEATURES</Text>
          <Text style={[styles.sectionTitle, isLargeScreen && styles.sectionTitleLarge]}>
            Everything You Need
          </Text>
          <View style={[styles.featuresGrid, isLargeScreen && styles.featuresGridLarge]}>
            {features.map((feature, index) => (
              <View
                key={index}
                style={[
                  styles.featureCard,
                  isLargeScreen && styles.featureCardLarge,
                ]}
              >
                <View style={styles.featureIconWrap}>
                  <Ionicons name={feature.icon} size={22} color="#F5C518" />
                </View>
                <Text style={styles.featureTitle}>{feature.title}</Text>
                <Text style={styles.featureDescription}>{feature.description}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Role Selector */}
        <View style={[styles.section, webContentStyle]}>
          <Text style={styles.sectionLabel}>JOIN AS</Text>
          <Text style={[styles.sectionTitle, isLargeScreen && styles.sectionTitleLarge]}>
            Choose Your Path
          </Text>
          
          <View style={[styles.roleButtons, isLargeScreen && styles.roleButtonsLarge]}>
            {(['member', 'merchant', 'admin'] as const).map((role) => (
              <TouchableOpacity
                key={role}
                style={[
                  styles.roleButton,
                  activeRole === role && styles.roleButtonActive,
                ]}
                onPress={() => setActiveRole(role)}
              >
                <Ionicons
                  name={role === 'member' ? 'person' : role === 'merchant' ? 'storefront' : 'shield'}
                  size={20}
                  color={activeRole === role ? '#0A0A0A' : '#A1A1AA'}
                />
                <Text style={[styles.roleButtonText, activeRole === role && styles.roleButtonTextActive]}>
                  {role === 'member' ? 'Affiliate' : role.charAt(0).toUpperCase() + role.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.roleInfoCard, isLargeScreen && styles.roleInfoCardLarge]}>
            <View style={isLargeScreen ? styles.roleInfoInnerLarge : undefined}>
              <View style={isLargeScreen ? styles.roleInfoLeftLarge : undefined}>
                <Text style={styles.roleInfoTitle}>{roleInfo[activeRole].title}</Text>
                <Text style={styles.roleInfoDescription}>{roleInfo[activeRole].description}</Text>
                <TouchableOpacity style={styles.getStartedButton} onPress={handleGetStarted}>
                  <Text style={styles.getStartedText}>
                    {activeRole === 'admin' ? 'Admin Login' : 'Get Started'}
                  </Text>
                  <Ionicons name="arrow-forward" size={18} color="#0A0A0A" />
                </TouchableOpacity>
              </View>
              <View style={[styles.benefitsList, isLargeScreen && styles.benefitsListLarge]}>
                {roleInfo[activeRole].benefits.map((benefit, index) => (
                  <View key={index} style={styles.benefitItem}>
                    <View style={styles.benefitCheck}>
                      <Ionicons name="checkmark" size={14} color="#0A0A0A" />
                    </View>
                    <Text style={styles.benefitText}>{benefit}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        </View>

        {/* CTA Banner */}
        <View style={[styles.section, webContentStyle]}>
          <View style={styles.ctaBanner}>
            <Text style={styles.ctaTitle}>Ready to Start Earning?</Text>
            <Text style={styles.ctaSubtitle}>
              Join thousands of affiliates earning passive income through referrals
            </Text>
            <View style={styles.ctaButtons}>
              <TouchableOpacity style={styles.ctaPrimaryButton} onPress={() => router.push('/auth/register')}>
                <Text style={styles.ctaPrimaryText}>Create Free Account</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.ctaSecondaryButton} onPress={() => router.push('/auth/login')}>
                <Text style={styles.ctaSecondaryText}>Sign In</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Footer */}
        <View style={styles.footerWrapper}>
          <View style={[styles.footer, webContentStyle]}>
            {isLargeScreen ? (
              <View style={styles.footerLarge}>
                <View style={styles.footerColumn}>
                  <Text style={styles.footerLogo}>NOCAP</Text>
                  <Text style={styles.footerText}>The affiliate payment platform that rewards your network.</Text>
                  <View style={styles.socialLinks}>
                    {['logo-facebook', 'logo-instagram', 'logo-twitter', 'paper-plane'].map((icon) => (
                      <TouchableOpacity key={icon} style={styles.socialIcon}>
                        <Ionicons name={icon as any} size={18} color="#A1A1AA" />
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.footerColumn}>
                  <Text style={styles.footerColumnTitle}>Platform</Text>
                  <TouchableOpacity><Text style={styles.footerLink}>For Affiliates</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>For Merchants</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Commission Rates</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>API Docs</Text></TouchableOpacity>
                </View>
                <View style={styles.footerColumn}>
                  <Text style={styles.footerColumnTitle}>Company</Text>
                  <TouchableOpacity><Text style={styles.footerLink}>About Us</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Blog</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Careers</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Contact</Text></TouchableOpacity>
                </View>
                <View style={styles.footerColumn}>
                  <Text style={styles.footerColumnTitle}>Legal</Text>
                  <TouchableOpacity><Text style={styles.footerLink}>Terms of Service</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Privacy Policy</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Refund Policy</Text></TouchableOpacity>
                  <TouchableOpacity><Text style={styles.footerLink}>Cookie Policy</Text></TouchableOpacity>
                </View>
              </View>
            ) : (
              <>
                <Text style={styles.footerLogo}>NOCAP</Text>
                <Text style={styles.footerText}>The affiliate payment platform</Text>
                <View style={styles.footerLinks}>
                  <TouchableOpacity><Text style={styles.footerLink}>Terms</Text></TouchableOpacity>
                  <View style={styles.footerDot} />
                  <TouchableOpacity><Text style={styles.footerLink}>Privacy</Text></TouchableOpacity>
                  <View style={styles.footerDot} />
                  <TouchableOpacity><Text style={styles.footerLink}>Contact</Text></TouchableOpacity>
                </View>
              </>
            )}
            <View style={styles.copyrightRow}>
              <Text style={styles.copyright}>© 2026 Nocap. All rights reserved.</Text>
            </View>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
  // Web Header
  webHeader: {
    backgroundColor: '#0A0A0A',
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1F',
    paddingHorizontal: SPACING.lg,
    paddingVertical: 14,
    ...(Platform.OS === 'web' ? {
      position: 'sticky' as any,
      top: 0,
      zIndex: 1000,
      backdropFilter: 'blur(20px)',
      backgroundColor: 'rgba(10,10,10,0.9)',
    } as any : {}),
  },
  webHeaderInner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginHorizontal: 'auto' as any,
  },
  webHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  webHeaderLogo: {
    color: '#FAFAFA',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 4,
  },
  headerDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#F5C518',
    marginHorizontal: 10,
  },
  webHeaderTagline: {
    color: '#52525B',
    fontSize: 13,
    fontWeight: '500',
    letterSpacing: 1,
  },
  webHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  webHeaderLink: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.base,
  },
  webHeaderLinkText: {
    color: '#A1A1AA',
    fontSize: 14,
    fontWeight: '500',
  },
  webHeaderButton: {
    backgroundColor: '#F5C518',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  webHeaderButtonText: {
    color: '#0A0A0A',
    fontSize: 14,
    fontWeight: '700',
  },
  // Hero
  heroSection: {
    paddingTop: 40,
    paddingBottom: 40,
  },
  heroSectionLarge: {
    paddingTop: 80,
    paddingBottom: 80,
  },
  heroContent: {
    paddingHorizontal: SPACING.lg,
  },
  heroContentLarge: {
    paddingHorizontal: 60,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  logo: {
    color: '#FAFAFA',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 6,
  },
  logoDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F5C518',
    marginLeft: 4,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5C518',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    alignSelf: 'flex-start',
    marginBottom: 20,
    gap: 6,
  },
  heroBadgeText: {
    color: '#0A0A0A',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  heroTitle: {
    color: '#FAFAFA',
    fontSize: 40,
    fontWeight: '800',
    lineHeight: 48,
    marginBottom: 16,
    letterSpacing: -0.5,
  },
  heroTitleLarge: {
    fontSize: 60,
    lineHeight: 70,
  },
  heroHighlight: {
    color: '#F5C518',
  },
  heroSubtitle: {
    color: '#71717A',
    fontSize: 16,
    lineHeight: 26,
    maxWidth: 500,
  },
  heroSubtitleLarge: {
    fontSize: 18,
    lineHeight: 30,
    maxWidth: 600,
  },
  heroCTA: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 32,
    gap: 12,
  },
  heroPrimaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5C518',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 10,
    gap: 8,
  },
  heroPrimaryButtonText: {
    color: '#0A0A0A',
    fontSize: 16,
    fontWeight: '700',
  },
  heroSecondaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#27272A',
  },
  heroSecondaryButtonText: {
    color: '#FAFAFA',
    fontSize: 16,
    fontWeight: '600',
  },
  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 48,
    paddingTop: 32,
    borderTopWidth: 1,
    borderTopColor: '#1C1C1F',
  },
  heroStatsLarge: {
    marginTop: 64,
  },
  heroStatItem: {
    flex: 1,
  },
  heroStatNumber: {
    color: '#F5C518',
    fontSize: 24,
    fontWeight: '800',
  },
  heroStatLabel: {
    color: '#52525B',
    fontSize: 13,
    marginTop: 4,
    fontWeight: '500',
  },
  heroStatDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#1C1C1F',
    marginHorizontal: 16,
  },
  // Sections
  section: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: 48,
  },
  sectionLabel: {
    color: '#F5C518',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 3,
    marginBottom: 12,
    textAlign: 'center',
  },
  sectionTitle: {
    color: '#FAFAFA',
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 32,
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  sectionTitleLarge: {
    fontSize: 36,
    marginBottom: 48,
  },
  // Steps
  stepsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  stepsGridLarge: {
    gap: 20,
  },
  stepCard: {
    width: '47%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  stepCardLarge: {
    width: '23%',
    padding: 24,
  },
  stepHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  stepNumber: {
    color: '#27272A',
    fontSize: 32,
    fontWeight: '800',
  },
  stepIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(245, 197, 24, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepTitle: {
    color: '#FAFAFA',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  stepDesc: {
    color: '#71717A',
    fontSize: 13,
    lineHeight: 20,
  },
  // Features
  featuresGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  featuresGridLarge: {
    gap: 16,
  },
  featureCard: {
    width: '47%',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  featureCardLarge: {
    width: '31%',
    padding: 28,
  },
  featureIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: 'rgba(245, 197, 24, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  featureTitle: {
    color: '#FAFAFA',
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 8,
  },
  featureDescription: {
    color: '#71717A',
    fontSize: 13,
    lineHeight: 20,
  },
  // Role selector
  roleButtons: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 24,
    gap: 8,
  },
  roleButtonsLarge: {
    gap: 12,
  },
  roleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 20,
    backgroundColor: '#141414',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1C1C1F',
    gap: 8,
  },
  roleButtonActive: {
    backgroundColor: '#F5C518',
    borderColor: '#F5C518',
  },
  roleButtonText: {
    color: '#A1A1AA',
    fontSize: 14,
    fontWeight: '600',
  },
  roleButtonTextActive: {
    color: '#0A0A0A',
  },
  roleInfoCard: {
    backgroundColor: '#141414',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  roleInfoCardLarge: {
    padding: 40,
  },
  roleInfoInnerLarge: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  roleInfoLeftLarge: {
    flex: 1,
    marginRight: 40,
  },
  roleInfoTitle: {
    color: '#F5C518',
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
  },
  roleInfoDescription: {
    color: '#71717A',
    fontSize: 15,
    marginBottom: 24,
    lineHeight: 24,
  },
  benefitsList: {
    marginBottom: 24,
  },
  benefitsListLarge: {
    flex: 1,
    marginBottom: 0,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 12,
  },
  benefitCheck: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#F5C518',
    justifyContent: 'center',
    alignItems: 'center',
  },
  benefitText: {
    color: '#D4D4D8',
    fontSize: 14,
    flex: 1,
  },
  getStartedButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5C518',
    paddingVertical: 14,
    borderRadius: 10,
    gap: 8,
  },
  getStartedText: {
    color: '#0A0A0A',
    fontSize: 16,
    fontWeight: '700',
  },
  // CTA Banner
  ctaBanner: {
    backgroundColor: '#141414',
    borderRadius: 20,
    padding: 40,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F5C518' + '30',
  },
  ctaTitle: {
    color: '#FAFAFA',
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 12,
  },
  ctaSubtitle: {
    color: '#71717A',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 32,
    lineHeight: 24,
    maxWidth: 400,
  },
  ctaButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  ctaPrimaryButton: {
    backgroundColor: '#F5C518',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 10,
  },
  ctaPrimaryText: {
    color: '#0A0A0A',
    fontSize: 16,
    fontWeight: '700',
  },
  ctaSecondaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#27272A',
  },
  ctaSecondaryText: {
    color: '#FAFAFA',
    fontSize: 16,
    fontWeight: '600',
  },
  // Footer
  footerWrapper: {
    borderTopWidth: 1,
    borderTopColor: '#1C1C1F',
    backgroundColor: '#0A0A0A',
  },
  footer: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: SPACING.lg,
  },
  footerLarge: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    paddingBottom: 32,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1F',
    marginBottom: 24,
  },
  footerColumn: {
    flex: 1,
  },
  footerColumnTitle: {
    color: '#FAFAFA',
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 16,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  footerLogo: {
    color: '#FAFAFA',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 4,
    marginBottom: 8,
  },
  footerText: {
    color: '#52525B',
    fontSize: 14,
    marginBottom: 16,
    lineHeight: 22,
  },
  socialLinks: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  socialIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#141414',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  footerLinks: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    gap: 8,
  },
  footerLink: {
    color: '#52525B',
    fontSize: 14,
    marginBottom: 10,
  },
  footerDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#27272A',
  },
  copyrightRow: {
    alignItems: 'center',
    width: '100%',
  },
  copyright: {
    color: '#3F3F46',
    fontSize: 12,
    textAlign: 'center',
  },
});
