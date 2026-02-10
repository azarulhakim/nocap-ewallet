import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Animated,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { Branch } from '../lib/store';

interface BranchSelectorProps {
  branches: Branch[];
  selectedBranchId: string | null;
  onSelectBranch: (branchId: string | null) => void;
  showStats?: boolean;
  branchStats?: Record<string, { sales: number; count: number }>;
  compact?: boolean;
  label?: string;
}

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function BranchSelector({
  branches,
  selectedBranchId,
  onSelectBranch,
  showStats = false,
  branchStats = {},
  compact = false,
  label = 'Branch',
}: BranchSelectorProps) {
  const [modalVisible, setModalVisible] = useState(false);
  const slideAnim = useRef(new Animated.Value(0)).current;

  const activeBranches = branches.filter(b => b.is_active);
  const selectedBranch = activeBranches.find(b => b.id === selectedBranchId);

  const openModal = () => {
    setModalVisible(true);
    Animated.spring(slideAnim, {
      toValue: 1,
      useNativeDriver: true,
      tension: 65,
      friction: 11,
    }).start();
  };

  const closeModal = () => {
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start(() => setModalVisible(false));
  };

  const handleSelect = (branchId: string | null) => {
    onSelectBranch(branchId);
    closeModal();
  };

  if (compact) {
    return (
      <View style={styles.compactContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.compactScroll}
        >
          <TouchableOpacity
            style={[
              styles.compactChip,
              !selectedBranchId && styles.compactChipActive,
            ]}
            onPress={() => onSelectBranch(null)}
          >
            <Ionicons
              name="business"
              size={14}
              color={!selectedBranchId ? COLORS.primary : COLORS.textSecondary}
            />
            <Text
              style={[
                styles.compactChipText,
                !selectedBranchId && styles.compactChipTextActive,
              ]}
            >
              All Branches
            </Text>
          </TouchableOpacity>

          {activeBranches.map((branch) => (
            <TouchableOpacity
              key={branch.id}
              style={[
                styles.compactChip,
                selectedBranchId === branch.id && styles.compactChipActive,
              ]}
              onPress={() => onSelectBranch(branch.id)}
            >
              <Ionicons
                name="storefront"
                size={14}
                color={selectedBranchId === branch.id ? COLORS.primary : COLORS.textSecondary}
              />
              <Text
                style={[
                  styles.compactChipText,
                  selectedBranchId === branch.id && styles.compactChipTextActive,
                ]}
                numberOfLines={1}
              >
                {branch.branch_name}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <>
      <TouchableOpacity style={styles.selector} onPress={openModal} activeOpacity={0.7}>
        <View style={styles.selectorLeft}>
          <View style={styles.selectorIconContainer}>
            <Ionicons
              name={selectedBranchId ? 'storefront' : 'business'}
              size={18}
              color={COLORS.secondary}
            />
          </View>
          <View style={styles.selectorInfo}>
            <Text style={styles.selectorLabel}>{label}</Text>
            <Text style={styles.selectorValue} numberOfLines={1}>
              {selectedBranch ? selectedBranch.branch_name : 'All Branches'}
            </Text>
          </View>
        </View>
        <View style={styles.selectorRight}>
          {activeBranches.length > 0 && (
            <View style={styles.branchCountBadge}>
              <Text style={styles.branchCountText}>{activeBranches.length}</Text>
            </View>
          )}
          <Ionicons name="chevron-down" size={18} color={COLORS.textMuted} />
        </View>
      </TouchableOpacity>

      <Modal
        visible={modalVisible}
        transparent
        animationType="none"
        onRequestClose={closeModal}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={closeModal}
        >
          <Animated.View
            style={[
              styles.modalContent,
              {
                transform: [
                  {
                    translateY: slideAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [600, 0],
                    }),
                  },
                ],
              },
            ]}
          >
            <TouchableOpacity activeOpacity={1}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Select Branch</Text>
                <TouchableOpacity onPress={closeModal}>
                  <Ionicons name="close" size={24} color={COLORS.text} />
                </TouchableOpacity>
              </View>

              <Text style={styles.modalSubtitle}>
                Filter data by branch to see individual performance
              </Text>

              <ScrollView
                showsVerticalScrollIndicator={false}
                style={styles.branchList}
              >
                {/* All Branches Option */}
                <TouchableOpacity
                  style={[
                    styles.branchItem,
                    !selectedBranchId && styles.branchItemActive,
                  ]}
                  onPress={() => handleSelect(null)}
                >
                  <View style={[
                    styles.branchItemIcon,
                    !selectedBranchId && styles.branchItemIconActive,
                  ]}>
                    <Ionicons
                      name="business"
                      size={22}
                      color={!selectedBranchId ? COLORS.primary : COLORS.secondary}
                    />
                  </View>
                  <View style={styles.branchItemInfo}>
                    <Text style={[
                      styles.branchItemName,
                      !selectedBranchId && styles.branchItemNameActive,
                    ]}>
                      All Branches
                    </Text>
                    <Text style={styles.branchItemSub}>
                      Combined data from {activeBranches.length} branch{activeBranches.length !== 1 ? 'es' : ''}
                    </Text>
                  </View>
                  {!selectedBranchId && (
                    <View style={styles.checkIcon}>
                      <Ionicons name="checkmark-circle" size={22} color={COLORS.secondary} />
                    </View>
                  )}
                </TouchableOpacity>

                {/* Divider */}
                <View style={styles.divider}>
                  <View style={styles.dividerLine} />
                  <Text style={styles.dividerText}>Individual Branches</Text>
                  <View style={styles.dividerLine} />
                </View>

                {/* Individual Branches */}
                {activeBranches.map((branch) => {
                  const stats = branchStats[branch.id];
                  const isSelected = selectedBranchId === branch.id;
                  return (
                    <TouchableOpacity
                      key={branch.id}
                      style={[
                        styles.branchItem,
                        isSelected && styles.branchItemActive,
                      ]}
                      onPress={() => handleSelect(branch.id)}
                    >
                      <View style={[
                        styles.branchItemIcon,
                        isSelected && styles.branchItemIconActive,
                      ]}>
                        <Ionicons
                          name="storefront"
                          size={22}
                          color={isSelected ? COLORS.primary : COLORS.secondary}
                        />
                      </View>
                      <View style={styles.branchItemInfo}>
                        <Text style={[
                          styles.branchItemName,
                          isSelected && styles.branchItemNameActive,
                        ]}>
                          {branch.branch_name}
                        </Text>
                        <Text style={styles.branchItemSub}>
                          {branch.address || 'No address set'}
                          {branch.commission_rate != null ? ` | ${branch.commission_rate}% commission` : ''}
                        </Text>
                        {showStats && stats && (
                          <View style={styles.branchStatsRow}>
                            <Text style={styles.branchStatText}>
                              {stats.count} sales
                            </Text>
                            <Text style={styles.branchStatDot}>|</Text>
                            <Text style={styles.branchStatText}>
                              RM {stats.sales.toFixed(2)}
                            </Text>
                          </View>
                        )}
                      </View>
                      {isSelected && (
                        <View style={styles.checkIcon}>
                          <Ionicons name="checkmark-circle" size={22} color={COLORS.secondary} />
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}

                {activeBranches.length === 0 && (
                  <View style={styles.emptyBranches}>
                    <Ionicons name="storefront-outline" size={40} color={COLORS.textMuted} />
                    <Text style={styles.emptyText}>No active branches</Text>
                    <Text style={styles.emptySubtext}>
                      Add branches in the Branches section
                    </Text>
                  </View>
                )}

                <View style={{ height: 40 }} />
              </ScrollView>
            </TouchableOpacity>
          </Animated.View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  // Compact chip style
  compactContainer: {
    marginBottom: SPACING.sm,
  },
  compactScroll: {
    paddingHorizontal: SPACING.lg,
    gap: SPACING.sm,
  },
  compactChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.full,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  compactChipActive: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  compactChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    maxWidth: 120,
  },
  compactChipTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },

  // Selector button style
  selector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  selectorLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  selectorIconContainer: {
    width: 36,
    height: 36,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  selectorInfo: {
    flex: 1,
  },
  selectorLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  selectorValue: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginTop: 1,
  },
  selectorRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  branchCountBadge: {
    backgroundColor: COLORS.secondary + '20',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  branchCountText: {
    color: COLORS.secondary,
    fontSize: 11,
    fontWeight: '700',
  },

  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    maxHeight: '75%',
    paddingBottom: 20,
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.xs,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  modalSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  branchList: {
    paddingHorizontal: SPACING.lg,
  },
  branchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  branchItemActive: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '08',
  },
  branchItemIcon: {
    width: 44,
    height: 44,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  branchItemIconActive: {
    backgroundColor: COLORS.secondary,
  },
  branchItemInfo: {
    flex: 1,
  },
  branchItemName: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
  },
  branchItemNameActive: {
    color: COLORS.secondary,
  },
  branchItemSub: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  branchStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  branchStatText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '600',
  },
  branchStatDot: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginHorizontal: 6,
  },
  checkIcon: {
    marginLeft: SPACING.sm,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: SPACING.md,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerText: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginHorizontal: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  emptyBranches: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.sm,
  },
  emptySubtext: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: SPACING.xs,
  },
});
