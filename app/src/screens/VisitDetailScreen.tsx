import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronLeft,
  ClipboardList,
  Edit3,
  FileText,
  Languages,
  MapPin,
  Navigation,
} from "lucide-react-native";
import NetInfo from "@react-native-community/netinfo";
import {
  acceptVisit,
  ApprovedPlanItem,
  arriveVisit,
  fetchApprovedPlans,
  fetchNursePatientCheckins,
  fetchNurseReports,
  fetchVisitForm,
  fetchVisitPatientLocation,
  finishVisit,
  NurseReportItem,
  NurseVisit,
  PatientCheckinItem,
  Visit,
  VisitPatientLocation,
} from "../api";
import { enqueuePendingVisitEvent } from "../storage/nurseOffline";
import { ErrorState, LoadingState } from "../components/States";
import { CannotAttendSheet } from "../components/nurse/CannotAttendSheet";
import { ProposeTimeSheet } from "../components/nurse/ProposeTimeSheet";
import {
  getInitials,
  NurseStatusPill,
  NurseSyncPill,
} from "../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr, getStr } from "../i18n";
import { loadVisitDraft } from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../utils/dateFormat";

export default function VisitDetailScreen({
  token,
  visit,
  lang = "en",
  onUpdated,
  onStartForm,
  onViewReport,
  onEditReport,
  onTransferredAway,
  onOpenNurseChat,
  onBack,
}: {
  token: string;
  visit: NurseVisit;
  lang?: AppLang;
  onUpdated: (v: Visit) => void;
  onStartForm: (precheckedSupplies?: string[]) => void;
  onViewReport?: (visit: NurseVisit) => void;
  onEditReport?: (visit: NurseVisit) => void;
  onTransferredAway?: (visitId: number) => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onBack: () => void;
}) {
  const [plans, setPlans] = useState<ApprovedPlanItem[]>([]);
  const [checkins, setCheckins] = useState<PatientCheckinItem[]>([]);
  const [supplies, setSupplies] = useState<string[]>([]);
  const [checkedSupplies, setCheckedSupplies] = useState<string[]>([]);
  const [hasDraft, setHasDraft] = useState(false);
  const [submittedMeta, setSubmittedMeta] = useState<NurseReportItem | null>(null);
  const [patientLocation, setPatientLocation] = useState<VisitPatientLocation | null>(null);
  const [showOriginal, setShowOriginal] = useState(false);
  const [showProposeSheet, setShowProposeSheet] = useState(false);
  const [showCannotAttendSheet, setShowCannotAttendSheet] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<"accept" | "prepare" | "arrive" | "finish" | null>(null);
  const [arrivedAt, setArrivedAt] = useState<string | null>(visit.arrived_at || null);
  const [finishedAt, setFinishedAt] = useState<string | null>(visit.finished_at || null);
  const [elapsedText, setElapsedText] = useState("00:00");
  const [offlineSavedMsg, setOfflineSavedMsg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setArrivedAt(visit.arrived_at || null);
    setFinishedAt(visit.finished_at || null);
  }, [visit.arrived_at, visit.finished_at]);

  useEffect(() => {
    if (!arrivedAt || finishedAt) return;
    const tick = () => {
      const ms = Date.now() - Date.parse(arrivedAt);
      if (Number.isNaN(ms) || ms < 0) return;
      const totalSec = Math.floor(ms / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      setElapsedText(`${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [arrivedAt, finishedAt]);

  async function handleArrive() {
    if (busy) return;
    setError("");
    setOfflineSavedMsg("");
    setBusy("arrive");
    const nowIso = new Date().toISOString();
    try {
      const net = await NetInfo.fetch();
      if (!net.isConnected) {
        await enqueuePendingVisitEvent({ visitId: visit.id, patientId: visit.patient_id, kind: "arrive", clientTime: nowIso });
        setArrivedAt(nowIso);
        setOfflineSavedMsg(getNurseStr(lang, "savedOnDevice"));
        return;
      }
      const res = await arriveVisit(token, visit.id, { client_time: nowIso, offline: false });
      setArrivedAt(res.arrived_at);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark arrival");
    } finally {
      setBusy(null);
    }
  }

  async function handleFinish() {
    if (busy) return;
    setError("");
    setOfflineSavedMsg("");
    setBusy("finish");
    const nowIso = new Date().toISOString();
    try {
      const net = await NetInfo.fetch();
      if (!net.isConnected) {
        await enqueuePendingVisitEvent({ visitId: visit.id, patientId: visit.patient_id, kind: "finish", clientTime: nowIso });
        setFinishedAt(nowIso);
        setOfflineSavedMsg(getNurseStr(lang, "savedOnDevice"));
        return;
      }
      const res = await finishVisit(token, visit.id, { client_time: nowIso, offline: false });
      setFinishedAt(res.finished_at);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark finished");
    } finally {
      setBusy(null);
    }
  }

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [plansRes, checkinsRes, formRes, draft, submittedRes, locRes] = await Promise.all([
          fetchApprovedPlans(token, visit.patient_id).catch(() => [] as ApprovedPlanItem[]),
          fetchNursePatientCheckins(token, visit.patient_id, 14).catch(
            () => [] as PatientCheckinItem[]
          ),
          fetchVisitForm(token, visit.patient_id).catch(() => null),
          loadVisitDraft(visit.patient_id, visit.id),
          visit.status === "COMPLETED"
            ? fetchNurseReports(token, "submitted").catch(() => [] as NurseReportItem[])
            : Promise.resolve([] as NurseReportItem[]),
          visit.status !== "COMPLETED" && visit.status !== "CANCELLED"
            ? fetchVisitPatientLocation(token, visit.id).catch(() => null)
            : Promise.resolve(null),
        ]);
        setPlans(plansRes);
        setCheckins(checkinsRes);
        setSupplies(formRes?.supplies || []);
        setPatientLocation(locRes);
        if (draft) {
          setHasDraft(true);
          if (draft.suppliesChecked?.length) {
            setCheckedSupplies(draft.suppliesChecked);
          }
        } else {
          setHasDraft(false);
        }
        const rep = submittedRes.find((r) => r.visit_id === visit.id) || null;
        setSubmittedMeta(rep);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visit details");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, visit.id, visit.patient_id, visit.status]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const statusUpper = (visit.status || "").toUpperCase().trim();
  const isCompleted = statusUpper === "COMPLETED";
  const isCancelled = statusUpper === "CANCELLED";
  const isUnassigned = statusUpper === "UNASSIGNED";
  const isTerminal = isCompleted || isCancelled || isUnassigned;

  const showAcceptBtn = statusUpper === "PROPOSED";
  // Per state machine & rule 2: PATIENT_ACCEPTED or CONFIRMED shows Prepare + Propose (not Accept Visit)
  const showPrepareBtn = statusUpper === "PATIENT_ACCEPTED" || statusUpper === "CONFIRMED";
  const showProposeBtn = !isTerminal;
  const isInProgress = Boolean(visit.in_progress) || statusUpper === "IN_PROGRESS";
  const showCannotAttendBtn = !isTerminal && !isInProgress;

  function handleOpenNavigation() {
    if (patientLocation?.navigate_url) {
      Linking.openURL(patientLocation.navigate_url).catch(() => {});
      return;
    }
    if (visit.patient_address) {
      const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        visit.patient_address
      )}`;
      Linking.openURL(url).catch(() => {});
    }
  }

  async function handleAccept() {
    if (busy) return;
    setError("");
    setBusy("accept");
    try {
      const updated = await acceptVisit(token, visit.id);
      onUpdated(updated);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept visit");
    } finally {
      setBusy(null);
    }
  }

  async function handlePrepare() {
    if (busy) return;
    setError("");
    if (statusUpper === "PATIENT_ACCEPTED") {
      setBusy("prepare");
      try {
        const updated = await acceptVisit(token, visit.id);
        onUpdated(updated);
        onStartForm(checkedSupplies);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not confirm visit");
      } finally {
        setBusy(null);
      }
      return;
    }
    onStartForm(checkedSupplies);
  }

  const latestPlan = plans[0]?.plan;
  const goals: string[] = [];
  if (latestPlan) {
    for (const m of latestPlan.medicines || []) {
      goals.push(
        `Review ${m.name}${m.dose ? ` (${m.dose})` : ""}${m.timing ? ` · ${m.timing}` : ""}`
      );
    }
    for (const n of latestPlan.nutrition_advice || []) {
      goals.push(n);
    }
    if (latestPlan.follow_up?.date) {
      goals.push(`Follow-up: ${formatFriendlyDate(latestPlan.follow_up.date, lang)}`);
    }
  }

  const latestCheckin = checkins[0] || null;
  const hasAdviseDoctor = checkins.some((c) => c.alert_level === "ADVISE_DOCTOR");

  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        <NurseSyncPill lang={lang} token={token} />

        {/* Header */}
        <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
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
              ...nurseTheme.shadow.card,
            }}
          >
            <ChevronLeft size={22} color={nurseTheme.colors.ink} strokeWidth={2.2} />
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
            {isTerminal ? "Visit details" : getNurseStr(lang, "prepareVisit")}
          </Text>
        </View>

        {/* 5-step progress indicator (Step 1 active when preparing) */}
        {!isTerminal ? (
          <View style={{ flexDirection: "row", gap: 6, marginBottom: 16 }}>
            {[0, 1, 2, 3, 4].map((idx) => (
              <View
                key={idx}
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 3,
                  backgroundColor:
                    idx === 0 ? nurseTheme.colors.primary : nurseTheme.colors.lavender,
                }}
              />
            ))}
          </View>
        ) : null}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {/* Visit Summary Card */}
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            padding: 18,
            marginBottom: 14,
            ...nurseTheme.shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 18,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: nurseTheme.colors.primary,
                }}
              >
                {getInitials(visit.patient_name)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 19,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: nurseTheme.colors.ink,
                }}
              >
                {visit.patient_name}
              </Text>
              <Text
                style={{
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.muted,
                  marginTop: 2,
                }}
              >
                {formatFriendlyDateTime(visit.visit_date, visit.visit_time, lang)}
              </Text>
            </View>
            <NurseStatusPill status={visit.status} lang={lang} />
          </View>

          {visit.covering_for ? (
            <View
              style={{
                alignSelf: "flex-start",
                marginTop: 10,
                backgroundColor: nurseTheme.colors.lavender,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: nurseTheme.colors.primary,
                }}
              >
                {getNurseStr(lang, "coveringFor", {
                  name: visit.covering_for.trim().split(/\s+/)[0],
                })}
              </Text>
            </View>
          ) : null}
          {visit.covered_by ? (
            <View
              style={{
                alignSelf: "flex-start",
                marginTop: 10,
                backgroundColor: nurseTheme.colors.okBg,
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 5,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color: nurseTheme.colors.okText,
                }}
              >
                {getNurseStr(lang, "coveredBy", { name: visit.covered_by })}
              </Text>
            </View>
          ) : null}

          {visit.patient_address ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 12 }}>
              <MapPin size={16} color={nurseTheme.colors.muted} />
              <Text
                style={{
                  flex: 1,
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "regular"),
                  color: nurseTheme.colors.ink,
                }}
              >
                {visit.patient_address}
              </Text>
            </View>
          ) : null}

          {!isTerminal && (patientLocation?.navigate_url || visit.patient_address) ? (
            <View style={{ marginTop: 12, gap: 8 }}>
              {patientLocation?.source === "LIVE" ? (
                <View
                  style={{
                    alignSelf: "flex-start",
                    backgroundColor: nurseTheme.colors.okBg,
                    borderRadius: 999,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: nurseTheme.colors.okText,
                    }}
                  >
                    {getNurseStr(lang, "patientSharingLive")}
                  </Text>
                </View>
              ) : null}
              <TouchableOpacity
                onPress={handleOpenNavigation}
                style={{
                  minHeight: 48,
                  borderRadius: nurseTheme.radii.control,
                  backgroundColor: nurseTheme.colors.lavender,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  paddingHorizontal: 14,
                }}
              >
                <Navigation size={16} color={nurseTheme.colors.primary} />
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: "700",
                    color: nurseTheme.colors.primary,
                  }}
                >
                  {patientLocation?.navigate_url
                    ? getNurseStr(lang, "navigate")
                    : getNurseStr(lang, "openAddressInMaps")}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {visit.change_reason ? (
            <View
              style={{
                marginTop: 10,
                backgroundColor: nurseTheme.colors.warnBg,
                borderRadius: 12,
                padding: 10,
              }}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.warnText,
                }}
              >
                Time change note: {visit.change_reason}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Red Banner for ADVISE_DOCTOR */}
        {hasAdviseDoctor ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.badBg,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.badText,
              padding: 14,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              marginBottom: 14,
            }}
          >
            <AlertTriangle size={20} color={nurseTheme.colors.badText} strokeWidth={2.3} />
            <Text
              style={{
                flex: 1,
                fontSize: 15.5,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.badText,
              }}
            >
              {getNurseStr(lang, "adviseDoctorBanner")}
            </Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={2} />
        ) : (
          <>
            {/* Patient Check-in Card */}
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 16,
                marginBottom: 14,
                ...nurseTheme.shadow.card,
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
                <Text
                  style={{
                    fontSize: 16,
                    fontFamily: getNurseFont(lang, "bold"),
                    fontWeight: "700",
                    color: nurseTheme.colors.ink,
                  }}
                >
                  {getNurseStr(lang, "latestCheckin")}
                </Text>
                {latestCheckin ? (
                  <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                    {formatFriendlyDate(latestCheckin.checkin_date, lang)}
                  </Text>
                ) : null}
              </View>

              {latestCheckin ? (
                (() => {
                  const orig = (latestCheckin.original_text || latestCheckin.note || "").trim();
                  const trans = (latestCheckin.translated_en || "").trim();
                  const isTranslated = Boolean(trans && trans !== orig);
                  const display = isTranslated && !showOriginal ? trans : orig;
                  return (
                    <>
                      {display ? (
                        <Text
                          style={{
                            fontSize: 16,
                            fontFamily: getNurseFont(lang, "regular"),
                            color: nurseTheme.colors.ink,
                            lineHeight: 23,
                          }}
                        >
                          {display}
                        </Text>
                      ) : null}
                      {isTranslated ? (
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            marginTop: 10,
                            paddingTop: 10,
                            borderTopWidth: 1,
                            borderTopColor: nurseTheme.colors.line,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Languages size={14} color={nurseTheme.colors.primary} />
                            <Text
                              style={{
                                fontSize: 13,
                                fontWeight: "600",
                                color: nurseTheme.colors.primary,
                              }}
                            >
                              {getNurseStr(lang, "autoTranslated")}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => setShowOriginal((v) => !v)}
                            style={{ minHeight: 36, justifyContent: "center" }}
                          >
                            <Text
                              style={{
                                fontSize: 14,
                                fontWeight: "700",
                                color: nurseTheme.colors.primary,
                              }}
                            >
                              {showOriginal
                                ? getNurseStr(lang, "showTranslation")
                                : getNurseStr(lang, "showOriginal")}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </>
                  );
                })()
              ) : (
                <Text style={{ fontSize: 15, color: nurseTheme.colors.muted }}>
                  No check-in yet today
                </Text>
              )}
            </View>

            {/* Goals for this visit */}
            <Text
              style={{
                fontSize: 18,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.ink,
                marginBottom: 8,
              }}
            >
              {getNurseStr(lang, "goalsForVisit")}
            </Text>
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                paddingHorizontal: 16,
                marginBottom: 16,
                ...nurseTheme.shadow.card,
              }}
            >
              {goals.length === 0 ? (
                <Text
                  style={{
                    paddingVertical: 16,
                    fontSize: 15.5,
                    color: nurseTheme.colors.muted,
                  }}
                >
                  Standard vitals and clinical observation check.
                </Text>
              ) : (
                goals.map((g, idx) => (
                  <View
                    key={`${idx}-${g}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingVertical: 14,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: nurseTheme.colors.line,
                    }}
                  >
                    <CheckSquare size={18} color={nurseTheme.colors.primary} />
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 16,
                        fontFamily: getNurseFont(lang, "medium"),
                        color: nurseTheme.colors.ink,
                      }}
                    >
                      {g}
                    </Text>
                  </View>
                ))
              )}
            </View>

            {/* Supplies checklist — ONLY shown if template provides supplies */}
            {supplies.length > 0 ? (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 18,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: nurseTheme.colors.ink,
                    }}
                  >
                    {getNurseStr(lang, "suppliesTitle")}
                  </Text>
                  <Text style={{ fontSize: 14, fontWeight: "600", color: nurseTheme.colors.muted }}>
                    {checkedSupplies.length} of {supplies.length} packed
                  </Text>
                </View>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    paddingHorizontal: 16,
                    marginBottom: 18,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  {supplies.map((item, idx) => {
                    const checked = checkedSupplies.includes(item);
                    return (
                      <TouchableOpacity
                        key={item}
                        onPress={() =>
                          setCheckedSupplies((prev) =>
                            checked ? prev.filter((x) => x !== item) : [...prev, item]
                          )
                        }
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 12,
                          paddingVertical: 14,
                          minHeight: 54,
                          borderTopWidth: idx === 0 ? 0 : 1,
                          borderTopColor: nurseTheme.colors.line,
                        }}
                      >
                        <View
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 8,
                            borderWidth: 2,
                            borderColor: checked
                              ? nurseTheme.colors.primary
                              : nurseTheme.colors.line,
                            backgroundColor: checked ? nurseTheme.colors.primary : "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {checked ? <Check size={15} color="#FFFFFF" strokeWidth={2.5} /> : null}
                        </View>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: 16,
                            fontFamily: getNurseFont(lang, "medium"),
                            color: nurseTheme.colors.ink,
                          }}
                        >
                          {item}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
          </>
        )}

        {/* Action Buttons strictly by backend state machine */}
        {!isTerminal && !showAcceptBtn && !finishedAt ? (
          <View style={{ marginBottom: 12, gap: 8 }}>
            {offlineSavedMsg ? (
              <View style={{ backgroundColor: nurseTheme.colors.warnBg, borderRadius: 12, padding: 10 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                  {offlineSavedMsg}
                </Text>
              </View>
            ) : null}
            <TouchableOpacity
              accessibilityLabel={arrivedAt ? getNurseStr(lang, "markFinished") : getNurseStr(lang, "markArrived")}
              disabled={busy !== null}
              onPress={arrivedAt ? handleFinish : handleArrive}
              style={{
                backgroundColor: arrivedAt ? nurseTheme.colors.okText : nurseTheme.colors.accent,
                borderRadius: nurseTheme.radii.control,
                minHeight: 54,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 10,
                opacity: busy !== null ? 0.65 : 1,
              }}
            >
              {busy === "arrive" || busy === "finish" ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : null}
              <Text style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>
                {arrivedAt
                  ? `${getNurseStr(lang, "markFinished")} · ${elapsedText}`
                  : getNurseStr(lang, "markArrived")}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {showAcceptBtn ? (
          <TouchableOpacity
            disabled={busy !== null}
            onPress={handleAccept}
            style={{
              backgroundColor: nurseTheme.colors.primary,
              borderRadius: nurseTheme.radii.control,
              minHeight: 50,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              marginBottom: 10,
              opacity: busy !== null ? 0.6 : 1,
            }}
          >
            {busy === "accept" ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
              {busy === "accept" ? "Accepting..." : getNurseStr(lang, "acceptVisit")}
            </Text>
          </TouchableOpacity>
        ) : null}

        {showPrepareBtn ? (
          <TouchableOpacity
            disabled={busy !== null}
            onPress={handlePrepare}
            style={{
              backgroundColor: nurseTheme.colors.primary,
              borderRadius: nurseTheme.radii.control,
              minHeight: 50,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              marginBottom: 10,
              opacity: busy !== null ? 0.6 : 1,
            }}
          >
            {busy === "prepare" ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <ClipboardList size={18} color="#FFFFFF" />
            )}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
              {hasDraft
                ? "Resume draft report"
                : getNurseStr(lang, "prepareVisit")}
            </Text>
          </TouchableOpacity>
        ) : null}

        {statusUpper === "NURSE_ACCEPTED" ? (
          <View
            style={{
              backgroundColor: nurseTheme.colors.warnBg,
              borderRadius: nurseTheme.radii.control,
              padding: 14,
              marginBottom: 10,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "600", color: nurseTheme.colors.warnText }}>
              Waiting for the patient to confirm this visit time.
            </Text>
          </View>
        ) : null}

        {showProposeBtn ? (
          <TouchableOpacity
            disabled={busy !== null}
            onPress={() => setShowProposeSheet(true)}
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              borderRadius: nurseTheme.radii.control,
              minHeight: 50,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              marginBottom: 10,
            }}
          >
            <CalendarClock size={18} color={nurseTheme.colors.primary} />
            <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
              {getNurseStr(lang, "proposeNewTime")}
            </Text>
          </TouchableOpacity>
        ) : null}

        {showCannotAttendBtn ? (
          <TouchableOpacity
            disabled={busy !== null}
            onPress={() => setShowCannotAttendSheet(true)}
            style={{
              backgroundColor: nurseTheme.colors.badBg,
              borderRadius: nurseTheme.radii.control,
              minHeight: 48,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              marginBottom: 10,
            }}
          >
            <AlertTriangle size={18} color={nurseTheme.colors.badText} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.badText }}>
              {getNurseStr(lang, "cantAttendVisit")}
            </Text>
          </TouchableOpacity>
        ) : null}

        {isCompleted ? (
          <>
            {onViewReport ? (
              <TouchableOpacity
                onPress={() => onViewReport(visit)}
                style={{
                  backgroundColor: nurseTheme.colors.primary,
                  borderRadius: nurseTheme.radii.control,
                  minHeight: 50,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <FileText size={18} color="#FFFFFF" />
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                  {getNurseStr(lang, "viewReport")}
                </Text>
              </TouchableOpacity>
            ) : null}

            {submittedMeta?.can_edit && onEditReport ? (
              <TouchableOpacity
                onPress={() => onEditReport(visit)}
                style={{
                  backgroundColor: nurseTheme.colors.lavender,
                  borderRadius: nurseTheme.radii.control,
                  minHeight: 50,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  marginBottom: 10,
                }}
              >
                <Edit3 size={18} color={nurseTheme.colors.primary} />
                <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  {getNurseStr(lang, "editReport")}
                </Text>
              </TouchableOpacity>
            ) : submittedMeta ? (
              <View
                style={{
                  backgroundColor: nurseTheme.colors.surface,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  borderRadius: nurseTheme.radii.control,
                  padding: 14,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontSize: 15, color: nurseTheme.colors.muted, fontWeight: "600" }}>
                  {getNurseStr(lang, "askAdminToEdit")}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      <ProposeTimeSheet
        visible={showProposeSheet}
        token={token}
        visit={visit}
        lang={lang}
        onClose={() => setShowProposeSheet(false)}
        onProposed={(updated) => onUpdated(updated)}
      />

      <CannotAttendSheet
        visible={showCannotAttendSheet}
        token={token}
        visit={visit}
        lang={lang}
        onClose={() => setShowCannotAttendSheet(false)}
        onRescheduled={(updated) => onUpdated(updated)}
        onCoverSent={() => load(false)}
        onSupportSent={() => load(false)}
        onOpenNurseChat={onOpenNurseChat}
      />
    </View>
  );
}
