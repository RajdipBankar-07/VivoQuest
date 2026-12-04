import React, { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchReminders, fetchVisits, markReminderDone, ReminderItem, Visit } from "../../api";
import { WEB_BASE_URL } from "../../config";
import { styles } from "../../styles";

export default function PatientTodayScreen({
  token,
  onOpenVisits,
  onOpenReports,
  onOpenPlan,
  onOpenFamily,
  onOpenNotifications,
  onLogout,
}: {
  token: string;
  onOpenVisits: () => void;
  onOpenReports: () => void;
  onOpenPlan: () => void;
  onOpenFamily: () => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
}) {
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const [r, v] = await Promise.all([fetchReminders(token), fetchVisits(token)]);
      setReminders(r);
      setVisits(v);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load today's data");
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDone(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark done");
    } finally {
      setBusyId(null);
    }
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaysVisits = visits.filter((v) => v.visit_date === todayStr);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <Text style={styles.title}>Patient Home</Text>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.button, { flex: 1 }]} onPress={onOpenVisits}>
          <Text style={styles.buttonText}>Visits</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.button, { flex: 1 }]} onPress={onOpenReports}>
          <Text style={styles.buttonText}>Reports</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.button, { flex: 1 }]} onPress={onOpenPlan}>
          <Text style={styles.buttonText}>My Plan</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={onOpenFamily}>
          <Text style={styles.buttonSecondaryText}>Family</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={onOpenNotifications}>
          <Text style={styles.buttonSecondaryText}>Alerts</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.buttonSecondary, { flex: 1 }]}
          onPress={() => Linking.openURL(`${WEB_BASE_URL}/store`)}
        >
          <Text style={styles.buttonSecondaryText}>Store</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={onLogout}>
          <Text style={styles.buttonSecondaryText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <Text style={styles.sectionTitle}>Today&apos;s Visit ({todaysVisits.length})</Text>
      {todaysVisits.length === 0 ? (
        <Text style={styles.subtitle}>No visit scheduled for today.</Text>
      ) : (
        todaysVisits.map((v) => (
          <View key={v.id} style={styles.card}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: "#111827" }}>
              {v.visit_date} at {v.visit_time}
            </Text>
            <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
              Nurse: {v.nurse_name || "Unassigned"}
            </Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{v.status}</Text>
            </View>
          </View>
        ))
      )}

      <Text style={styles.sectionTitle}>Today&apos;s Reminders ({reminders.length})</Text>
      {reminders.length === 0 ? (
        <Text style={styles.subtitle}>No reminders yet (created after doctor approves plan).</Text>
      ) : (
        reminders.map((r) => (
          <View key={r.id} style={styles.card}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: "#111827" }}>
              {r.reminder_type === "medicine"
                ? `${r.title}${r.time_of_day ? ` (${r.time_of_day})` : ""}`
                : "Nutrition Advice"}
            </Text>
            <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
              {r.reminder_type === "medicine"
                ? `${r.dose} • ${r.timing}${r.duration ? ` (${r.duration})` : ""}`
                : r.advice_text}
            </Text>
            {r.done_today ? (
              <Text style={{ fontSize: 17, fontWeight: "700", color: "#065F46", marginTop: 10 }}>
                Done today
              </Text>
            ) : (
              <TouchableOpacity
                style={[styles.button, { marginTop: 12, marginBottom: 0 }]}
                disabled={busyId === r.id}
                onPress={() => handleDone(r.id)}
              >
                <Text style={styles.buttonText}>
                  {busyId === r.id ? "Please wait..." : "Mark Done"}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}
