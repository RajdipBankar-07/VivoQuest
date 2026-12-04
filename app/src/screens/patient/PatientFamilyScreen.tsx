import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import {
  FamilyMemberItem,
  fetchFamilyMembers,
  fetchPatientMe,
  inviteFamilyMember,
  removeFamilyMember,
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
      const res = await inviteFamilyMember(token, patientId, fullName.trim(), email.trim());
      setTempPasswordMsg(
        `Added ${res.full_name} (${res.email}). Temporary password (shown once): ${res.temporary_password}`
      );
      setFullName("");
      setEmail("");
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not add family member");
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
          <Text style={{ fontSize: 16, color: "#374151", marginTop: 4 }}>{m.email}</Text>
          <TouchableOpacity
            style={[styles.buttonSecondary, { marginTop: 12, marginBottom: 0, borderColor: "#B91C1C" }]}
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
