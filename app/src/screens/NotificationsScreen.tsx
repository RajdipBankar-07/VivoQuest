import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Bell, Calendar, Check, CheckCheck, ChevronRight, ClipboardList, Pill, X } from "lucide-react-native";
import {
  dismissNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationItem,
} from "../api";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { SwipeableRow } from "../components/SwipeableRow";
import { theme } from "../theme";

type NotifTarget = "visits" | "reports" | "plan";

function inferTarget(text: string): { target: NotifTarget; label: string } | null {
  const low = text.toLowerCase();
  if (low.includes("report") || low.includes("completed")) return { target: "reports", label: "Open Reports" };
  if (low.includes("plan") || low.includes("medicine")) return { target: "plan", label: "Open My Plan" };
  if (low.includes("visit") || low.includes("nurse") || low.includes("time")) return { target: "visits", label: "Open Visits" };
  return null;
}

export default function NotificationsScreen({
  token,
  patientName = "VivoQuest",
  onBack,
  onNavigateTab,
}: {
  token: string;
  patientName?: string;
  onBack: () => void;
  onNavigateTab?: (tab: NotifTarget) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | "all" | null>(null);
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
    if (busyId !== null) return;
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

  async function handleReadAll() {
    if (busyId !== null) return;
    setBusyId("all");
    try {
      await markAllNotificationsRead(token);
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark all notifications as read");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDismiss(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    try {
      await dismissNotification(token, id);
      setItems((prev) => prev.filter((n) => n.id !== id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not dismiss notification");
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
        {unreadCount > 0 ? (
          <View style={{ flexDirection: "row", justifyContent: "flex-end", marginBottom: 12 }}>
            <TouchableOpacity
              disabled={busyId !== null}
              onPress={handleReadAll}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                backgroundColor: theme.colors.primaryTint,
                borderWidth: 1,
                borderColor: theme.colors.primarySoft,
                borderRadius: theme.radii.full,
                paddingHorizontal: 14,
                paddingVertical: 8,
                opacity: busyId !== null ? 0.6 : 1,
              }}
            >
              <CheckCheck size={15} color={theme.colors.primaryDark} strokeWidth={2.3} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primaryDark }}>
                {busyId === "all" ? "Updating..." : "Mark All as Read"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Bell size={26} color={theme.colors.primary} strokeWidth={2} />}
            title="No notifications yet"
            description="Visit assignments, confirmations, and report updates will appear here."
          />
        ) : (
          items.map((n) => {
            const nav = inferTarget(n.text);
            const IconComp = nav?.target === "reports" ? ClipboardList : nav?.target === "plan" ? Pill : Calendar;
            return (
              <SwipeableRow
                key={n.id}
                enabled={busyId === null}
                onSwipeDismiss={() => handleDismiss(n.id)}
              >
                <TouchableOpacity
                  activeOpacity={nav && onNavigateTab ? 0.82 : 1}
                  onPress={() => {
                    if (!n.is_read) {
                      markNotificationRead(token, n.id).catch(() => {});
                      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
                    }
                    if (nav && onNavigateTab) {
                      onNavigateTab(nav.target);
                    }
                  }}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: n.is_read ? theme.colors.border : theme.colors.primarySoft,
                    padding: 16,
                    opacity: n.is_read ? 0.85 : 1,
                    ...theme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 8,
                          backgroundColor: n.is_read ? theme.colors.neutralBg : theme.colors.primaryTint,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <IconComp
                          size={15}
                          color={n.is_read ? theme.colors.textSecondary : theme.colors.primary}
                          strokeWidth={2.2}
                        />
                      </View>
                      <StatusBadge status={n.is_read ? "DONE" : "CONFIRMED"} labelOverride={n.is_read ? "Read" : "New"} />
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Text style={{ fontSize: 11, color: theme.colors.textSecondary }}>
                        {new Date(n.created_at).toLocaleDateString()}
                      </Text>
                      {nav && onNavigateTab ? <ChevronRight size={15} color={theme.colors.textSecondary} /> : null}
                    </View>
                  </View>

                  <Text style={{ fontSize: 15, fontWeight: n.is_read ? "500" : "700", color: theme.colors.textPrimary, lineHeight: 22 }}>
                    {n.text}
                  </Text>

                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                    {!n.is_read ? (
                      <TouchableOpacity
                        disabled={busyId !== null}
                        onPress={() => handleRead(n.id)}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 4,
                          backgroundColor: theme.colors.primaryTint,
                          borderRadius: theme.radii.md,
                          borderWidth: 1,
                          borderColor: theme.colors.primarySoft,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <Check size={14} color={theme.colors.primaryDark} strokeWidth={2.3} />
                        <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primaryDark }}>Mark Read</Text>
                      </TouchableOpacity>
                    ) : null}

                    <TouchableOpacity
                      disabled={busyId !== null}
                      onPress={() => handleDismiss(n.id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                        backgroundColor: "#FFFFFF",
                        borderRadius: theme.radii.md,
                        borderWidth: 1,
                        borderColor: theme.colors.borderStrong,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                      }}
                    >
                      <X size={14} color={theme.colors.textSecondary} strokeWidth={2.2} />
                      <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.textSecondary }}>Dismiss</Text>
                    </TouchableOpacity>
                  </View>
                </TouchableOpacity>
              </SwipeableRow>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
