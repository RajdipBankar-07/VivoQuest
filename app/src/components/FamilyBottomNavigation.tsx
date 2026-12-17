import React from "react";
import { Platform, Text, TouchableOpacity, View } from "react-native";
import { Calendar, Home, Menu, MessageCircle } from "lucide-react-native";
import { theme } from "../theme";

export type FamilyTabKey = "home" | "visits" | "chat" | "more";

const TABS: {
  key: FamilyTabKey;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}[] = [
  { key: "home", label: "Home", Icon: Home },
  { key: "visits", label: "Visits", Icon: Calendar },
  { key: "chat", label: "Chat", Icon: MessageCircle },
  { key: "more", label: "More", Icon: Menu },
];

export function FamilyBottomNavigation({
  activeTab,
  onSelectTab,
}: {
  activeTab: FamilyTabKey;
  onSelectTab: (tab: FamilyTabKey) => void;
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
        const color = active ? theme.colors.primary : theme.colors.textSecondary;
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
              minHeight: 50,
            }}
          >
            <View
              style={{
                paddingHorizontal: 14,
                paddingVertical: 4,
                borderRadius: theme.radii.full,
                backgroundColor: active ? theme.colors.primarySoft : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon size={20} color={color} strokeWidth={active ? 2.3 : 1.9} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 12,
                fontWeight: active ? "600" : "500",
                color,
                marginTop: 2,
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
