import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { ArrowLeft, Calendar, CheckSquare, Clock, MapPin, MessageSquare, Navigation, Square, WifiOff } from "lucide-react-native";
import {
  arriveVisit,
  completeNonNursingVisit,
  fetchNurseVisits,
  finishVisit,
  NurseVisit,
} from "../../api";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { NurseStatusPill } from "../../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr } from "../../i18n";
import { enqueuePendingVisitEvent, useNurseConnectivity } from "../../storage/nurseOffline";
import { nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { captureStaffGpsSample } from "../../utils/staffGps";

const NON_CLINICAL_TASKS = [
  "Mobility & transfer help",
  "Meal & feeding assistance",
  "Personal hygiene & grooming",
  "Companionship & supervision",
];

export default function StaffMyVisitsScreen({
  token,
  lang = "en",
  onMessagePatient,
  onOpenNotifications,
  unreadNotifications = 0,
}: {
  token: string;
  lang?: AppLang;
  onMessagePatient: (patientId: number, patientName: string) => void;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
}) {
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"upcoming" | "completed">("upcoming");
  const [selected, setSelected] = useState<NurseVisit | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [infoMsg, setInfoMsg] = useState("");
  const [tasksDone, setTasksDone] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const { isOnline } = useNurseConnectivity(token);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErr("");
      try {
        const res = await fetchNurseVisits(token);
        setVisits(res);
        setSelected((prev) => (prev ? res.find((v) => v.id === prev.id) || prev : null));
      } catch (e: unknown) {
        setErr(e instanceof Error ? e.message : "Could not load visits");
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

  async function handleArrive(v: NurseVisit) {
    if (busy) return;
    setBusy("arrive");
    setErr("");
    setInfoMsg("");
    const nowIso = new Date().toISOString();
    try {
      const gps = await captureStaffGpsSample();
      const net = await NetInfo.fetch();
      if (!net.isConnected) {
        await enqueuePendingVisitEvent({
          visitId: v.id,
          patientId: v.patient_id,
          kind: "arrive",
          clientTime: nowIso,
          ...gps,
        });
        const updated = { ...v, arrived_at: nowIso };
        setSelected(updated);
        setInfoMsg(getNurseStr(lang, "savedOnDevice"));
        return;
      }
      const res = await arriveVisit(token, v.id, { client_time: nowIso, offline: false, ...gps });
      setSelected({ ...v, arrived_at: res.arrived_at });
      load(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not mark arrival");
    } finally {
      setBusy(null);
    }
  }

  async function handleFinish(v: NurseVisit) {
    if (busy) return;
    setBusy("finish");
    setErr("");
    setInfoMsg("");
    const nowIso = new Date().toISOString();
    try {
      const gps = await captureStaffGpsSample();
      const net = await NetInfo.fetch();
      if (!net.isConnected) {
        await enqueuePendingVisitEvent({
          visitId: v.id,
          patientId: v.patient_id,
          kind: "finish",
          clientTime: nowIso,
          ...gps,
        });
        setSelected({ ...v, finished_at: nowIso });
        setInfoMsg(getNurseStr(lang, "savedOnDevice"));
        return;
      }
      const res = await finishVisit(token, v.id, { client_time: nowIso, offline: false, ...gps });
      setSelected({ ...v, finished_at: res.finished_at });
      load(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not mark finished");
    } finally {
      setBusy(null);
    }
  }

  async function handleComplete(v: NurseVisit) {
    if (busy) return;
    setBusy("complete");
    setErr("");
    try {
      await completeNonNursingVisit(token, v.id, { tasks_done: tasksDone, notes });
      setTasksDone([]);
      setNotes("");
      setSelected(null);
      load(false);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : "Could not complete visit");
    } finally {
      setBusy(null);
    }
  }

  if (selected) {
    const isTerminal = selected.status === "COMPLETED" || selected.status === "CANCELLED";
    const arrivedAt = selected.arrived_at;
    const finishedAt = selected.finished_at;
    const staffRupees = selected.staff_amount_paise ? Math.round(selected.staff_amount_paise / 100) : null;
    const helpNote = selected.care_request_help_note || selected.handover_note || "";

    return (
      <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
        <NurseTopBar
          lang={lang}
          unreadNotifs={unreadNotifications}
          onOpenNotifications={onOpenNotifications}
        />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: 30 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 14 }}>
            <TouchableOpacity
              onPress={() => setSelected(null)}
              accessibilityLabel="Back"
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "#FFFFFF",
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
              }}
            >
              <ArrowLeft size={20} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
            <Text style={{ fontSize: 20, fontWeight: "800", color: nurseTheme.colors.ink, flex: 1 }}>
              {selected.patient_name}
            </Text>
            <NurseStatusPill status={selected.canonical_status || selected.status} />
          </View>

          {!isOnline ? (
            <View
              style={{
                backgroundColor: nurseTheme.colors.warnBg,
                borderRadius: 14,
                padding: 12,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                marginBottom: 12,
              }}
            >
              <WifiOff size={18} color={nurseTheme.colors.warnText} />
              <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                Offline mode
              </Text>
            </View>
          ) : null}

          {err ? (
            <View style={{ backgroundColor: nurseTheme.colors.badBg, borderRadius: 14, padding: 12, marginBottom: 12 }}>
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.badText }}>{err}</Text>
            </View>
          ) : null}
          {infoMsg ? (
            <View style={{ backgroundColor: nurseTheme.colors.warnBg, borderRadius: 14, padding: 12, marginBottom: 12 }}>
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.warnText }}>{infoMsg}</Text>
            </View>
          ) : null}

          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              padding: 16,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              gap: 10,
              marginBottom: 12,
              ...nurseTheme.shadow.card,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Calendar size={16} color={nurseTheme.colors.muted} />
              <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {formatFriendlyDate(selected.visit_date)} · {selected.visit_time}
              </Text>
            </View>
            {selected.patient_address ? (
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <MapPin size={16} color={nurseTheme.colors.muted} style={{ marginTop: 2 }} />
                <Text style={{ flex: 1, fontSize: 14, color: nurseTheme.colors.ink }}>
                  {selected.patient_address}
                </Text>
              </View>
            ) : null}
            {staffRupees !== null ? (
              <Text style={{ fontSize: 15, fontWeight: "800", color: nurseTheme.colors.okText }}>
                {getNurseStr(lang, "staffEarningsLabel")}: ₹{staffRupees}
              </Text>
            ) : null}
            {helpNote ? (
              <View style={{ backgroundColor: nurseTheme.colors.lavender, borderRadius: 14, padding: 12 }}>
                <Text style={{ fontSize: 12, fontWeight: "800", color: nurseTheme.colors.primary, marginBottom: 4 }}>
                  {getNurseStr(lang, "whatHelpIsNeeded")}
                </Text>
                <Text style={{ fontSize: 14, color: nurseTheme.colors.ink }}>{helpNote}</Text>
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
              {selected.patient_address ? (
                <TouchableOpacity
                  onPress={() => {
                    const q = encodeURIComponent(selected.patient_address || "");
                    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {});
                  }}
                  style={{
                    flex: 1,
                    minHeight: 46,
                    borderRadius: 14,
                    backgroundColor: nurseTheme.colors.lavender,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <Navigation size={16} color={nurseTheme.colors.primary} />
                  <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                    {getNurseStr(lang, "openMap")}
                  </Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                onPress={() => onMessagePatient(selected.patient_id, selected.patient_name)}
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 14,
                  backgroundColor: nurseTheme.colors.lavender,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <MessageSquare size={16} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  {getNurseStr(lang, "messagePatient")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {!isTerminal && !finishedAt ? (
            <TouchableOpacity
              disabled={busy !== null}
              onPress={() => (arrivedAt ? handleFinish(selected) : handleArrive(selected))}
              style={{
                backgroundColor: arrivedAt ? nurseTheme.colors.okText : nurseTheme.colors.primary,
                borderRadius: 18,
                minHeight: 54,
                alignItems: "center",
                justifyContent: "center",
                marginBottom: 12,
                opacity: busy !== null ? 0.65 : 1,
              }}
            >
              {busy === "arrive" || busy === "finish" ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ fontSize: 16, fontWeight: "800", color: "#FFFFFF" }}>
                  {arrivedAt ? getNurseStr(lang, "markFinished") : getNurseStr(lang, "markArrived")}
                </Text>
              )}
            </TouchableOpacity>
          ) : null}

          {!isTerminal && finishedAt ? (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 22,
                padding: 16,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                gap: 10,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {getNurseStr(lang, "tasksCompletedLabel")}
              </Text>
              {NON_CLINICAL_TASKS.map((t) => {
                const checked = tasksDone.includes(t);
                return (
                  <TouchableOpacity
                    key={t}
                    onPress={() =>
                      setTasksDone((prev) => (checked ? prev.filter((x) => x !== t) : [...prev, t]))
                    }
                    style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 }}
                  >
                    {checked ? (
                      <CheckSquare size={20} color={nurseTheme.colors.primary} />
                    ) : (
                      <Square size={20} color={nurseTheme.colors.muted} />
                    )}
                    <Text style={{ fontSize: 14.5, color: nurseTheme.colors.ink }}>{t}</Text>
                  </TouchableOpacity>
                );
              })}
              <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.muted, marginTop: 4 }}>
                {getNurseStr(lang, "visitNotesLabel")}
              </Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                multiline
                placeholder="Optional note..."
                placeholderTextColor={nurseTheme.colors.muted}
                style={{
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: 14,
                  padding: 12,
                  minHeight: 72,
                  color: nurseTheme.colors.ink,
                  textAlignVertical: "top",
                }}
              />
              <TouchableOpacity
                disabled={busy !== null || !isOnline}
                onPress={() => handleComplete(selected)}
                style={{
                  backgroundColor: nurseTheme.colors.primary,
                  borderRadius: 18,
                  minHeight: 52,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: busy !== null || !isOnline ? 0.55 : 1,
                }}
              >
                {busy === "complete" ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>
                    {getNurseStr(lang, "completeVisitBtn")}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null}
        </ScrollView>
      </View>
    );
  }

  const upcoming = visits.filter((v) => v.status !== "COMPLETED" && v.status !== "CANCELLED");
  const completed = visits.filter((v) => v.status === "COMPLETED");
  const list = filter === "upcoming" ? upcoming : completed;

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifications}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => load(true)}
            tintColor={nurseTheme.colors.primary}
          />
        }
      >
        <Text style={{ fontSize: 22, fontWeight: "800", color: nurseTheme.colors.ink, marginBottom: 12 }}>
          {getNurseStr(lang, "myVisitsTitle")}
        </Text>

        <View
          style={{
            flexDirection: "row",
            backgroundColor: nurseTheme.colors.lavender,
            borderRadius: 16,
            padding: 4,
            marginBottom: 14,
          }}
        >
          {(["upcoming", "completed"] as const).map((k) => {
            const active = filter === k;
            return (
              <TouchableOpacity
                key={k}
                onPress={() => setFilter(k)}
                style={{
                  flex: 1,
                  minHeight: 40,
                  borderRadius: 12,
                  backgroundColor: active ? "#FFFFFF" : "transparent",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: active ? nurseTheme.colors.primary : nurseTheme.colors.muted,
                  }}
                >
                  {k === "upcoming"
                    ? `${getNurseStr(lang, "staffUpcomingTab")} (${upcoming.length})`
                    : `${getNurseStr(lang, "completedVisits")} (${completed.length})`}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading && visits.length === 0 ? (
          <View style={{ paddingVertical: 40, alignItems: "center" }}>
            <ActivityIndicator size="large" color={nurseTheme.colors.primary} />
          </View>
        ) : list.length === 0 ? (
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              padding: 28,
              alignItems: "center",
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              ...nurseTheme.shadow.card,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "noAssignedVisits")}
            </Text>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {list.map((v) => {
              const earnRupees = v.staff_amount_paise ? Math.round(v.staff_amount_paise / 100) : null;
              return (
                <TouchableOpacity
                  key={v.id}
                  onPress={() => setSelected(v)}
                  style={{
                    backgroundColor: "#FFFFFF",
                    borderRadius: 22,
                    padding: 16,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    gap: 8,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink, flex: 1 }}>
                      {v.patient_name}
                    </Text>
                    <NurseStatusPill status={v.canonical_status || v.status} />
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Clock size={14} color={nurseTheme.colors.muted} />
                    <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
                      {formatFriendlyDate(v.visit_date)} · {v.visit_time}
                    </Text>
                  </View>
                  {v.patient_address ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <MapPin size={14} color={nurseTheme.colors.muted} />
                      <Text numberOfLines={1} style={{ fontSize: 13.5, color: nurseTheme.colors.ink, flex: 1 }}>
                        {v.patient_address}
                      </Text>
                    </View>
                  ) : null}
                  {earnRupees !== null ? (
                    <Text style={{ fontSize: 14, fontWeight: "800", color: nurseTheme.colors.okText }}>
                      {getNurseStr(lang, "staffEarningsLabel")}: ₹{earnRupees}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
