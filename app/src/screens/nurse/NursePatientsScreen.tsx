import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertTriangle,
  Bell,
  FileText,
  Lock,
  MessageSquare,
  Phone,
  Search,
  Users,
  WifiOff,
} from "lucide-react-native";
import {
  fetchNursePatients,
  fetchNursePatientCheckins,
  fetchNurseVisits,
  NursePatient,
  NurseVisit,
  PatientCheckinItem,
  remindPatientVisit,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { getInitials } from "../../components/nurse/NurseSyncPill";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { AppLang, getNurseStr } from "../../i18n";
import { useNurseConnectivity } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import {
  filterActiveNursePatients,
  getActiveNursePatientIds,
  wipeInactivePatientCaches,
} from "../../utils/nurseAccess";
import {
  classifyNursePatient,
  getLocalIsoDaysAgo,
  getLocalNowMinutes,
  NursePatientFilterKey,
  NursePatientStatusKey,
  sortClassifiedPatients,
} from "../../utils/nursePatientsHelper";
import { getRescheduleStatusText, isVisitConfirmedForNurse } from "../../utils/visitStatus";

function getStatusBadgeStyle(status: NursePatientStatusKey): {
  bg: string;
  text: string;
  label: string;
} {
  if (status === "needs_review") {
    return { bg: "#FDE8E6", text: "#A31F18", label: "Needs review" };
  }
  if (status === "waiting") {
    return { bg: "#FEF3C7", text: "#92400E", label: "Waiting for patient" };
  }
  return { bg: "#E6F6EC", text: "#14693A", label: "Confirmed" };
}

function formatReminderTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function isReminderOnCooldown(iso?: string | null): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return false;
  return Date.now() - ms < 6 * 60 * 60 * 1000;
}

export default function NursePatientsScreen({
  token,
  lang = "en",
  unreadNotifs = 0,
  onSelectPatient,
  onMessagePatient,
  onViewReport,
  onOpenNotifications,
}: {
  token: string;
  lang?: AppLang;
  unreadNotifs?: number;
  onSelectPatient: (patient: NursePatient) => void;
  onMessagePatient?: (patient: NursePatient) => void;
  onViewReport?: (visit: NurseVisit) => void;
  onOpenNotifications?: () => void;
}) {
  const { isOnline } = useNurseConnectivity();
  const [patients, setPatients] = useState<NursePatient[]>([]);
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [checkinsByPatient, setCheckinsByPatient] = useState<Record<number, PatientCheckinItem[]>>({});
  const [remindedAtByVisit, setRemindedAtByVisit] = useState<Record<number, string>>({});
  const [remindingVisitId, setRemindingVisitId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<NursePatientFilterKey>("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [visitsRes, patientsRes] = await Promise.all([
          fetchNurseVisits(token),
          fetchNursePatients(token),
        ]);
        const activePatients = filterActiveNursePatients(visitsRes, patientsRes);
        setVisits(visitsRes);
        setPatients(activePatients);

        const remMap: Record<number, string> = {};
        for (const v of visitsRes) {
          if (v.last_patient_reminder_at) {
            remMap[v.id] = v.last_patient_reminder_at;
          }
        }
        setRemindedAtByVisit((prev) => ({ ...prev, ...remMap }));

        await wipeInactivePatientCaches(getActiveNursePatientIds(visitsRes));

        const checkinEntries = await Promise.all(
          activePatients.map(async (p) => {
            try {
              const list = await fetchNursePatientCheckins(token, p.id, 7);
              return [p.id, list] as const;
            } catch {
              return [p.id, [] as PatientCheckinItem[]] as const;
            }
          })
        );
        const map: Record<number, PatientCheckinItem[]> = {};
        for (const [pid, list] of checkinEntries) {
          map[pid] = list;
        }
        setCheckinsByPatient(map);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load assigned patients");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const todayIso = getLocalIsoDaysAgo(0);
  const yesterdayIso = getLocalIsoDaysAgo(1);
  const nowMinutes = getLocalNowMinutes();

  const classifiedAll = useMemo(() => {
    const items = patients.map((p) =>
      classifyNursePatient(p, visits, checkinsByPatient[p.id] || [], todayIso, yesterdayIso, nowMinutes)
    );
    return sortClassifiedPatients(items);
  }, [patients, visits, checkinsByPatient, todayIso, yesterdayIso, nowMinutes]);

  const counts = useMemo(() => {
    let needsReview = 0;
    let waiting = 0;
    for (const item of classifiedAll) {
      if (item.isNeedsReview) needsReview += 1;
      if (item.isWaitingForPatient) waiting += 1;
    }
    return {
      all: classifiedAll.length,
      needs_review: needsReview,
      waiting,
    };
  }, [classifiedAll]);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classifiedAll.filter((item) => {
      if (filter === "needs_review" && !item.isNeedsReview) return false;
      if (filter === "waiting" && !item.isWaitingForPatient) return false;
      if (!q) return true;
      const p = item.patient;
      return (
        (p.name || "").toLowerCase().includes(q) ||
        (p.address || "").toLowerCase().includes(q)
      );
    });
  }, [classifiedAll, filter, search]);

  function handleCallPatient(p: NursePatient) {
    const num = (p.phone || "").trim();
    if (!num) {
      Alert.alert("No phone number", `No contact number is saved for ${p.name}.`);
      return;
    }
    Linking.openURL(`tel:${num}`).catch(() => {
      Alert.alert("Cannot open dialer", `Call ${num}`);
    });
  }

  async function handleSendReminder(visit: NurseVisit) {
    if (remindingVisitId !== null) return;
    setRemindingVisitId(visit.id);
    try {
      const res = await remindPatientVisit(token, visit.id);
      setRemindedAtByVisit((prev) => ({ ...prev, [visit.id]: res.reminded_at }));
    } catch (e: unknown) {
      Alert.alert("Reminder", e instanceof Error ? e.message : "Could not send reminder");
    } finally {
      setRemindingVisitId(null);
    }
  }

  function handleOpenReport(p: NursePatient) {
    const repVisitId = p.latest_report?.visit_id;
    if (repVisitId && onViewReport) {
      const found = visits.find((v) => v.id === repVisitId);
      if (found) {
        onViewReport(found);
        return;
      }
      onViewReport({
        id: repVisitId,
        patient_id: p.id,
        patient_name: p.name,
        nurse_name: p.latest_report?.nurse_name || "",
        visit_date: p.latest_report?.visit_date || p.last_visit_date || todayIso,
        visit_time: p.latest_report?.visit_time || "10:00 AM",
        status: "COMPLETED",
        nurse_accepted: true,
        patient_accepted: true,
        change_reason: "",
      });
      return;
    }
    onSelectPatient(p);
  }

  const emptyTitle =
    filter === "needs_review"
      ? "No patients need review right now."
      : filter === "waiting"
      ? "No patients are waiting for confirmation right now."
      : getNurseStr(lang, "noActivePatients");

  const filterSubtitle =
    filter === "needs_review"
      ? "Patients whose last report has a High or Low reading."
      : filter === "waiting"
      ? "Patients who have not yet accepted a visit. Send a reminder from here."
      : "";

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifs}
        onOpenNotifications={onOpenNotifications}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {!isOnline ? (
          <View
            style={{
              backgroundColor: "#FEF3C7",
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 8,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <WifiOff size={15} color="#92400E" />
            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
              Offline · showing saved patient records
            </Text>
          </View>
        ) : null}

        <Text
          style={{
            fontSize: 25,
            fontFamily: getNurseFont(lang, "extrabold"),
            fontWeight: "800",
            color: nurseTheme.colors.ink,
            marginBottom: 12,
          }}
        >
          Assigned patients
        </Text>

        {/* Search box */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            paddingHorizontal: 14,
            minHeight: 48,
            marginBottom: 12,
            gap: 10,
          }}
        >
          <Search size={18} color={nurseTheme.colors.muted} strokeWidth={2.2} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name or area"
            placeholderTextColor={nurseTheme.colors.muted}
            style={{
              flex: 1,
              fontSize: 15.5,
              fontFamily: getNurseFont(lang, "regular"),
              color: nurseTheme.colors.ink,
              paddingVertical: 10,
            }}
          />
        </View>

        {/* Three Filter Chips with live counts */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: 10 }}
        >
          {(
            [
              { key: "all", label: "All", count: counts.all },
              { key: "needs_review", label: "Needs review", count: counts.needs_review },
              { key: "waiting", label: "Waiting for patient", count: counts.waiting },
            ] as { key: NursePatientFilterKey; label: string; count: number }[]
          ).map((chip) => {
            const active = filter === chip.key;
            return (
              <TouchableOpacity
                key={chip.key}
                onPress={() => setFilter(chip.key)}
                activeOpacity={0.8}
                style={{
                  minHeight: 40,
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  backgroundColor: active ? "#5B33D6" : nurseTheme.colors.surface,
                  borderWidth: 1,
                  borderColor: active ? "#5B33D6" : nurseTheme.colors.line,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Text
                  style={{
                    fontSize: 13.5,
                    fontFamily: getNurseFont(lang, active ? "bold" : "semibold"),
                    fontWeight: active ? "700" : "600",
                    color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                  }}
                >
                  {chip.label}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: active ? "rgba(255,255,255,0.88)" : nurseTheme.colors.muted,
                  }}
                >
                  {chip.count}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {filterSubtitle ? (
          <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginBottom: 12 }}>
            {filterSubtitle}
          </Text>
        ) : (
          <View style={{ height: 4 }} />
        )}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : filteredPatients.length === 0 ? (
          <EmptyState
            icon={<Users size={26} color={nurseTheme.colors.primary} strokeWidth={2} />}
            title={emptyTitle}
            description={
              search.trim()
                ? "Try clearing your search or switching filters."
                : "Assigned patients matching this filter will appear here."
            }
          />
        ) : (
          <View style={{ gap: 12 }}>
            {filteredPatients.map((item) => {
              const p = item.patient;
              const badge = getStatusBadgeStyle(item.status);
              const metaParts = [
                p.age !== null && p.age !== undefined ? String(p.age) : "",
                p.sex || "",
                p.address || "",
              ].filter(Boolean);
              const conditionLine =
                (p.templates || []).map((t) => t.name).join(" · ") || "General care";

              const displayVisits =
                filter === "waiting" ? item.waitingVisits : item.upcomingVisits;

              const primaryWaitingVisit = item.waitingVisits[0] || null;
              const showReminderPrimary =
                (filter === "waiting" || (filter === "all" && item.status === "waiting")) &&
                primaryWaitingVisit !== null;
              const lastRemIso = primaryWaitingVisit
                ? remindedAtByVisit[primaryWaitingVisit.id] || primaryWaitingVisit.last_patient_reminder_at
                : null;
              const reminderDisabled =
                !primaryWaitingVisit ||
                remindingVisitId === primaryWaitingVisit.id ||
                isReminderOnCooldown(lastRemIso);
              const reminderTimeLabel = formatReminderTime(lastRemIso);

              return (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => onSelectPatient(p)}
                  activeOpacity={0.85}
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: item.isNeedsReview ? "#F5C2C7" : nurseTheme.colors.line,
                    padding: 16,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  {/* Row 1: Avatar, Name, Meta, Status Tag */}
                  <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                    <View
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: 23,
                        backgroundColor: nurseTheme.colors.lavender,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: nurseTheme.colors.primary,
                        }}
                      >
                        {getInitials(p.name)}
                      </Text>
                    </View>

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 16.5,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {p.name}
                      </Text>
                      {metaParts.length > 0 ? (
                        <Text
                          numberOfLines={2}
                          style={{
                            fontSize: 13,
                            color: nurseTheme.colors.muted,
                            marginTop: 2,
                          }}
                        >
                          {metaParts.join(" · ")}
                        </Text>
                      ) : null}
                    </View>

                    <View
                      style={{
                        backgroundColor: badge.bg,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: badge.text }}>
                        {badge.label}
                      </Text>
                    </View>
                  </View>

                  {/* Condition Line */}
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13.5,
                      fontWeight: "600",
                      color: nurseTheme.colors.ink,
                      marginTop: 10,
                    }}
                  >
                    {conditionLine}
                  </Text>

                  {/* In Needs review filter: LAST REPORT box with High/Low readings & normal ranges */}
                  {filter === "needs_review" && item.flaggedVitals.length > 0 ? (
                    <View
                      style={{
                        marginTop: 10,
                        backgroundColor: "#FFF5F5",
                        borderWidth: 1,
                        borderColor: "#F5C2C7",
                        borderRadius: 14,
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          fontWeight: "800",
                          color: "#A31F18",
                          letterSpacing: 0.7,
                        }}
                      >
                        LAST REPORT ·{" "}
                        {formatFriendlyDate(
                          p.latest_report?.visit_date || item.lastVisitDate || todayIso,
                          lang
                        ).toUpperCase()}
                      </Text>
                      {item.flaggedVitals.map((fv, idx) => (
                        <View
                          key={`${fv.name}-${idx}`}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            paddingTop: idx > 0 ? 8 : 2,
                            borderTopWidth: idx > 0 ? 1 : 0,
                            borderTopColor: "#F8D7DA",
                            gap: 8,
                          }}
                        >
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                              {fv.name}
                            </Text>
                            {fv.normal_range ? (
                              <Text style={{ fontSize: 11.5, color: nurseTheme.colors.muted, marginTop: 1 }}>
                                {fv.normal_range}
                              </Text>
                            ) : null}
                          </View>
                          <Text style={{ fontSize: 14, fontWeight: "800", color: "#A31F18" }}>
                            {fv.value}
                            {fv.unit ? ` ${fv.unit}` : ""}
                          </Text>
                          <Text style={{ fontSize: 12.5, fontWeight: "800", color: "#A31F18", minWidth: 48, textAlign: "right" }}>
                            {fv.flag === "LOW" ? "▼ Low" : "▲ High"}
                          </Text>
                        </View>
                      ))}
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleOpenReport(p);
                        }}
                        style={{
                          marginTop: 4,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                          backgroundColor: "#FFFFFF",
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: "#F5C2C7",
                          paddingVertical: 8,
                        }}
                      >
                        <FileText size={14} color="#A31F18" />
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#A31F18" }}>
                          View visit report
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {/* In All filter: compact Red Needs Review Box */}
                  {filter === "all" && item.isNeedsReview && item.reviewReasons.length > 0 ? (
                    <View
                      style={{
                        marginTop: 10,
                        backgroundColor: "#FDE8E6",
                        borderRadius: 12,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <AlertTriangle size={16} color="#A31F18" strokeWidth={2.2} />
                      <Text
                        style={{
                          flex: 1,
                          fontSize: 13,
                          fontWeight: "700",
                          color: "#A31F18",
                          lineHeight: 18,
                        }}
                      >
                        Needs review: {item.reviewReasons.join(" · ")}
                        {item.extraReviewCount > 0 ? ` · +${item.extraReviewCount} more` : ""}
                      </Text>
                    </View>
                  ) : null}

                  {/* Yellow Missed Doses Chip */}
                  {(filter === "all" || filter === "needs_review") && item.missedDoses7d > 0 ? (
                    <View style={{ flexDirection: "row", marginTop: 8 }}>
                      <View
                        style={{
                          backgroundColor: "#FEF3C7",
                          borderRadius: 999,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "700", color: "#92400E" }}>
                          {item.missedDoses7d === 1
                            ? "1 dose missed this week"
                            : `${item.missedDoses7d} doses missed this week`}
                        </Text>
                      </View>
                    </View>
                  ) : null}

                  {/* UPCOMING VISITS (<n>) list */}
                  <View style={{ marginTop: 12, gap: 6 }}>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "800",
                        color: nurseTheme.colors.muted,
                        letterSpacing: 0.7,
                      }}
                    >
                      UPCOMING VISITS ({displayVisits.length})
                    </Text>
                    {displayVisits.length === 0 ? (
                      <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>
                        No upcoming visits
                      </Text>
                    ) : (
                      displayVisits.map((uv) => {
                        const confirmed = isVisitConfirmedForNurse(uv);
                        return (
                          <View
                            key={uv.id}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                              {formatFriendlyDate(uv.visit_date, lang)} · {uv.visit_time}
                            </Text>
                            <View
                              style={{
                                backgroundColor: confirmed ? "#E6F6EC" : "#FEF3C7",
                                borderRadius: 999,
                                paddingHorizontal: 10,
                                paddingVertical: 3,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: "700",
                                  color: confirmed ? "#14693A" : "#92400E",
                                }}
                              >
                                {getRescheduleStatusText(uv, "nurse")}
                              </Text>
                            </View>
                          </View>
                        );
                      })
                    )}
                  </View>

                  {/* Last visit line */}
                  <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted, marginTop: 8 }}>
                    {item.lastVisitDate
                      ? `Last visit ${formatFriendlyDate(item.lastVisitDate, lang)}`
                      : "No past visit"}
                  </Text>

                  {/* Action Buttons */}
                  {showReminderPrimary && primaryWaitingVisit ? (
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                      <TouchableOpacity
                        disabled={reminderDisabled}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleSendReminder(primaryWaitingVisit);
                        }}
                        activeOpacity={0.8}
                        style={{
                          flex: 1.3,
                          minHeight: 44,
                          borderRadius: 14,
                          backgroundColor: reminderDisabled ? "#E9E3FA" : "#5B33D6",
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                        }}
                      >
                        {remindingVisitId === primaryWaitingVisit.id ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Bell
                            size={16}
                            color={reminderDisabled ? "#5B33D6" : "#FFFFFF"}
                            strokeWidth={2.2}
                          />
                        )}
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 13.5,
                            fontWeight: "700",
                            color: reminderDisabled ? "#5B33D6" : "#FFFFFF",
                          }}
                        >
                          {isReminderOnCooldown(lastRemIso) && reminderTimeLabel
                            ? `Reminder sent ${reminderTimeLabel}`
                            : "Send reminder"}
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleCallPatient(p);
                        }}
                        activeOpacity={0.8}
                        style={{
                          flex: 1,
                          minHeight: 44,
                          borderRadius: 14,
                          backgroundColor: "#FFFFFF",
                          borderWidth: 1.5,
                          borderColor: "#D6CEF0",
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                        }}
                      >
                        <Phone size={16} color={nurseTheme.colors.primary} strokeWidth={2.2} />
                        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                          Call
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={{ flexDirection: "row", gap: 10, marginTop: 12 }}>
                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          handleCallPatient(p);
                        }}
                        activeOpacity={0.8}
                        style={{
                          flex: 1,
                          minHeight: 44,
                          borderRadius: 14,
                          backgroundColor: "#FFFFFF",
                          borderWidth: 1.5,
                          borderColor: "#D6CEF0",
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                        }}
                      >
                        <Phone size={16} color={nurseTheme.colors.primary} strokeWidth={2.2} />
                        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                          Call
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        onPress={(e) => {
                          e.stopPropagation?.();
                          if (onMessagePatient) onMessagePatient(p);
                          else onSelectPatient(p);
                        }}
                        activeOpacity={0.8}
                        style={{
                          flex: 1,
                          minHeight: 44,
                          borderRadius: 14,
                          backgroundColor: "#5B33D6",
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 6,
                        }}
                      >
                        <MessageSquare size={16} color="#FFFFFF" strokeWidth={2.2} />
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                          Message
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {!loading ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              marginTop: 16,
            }}
          >
            <Lock size={14} color={nurseTheme.colors.muted} strokeWidth={2.2} />
            <Text
              style={{
                fontSize: 12.5,
                fontFamily: getNurseFont(lang, "medium"),
                color: nurseTheme.colors.muted,
              }}
            >
              {patients.length === 1
                ? "1 active patient record is saved for offline use."
                : `${patients.length} active patient records are saved for offline use.`}
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}
