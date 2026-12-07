import React, { useEffect, useState } from "react";
import { Modal, Pressable, Text, TouchableOpacity, View } from "react-native";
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
import { AppLang, getStr } from "../i18n";
import { theme } from "../theme";
import { VivoQuestLogo } from "./VivoQuestLogo";

const MENU_TIP_STORAGE_KEY = "vq_patient_menu_tip_seen_v1";

function getGreeting(lang: AppLang = "en"): string {
  const hr = new Date().getHours();
  if (hr < 12) return getStr(lang, "goodMorning");
  if (hr < 17) return getStr(lang, "goodAfternoon");
  return getStr(lang, "goodEvening");
}

export function PatientAppHeader({
  title,
  patientName,
  lang = "en",
  showGreeting = false,
  greetingText,
  dateLabel,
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
}: {
  title?: string;
  patientName: string;
  lang?: AppLang;
  showGreeting?: boolean;
  greetingText?: string;
  dateLabel?: string;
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
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [showTip, setShowTip] = useState(false);

  const hasThreeDotMenu = Boolean(onOpenPastReports || onOpenMessages || onOpenAlerts || onOpenSupport);
  const hasUnreadMenu = unreadMessagesCount > 0 || unreadAlertsCount > 0 || unreadSupportCount > 0;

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

  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        paddingHorizontal: 12,
        paddingVertical: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 4,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
          {onBack ? (
            <>
              <TouchableOpacity
                onPress={onBack}
                accessibilityLabel="Back"
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 12,
                  backgroundColor: theme.colors.neutralBg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={2.2} />
              </TouchableOpacity>
              <Text
                numberOfLines={1}
                style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, flex: 1 }}
              >
                {title || "VivoQuest"}
              </Text>
            </>
          ) : (
            <VivoQuestLogo size={32} showWordmark showTagline={false} subtitle={dateLabel} />
          )}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
          {onOpenStore ? (
            <TouchableOpacity
              onPress={onOpenStore}
              accessibilityLabel={getStr(lang, "storeLabel")}
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ShoppingBag size={21} color={theme.colors.textPrimary} strokeWidth={2} />
            </TouchableOpacity>
          ) : null}

          {onOpenNotifications ? (
            <TouchableOpacity
              onPress={onOpenNotifications}
              accessibilityLabel="Notifications"
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Bell size={21} color={theme.colors.textPrimary} strokeWidth={2} />
              {unreadCount > 0 ? (
                <View
                  style={{
                    position: "absolute",
                    top: 6,
                    right: 6,
                    minWidth: 18,
                    height: 18,
                    borderRadius: 9,
                    backgroundColor: theme.colors.dangerText,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 4,
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700", lineHeight: 13 }}>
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
              accessibilityLabel={getStr(lang, "moreOptionsLabel")}
              style={{
                width: 48,
                height: 48,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MoreVertical size={21} color={theme.colors.textPrimary} strokeWidth={2.2} />
              {hasUnreadMenu ? (
                <View
                  style={{
                    position: "absolute",
                    top: 10,
                    right: 11,
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: theme.colors.dangerText,
                    borderWidth: 1.5,
                    borderColor: theme.colors.card,
                  }}
                />
              ) : null}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {showTip ? (
        <View
          style={{
            marginTop: 8,
            backgroundColor: theme.colors.primaryTint,
            borderRadius: theme.radii.md,
            borderWidth: 1,
            borderColor: theme.colors.primarySoft,
            padding: 12,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Text style={{ flex: 1, fontSize: 13, fontWeight: "600", color: theme.colors.primaryDark, lineHeight: 18 }}>
            {getStr(lang, "menuTipText")}
          </Text>
          <TouchableOpacity
            onPress={dismissTip}
            accessibilityLabel={getStr(lang, "gotIt")}
            style={{
              minHeight: 40,
              paddingHorizontal: 14,
              borderRadius: theme.radii.md,
              backgroundColor: theme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
              {getStr(lang, "gotIt")}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!onBack && showGreeting ? (
        <View
          style={{
            marginTop: 8,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flex: 1 }}>
            {dateLabel ? (
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textSecondary }}>
                {dateLabel}
              </Text>
            ) : null}
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 1 }}>
              {greetingText || getGreeting(lang)}, {patientName}
            </Text>
          </View>
        </View>
      ) : null}

      {/* WhatsApp-style Three-dot Dropdown Menu */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          style={{ flex: 1, backgroundColor: "rgba(15, 23, 42, 0.16)" }}
          onPress={() => setMenuOpen(false)}
          accessibilityLabel="Close menu"
        >
          <View
            style={{
              position: "absolute",
              top: 56,
              right: 12,
              minWidth: 235,
              backgroundColor: theme.colors.card,
              borderRadius: theme.radii.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              paddingVertical: 6,
              ...theme.shadow.elevated,
            }}
          >
            {onOpenPastReports ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenPastReports();
                }}
                accessibilityLabel={getStr(lang, "pastReports")}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <ClipboardList size={19} color={theme.colors.primary} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>
                  {getStr(lang, "pastReports")}
                </Text>
              </TouchableOpacity>
            ) : null}

            {onOpenMessages ? (
              <TouchableOpacity
                onPress={() => {
                  setMenuOpen(false);
                  onOpenMessages();
                }}
                accessibilityLabel={getStr(lang, "careTeamMessages")}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <MessageCircle size={19} color={theme.colors.primary} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>
                  {getStr(lang, "careTeamMessages")}
                </Text>
                {unreadMessagesCount > 0 ? (
                  <View
                    style={{
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: theme.colors.dangerText,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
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
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <AlertTriangle size={19} color={theme.colors.primary} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>
                  {getStr(lang, "healthAlerts")}
                </Text>
                {unreadAlertsCount > 0 ? (
                  <View
                    style={{
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: theme.colors.dangerText,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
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
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <Headphones size={19} color={theme.colors.primary} />
                <Text style={{ flex: 1, fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>
                  {getStr(lang, "contactSupport")}
                </Text>
                {unreadSupportCount > 0 ? (
                  <View
                    style={{
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      backgroundColor: theme.colors.dangerText,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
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
