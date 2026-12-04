import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchVisits, Visit } from "../api";
import { styles } from "../styles";

export default function ReportsListScreen({
  token,
  onSelectVisit,
  onBack,
}: {
  token: string;
  onSelectVisit: (v: Visit) => void;
  onBack: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      const all = await fetchVisits(token);
      setVisits(all.filter((v) => v.status === "COMPLETED"));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load reports");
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
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Completed Reports ({visits.length})</Text>

      {error ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {visits.length === 0 ? (
        <Text style={styles.subtitle}>No completed visit reports yet.</Text>
      ) : (
        visits.map((v) => (
          <TouchableOpacity key={v.id} style={styles.card} onPress={() => onSelectVisit(v)}>
            <Text style={{ fontSize: 19, fontWeight: "700", color: "#111827" }}>
              Visit #{v.id} — {v.visit_date}
            </Text>
            <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
              Time: {v.visit_time} | Nurse: {v.nurse_name || "-"}
            </Text>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>Tap to view report</Text>
            </View>
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );
}
