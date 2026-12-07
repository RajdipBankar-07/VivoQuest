import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { CalendarDays, ClipboardList, Menu, MessageSquare, Users } from "lucide-react-native";
import { AppLang, getNurseStr } from "../i18n";
import { getNurseFont, nurseTheme } from "../theme";

export type NurseTabKey = "today" | "patients" | "reports" | "msgs" | "more";

const NURSE_TABS: {
  key: NurseTabKey;
  fallbackLabel: string;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}[] = [
  { key: "today", fallbackLabel: "Today", Icon: CalendarDays },
  { key: "patients", fallbackLabel: "Patients", Icon: Users },
  { key: "reports", fallbackLabel: "Reports", Icon: ClipboardList },
  { key: "msgs", fallbackLabel: "Messages", Icon: MessageSquare },
  { key: "more", fallbackLabel: "More", Icon: Menu },
];

export function NurseBottomNavigation({
  activeTab,
  onSelectTab,
  lang = "en",
  badges,
}: {
  activeTab: NurseTabKey;
  onSelectTab: (tab: NurseTabKey) => void;
  lang?: AppLang;
  badges?: Partial<Record<NurseTabKey, number>>;
}) {
  function getLabel(key: NurseTabKey): string {
    if (key === "today") return getNurseStr(lang, "tabToday");
    if (key === "patients") return getNurseStr(lang, "tabPatients");
    if (key === "msgs") return getNurseStr(lang, "tabMessages");
    if (key === "more") return getNurseStr(lang, "tabMore");
    return lang === "mr" ? "अहवाल" : lang === "hi" ? "रिपोर्ट" : "Reports";
  }

  return (
    <View
      style={{
        flexDirection: "row",
        height: nurseTheme.navHeight,
        backgroundColor: nurseTheme.colors.surface,
        borderTopWidth: 1,
        borderTopColor: nurseTheme.colors.line,
        paddingTop: 8,
        paddingBottom: Platform.OS === "ios" ? 18 : 10,
        paddingHorizontal: 4,
      }}
    >
      {NURSE_TABS.map(({ key, Icon }) => {
        const active = activeTab === key;
        const color = active ? nurseTheme.colors.primary : nurseTheme.colors.muted;
        const badgeCount = badges?.[key] ?? 0;

        return (
          <TouchableOpacity
            key={key}
            onPress={() => onSelectTab(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              minHeight: 52,
            }}
          >
            <View
              style={{
                width: nurseTheme.navPillWidth,
                height: nurseTheme.navPillHeight,
                borderRadius: nurseTheme.radii.pill,
                backgroundColor: active ? nurseTheme.colors.lavender : "transparent",
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 4,
              }}
            >
              <Icon size={20} color={color} strokeWidth={active ? 2.3 : 1.9} />
              {badgeCount > 0 ? (
                <View
                  style={{
                    position: "absolute",
                    top: 1,
                    right: 8,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 8,
                    backgroundColor: nurseTheme.colors.badText,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 4,
                  }}
                >
                  <Text
                    style={{
                      color: "#FFFFFF",
                      fontSize: 10,
                      fontWeight: "700",
                    }}
                  >
                    {badgeCount > 9 ? "9+" : badgeCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11.5,
                fontFamily: getNurseFont(lang, active ? "bold" : "medium"),
                fontWeight: active ? "700" : "500",
                color,
              }}
            >
              {getLabel(key)}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
