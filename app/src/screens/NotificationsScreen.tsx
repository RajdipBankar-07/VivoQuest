import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Bell } from "lucide-react-native";
import { fetchNotifications, markNotificationRead, NotificationItem } from "../api";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { theme } from "../theme";

export default function NotificationsScreen({
  token,
  patientName = "VivoQuest",
  onBack,
}: {
  token: string;
  patientName?: string;
  onBack: () => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setItems(await fetchNotifications(token));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load notifications");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleRead(id: number) {
    if (busyId === id) return;
    setBusyId(id);
    try {
      await markNotificationRead(token, id);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark notification as read");
    } finally {
      setBusyId(null);
    }
  }

  const unreadCount = items.filter((i) => !i.is_read).length;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title={`Notifications (${unreadCount} unread)`}
        patientName={patientName}
        onBack={onBack}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Bell size={26} color={theme.colors.primary} strokeWidth={2} />}
            title="No notifications yet"
            description="Visit assignments, confirmations, and reschedule updates will appear here."
          />
        ) : (
          items.map((n) => (
            <View
              key={n.id}
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: n.is_read ? theme.colors.border : theme.colors.infoBorder,
                padding: 16,
                marginBottom: 10,
                opacity: n.is_read ? 0.8 : 1,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <StatusBadge status={n.is_read ? "DONE" : "CONFIRMED"} labelOverride={n.is_read ? "Read" : "New"} />
                <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                  {new Date(n.created_at).toLocaleString()}
                </Text>
              </View>
              <Text style={{ fontSize: 15, fontWeight: n.is_read ? "500" : "700", color: theme.colors.textPrimary, lineHeight: 22 }}>
                {n.text}
              </Text>
              {!n.is_read ? (
                <TouchableOpacity
                  disabled={busyId === n.id}
                  onPress={() => handleRead(n.id)}
                  style={{
                    marginTop: 10,
                    alignSelf: "flex-start",
                    borderRadius: theme.radii.sm,
                    borderWidth: 1,
                    borderColor: theme.colors.borderStrong,
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primary }}>
                    {busyId === n.id ? "Please wait..." : "Mark as Read"}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
