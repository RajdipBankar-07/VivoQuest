import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { acceptVisit, fetchVisits, proposeVisitTime, Visit } from "../../api";
import { styles } from "../../styles";

export default function PatientVisitsScreen({
  token,
  onBack,
}: {
  token: string;
  onBack: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newTime, setNewTime] = useState("");
  const [reason, setReason] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      setVisits(await fetchVisits(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load visits");
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleAccept(visitId: number) {
    if (busyKey) return;
    setBusyKey(`acc-${visitId}`);
    setError("");
    setSuccess("");
    try {
      const updated = await acceptVisit(token, visitId);
      setSuccess(`Visit #${visitId} is now ${updated.status}`);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Accept failed");
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePropose(visitId: number) {
    if (busyKey) return;
    if (!reason.trim()) {
      setError("Please enter a reason.");
      return;
    }
    setBusyKey(`prop-${visitId}`);
    setError("");
    setSuccess("");
    try {
      await proposeVisitTime(token, visitId, newDate.trim(), newTime.trim(), reason.trim());
      setSuccess(`Proposed new time for Visit #${visitId}`);
      setEditingId(null);
      setReason("");
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not propose time");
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

      <Text style={styles.title}>My Visits ({visits.length})</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
      {success ? (
        <View style={[styles.card, { backgroundColor: "#ECFDF5", borderColor: "#065F46" }]}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: "#065F46" }}>{success}</Text>
        </View>
      ) : null}

      {visits.length === 0 ? (
        <Text style={styles.subtitle}>No visits scheduled yet.</Text>
      ) : (
        visits.map((v) => {
          const canAct = v.status !== "COMPLETED" && v.status !== "CANCELLED" && v.status !== "UNASSIGNED";
          return (
            <View key={v.id} style={styles.card}>
              <Text style={{ fontSize: 19, fontWeight: "700", color: "#111827" }}>
                {v.visit_date} at {v.visit_time}
              </Text>
              <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
                Nurse: {v.nurse_name || "Unassigned"}
              </Text>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>
                  {v.status === "COMPLETED"
                    ? `Completed${v.completed_at ? ` (${new Date(v.completed_at).toLocaleDateString()})` : ""}`
                    : v.status}
                </Text>
              </View>

              {canAct && (
                <View style={{ marginTop: 12 }}>
                  {!v.patient_accepted && (
                    <TouchableOpacity
                      style={styles.button}
                      disabled={busyKey !== null}
                      onPress={() => handleAccept(v.id)}
                    >
                      <Text style={styles.buttonText}>
                        {busyKey === `acc-${v.id}` ? "Please wait..." : "Accept"}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.buttonSecondary, { marginBottom: 0 }]}
                    disabled={busyKey !== null}
                    onPress={() => {
                      setEditingId(editingId === v.id ? null : v.id);
                      setNewDate(v.visit_date);
                      setNewTime(v.visit_time);
                    }}
                  >
                    <Text style={styles.buttonSecondaryText}>Propose New Time</Text>
                  </TouchableOpacity>

                  {editingId === v.id && (
                    <View style={{ marginTop: 12 }}>
                      <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
                      <TextInput style={styles.input} value={newDate} onChangeText={setNewDate} />
                      <Text style={styles.label}>Time (e.g. 04:00 PM)</Text>
                      <TextInput style={styles.input} value={newTime} onChangeText={setNewTime} />
                      <Text style={styles.label}>Reason</Text>
                      <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Why change?" />
                      <TouchableOpacity
                        style={styles.button}
                        disabled={busyKey !== null}
                        onPress={() => handlePropose(v.id)}
                      >
                        <Text style={styles.buttonText}>
                          {busyKey === `prop-${v.id}` ? "Please wait..." : "Send Proposal"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </View>
          );
        })
      )}
    </ScrollView>
  );
}
