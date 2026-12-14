import React, { useEffect, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  ClipboardList,
  Headphones,
  MessageCircle,
  MoreVertical,
  ShoppingBag,
} from "lucide-react-native";
import Svg, { Path } from "react-native-svg";
import { AppLang, getStr } from "../i18n";
import { theme } from "../theme";

const MENU_TIP_STORAGE_KEY = "vq_patient_menu_tip_seen_v1";

export function getPatientHeaderTopPad(topInset?: number): number {
  if (typeof topInset === "number" && topInset > 0) {
    return topInset + 12;
  }
  return Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 12 : 12;
}

export function PatientAppHeader({
  title,
  subtitle,
  patientName: _patientName,
  lang = "en",
  showGreeting: _showGreeting = false,
  greetingText: _greetingText,
  dateLabel,
  topInset,
  unreadCount = 0,
  unreadMessagesCount = 0,
  unreadAlertsCount = 0,
  unreadSupportCount = 0,
  onBack,
  onOpenStore,
  onOpenNotifications,
  onOpenPastReports,
  onOpenMessages,
  onOpenAlerts,
  onOpenSupport,
  onOpenSettings: _onOpenSettings,
  rightAction,
}: {
  title?: string;
  subtitle?: string;
  patientName?: string;
  lang?: AppLang;
  showGreeting?: boolean;
  greetingText?: string;
  dateLabel?: string;
  topInset?: number;
  unreadCount?: number;
  unreadMessagesCount?: number;
  unreadAlertsCount?: number;
  unreadSupportCount?: number;
  onBack?: () => void;
  onOpenStore?: () => void;
  onOpenNotifications?: () => void;
  onOpenPastReports?: () => void;
  onOpenMessages?: () => void;
  onOpenAlerts?: () => void;
  onOpenSupport?: () => void;
  onOpenSettings?: () => void;
  rightAction?: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTip, setShowTip] = useState(false);

  const hasThreeDotMenu = Boolean(
    onOpenPastReports || onOpenMessages || onOpenAlerts || onOpenSupport
  );
  const hasUnreadMenu =
    unreadMessagesCount > 0 || unreadAlertsCount > 0 || unreadSupportCount > 0;

  useEffect(() => {
    if (!hasThreeDotMenu || onBack) return;
    AsyncStorage.getItem(MENU_TIP_STORAGE_KEY)
      .then((seen) => {
        if (!seen) setShowTip(true);
      })
      .catch(() => {});
  }, [hasThreeDotMenu, onBack]);

  function dismissTip() {
    setShowTip(false);
    AsyncStorage.setItem(MENU_TIP_STORAGE_KEY, "1").catch(() => {});
  }

  const topPad = getPatientHeaderTopPad(topInset);
  const webSafeTop =
    Platform.OS === "web"
      ? ({ paddingTop: "max(12px, calc(env(safe-area-inset-top, 0px) + 12px))" } as object)
      : { paddingTop: topPad };

  return (
    <View style={[styles.bar, webSafeTop]}>
      <View style={styles.row}>
        {onBack ? (
          <View style={styles.leftRow}>
            <TouchableOpacity
              onPress={onBack}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              activeOpacity={0.75}
              style={styles.backBtn}
            >
              <ArrowLeft size={20} color="#FFFFFF" strokeWidth={2.3} />
            </TouchableOpacity>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={2} style={styles.subTitle}>
                {title || "VivoQuest"}
              </Text>
              {subtitle ? (
                <Text numberOfLines={1} style={styles.subSubtitle}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
          </View>
        ) : (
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
                {title || "VivoQuest"}
              </Text>
              {subtitle || dateLabel ? (
                <Text numberOfLines={1} style={styles.brandSub}>
                  {subtitle || dateLabel}
                </Text>
              ) : null}
            </View>
          </View>
        )}

        <View style={styles.rightRow}>
          {rightAction ? <View>{rightAction}</View> : null}

          {onOpenStore ? (
            <TouchableOpacity
              onPress={onOpenStore}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "storeLabel")}
              activeOpacity={0.75}
              style={styles.glassBtn}
            >
              <ShoppingBag size={20} color="#FFFFFF" strokeWidth={2} />
            </TouchableOpacity>
          ) : null}

          {onOpenNotifications ? (
            <TouchableOpacity
              onPress={onOpenNotifications}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
              activeOpacity={0.75}
              style={onBack ? styles.subBellBtn : styles.glassBtn}
            >
              <Bell size={20} color="#FFFFFF" strokeWidth={2} />
              {unreadCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ) : null}

          {hasThreeDotMenu ? (
            <TouchableOpacity
              onPress={() => {
                if (showTip) dismissTip();
                setMenuOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={getStr(lang, "moreOptionsLabel")}
              activeOpacity={0.75}
              style={styles.glassBtn}
            >
              <MoreVertical size={20} color="#FFFFFF" strokeWidth={2.2} />
              {hasUnreadMenu ? <View style={styles.dotBadge} /> : null}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {showTip ? (
        <View style={styles.tipBox}>
          <Text style={styles.tipText}>{getStr(lang, "menuTipText")}</Text>
          <TouchableOpacity
            onPress={dismissTip}
            accessibilityLabel={getStr(lang, "gotIt")}
            style={styles.tipBtn}
          >
            <Text style={styles.tipBtnText}>{getStr(lang, "gotIt")}</Text>
          </TouchableOpacity>
        </View>
      ) : null}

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
            {onOpenPastReports ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenPastReports();
                }}
                accessibilityLabel={getStr(lang, "pastReports")}
                style={styles.menuRow}
              >
                <ClipboardList size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>{getStr(lang, "pastReports")}</Text>
              </TouchableOpacity>
            ) : null}

            {onOpenMessages ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenMessages();
                }}
                accessibilityLabel={getStr(lang, "careTeamMessages")}
                style={styles.menuRow}
              >
                <MessageCircle size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>{getStr(lang, "careTeamMessages")}</Text>
                {unreadMessagesCount > 0 ? (
                  <View style={styles.menuCount}>
                    <Text style={styles.menuCountText}>
                      {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}

            {onOpenAlerts ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenAlerts();
                }}
                accessibilityLabel={getStr(lang, "healthAlerts")}
                style={styles.menuRow}
              >
                <AlertTriangle size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>{getStr(lang, "healthAlerts")}</Text>
                {unreadAlertsCount > 0 ? (
                  <View style={styles.menuCount}>
                    <Text style={styles.menuCountText}>
                      {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}

            {onOpenSupport ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenSupport();
                }}
                accessibilityLabel={getStr(lang, "contactSupport")}
                style={styles.menuRow}
              >
                <Headphones size={19} color={theme.colors.primary} />
                <Text style={styles.menuLabel}>{getStr(lang, "contactSupport")}</Text>
                {unreadSupportCount > 0 ? (
                  <View style={styles.menuCount}>
                    <Text style={styles.menuCountText}>
                      {unreadSupportCount > 9 ? "9+" : unreadSupportCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: "#3F1FA8",
    paddingHorizontal: 14,
    paddingBottom: 12,
    zIndex: 20,
    shadowColor: "#1E1540",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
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
  rightRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 0,
  },
  backBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  subBellBtn: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  glassBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  logoTile: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  brandTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#FFFFFF",
    letterSpacing: -0.3,
  },
  brandSub: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "rgba(255,255,255,0.85)",
    marginTop: 1,
  },
  subTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#FFFFFF",
    lineHeight: 24,
  },
  subSubtitle: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "rgba(255,255,255,0.82)",
    marginTop: 2,
  },
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: "#3F1FA8",
  },
  badgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
    lineHeight: 12,
  },
  dotBadge: {
    position: "absolute",
    top: 8,
    right: 9,
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: "#EF4444",
    borderWidth: 1.5,
    borderColor: "#3F1FA8",
  },
  tipBox: {
    marginTop: 10,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  tipText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: "#FFFFFF",
    lineHeight: 18,
  },
  tipBtn: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  tipBtnText: {
    color: "#3F1FA8",
    fontSize: 13,
    fontWeight: "700",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.16)",
  },
  menuCard: {
    position: "absolute",
    right: 12,
    minWidth: 235,
    backgroundColor: theme.colors.card,
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingVertical: 6,
    ...theme.shadow.elevated,
  },
  menuRow: {
    minHeight: 48,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  menuLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: theme.colors.textPrimary,
  },
  menuCount: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: theme.colors.dangerText,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  menuCountText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "700",
  },
});
