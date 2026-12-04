import React from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { theme } from "../../theme";

export type MoreDestination =
  | "alerts"
  | "notifications"
  | "schedule"
  | "family"
  | "store"
  | "settings";

const MENU_ITEMS: { key: MoreDestination; icon: string; title: string; subtitle: string }[] = [
  { key: "alerts", icon: "⚠", title: "Health Alerts", subtitle: "Important care guidance & follow-up reminders" },
  { key: "notifications", icon: "🔔", title: "Notifications", subtitle: "Visit proposals, confirmations & updates" },
  { key: "schedule", icon: "🗓", title: "Schedule", subtitle: "Upcoming visits, completed visits & follow-up" },
  { key: "family", icon: "👥", title: "Family Management", subtitle: "Invite family & manage read-only permissions" },
  { key: "store", icon: "🛒", title: "VivoQuest Store", subtitle: "Browse recommended home-care equipment" },
  { key: "settings", icon: "⚙", title: "Settings", subtitle: "Account details, app info & logout" },
];

export default function PatientMoreScreen({
  patientName,
  unreadCount = 0,
  onNavigate,
  onOpenNotifications,
  onOpenSettings,
}: {
  patientName: string;
  unreadCount?: number;
  onNavigate: (dest: MoreDestination) => void;
  onOpenNotifications: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title="More"
        patientName={patientName}
        unreadCount={unreadCount}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            overflow: "hidden",
            ...theme.shadow.card,
          }}
        >
          {MENU_ITEMS.map((item, idx) => (
            <TouchableOpacity
              key={item.key}
              onPress={() => onNavigate(item.key)}
              activeOpacity={0.75}
              style={{
                flexDirection: "row",
                alignItems: "center",
                padding: 16,
                gap: 14,
                borderBottomWidth: idx < MENU_ITEMS.length - 1 ? 1 : 0,
                borderBottomColor: theme.colors.border,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 12,
                  backgroundColor: theme.colors.primaryTint,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 20 }}>{item.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {item.title}
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
                  {item.subtitle}
                </Text>
              </View>
              <Text style={{ fontSize: 18, color: theme.colors.textSecondary }}>›</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
