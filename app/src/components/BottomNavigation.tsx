import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { Calendar, ClipboardList, Home, Menu, Pill } from "lucide-react-native";
import { theme } from "../theme";

export type PatientTabKey = "home" | "visits" | "reports" | "plan" | "more";

const TABS: {
  key: PatientTabKey;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}[] = [
  { key: "home", label: "Home", Icon: Home },
  { key: "visits", label: "Visits", Icon: Calendar },
  { key: "reports", label: "Reports", Icon: ClipboardList },
  { key: "plan", label: "My Plan", Icon: Pill },
  { key: "more", label: "More", Icon: Menu },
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
      {TABS.map(({ key, label, Icon }) => {
        const active = activeTab === key;
        const color = active ? theme.colors.primaryDark : theme.colors.textSecondary;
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
              paddingVertical: 4,
              minHeight: 48,
            }}
          >
            <View
              style={{
                paddingHorizontal: 14,
                paddingVertical: 4,
                borderRadius: theme.radii.full,
                backgroundColor: active ? theme.colors.primarySoft : "transparent",
                marginBottom: 2,
              }}
            >
              <Icon size={20} color={color} strokeWidth={active ? 2.4 : 2} />
            </View>
            <Text
              style={{
                fontSize: 11,
                fontWeight: active ? "700" : "600",
                color: active ? theme.colors.primary : theme.colors.textSecondary,
              }}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
