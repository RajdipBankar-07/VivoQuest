import React, { useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { acceptVisit, proposeVisitTime, Visit } from "../api";
import { styles } from "../styles";

export default function VisitDetailScreen({
  token,
  visit,
  onUpdated,
  onStartForm,
  onBack,
}: {
  token: string;
  visit: Visit;
  onUpdated: (v: Visit) => void;
  onStartForm: () => void;
  onBack: () => void;
}) {
  const [showPropose, setShowPropose] = useState(false);
  const [newDate, setNewDate] = useState(visit.visit_date);
  const [newTime, setNewTime] = useState(visit.visit_time);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const todayStr = new Date().toISOString().slice(0, 10);
  const isLocked = visit.status === "COMPLETED" || visit.status === "CANCELLED" || visit.status === "UNASSIGNED";
  const canAccept =
    visit.status === "PROPOSED" || visit.status === "PATIENT_ACCEPTED" || visit.status === "NURSE_ACCEPTED";
  const canPropose = !isLocked;
  const canOpenForm = visit.status === "CONFIRMED" && todayStr >= visit.visit_date;

  async function handleAccept() {
    setError("");
    setBusy(true);
    try {
      onUpdated(await acceptVisit(token, visit.id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Accept failed");
    } finally {
      setBusy(false);
    }
  }

  async function handlePropose() {
    if (!reason.trim()) {
      setError("Please enter a reason for the new time.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const updated = await proposeVisitTime(token, visit.id, newDate.trim(), newTime.trim(), reason.trim());
      setShowPropose(false);
      onUpdated(updated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not propose time");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back to Visits</Text>
      </TouchableOpacity>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.title}>{visit.patient_name}</Text>
        <Text style={styles.subtitle}>
          Date: {visit.visit_date} | Time: {visit.visit_time}
        </Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>
            {visit.status === "COMPLETED"
              ? `Completed${visit.completed_at ? ` (${new Date(visit.completed_at).toLocaleDateString()})` : ""}`
              : `Status: ${visit.status}`}
          </Text>
        </View>
        {visit.change_reason ? (
          <Text style={[styles.subtitle, { marginTop: 10 }]}>Note: {visit.change_reason}</Text>
        ) : null}
      </View>

      {canPropose ? (
        <View style={styles.card}>
          {canAccept && !visit.nurse_accepted && (
            <TouchableOpacity style={styles.button} onPress={handleAccept} disabled={busy}>
              <Text style={styles.buttonText}>{busy ? "Please wait..." : "Accept Visit"}</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.buttonSecondary}
            onPress={() => setShowPropose(!showPropose)}
            disabled={busy}
          >
            <Text style={styles.buttonSecondaryText}>Propose New Time</Text>
          </TouchableOpacity>

          {showPropose && (
            <View style={{ marginTop: 10 }}>
              <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
              <TextInput style={styles.input} value={newDate} onChangeText={setNewDate} />
              <Text style={styles.label}>Time (e.g. 04:00 PM)</Text>
              <TextInput style={styles.input} value={newTime} onChangeText={setNewTime} />
              <Text style={styles.label}>Reason</Text>
              <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Why change?" />
              <TouchableOpacity style={styles.button} onPress={handlePropose} disabled={busy}>
                <Text style={styles.buttonText}>{busy ? "Please wait..." : "Send New Time"}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : null}

      {visit.status === "CONFIRMED" ? (
        <View style={styles.card}>
          {canOpenForm ? (
            <TouchableOpacity style={styles.button} onPress={onStartForm}>
              <Text style={styles.buttonText}>Open Visit Report Form</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.subtitle}>
              Visit report form will unlock on {visit.visit_date}.
            </Text>
          )}
        </View>
      ) : null}
    </ScrollView>
  );
}
