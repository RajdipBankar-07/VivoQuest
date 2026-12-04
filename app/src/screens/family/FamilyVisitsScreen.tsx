import React, { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { WEB_BASE_URL } from "../../config";
import {
  fetchFamilyMe,
  fetchReminders,
  fetchVisits,
  markReminderDone,
  ReminderItem,
  Visit,
} from "../../api";
import { styles } from "../../styles";

export default function FamilyVisitsScreen({
  token,
  onOpenReports,
  onOpenPlan,
  onLogout,
}: {
  token: string;
  onOpenReports: () => void;
  onOpenPlan: (patientId: number) => void;
  onLogout: () => void;
}) {
  const [patientId, setPatientId] = useState<number | null>(null);
  const [patientName, setPatientName] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busyRemId, setBusyRemId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const me = await fetchFamilyMe(token);
      setPatientId(me.patient_id);
      setPatientName(me.patient_name);
      setCanViewPlan(me.can_view_plan);
      setCanTickReminders(me.can_tick_reminders);
      setVisits(await fetchVisits(token));
      if (me.can_tick_reminders) {
        setReminders(await fetchReminders(token));
      } else {
        setReminders([]);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Access denied");
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDone(id: number) {
    if (busyRemId !== null) return;
    setBusyRemId(id);
    try {
      await markReminderDone(token, id);
      await load();
    } finally {
      setBusyRemId(null);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <Text style={styles.title}>Family View</Text>
      <Text style={styles.subtitle}>
        {patientName ? `Schedule and reports for ${patientName}` : "Read-only access"}
      </Text>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.button, { flex: 1 }]} onPress={onOpenReports} disabled={!!error}>
          <Text style={styles.buttonText}>Reports</Text>
        </TouchableOpacity>
        {canViewPlan && patientId && (
          <TouchableOpacity
            style={[styles.button, { flex: 1 }]}
            onPress={() => onOpenPlan(patientId)}
            disabled={!!error}
          >
            <Text style={styles.buttonText}>My Plan</Text>
          </TouchableOpacity>
        )}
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

      {canTickReminders && (
        <>
          <Text style={styles.sectionTitle}>Today&apos;s Reminders ({reminders.length})</Text>
          {reminders.map((r) => (
            <View key={r.id} style={styles.card}>
              <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}>
                {r.reminder_type === "medicine"
                  ? `${r.title}${r.time_of_day ? ` (${r.time_of_day})` : ""}`
                  : "Nutrition Advice"}
              </Text>
              <Text style={{ fontSize: 16, color: "#374151", marginTop: 4 }}>
                {r.reminder_type === "medicine" ? `${r.dose} • ${r.timing}` : r.advice_text}
              </Text>
              {r.done_today ? (
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#065F46", marginTop: 8 }}>
                  Done today
                </Text>
              ) : (
                <TouchableOpacity
                  style={[styles.button, { marginTop: 10, marginBottom: 0 }]}
                  disabled={busyRemId === r.id}
                  onPress={() => handleDone(r.id)}
                >
                  <Text style={styles.buttonText}>
                    {busyRemId === r.id ? "Please wait..." : "Mark Done"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </>
      )}

      <Text style={styles.sectionTitle}>Visit Schedule ({visits.length})</Text>
      {visits.length === 0 && !error ? (
        <Text style={styles.subtitle}>No visits scheduled yet.</Text>
      ) : (
        visits.map((v) => (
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
    </ScrollView>
  );
}
