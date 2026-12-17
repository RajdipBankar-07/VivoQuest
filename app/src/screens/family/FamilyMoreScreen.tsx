import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ChevronRight, ClipboardList, FileText, LogOut, Shield } from "lucide-react-native";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { FamilyHeader } from "../../components/FamilyHeader";
import { theme } from "../../theme";

export default function FamilyMoreScreen({
  patientId,
  patientName,
  canViewReports,
  canViewCarePlan,
  topInset,
  unreadCount = 0,
  onOpenNotifications,
  onOpenAdminChat,
  onOpenReports,
  onOpenPlan,
  onLogout,
}: {
  patientId: number | null;
  patientName: string;
  canViewReports: boolean;
  canViewCarePlan: boolean;
  topInset?: number;
  unreadCount?: number;
  onOpenNotifications?: () => void;
  onOpenAdminChat?: () => void;
  onOpenReports: () => void;
  onOpenPlan: (patientId: number) => void;
  onLogout: () => void;
}) {
  const [confirmLogout, setConfirmLogout] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FamilyHeader
        topInset={topInset}
        unreadCount={unreadCount}
        patientFirstName={(patientName || "Patient").split(" ")[0]}
        onOpenNotifications={onOpenNotifications}
        onOpenAdminChat={onOpenAdminChat}
        onLogout={onLogout}
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}>
        <View
          style={{
            backgroundColor: theme.colors.primaryTint,
            borderColor: theme.colors.primarySoft,
            borderWidth: 1,
            borderRadius: theme.radii.lg,
            padding: 14,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <Shield size={18} color={theme.colors.primary} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.primaryDark, flex: 1 }}>
            Viewing authorized updates for {patientName || "your family member"}. Permissions are controlled by the patient.
          </Text>
        </View>

        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            overflow: "hidden",
          }}
        >
          {canViewReports ? (
            <TouchableOpacity
              onPress={onOpenReports}
              accessibilityRole="button"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                padding: 16,
                borderBottomWidth: canViewCarePlan ? 1 : 0,
                borderBottomColor: theme.colors.border,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <FileText size={20} color={theme.colors.primary} />
                <View>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                    Visit Reports
                  </Text>
                  <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary }}>
                    View completed visit reports and PDFs
                  </Text>
                </View>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {canViewCarePlan && patientId ? (
            <TouchableOpacity
              onPress={() => onOpenPlan(patientId)}
              accessibilityRole="button"
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                padding: 16,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <ClipboardList size={20} color={theme.colors.primary} />
                <View>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                    Care Plan
                  </Text>
                  <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary }}>
                    Approved treatment and care instructions
                  </Text>
                </View>
              </View>
              <ChevronRight size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {!canViewReports && !canViewCarePlan ? (
            <View style={{ padding: 16 }}>
              <Text style={{ fontSize: 13.5, color: theme.colors.textSecondary }}>
                Reports and Care Plan are currently hidden by {patientName || "the patient"}.
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            overflow: "hidden",
            marginTop: 8,
          }}
        >
          <TouchableOpacity
            onPress={() => setConfirmLogout(true)}
            accessibilityRole="button"
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              padding: 16,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <LogOut size={20} color={theme.colors.dangerText} />
              <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.dangerText }}>
                Log out
              </Text>
            </View>
            <ChevronRight size={18} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={confirmLogout}
        title="Sign out?"
        message="You will need to sign in again to view updates."
        confirmLabel="Log out"
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </View>
  );
}
