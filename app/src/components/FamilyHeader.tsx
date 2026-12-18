import React, { useMemo, useState } from "react";
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  Bell,
  HelpCircle,
  LogOut,
  MessageCircle,
  MoreVertical,
  PhoneCall,
  ShoppingBag,
  X,
} from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { ConfirmDialog } from "./ConfirmDialog";
import { theme } from "../theme";

export function getFamilyHeaderTopPad(topInset?: number): number {
  if (typeof topInset === "number" && topInset > 0) {
    return topInset + 10;
  }
  return Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 10 : 12;
}

function formatTodayHeaderDate(): string {
  const now = new Date();
  const weekday = now.toLocaleDateString("en-GB", { weekday: "short" });
  const day = now.getDate();
  const month = now.toLocaleDateString("en-GB", { month: "short" });
  return `${weekday} ${day} ${month}`;
}

export function FamilyHeader({
  topInset,
  unreadCount = 0,
  patientFirstName = "Patient",
  patientPhone = "",
  onOpenNotifications,
  onOpenStore,
  onOpenAdminChat,
  onLogout,
  roundedBottom = false,
}: {
  topInset?: number;
  unreadCount?: number;
  patientFirstName?: string;
  patientPhone?: string;
  onOpenNotifications?: () => void;
  onOpenStore?: () => void;
  onOpenAdminChat?: () => void;
  onLogout?: () => void;
  roundedBottom?: boolean;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const dateLabel = useMemo(() => formatTodayHeaderDate(), []);
  const topPad = getFamilyHeaderTopPad(topInset);
  const webSafeTop =
    Platform.OS === "web"
      ? ({ paddingTop: "max(12px, calc(env(safe-area-inset-top, 0px) + 12px))" } as object)
      : { paddingTop: topPad };

  return (
    <View
      style={[
        styles.bar,
        webSafeTop,
        roundedBottom ? styles.roundedBottom : null,
      ]}
    >
      <View style={styles.row}>
        <View style={styles.leftRow}>
          <View style={styles.logoTile}>
            <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
              <Path
                d="M3.5 11 12 3.5 20.5 11V19a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 19z"
                stroke="#3F1FA8"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Path
                d="M12 17.2c-2.4-1.6-3.6-2.8-3.6-4.2a1.9 1.9 0 0 1 3.6-.8 1.9 1.9 0 0 1 3.6.8c0 1.4-1.2 2.6-3.6 4.2z"
                fill="#3F1FA8"
              />
            </Svg>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={styles.brandTitle}>
              VivoQuest
            </Text>
            <Text numberOfLines={1} style={styles.brandSub}>
              {dateLabel}
            </Text>
          </View>
        </View>

        <View style={styles.rightRow}>
          {onOpenStore ? (
            <TouchableOpacity
              onPress={onOpenStore}
              accessibilityRole="button"
              accessibilityLabel="Store"
              activeOpacity={0.75}
              style={styles.glassBtn}
            >
              <ShoppingBag size={20} color="#FFFFFF" strokeWidth={2} />
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={onOpenNotifications}
            accessibilityRole="button"
            accessibilityLabel="Notifications"
            activeOpacity={0.75}
            style={styles.glassBtn}
          >
            <Bell size={20} color="#FFFFFF" strokeWidth={2} />
            {unreadCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {unreadCount > 99 ? "99+" : unreadCount}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setMenuOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="More options"
            activeOpacity={0.75}
            style={styles.glassBtn}
          >
            <MoreVertical size={20} color="#FFFFFF" strokeWidth={2.2} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Three-dot Menu Modal */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setMenuOpen(false)}
          accessibilityLabel="Close menu"
        >
          <View style={[styles.menuCard, { top: topPad + 54 }]}>
            {onOpenAdminChat ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenAdminChat();
                }}
                style={styles.menuRow}
              >
                <MessageCircle size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>Chat with admin</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                setEmergencyOpen(true);
              }}
              style={styles.menuRow}
            >
              <PhoneCall size={19} color="#B42332" />
              <Text style={styles.menuLabel}>Emergency contact</Text>
            </TouchableOpacity>

            {onOpenNotifications ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenNotifications();
                }}
                style={styles.menuRow}
              >
                <Bell size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>Notifications</Text>
                {unreadCount > 0 ? (
                  <View style={styles.menuCount}>
                    <Text style={styles.menuCountText}>
                      {unreadCount > 99 ? "99+" : unreadCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={() => {
                setMenuOpen(false);
                setHelpOpen(true);
              }}
              style={styles.menuRow}
            >
              <HelpCircle size={19} color={theme.colors.primary} />
              <Text style={styles.menuLabel}>Help</Text>
            </TouchableOpacity>

            {onLogout ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  setConfirmLogout(true);
                }}
                style={[styles.menuRow, styles.menuRowLast]}
              >
                <LogOut size={19} color="#B42332" />
                <Text style={[styles.menuLabel, { color: "#B42332" }]}>Log out</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </Pressable>
      </Modal>

      {/* Emergency Contact Modal (never displays phone numbers on screen) */}
      <Modal
        visible={emergencyOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setEmergencyOpen(false)}
      >
        <View style={styles.centerBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Emergency contact</Text>
              <TouchableOpacity
                onPress={() => setEmergencyOpen(false)}
                style={styles.closeIconBtn}
                accessibilityLabel="Close"
              >
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.dialogBody}>
              If {patientFirstName} needs urgent medical help, call emergency services or reach out directly.
            </Text>
            <TouchableOpacity
              onPress={() => {
                setEmergencyOpen(false);
                Linking.openURL("tel:112").catch(() => {});
              }}
              style={[styles.dialogBtn, { backgroundColor: "#B42332" }]}
            >
              <PhoneCall size={18} color="#FFFFFF" />
              <Text style={styles.dialogBtnText}>Call Emergency Services (112)</Text>
            </TouchableOpacity>
            {patientPhone ? (
              <TouchableOpacity
                onPress={() => {
                  setEmergencyOpen(false);
                  Linking.openURL(`tel:${patientPhone}`).catch(() => {});
                }}
                style={[styles.dialogBtn, { backgroundColor: theme.colors.primary }]}
              >
                <PhoneCall size={18} color="#FFFFFF" />
                <Text style={styles.dialogBtnText}>Call {patientFirstName}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Help Modal */}
      <Modal
        visible={helpOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setHelpOpen(false)}
      >
        <View style={styles.centerBackdrop}>
          <View style={styles.dialogCard}>
            <View style={styles.dialogHeader}>
              <Text style={styles.dialogTitle}>Family App Help</Text>
              <TouchableOpacity
                onPress={() => setHelpOpen(false)}
                style={styles.closeIconBtn}
                accessibilityLabel="Close"
              >
                <X size={20} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.dialogBody}>
              • Needs Attention shows alerts from the latest completed visit report or if {patientFirstName} reports feeling unwell.
            </Text>
            <Text style={styles.dialogBody}>
              • Use Visits to view or confirm upcoming home visits, and Chat to message the Care Circle.
            </Text>
            <Text style={styles.dialogBody}>
              • Sections shown depend on the privacy permissions set by {patientFirstName}.
            </Text>
            <TouchableOpacity
              onPress={() => setHelpOpen(false)}
              style={[styles.dialogBtn, { backgroundColor: theme.colors.primary }]}
            >
              <Text style={styles.dialogBtnText}>Got it</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ConfirmDialog
        visible={confirmLogout}
        title="Log out"
        message="Are you sure you want to log out of VivoQuest?"
        confirmLabel="Log out"
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout?.();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "#4520B8",
    paddingHorizontal: 16,
    paddingBottom: 18,
  },
  roundedBottom: {
    paddingBottom: 38,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  leftRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  logoTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.2,
  },
  brandSub: {
    fontSize: 14,
    fontWeight: "500",
    color: "rgba(255,255,255,0.88)",
    marginTop: 1,
  },
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  glassBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  badge: {
    position: "absolute",
    top: 2,
    right: 2,
    minWidth: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: "#D92D20",
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "#4520B8",
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 10, 35, 0.25)",
  },
  menuCard: {
    position: "absolute",
    right: 16,
    minWidth: 230,
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 6,
    shadowColor: "#1E1636",
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    minHeight: 48,
    borderBottomWidth: 1,
    borderBottomColor: "#F1EEF9",
  },
  menuRowLast: {
    borderBottomWidth: 0,
  },
  menuLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: theme.colors.textPrimary,
    flex: 1,
  },
  menuCount: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#D92D20",
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  menuCountText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  centerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 10, 35, 0.45)",
    justifyContent: "center",
    padding: 20,
  },
  dialogCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  dialogHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dialogTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  closeIconBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBody: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.textSecondary,
  },
  dialogBtn: {
    minHeight: 48,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingHorizontal: 16,
  },
  dialogBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
