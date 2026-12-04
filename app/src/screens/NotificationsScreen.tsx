import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { fetchNotifications, markNotificationRead, NotificationItem } from "../api";
import { styles } from "../styles";

export default function NotificationsScreen({
  token,
  onBack,
}: {
  token: string;
  onBack: () => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setRefreshing(true);
    try {
      setItems(await fetchNotifications(token));
    } finally {
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRead(id: number) {
    if (busyId === id) return;
    setBusyId(id);
    try {
      await markNotificationRead(token, id);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={load} />}
    >
      <TouchableOpacity style={styles.buttonSecondary} onPress={onBack}>
        <Text style={styles.buttonSecondaryText}>&larr; Back to Visits</Text>
      </TouchableOpacity>

      <Text style={styles.title}>Notifications</Text>
      {items.length === 0 ? (
        <Text style={styles.subtitle}>No notifications yet.</Text>
      ) : (
        items.map((n) => (
          <View key={n.id} style={styles.card}>
            <Text style={{ fontSize: 18, fontWeight: n.is_read ? "400" : "700", color: "#111827" }}>
              {n.text}
            </Text>
            <Text style={{ fontSize: 14, color: "#6B7280", marginTop: 6 }}>
              {new Date(n.created_at).toLocaleString()}
            </Text>
            {!n.is_read && (
              <TouchableOpacity
                style={[styles.buttonSecondary, { marginTop: 10, marginBottom: 0 }]}
                onPress={() => handleRead(n.id)}
                disabled={busyId === n.id}
              >
                <Text style={styles.buttonSecondaryText}>
                  {busyId === n.id ? "Please wait..." : "Mark as Read"}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}
