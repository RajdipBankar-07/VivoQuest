import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchFamilyMe, fetchVisits, Visit } from "../../api";
import { styles } from "../../styles";

export default function FamilyVisitsScreen({
  token,
  onOpenReports,
  onLogout,
}: {
  token: string;
  onOpenReports: () => void;
  onLogout: () => void;
}) {
  const [patientName, setPatientName] = useState("");
  const [visits, setVisits] = useState<Visit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const me = await fetchFamilyMe(token);
      setPatientName(me.patient_name);
      setVisits(await fetchVisits(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Access denied");
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <Text style={styles.title}>Family View</Text>
      <Text style={styles.subtitle}>
        {patientName ? `Read-only schedule for ${patientName}` : "Read-only access"}
      </Text>

      <View style={styles.row}>
        <TouchableOpacity style={[styles.button, { flex: 1 }]} onPress={onOpenReports} disabled={!!error}>
          <Text style={styles.buttonText}>Reports</Text>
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
