import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { theme } from "../theme";

export type PatientTabKey = "home" | "visits" | "reports" | "plan" | "more";

const TABS: { key: PatientTabKey; label: string; icon: string }[] = [
  { key: "home", label: "Home", icon: "⌂" },
  { key: "visits", label: "Visits", icon: "📅" },
  { key: "reports", label: "Reports", icon: "📋" },
  { key: "plan", label: "My Plan", icon: "💊" },
  { key: "more", label: "More", icon: "☰" },
];

export function BottomNavigation({
  activeTab,
  onSelectTab,
}: {
  activeTab: PatientTabKey;
  onSelectTab: (tab: PatientTabKey) => void;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        backgroundColor: theme.colors.card,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        paddingTop: 6,
        paddingBottom: Platform.OS === "ios" ? 18 : 10,
        paddingHorizontal: 4,
      }}
    >
      {TABS.map((t) => {
        const active = activeTab === t.key;
        return (
          <TouchableOpacity
            key={t.key}
            onPress={() => onSelectTab(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              paddingVertical: 4,
              minHeight: 48,
            }}
          >
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 3,
                borderRadius: theme.radii.full,
                backgroundColor: active ? theme.colors.primarySoft : "transparent",
                marginBottom: 2,
              }}
            >
              <Text style={{ fontSize: 17, color: active ? theme.colors.primaryDark : theme.colors.textSecondary }}>
                {t.icon}
              </Text>
            </View>
            <Text
              style={{
                fontSize: 11,
                fontWeight: active ? "700" : "600",
                color: active ? theme.colors.primary : theme.colors.textSecondary,
              }}
            >
              {t.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
