import React from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  AlertTriangle,
  Bell,
  Calendar,
  ChevronRight,
  MessageCircle,
  Settings,
  ShoppingBag,
  Users,
} from "lucide-react-native";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { theme } from "../../theme";

export type MoreDestination =
  | "messages"
  | "alerts"
  | "notifications"
  | "schedule"
  | "family"
  | "store"
  | "settings";

const MENU_ITEMS: { key: MoreDestination; title: string; subtitle: string }[] = [
  { key: "messages", title: "Care Team Messages", subtitle: "Message your assigned home-care nurse" },
  { key: "alerts", title: "Health Alerts", subtitle: "Important care guidance & follow-up reminders" },
  { key: "notifications", title: "Notifications", subtitle: "Visit proposals, confirmations & updates" },
  { key: "schedule", title: "Schedule", subtitle: "Upcoming visits, completed visits & follow-up" },
  { key: "family", title: "Family Management", subtitle: "Invite family & manage read-only permissions" },
  { key: "store", title: "VivoQuest Store", subtitle: "Browse recommended home-care equipment" },
  { key: "settings", title: "Settings", subtitle: "Account details, app info & logout" },
];

function renderMenuIcon(key: MoreDestination) {
  const color = theme.colors.primary;
  switch (key) {
    case "messages":
      return <MessageCircle size={20} color={color} strokeWidth={2} />;
    case "alerts":
      return <AlertTriangle size={20} color={color} strokeWidth={2} />;
    case "notifications":
      return <Bell size={20} color={color} strokeWidth={2} />;
    case "schedule":
      return <Calendar size={20} color={color} strokeWidth={2} />;
    case "family":
      return <Users size={20} color={color} strokeWidth={2} />;
    case "store":
      return <ShoppingBag size={20} color={color} strokeWidth={2} />;
    case "settings":
      return <Settings size={20} color={color} strokeWidth={2} />;
  }
}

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
                {renderMenuIcon(item.key)}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {item.title}
                </Text>
                <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
                  {item.subtitle}
                </Text>
              </View>
              {item.key === "notifications" && unreadCount > 0 ? (
                <View
                  style={{
                    minWidth: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: theme.colors.dangerText,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 6,
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 12, fontWeight: "700" }}>
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </Text>
                </View>
              ) : null}
              <ChevronRight size={20} color={theme.colors.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
