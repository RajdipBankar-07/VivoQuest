import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Calendar,
  CheckCheck,
  CheckCircle,
  ChevronRight,
  ClipboardList,
  FileCheck,
  FileUp,
  Landmark,
  Pill,
  ShieldCheck,
  Wallet,
} from "lucide-react-native";
import {
  dismissNotification,
  fetchNotifications,
  fetchNursePatients,
  fetchNurseVisits,
  markAllNotificationsRead,
  markNotificationRead,
  NotificationItem,
} from "../api";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { getFriendlyStatusLabel, StatusBadge } from "../components/StatusBadge";
import { SwipeableRow } from "../components/SwipeableRow";
import { AppLang, getInsuranceNotifStr, getNurseStr } from "../i18n";
import { nurseTheme, theme } from "../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../utils/dateFormat";

type NotifTarget = "visits" | "reports" | "plan" | "charges" | "extra_care" | "insurance";

type GroupedNotif = {
  groupKey: string;
  items: NotificationItem[];
  title: string;
  subtitle: string | null;
  isUrgent: boolean;
  isRead: boolean;
  latestAt: string;
  dayKey: string;
};

type NotifSection = {
  key: string;
  title: string;
  isUrgent?: boolean;
  groups: GroupedNotif[];
};

const RAW_STATUS_RE =
  /\b(PATIENT_ACCEPTED|NURSE_ACCEPTED|COMPLETED|CONFIRMED|PROPOSED|PENDING|CANCELLED|REJECTED|MISSED|APPROVED|DRAFT|UNASSIGNED)\b/g;

function inferTarget(
  item: NotificationItem
): { target: NotifTarget; label: string; visitId?: number; visitDate?: string } | null {
  if (item.category === "insurance" || (item.navigation_target || "").startsWith("insurance_")) {
    return {
      target: "insurance",
      label: "View Details",
      visitId: item.entity_id ?? undefined,
      visitDate: item.navigation_target || "insurance_dashboard",
    };
  }
  const text = item.text || "";
  const low = text.toLowerCase();
  if (low.includes("extra care")) {
    return { target: "extra_care", label: "Review Request" };
  }
  if (low.includes("charge")) {
    const idMatch = text.match(/visit\s*#?(\d+)/i);
    const dateMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    return {
      target: "charges",
      label: "View Charges",
      visitId: idMatch ? Number(idMatch[1]) : undefined,
      visitDate: dateMatch ? dateMatch[1] : undefined,
    };
  }
  if (low.includes("report") || low.includes("completed")) return { target: "reports", label: "Open Reports" };
  if (low.includes("plan") || low.includes("medicine")) return { target: "plan", label: "Open My Plan" };
  if (low.includes("visit") || low.includes("nurse") || low.includes("time")) {
    const idMatch = text.match(/visit\s*#?(\d+)/i);
    return {
      target: "visits",
      label: "Open Visits",
      visitId: idMatch ? Number(idMatch[1]) : undefined,
    };
  }
  return null;
}

function isUrgentText(text: string): boolean {
  const low = (text || "").toLowerCase();
  return (
    low.includes("urgent") ||
    low.includes("missed") ||
    low.includes("escalat") ||
    low.includes("alert") ||
    low.includes("cancel") ||
    low.includes("reject") ||
    low.includes("overdue")
  );
}

function getDayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getPatternKey(text: string): { pattern: string; kind: "proposed" | "accepted" | "generic" } {
  const low = (text || "").toLowerCase();
  if (low.includes("proposed") && low.includes("visit")) {
    return { pattern: "proposed_visits", kind: "proposed" };
  }
  if ((low.includes("accepted") || low.includes("confirmed")) && low.includes("visit")) {
    return { pattern: "patient_accepted_visits", kind: "accepted" };
  }
  const normalized = low.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();
  return { pattern: `generic:${normalized}`, kind: "generic" };
}

function formatNotificationDisplayText(
  rawText: string,
  patientNames: Record<number, string>,
  lang: AppLang
): string {
  const unknownLabel = lang === "mr" ? "एक रुग्ण" : lang === "hi" ? "एक मरीज़" : "a patient";

  // 1. Replace "Patient #9" with real patient name or "a patient"
  let formatted = (rawText || "").replace(/\bPatient\s*#\s*(\d+)\b/gi, (_m, idStr) => {
    const id = Number(idStr);
    const resolved = patientNames[id];
    if (resolved && !/^Patient\s*#\s*\d+$/i.test(resolved.trim())) {
      return resolved;
    }
    return unknownLabel;
  });

  // 2. Rewrite "2026-12-06 at 10:00 AM" (or 24h time) -> "Sun 6 Dec · 10:00 AM"
  formatted = formatted.replace(
    /\b(\d{4}-\d{2}-\d{2})\s+(?:at|@)\s+(\d{1,2}:\d{2}(?:\s*[AP]M)?)\b/gi,
    (_m, dateStr, timeStr) => formatFriendlyDateTime(dateStr, timeStr.toUpperCase(), lang)
  );

  // 3. Rewrite standalone "2026-12-06" -> "Sun 6 Dec"
  formatted = formatted.replace(/\b(\d{4}-\d{2}-\d{2})\b/g, (_m, dateStr) =>
    formatFriendlyDate(dateStr, lang)
  );

  // 4. Rewrite raw statuses -> friendly localized labels
  formatted = formatted.replace(RAW_STATUS_RE, (statusWord) =>
    getFriendlyStatusLabel(statusWord, lang)
  );

  return formatted;
}

function formatCompactDateList(items: NotificationItem[], lang: AppLang): string | null {
  const dateStrings: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const matches = item.text.match(/\b\d{4}-\d{2}-\d{2}\b/g);
    if (matches) {
      for (const ds of matches) {
        if (!seen.has(ds)) {
          seen.add(ds);
          dateStrings.push(ds);
        }
      }
    }
  }
  if (dateStrings.length === 0) return null;

  const parsed = dateStrings
    .map((ds) => {
      const [y, m, d] = ds.split("-").map(Number);
      return { ds, date: new Date(y, m - 1, d) };
    })
    .filter((x) => !Number.isNaN(x.date.getTime()))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (parsed.length === 0) return null;

  const locale = lang === "mr" ? "mr-IN" : lang === "hi" ? "hi-IN" : "en-GB";
  // Group consecutive dates by month+year so "6, 7, 9, 11, 13 Dec" stays compact
  const byMonth: { monthLabel: string; days: number[] }[] = [];
  for (const { date } of parsed) {
    const monthLabel = date.toLocaleDateString(locale, { month: "short" });
    const last = byMonth[byMonth.length - 1];
    if (last && last.monthLabel === monthLabel) {
      if (!last.days.includes(date.getDate())) last.days.push(date.getDate());
    } else {
      byMonth.push({ monthLabel, days: [date.getDate()] });
    }
  }

  return byMonth.map((g) => `${g.days.join(", ")} ${g.monthLabel}`).join(" · ");
}

function buildNotificationSections(
  items: NotificationItem[],
  patientNames: Record<number, string>,
  lang: AppLang
): NotifSection[] {
  const sorted = [...items].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const urgentItems: NotificationItem[] = [];
  const regularByDay = new Map<
    string,
    Map<string, { kind: "proposed" | "accepted" | "generic"; items: NotificationItem[] }>
  >();

  for (const item of sorted) {
    if (isUrgentText(item.text)) {
      // Urgent items are NEVER hidden in a group
      urgentItems.push(item);
      continue;
    }

    const dayKey = getDayKey(item.created_at);
    const { pattern, kind } = getPatternKey(item.text);
    let dayMap = regularByDay.get(dayKey);
    if (!dayMap) {
      dayMap = new Map();
      regularByDay.set(dayKey, dayMap);
    }
    const existing = dayMap.get(pattern);
    if (existing) existing.items.push(item);
    else dayMap.set(pattern, { kind, items: [item] });
  }

  const sections: NotifSection[] = [];

  if (urgentItems.length > 0) {
    sections.push({
      key: "urgent",
      title: getNurseStr(lang, "urgentSection"),
      isUrgent: true,
      groups: urgentItems.map((item) => ({
        groupKey: `urgent:${item.id}`,
        items: [item],
        title: formatNotificationDisplayText(item.text, patientNames, lang),
        subtitle: null,
        isUrgent: true,
        isRead: item.is_read,
        latestAt: item.created_at,
        dayKey: getDayKey(item.created_at),
      })),
    });
  }

  const todayKey = getDayKey(new Date().toISOString());
  const dayKeys = Array.from(regularByDay.keys()).sort((a, b) => (a < b ? 1 : -1));

  for (const dayKey of dayKeys) {
    const dayMap = regularByDay.get(dayKey)!;
    const groups: GroupedNotif[] = [];

    for (const [pattern, bucket] of dayMap.entries()) {
      const count = bucket.items.length;
      const latest = bucket.items[0];
      let title = formatNotificationDisplayText(latest.text, patientNames, lang);
      let subtitle: string | null = null;

      if (count > 1) {
        if (bucket.kind === "proposed") {
          title = getNurseStr(lang, "proposedVisitsGrouped", { count });
        } else if (bucket.kind === "accepted") {
          title = getNurseStr(lang, "patientAcceptedGrouped", { count });
        } else {
          title = `${title} (${count})`;
        }
        subtitle =
          formatCompactDateList(bucket.items, lang) ||
          formatNotificationDisplayText(latest.text, patientNames, lang);
      }

      groups.push({
        groupKey: `${dayKey}:${pattern}`,
        items: bucket.items,
        title,
        subtitle,
        isUrgent: false,
        isRead: bucket.items.every((i) => i.is_read),
        latestAt: latest.created_at,
        dayKey,
      });
    }

    const title =
      dayKey === todayKey
        ? getNurseStr(lang, "todaySection")
        : dayKey === "unknown"
        ? getNurseStr(lang, "earlierSection")
        : formatFriendlyDate(dayKey, lang);
    sections.push({ key: `day:${dayKey}`, title, groups });
  }

  return sections;
}

function getInsuranceIcon(eventType?: string) {
  const ev = (eventType || "").toLowerCase();
  if (ev.includes("refund.processed")) return CheckCircle;
  if (ev.includes("refund.failed") || ev.includes("reconciliation_required") || ev.includes("rejected")) return AlertTriangle;
  if (ev.includes("refund")) return Wallet;
  if (ev.includes("settlement")) return Landmark;
  if (ev.includes("additional_required") || ev.includes("query_received")) return AlertCircle;
  if (ev.includes("document.verified")) return FileCheck;
  if (ev.includes("document")) return FileUp;
  if (ev.includes("claim")) return ClipboardList;
  return ShieldCheck;
}

export default function NotificationsScreen({
  token,
  patientName = "VivoQuest",
  isNurse = false,
  lang = "en",
  onBack,
  onNavigateTab,
}: {
  token: string;
  patientName?: string;
  isNurse?: boolean;
  lang?: AppLang;
  onBack: () => void;
  onNavigateTab?: (tab: NotifTarget, visitId?: number, visitDate?: string) => void;
}) {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [patientNames, setPatientNames] = useState<Record<number, string>>({});
  const [filterTab, setFilterTab] = useState<"all" | "insurance" | "unread">("all");
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [notifs, patientsRes, visitsRes] = await Promise.all([
          fetchNotifications(token, {
            category: filterTab === "insurance" ? "insurance" : undefined,
            unreadOnly: filterTab === "unread",
            limit: 40,
            offset: 0,
          }),
          isNurse ? fetchNursePatients(token).catch(() => []) : Promise.resolve([]),
          isNurse ? fetchNurseVisits(token).catch(() => []) : Promise.resolve([]),
        ]);
        const nameMap: Record<number, string> = {};
        for (const p of patientsRes) {
          if (p.id && p.name) nameMap[p.id] = p.name;
        }
        for (const v of visitsRes) {
          if (v.patient_id && v.patient_name && !nameMap[v.patient_id]) {
            nameMap[v.patient_id] = v.patient_name;
          }
        }
        setPatientNames(nameMap);
        setItems(notifs);
        setHasMore(notifs.length >= 40);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load notifications");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, isNurse, filterTab]
  );

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const more = await fetchNotifications(token, {
        category: filterTab === "insurance" ? "insurance" : undefined,
        unreadOnly: filterTab === "unread",
        limit: 40,
        offset: items.length,
      });
      setItems((prev) => [...prev, ...more]);
      setHasMore(more.length >= 40);
    } catch {
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    load(false);
  }, [load]);

  const sections = useMemo(
    () => buildNotificationSections(items, patientNames, lang),
    [items, patientNames, lang]
  );
  const unreadCount = items.filter((i) => !i.is_read).length;

  async function handleReadAll() {
    if (busyKey !== null) return;
    setBusyKey("all");
    try {
      await markAllNotificationsRead(token);
      setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark all notifications as read");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDismissGroup(group: GroupedNotif) {
    if (busyKey !== null) return;
    setBusyKey(group.groupKey);
    const ids = new Set(group.items.map((i) => i.id));
    try {
      await Promise.all(group.items.map((i) => dismissNotification(token, i.id)));
      setItems((prev) => prev.filter((n) => !ids.has(n.id)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not dismiss notification");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleOpenGroup(group: GroupedNotif) {
    const unreadItems = group.items.filter((i) => !i.is_read);
    if (unreadItems.length > 0) {
      const ids = new Set(unreadItems.map((i) => i.id));
      setItems((prev) => prev.map((x) => (ids.has(x.id) ? { ...x, is_read: true } : x)));
      Promise.all(unreadItems.map((i) => markNotificationRead(token, i.id))).catch(() => {});
    }
    const nav = inferTarget(group.items[0]);
    if (nav && onNavigateTab) {
      onNavigateTab(nav.target, nav.visitId, nav.visitDate);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <PatientAppHeader
        title={`${getNurseStr(lang, "notifications")} (${unreadCount})`}
        patientName={patientName}
        onBack={onBack}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {!isNurse ? (
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 12 }}>
            {(["all", "insurance", "unread"] as const).map((tab) => {
              const active = filterTab === tab;
              const labelKey =
                tab === "all" ? "notifTabAll" : tab === "insurance" ? "notifTabInsurance" : "notifTabUnread";
              return (
                <TouchableOpacity
                  key={tab}
                  onPress={() => setFilterTab(tab)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: nurseTheme.radii.pill,
                    backgroundColor: active ? nurseTheme.colors.primary : nurseTheme.colors.surface,
                    borderWidth: 1,
                    borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "700",
                      color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                    }}
                  >
                    {getInsuranceNotifStr(lang, labelKey)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {items.length > 0 ? (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 12,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 12, color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "swipeToDismiss")}
            </Text>
            {unreadCount > 0 ? (
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={handleReadAll}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  backgroundColor: nurseTheme.colors.lavender,
                  borderRadius: nurseTheme.radii.pill,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  minHeight: 40,
                  opacity: busyKey !== null ? 0.6 : 1,
                }}
              >
                <CheckCheck size={15} color={nurseTheme.colors.primary} strokeWidth={2.3} />
                <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  {busyKey === "all" ? "Updating..." : getNurseStr(lang, "markAllRead")}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Bell size={26} color={nurseTheme.colors.primary} strokeWidth={2} />}
            title={
              filterTab === "insurance"
                ? getInsuranceNotifStr(lang, "notifEmptyInsurance")
                : getNurseStr(lang, "noNotifications")
            }
            description={filterTab === "insurance" ? "" : getNurseStr(lang, "noNotificationsDesc")}
          />
        ) : (
          sections.map((section) => (
            <View key={section.key} style={{ marginBottom: 18 }}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  letterSpacing: 0.8,
                  textTransform: "uppercase",
                  color: section.isUrgent ? nurseTheme.colors.badText : nurseTheme.colors.muted,
                  marginBottom: 8,
                  paddingHorizontal: 4,
                }}
              >
                {section.title}
              </Text>

              {section.groups.map((group) => {
                const firstRaw = group.items[0];
                const isIns = firstRaw.category === "insurance";
                const nav = inferTarget(firstRaw);
                const IconComp = isIns
                  ? getInsuranceIcon(firstRaw.event_type)
                  : group.isUrgent
                  ? AlertTriangle
                  : nav?.target === "reports"
                  ? ClipboardList
                  : nav?.target === "plan"
                  ? Pill
                  : Calendar;
                const displayTitle = isIns
                  ? getInsuranceNotifStr(
                      lang,
                      firstRaw.title_key || "",
                      firstRaw.template_params,
                      firstRaw.title || group.title
                    )
                  : group.title;
                const displaySubtitle = isIns
                  ? getInsuranceNotifStr(
                      lang,
                      firstRaw.message_key || "",
                      firstRaw.template_params,
                      firstRaw.text || ""
                    )
                  : group.subtitle || "";

                return (
                  <SwipeableRow
                    key={group.groupKey}
                    enabled={busyKey === null}
                    onSwipeDismiss={() => handleDismissGroup(group)}
                  >
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => handleOpenGroup(group)}
                      style={{
                        backgroundColor: "#FFFFFF",
                        borderRadius: nurseTheme.radii.card,
                        borderWidth: 1,
                        borderColor: group.isUrgent
                          ? nurseTheme.colors.badText
                          : group.isRead
                          ? nurseTheme.colors.line
                          : nurseTheme.colors.primary,
                        padding: 16,
                        ...theme.shadow.card,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: 8,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                          <View
                            style={{
                              width: 32,
                              height: 32,
                              borderRadius: 10,
                              backgroundColor: group.isUrgent
                                ? nurseTheme.colors.badBg
                                : group.isRead
                                ? nurseTheme.colors.background
                                : nurseTheme.colors.lavender,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <IconComp
                              size={16}
                              color={
                                group.isUrgent
                                  ? nurseTheme.colors.badText
                                  : group.isRead
                                  ? nurseTheme.colors.muted
                                  : nurseTheme.colors.primary
                              }
                              strokeWidth={2.2}
                            />
                          </View>
                          <StatusBadge
                            status={group.isUrgent ? "MISSED" : group.isRead ? "DONE" : "CONFIRMED"}
                            labelOverride={group.isUrgent ? "Urgent" : group.isRead ? "Read" : "New"}
                            lang={lang}
                          />
                          {group.items.length > 1 ? (
                            <View
                              style={{
                                backgroundColor: nurseTheme.colors.lavender,
                                borderRadius: nurseTheme.radii.pill,
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: "700",
                                  color: nurseTheme.colors.primary,
                                }}
                              >
                                ×{group.items.length}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <Text style={{ fontSize: 12, color: nurseTheme.colors.muted }}>
                            {formatFriendlyDate(group.latestAt, lang)}
                          </Text>
                          {nav && onNavigateTab ? (
                            <ChevronRight size={15} color={nurseTheme.colors.muted} />
                          ) : null}
                        </View>
                      </View>

                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: group.isRead ? "500" : "700",
                          color: group.isRead ? nurseTheme.colors.muted : nurseTheme.colors.ink,
                          lineHeight: 22,
                        }}
                      >
                        {displayTitle}
                      </Text>

                      {displaySubtitle ? (
                        <Text
                          numberOfLines={3}
                          style={{
                            fontSize: 13.5,
                            color: nurseTheme.colors.muted,
                            marginTop: 4,
                            lineHeight: 19,
                          }}
                        >
                          {displaySubtitle}
                        </Text>
                      ) : null}

                      {isIns && nav && onNavigateTab ? (
                        <Text
                          style={{
                            fontSize: 12.5,
                            fontWeight: "700",
                            color: nurseTheme.colors.primary,
                            marginTop: 8,
                          }}
                        >
                          {getInsuranceNotifStr(lang, "notifViewDetails")} →
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  </SwipeableRow>
                );
              })}
            </View>
          ))
        )}
        {hasMore ? (
          <TouchableOpacity
            onPress={loadMore}
            disabled={loadingMore}
            style={{
              alignSelf: "center",
              paddingHorizontal: 18,
              paddingVertical: 10,
              borderRadius: nurseTheme.radii.pill,
              backgroundColor: nurseTheme.colors.lavender,
              marginTop: 6,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.primary }}>
              {loadingMore
                ? getInsuranceNotifStr(lang, "notifUpdating")
                : getInsuranceNotifStr(lang, "notifLoadMore")}
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </View>
  );
}
