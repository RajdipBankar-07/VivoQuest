import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CalendarOff, ChevronLeft, Info } from "lucide-react-native";
import {
  createNurseUnavailability,
  fetchNurseVisits,
  NurseUnavailabilityType,
  NurseVisit,
  VisitCoverOptions,
} from "../../api";
import { CannotAttendSheet } from "../../components/nurse/CannotAttendSheet";
import { ErrorState } from "../../components/States";
import { NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { isVisitActiveForNurse } from "../../utils/nurseAccess";

interface LocalLeaveRequest {
  id: number;
  start_date: string;
  end_date: string;
  type: NurseUnavailabilityType | string;
  reason: string;
  status: string;
  affected_visits: number;
  created_at: string;
}

const LEAVE_TYPES: { key: NurseUnavailabilityType; labelKey: "leaveTypeLeave" | "reasonSick" | "reasonEmergency" | "reasonOther" }[] = [
  { key: "LEAVE", labelKey: "leaveTypeLeave" },
  { key: "SICK", labelKey: "reasonSick" },
  { key: "EMERGENCY", labelKey: "reasonEmergency" },
  { key: "OTHER", labelKey: "reasonOther" },
];

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function isValidDateStr(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s.trim());
}

export default function NurseLeaveScreen({
  token,
  userId,
  lang,
  onBack,
  onSubmitted,
}: {
  token: string;
  userId: number;
  lang: AppLang;
  onBack: () => void;
  onSubmitted?: () => void;
}) {
  const storageKey = `vq_nurse_unavailability_${userId}`;
  const [startDate, setStartDate] = useState(todayIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [leaveType, setLeaveType] = useState<NurseUnavailabilityType>("LEAVE");
  const [reason, setReason] = useState("");
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [requests, setRequests] = useState<LocalLeaveRequest[]>([]);
  const [affectedOptions, setAffectedOptions] = useState<VisitCoverOptions[]>([]);
  const [activeSheetOpts, setActiveSheetOpts] = useState<VisitCoverOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const [vList, stored] = await Promise.all([
          fetchNurseVisits(token).catch(() => [] as NurseVisit[]),
          AsyncStorage.getItem(storageKey).catch(() => null),
        ]);
        setVisits(vList);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) setRequests(parsed);
        }
      } finally {
        setRefreshing(false);
      }
    },
    [token, storageKey]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const overlappingCount = useMemo(() => {
    const s = startDate.trim();
    const e = endDate.trim();
    if (!isValidDateStr(s) || !isValidDateStr(e) || s > e) return 0;
    return visits.filter(
      (v) => isVisitActiveForNurse(v) && v.visit_date >= s && v.visit_date <= e
    ).length;
  }, [visits, startDate, endDate]);

  async function handleSubmit() {
    if (busy) return;
    setError("");
    setSuccessMsg("");
    const s = startDate.trim();
    const e = endDate.trim();
    if (!isValidDateStr(s) || !isValidDateStr(e)) {
      setError("Please enter valid dates in YYYY-MM-DD format.");
      return;
    }
    if (s > e) {
      setError("End date must be on or after start date.");
      return;
    }

    setBusy(true);
    try {
      const startAt = `${s}T00:00:00`;
      const endAt = `${e}T23:59:59`;
      const res = await createNurseUnavailability(token, {
        start_at: startAt,
        end_at: endAt,
        type: leaveType,
        reason: reason.trim(),
      });
      const affectedList = Array.isArray(res.affected_visits) ? res.affected_visits : [];
      setAffectedOptions(affectedList);
      const item: LocalLeaveRequest = {
        id: res.id,
        start_date: s,
        end_date: e,
        type: res.type || leaveType,
        reason: reason.trim(),
        status: res.status || "REQUESTED",
        affected_visits: affectedList.length || overlappingCount,
        created_at: new Date().toISOString(),
      };
      const nextList = [item, ...requests];
      setRequests(nextList);
      await AsyncStorage.setItem(storageKey, JSON.stringify(nextList));
      setReason("");
      setSuccessMsg(getNurseStr(lang, "leaveSubmitted"));
      loadData(false);
      onSubmitted?.();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not submit leave request");
    } finally {
      setBusy(false);
    }
  }

  function statusBadge(status: string): { label: string; bg: string; fg: string } {
    const u = status.toUpperCase();
    if (u === "APPROVED") {
      return {
        label: getNurseStr(lang, "statusApproved"),
        bg: nurseTheme.colors.okBg,
        fg: nurseTheme.colors.okText,
      };
    }
    if (u === "REJECTED") {
      return {
        label: getNurseStr(lang, "statusRejected"),
        bg: nurseTheme.colors.badBg,
        fg: nurseTheme.colors.badText,
      };
    }
    return {
      label: getNurseStr(lang, "statusRequested"),
      bg: nurseTheme.colors.warnBg,
      fg: nurseTheme.colors.warnText,
    };
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />}
    >
      <NurseSyncPill lang={lang} />

      <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 16 }}>
        <TouchableOpacity
          onPress={onBack}
          accessibilityLabel="Back"
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            backgroundColor: nurseTheme.colors.surface,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ChevronLeft size={22} color={nurseTheme.colors.ink} />
        </TouchableOpacity>
        <Text
          style={{
            flex: 1,
            textAlign: "center",
            marginRight: 48,
            fontSize: 19,
            fontFamily: getNurseFont(lang, "bold"),
            fontWeight: "700",
            color: nurseTheme.colors.ink,
          }}
        >
          {getNurseStr(lang, "leaveAndAvailability")}
        </Text>
      </View>

      {/* Plain 48h rule note */}
      <View
        style={{
          backgroundColor: nurseTheme.colors.lavender,
          borderRadius: nurseTheme.radii.card,
          padding: 14,
          flexDirection: "row",
          alignItems: "flex-start",
          gap: 10,
          marginBottom: 14,
        }}
      >
        <Info size={18} color={nurseTheme.colors.primary} style={{ marginTop: 2 }} />
        <Text
          style={{
            flex: 1,
            fontSize: 13.5,
            fontFamily: getNurseFont(lang, "medium"),
            color: nurseTheme.colors.primary,
            lineHeight: 19,
          }}
        >
          {getNurseStr(lang, "leave48hNote")}
        </Text>
      </View>

      {error ? <ErrorState message={error} onRetry={() => setError("")} /> : null}

      {successMsg ? (
        <View
          style={{
            backgroundColor: nurseTheme.colors.okBg,
            borderRadius: nurseTheme.radii.control,
            padding: 12,
            marginBottom: 12,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.okText }}>
            {successMsg}
          </Text>
        </View>
      ) : null}

      {/* Request form */}
      <View
        style={{
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: nurseTheme.radii.card,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          padding: 16,
          marginBottom: 18,
          ...nurseTheme.shadow.card,
        }}
      >
        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 6 }}>
          {getNurseStr(lang, "startDate")}
        </Text>
        <TextInput
          value={startDate}
          onChangeText={setStartDate}
          editable={!busy}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={nurseTheme.colors.muted}
          style={{
            minHeight: 48,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            borderRadius: nurseTheme.radii.control,
            paddingHorizontal: 14,
            fontSize: 15,
            color: nurseTheme.colors.ink,
            marginBottom: 12,
          }}
        />

        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 6 }}>
          {getNurseStr(lang, "endDate")}
        </Text>
        <TextInput
          value={endDate}
          onChangeText={setEndDate}
          editable={!busy}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={nurseTheme.colors.muted}
          style={{
            minHeight: 48,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            borderRadius: nurseTheme.radii.control,
            paddingHorizontal: 14,
            fontSize: 15,
            color: nurseTheme.colors.ink,
            marginBottom: 12,
          }}
        />

        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 8 }}>
          {getNurseStr(lang, "leaveType")}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          {LEAVE_TYPES.map((t) => {
            const active = leaveType === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                disabled={busy}
                onPress={() => setLeaveType(t.key)}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 14,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                  backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: active ? "700" : "600",
                    color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                  }}
                >
                  {getNurseStr(lang, t.labelKey)}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 6 }}>
          {getNurseStr(lang, "leaveReason")}
        </Text>
        <TextInput
          value={reason}
          onChangeText={setReason}
          editable={!busy}
          placeholder={getNurseStr(lang, "noteOptional")}
          placeholderTextColor={nurseTheme.colors.muted}
          multiline
          style={{
            minHeight: 72,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            borderRadius: nurseTheme.radii.control,
            paddingHorizontal: 14,
            paddingVertical: 10,
            fontSize: 15,
            color: nurseTheme.colors.ink,
            textAlignVertical: "top",
            marginBottom: 12,
          }}
        />

        {/* Affected visits preview */}
        <View
          style={{
            backgroundColor: overlappingCount > 0 ? nurseTheme.colors.warnBg : nurseTheme.colors.background,
            borderRadius: 12,
            padding: 12,
            marginBottom: 14,
          }}
        >
          <Text
            style={{
              fontSize: 13.5,
              fontWeight: "600",
              color: overlappingCount > 0 ? nurseTheme.colors.warnText : nurseTheme.colors.muted,
            }}
          >
            {overlappingCount > 0
              ? getNurseStr(lang, "affectedVisitsPreview", { count: overlappingCount })
              : getNurseStr(lang, "affectedVisitsZero")}
          </Text>
        </View>

        <TouchableOpacity
          disabled={busy}
          onPress={handleSubmit}
          style={{
            backgroundColor: nurseTheme.colors.primary,
            borderRadius: nurseTheme.radii.control,
            minHeight: 48,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            opacity: busy ? 0.65 : 1,
          }}
        >
          {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
          <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
            {getNurseStr(lang, "submitLeaveRequest")}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Affected visits returned by server after submit */}
      {affectedOptions.length > 0 ? (
        <View style={{ marginBottom: 18, gap: 10 }}>
          <Text
            style={{
              fontSize: 17,
              fontFamily: getNurseFont(lang, "bold"),
              fontWeight: "700",
              color: nurseTheme.colors.ink,
            }}
          >
            {getNurseStr(lang, "affectedVisitsPreview", { count: affectedOptions.length })}
          </Text>
          {affectedOptions.map((opt) => (
            <View
              key={opt.visit_id}
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 14,
                gap: 8,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {opt.visit_date} · {opt.visit_time}
              </Text>
              <TouchableOpacity
                onPress={() => setActiveSheetOpts(opt)}
                style={{
                  minHeight: 48,
                  borderRadius: nurseTheme.radii.control,
                  backgroundColor: nurseTheme.colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                  {getNurseStr(lang, "findCoverNurse")} / {getNurseStr(lang, "moveToAnotherDay")}
                </Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      ) : null}

      {/* My requests list */}
      <Text
        style={{
          fontSize: 18,
          fontFamily: getNurseFont(lang, "bold"),
          fontWeight: "700",
          color: nurseTheme.colors.ink,
          marginBottom: 10,
        }}
      >
        {getNurseStr(lang, "myLeaveRequests")}
      </Text>

      {requests.length === 0 ? (
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 20,
            alignItems: "center",
            gap: 8,
          }}
        >
          <CalendarOff size={24} color={nurseTheme.colors.muted} />
          <Text style={{ fontSize: 14.5, color: nurseTheme.colors.muted, textAlign: "center" }}>
            {getNurseStr(lang, "noLeaveRequests")}
          </Text>
        </View>
      ) : (
        requests.map((req) => {
          const badge = statusBadge(req.status);
          return (
            <View
              key={`${req.id}-${req.created_at}`}
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 14,
                marginBottom: 10,
                ...nurseTheme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: 15.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  {req.start_date === req.end_date
                    ? req.start_date
                    : `${req.start_date} → ${req.end_date}`}
                </Text>
                <View
                  style={{
                    backgroundColor: badge.bg,
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: badge.fg }}>
                    {badge.label}
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginTop: 4 }}>
                {req.type}
                {req.reason ? ` · ${req.reason}` : ""}
              </Text>
            </View>
          );
        })
      )}

      {activeSheetOpts ? (
        <CannotAttendSheet
          visible={Boolean(activeSheetOpts)}
          token={token}
          visit={
            visits.find((v) => v.id === activeSheetOpts.visit_id) || {
              id: activeSheetOpts.visit_id,
              patient_id: 0,
              patient_name: "",
              nurse_name: "",
              visit_date: activeSheetOpts.visit_date,
              visit_time: activeSheetOpts.visit_time,
              status: "PROPOSED",
              nurse_accepted: true,
              patient_accepted: false,
              change_reason: "",
            }
          }
          initialOptions={activeSheetOpts}
          lang={lang}
          onClose={() => setActiveSheetOpts(null)}
          onRescheduled={() => loadData(false)}
          onCoverSent={() => loadData(false)}
          onSupportSent={() => loadData(false)}
        />
      ) : null}
    </ScrollView>
  );
}
