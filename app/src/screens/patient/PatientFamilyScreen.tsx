import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import {
  FamilyMemberItem,
  fetchFamilyMembers,
  fetchPatientMe,
  inviteFamilyMember,
  removeFamilyMember,
  updateFamilyPermissions,
} from "../../api";
import { styles } from "../../styles";

export default function PatientFamilyScreen({
  token,
  onBack,
}: {
  token: string;
  onBack: () => void;
}) {
  const [patientId, setPatientId] = useState<number | null>(null);
  const [members, setMembers] = useState<FamilyMemberItem[]>([]);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [tempPasswordMsg, setTempPasswordMsg] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const me = await fetchPatientMe(token);
      setPatientId(me.id);
      setMembers(await fetchFamilyMembers(token, me.id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load family list");
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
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
        `Added ${res.full_name} (${res.email}). Temporary password (shown once): ${res.temporary_password}`
      );
      setFullName("");
      setEmail("");
      setCanViewPlan(false);
      setCanTickReminders(false);
      await load();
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
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not update permissions");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(consentId: number) {
    if (!patientId || busyKey) return;
    setBusyKey(`rem-${consentId}`);
    setError("");
    try {
      await removeFamilyMember(token, patientId, consentId);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not remove family member");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Family ({members.length}/6)</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {tempPasswordMsg ? (
        <View style={[styles.card, { backgroundColor: "#ECFDF5", borderColor: "#065F46" }]}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: "#065F46" }}>{tempPasswordMsg}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.label}>Name</Text>
        <TextInput style={styles.input} value={fullName} onChangeText={setFullName} placeholder="Family member name" />
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="family@example.com"
        />

        <View style={[styles.row, { alignItems: "center", justifyContent: "space-between", marginBottom: 10 }]}>
          <Text style={{ fontSize: 16, color: "#111827", flex: 1 }}>Can see medicines and plan</Text>
          <Switch value={canViewPlan} onValueChange={setCanViewPlan} />
        </View>
        <View style={[styles.row, { alignItems: "center", justifyContent: "space-between", marginBottom: 14 }]}>
          <Text style={{ fontSize: 16, color: "#111827", flex: 1 }}>Can tick reminders as done</Text>
          <Switch value={canTickReminders} onValueChange={setCanTickReminders} />
        </View>

        <TouchableOpacity
          style={styles.button}
          disabled={busyKey !== null || members.length >= 6}
          onPress={handleInvite}
        >
          <Text style={styles.buttonText}>
            {busyKey === "invite" ? "Please wait..." : "Add Family Member"}
          </Text>
        </TouchableOpacity>
      </View>

      {members.map((m) => (
        <View key={m.id} style={styles.card}>
          <Text style={{ fontSize: 19, fontWeight: "700", color: "#111827" }}>{m.full_name}</Text>
          <Text style={{ fontSize: 16, color: "#374151", marginTop: 4, marginBottom: 10 }}>{m.email}</Text>

          <View style={[styles.row, { alignItems: "center", justifyContent: "space-between", marginBottom: 8 }]}>
            <Text style={{ fontSize: 16, color: "#111827", flex: 1 }}>Can see medicines and plan</Text>
            <Switch
              value={m.can_view_plan}
              disabled={busyKey !== null}
              onValueChange={(val) => handleTogglePerm(m, "can_view_plan", val)}
            />
          </View>
          <View style={[styles.row, { alignItems: "center", justifyContent: "space-between", marginBottom: 10 }]}>
            <Text style={{ fontSize: 16, color: "#111827", flex: 1 }}>Can tick reminders as done</Text>
            <Switch
              value={m.can_tick_reminders}
              disabled={busyKey !== null}
              onValueChange={(val) => handleTogglePerm(m, "can_tick_reminders", val)}
            />
          </View>

          <TouchableOpacity
            style={[styles.buttonSecondary, { marginTop: 6, marginBottom: 0, borderColor: "#B91C1C" }]}
            disabled={busyKey !== null}
            onPress={() => handleRemove(m.id)}
          >
            <Text style={[styles.buttonSecondaryText, { color: "#B91C1C" }]}>
              {busyKey === `rem-${m.id}` ? "Please wait..." : "Remove Access"}
            </Text>
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}
