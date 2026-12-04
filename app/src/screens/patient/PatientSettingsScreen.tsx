import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Info, LogOut } from "lucide-react-native";
import { AuthUser } from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { StatusBadge } from "../../components/StatusBadge";
import { theme } from "../../theme";

export default function PatientSettingsScreen({
  user,
  onBack,
  onLogout,
}: {
  user: AuthUser;
  onBack: () => void;
  onLogout: () => void;
}) {
  const [confirmLogout, setConfirmLogout] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="Settings" patientName={user.full_name} onBack={onBack} />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 28 }}>
        <SectionHeader title="Account Information" />
        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 16,
            ...theme.shadow.card,
          }}
        >
          <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Full Name</Text>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
              {user.full_name}
            </Text>
          </View>
          <View style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
            <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>Email</Text>
            <Text style={{ fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary, marginTop: 2 }}>
              {user.email}
            </Text>
          </View>
          <View style={{ paddingTop: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>Role</Text>
            <StatusBadge status="APPROVED" labelOverride={user.role.toUpperCase()} />
          </View>
        </View>

        <SectionHeader title="About VivoQuest" />
        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 16,
            ...theme.shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Info size={17} color={theme.colors.primary} strokeWidth={2.2} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
              VivoQuest Home Care App
            </Text>
          </View>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 4, lineHeight: 20 }}>
            Follow your doctor&apos;s instructions. Contact the hospital directly if you feel worse or need urgent medical help.
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => setConfirmLogout(true)}
          style={{
            marginTop: 24,
            flexDirection: "row",
            justifyContent: "center",
            gap: 8,
            backgroundColor: theme.colors.dangerBg,
            borderWidth: 1,
            borderColor: theme.colors.dangerBorder,
            borderRadius: theme.radii.md,
            paddingVertical: 14,
            alignItems: "center",
          }}
        >
          <LogOut size={18} color={theme.colors.dangerText} strokeWidth={2.2} />
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.dangerText }}>Log Out</Text>
        </TouchableOpacity>
      </ScrollView>

      <ConfirmDialog
        visible={confirmLogout}
        title="Log Out?"
        message="You will need to sign in again to view your care plan and visits."
        confirmLabel="Log Out"
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </View>
  );
}
