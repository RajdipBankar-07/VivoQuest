import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchVisits, Visit } from "../api";
import { styles } from "../styles";

export default function TodayScreen({
  token,
  onSelectVisit,
  onOpenNotifications,
  onLogout,
}: {
  token: string;
  onSelectVisit: (v: Visit) => void;
  onOpenNotifications: () => void;
  onLogout: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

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

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaysVisits = visits.filter((v) => v.visit_date === todayStr);
  const upcomingVisits = visits.filter((v) => v.visit_date !== todayStr);

  function renderCard(v: Visit) {
    return (
      <TouchableOpacity key={v.id} style={styles.card} onPress={() => onSelectVisit(v)}>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          {v.patient_name}
        </Text>
        <Text style={{ fontSize: 17, color: "#374151", marginTop: 4 }}>
          {v.visit_date} at {v.visit_time}
        </Text>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{v.status}</Text>
        </View>
      </TouchableOpacity>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <Text style={styles.title}>My Visits</Text>
      <View style={styles.row}>
        <TouchableOpacity style={[styles.buttonSecondary, { flex: 1 }]} onPress={onOpenNotifications}>
          <Text style={styles.buttonSecondaryText}>Notifications</Text>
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

      <Text style={styles.sectionTitle}>Today ({todaysVisits.length})</Text>
      {todaysVisits.length === 0 ? (
        <Text style={styles.subtitle}>No visits scheduled for today.</Text>
      ) : (
        todaysVisits.map(renderCard)
      )}

      <Text style={styles.sectionTitle}>Upcoming &amp; Other ({upcomingVisits.length})</Text>
      {upcomingVisits.length === 0 ? (
        <Text style={styles.subtitle}>No other visits.</Text>
      ) : (
        upcomingVisits.map(renderCard)
      )}
    </ScrollView>
  );
}
