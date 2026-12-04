import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { ArrowLeft, Bell } from "lucide-react-native";
import { theme } from "../theme";
import { VivoQuestLogo } from "./VivoQuestLogo";

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return "Good morning";
  if (hr < 17) return "Good afternoon";
  return "Good evening";
}

function getInitials(name: string): string {
  return (
    (name || "VQ")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "VQ"
  );
}

export function PatientAppHeader({
  title,
  patientName,
  showGreeting = false,
  greetingText,
  dateLabel,
  langChip,
  onToggleLang,
  unreadCount = 0,
  onBack,
  onOpenNotifications,
  onOpenSettings,
}: {
  title?: string;
  patientName: string;
  showGreeting?: boolean;
  greetingText?: string;
  dateLabel?: string;
  langChip?: string;
  onToggleLang?: () => void;
  unreadCount?: number;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        paddingHorizontal: 16,
        paddingVertical: 11,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 }}>
          {onBack ? (
            <>
              <TouchableOpacity
                onPress={onBack}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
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
            <VivoQuestLogo size={34} showWordmark showTagline={showGreeting} />
          )}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {langChip && onToggleLang ? (
          <TouchableOpacity
            onPress={onToggleLang}
            accessibilityLabel="Switch language"
            style={{
              height: 38,
              paddingHorizontal: 10,
              borderRadius: 10,
              backgroundColor: theme.colors.primaryTint,
              borderWidth: 1,
              borderColor: theme.colors.primarySoft,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primaryDark }}>
              {langChip}
            </Text>
          </TouchableOpacity>
        ) : null}

        {onOpenNotifications ? (
          <TouchableOpacity
            onPress={onOpenNotifications}
            accessibilityLabel="Notifications"
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: theme.colors.neutralBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Bell size={19} color={theme.colors.textPrimary} strokeWidth={2} />
            {unreadCount > 0 ? (
              <View
                style={{
                  position: "absolute",
                  top: 2,
                  right: 2,
                  minWidth: 18,
                  height: 18,
                  borderRadius: 9,
                  backgroundColor: theme.colors.dangerText,
                  alignItems: "center",
                  justifyContent: "center",
                  paddingHorizontal: 4,
                }}
              >
                <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700", lineHeight: 14 }}>
                  {unreadCount > 9 ? "9+" : unreadCount}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}

        {onOpenSettings ? (
          <TouchableOpacity
            onPress={onOpenSettings}
            accessibilityLabel="Settings"
            style={{
              width: 38,
              height: 38,
              borderRadius: 19,
              backgroundColor: theme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
              {getInitials(patientName)}
            </Text>
          </TouchableOpacity>
        ) : null}
        </View>
      </View>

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
          <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.primaryDark }}>
            {dateLabel ? `${dateLabel} • ` : ""}
            {greetingText || getGreeting()}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary }}>
            {patientName}
          </Text>
        </View>
      ) : !onBack && title ? (
        <Text
          numberOfLines={1}
          style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textSecondary, marginTop: 6 }}
        >
          {title}
        </Text>
      ) : null}
    </View>
  );
}
