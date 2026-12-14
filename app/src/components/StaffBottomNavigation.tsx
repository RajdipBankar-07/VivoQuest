import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { BellRing, CalendarDays, MessageSquare, User } from "lucide-react-native";
import { AppLang, getNurseStr } from "../i18n";
import { getNurseFont, nurseTheme } from "../theme";

export type StaffTabKey = "requests" | "visits" | "msgs" | "profile";

const STAFF_TABS: {
  key: StaffTabKey;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}[] = [
  { key: "requests", Icon: BellRing },
  { key: "visits", Icon: CalendarDays },
  { key: "msgs", Icon: MessageSquare },
  { key: "profile", Icon: User },
];

export function StaffBottomNavigation({
  activeTab,
  onSelectTab,
  lang = "en",
  badges,
}: {
  activeTab: StaffTabKey;
  onSelectTab: (tab: StaffTabKey) => void;
  lang?: AppLang;
  badges?: Partial<Record<StaffTabKey, number>>;
}) {
  function getLabel(key: StaffTabKey): string {
    if (key === "requests") return getNurseStr(lang, "tabRequests");
    if (key === "visits") return getNurseStr(lang, "tabMyVisits");
    if (key === "msgs") return getNurseStr(lang, "tabMessages");
    return getNurseStr(lang, "tabProfile");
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
      {STAFF_TABS.map(({ key, Icon }) => {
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
                      fontWeight: "800",
                    }}
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontFamily: getNurseFont(lang),
                fontSize: 11,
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
