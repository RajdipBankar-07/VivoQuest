import React, { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Users } from "lucide-react-native";
import {
  FamilyMemberItem,
  fetchFamilyMembers,
  fetchPatientMe,
  inviteFamilyMember,
  removeFamilyMember,
  updateFamilyPermissions,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

export default function PatientFamilyScreen({
  token,
  patientName = "Patient",
  onBack,
}: {
  token: string;
  patientName?: string;
  onBack: () => void;
}) {
  const [patientId, setPatientId] = useState<number | null>(null);
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [tempPasswordMsg, setTempPasswordMsg] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<FamilyMemberItem | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const me = await fetchPatientMe(token);
      setPatientId(me.id);
      setMembers(await fetchFamilyMembers(token, me.id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load family list");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleInvite() {
    if (!patientId || busyKey) return;
    if (!fullName.trim() || !email.trim()) {
      setError("Please enter name and email.");
      return;
    }
    setBusyKey("invite");
    setError("");
    setTempPasswordMsg("");
    try {
      const res = await inviteFamilyMember(
        token,
        patientId,
        fullName.trim(),
        email.trim(),
        canViewPlan,
        canTickReminders
      );
      setTempPasswordMsg(
        `Added ${res.full_name} (${res.email}). Temporary password (shown once — save it now): ${res.temporary_password}`
      );
      setFullName("");
      setEmail("");
      setCanViewPlan(false);
      setCanTickReminders(false);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not add family member");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleTogglePerm(m: FamilyMemberItem, field: "can_view_plan" | "can_tick_reminders", value: boolean) {
    if (!patientId || busyKey) return;
    setBusyKey(`perm-${m.id}`);
    setError("");
    try {
      await updateFamilyPermissions(
        token,
        patientId,
        m.id,
        field === "can_view_plan" ? value : m.can_view_plan,
        field === "can_tick_reminders" ? value : m.can_tick_reminders
      );
      setMembers((prev) =>
        prev.map((item) => (item.id === m.id ? { ...item, [field]: value } : item))
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not update permissions");
    } finally {
      setBusyKey(null);
    }
  }

  async function confirmRemove() {
    if (!patientId || !revokeTarget || busyKey) return;
    setBusyKey("remove");
    setError("");
    try {
      await removeFamilyMember(token, patientId, revokeTarget.id);
      setRevokeTarget(null);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not remove family member");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PatientAppHeader title={`Family (${members.length}/6)`} patientName={patientName} onBack={onBack} />

      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {tempPasswordMsg ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: theme.radii.lg,
              padding: 14,
              marginBottom: 14,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.successText, lineHeight: 20 }}>
              {tempPasswordMsg}
            </Text>
          </View>
        ) : null}

        <SectionHeader title="Invite Family Member" />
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
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textPrimary, marginBottom: 4 }}>
            Full Name
          </Text>
          <TextInput
            value={fullName}
            onChangeText={setFullName}
            placeholder="Family member name"
            style={{
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              borderRadius: theme.radii.md,
              padding: 12,
              fontSize: 15,
              marginBottom: 12,
            }}
          />
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textPrimary, marginBottom: 4 }}>
            Email
          </Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="family@example.com"
            style={{
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              borderRadius: theme.radii.md,
              padding: 12,
              fontSize: 15,
              marginBottom: 12,
            }}
          />

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12, gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textPrimary }}>
                Can see medicines and plan
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
                Read-only view of your approved medicines, nutrition advice, and follow-up date.
              </Text>
            </View>
            <Switch value={canViewPlan} onValueChange={setCanViewPlan} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16, gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textPrimary }}>
                Can tick reminders as done
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }}>
                Allows marking daily medicine reminders as taken on your behalf.
              </Text>
            </View>
            <Switch value={canTickReminders} onValueChange={setCanTickReminders} />
          </View>

          <TouchableOpacity
            disabled={busyKey !== null || members.length >= 6}
            onPress={handleInvite}
            style={{
              backgroundColor: theme.colors.primary,
              borderRadius: theme.radii.md,
              paddingVertical: 12,
              alignItems: "center",
              opacity: busyKey !== null || members.length >= 6 ? 0.6 : 1,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>
              {busyKey === "invite"
                ? "Please wait..."
                : members.length >= 6
                  ? "Maximum 6 Members Reached"
                  : "Add Family Member"}
            </Text>
          </TouchableOpacity>
        </View>

        <SectionHeader title={`Family Members (${members.length}/6)`} />
        {loading ? (
          <LoadingState count={2} />
        ) : members.length === 0 ? (
          <EmptyState
            icon={<Users size={26} color={theme.colors.primary} strokeWidth={2} />}
            title="No family members added"
            description="Invite up to 6 family members with read-only access to your visits and reports."
          />
        ) : (
          members.map((m) => (
            <View
              key={m.id}
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                marginBottom: 12,
                ...theme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "700", color: theme.colors.textPrimary }}>{m.full_name}</Text>
              <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 2, marginBottom: 12 }}>
                {m.email}
              </Text>

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <Text style={{ fontSize: 14, color: theme.colors.textPrimary, flex: 1 }}>
                  Can see medicines and plan
                </Text>
                <Switch
                  value={m.can_view_plan}
                  disabled={busyKey !== null}
                  onValueChange={(val) => handleTogglePerm(m, "can_view_plan", val)}
                />
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
                <Text style={{ fontSize: 14, color: theme.colors.textPrimary, flex: 1 }}>
                  Can tick reminders as done
                </Text>
                <Switch
                  value={m.can_tick_reminders}
                  disabled={busyKey !== null}
                  onValueChange={(val) => handleTogglePerm(m, "can_tick_reminders", val)}
                />
              </View>

              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => setRevokeTarget(m)}
                style={{
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.dangerBorder,
                  backgroundColor: theme.colors.dangerBg,
                  paddingVertical: 10,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.dangerText }}>
                  Remove Access
                </Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </ScrollView>

      <ConfirmDialog
        visible={revokeTarget !== null}
        title="Remove Family Access?"
        message={`${revokeTarget?.full_name || "This family member"} will immediately lose access to your visits and reports.`}
        confirmLabel="Remove Access"
        danger
        busy={busyKey === "remove"}
        onConfirm={confirmRemove}
        onCancel={() => setRevokeTarget(null)}
      />
    </KeyboardAvoidingView>
  );
}
