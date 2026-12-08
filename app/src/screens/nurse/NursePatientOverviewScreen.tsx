import React, { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { AlertTriangle, Check, ChevronLeft, Languages, Navigation } from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchNursePatientCheckins,
  fetchNursePatients,
  fetchNurseVisits,
  fetchVisitPatientLocation,
  NursePatient,
  NurseVisit,
  PatientCheckinItem,
  VisitPatientLocation,
} from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { CheckinHistoryStrip } from "../../components/CheckinHistoryStrip";
import { AddExtraTestModal } from "../../components/nurse/AddExtraTestModal";
import { getInitials, NurseStatusPill, NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { WoundPhotoComparisonCard } from "../../components/nurse/WoundPhotoComparisonCard";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../../utils/dateFormat";
import { isVisitActiveForNurse } from "../../utils/nurseAccess";

function formatVitalsSummary(
  vitals?: { name: string; value: string; unit: string; highlight?: boolean }[]
): string {
  if (!vitals || vitals.length === 0) return "";
  return vitals
    .filter((v) => v.value !== "" && v.value !== null && v.value !== undefined)
    .slice(0, 4)
    .map((v) => `${v.name} ${v.value}${v.unit ? ` ${v.unit}` : ""}`.trim())
    .join(" · ");
}

function getMoodLabel(mood: string, lang: AppLang): string {
  if (mood === "GOOD") return lang === "mr" ? "चांगले" : lang === "hi" ? "अच्छा" : "Good";
  if (mood === "OKAY") return lang === "mr" ? "ठीक" : lang === "hi" ? "ठीक" : "Okay";
  return lang === "mr" ? "बरे नाही" : lang === "hi" ? "ठीक नहीं" : "Not well";
}

export default function NursePatientOverviewScreen({
  token,
  patientId,
  initialPatient,
  lang = "en",
  onBack,
  onPrepareVisit,
}: {
  token: string;
  patientId: number;
  initialPatient?: NursePatient | null;
  lang?: AppLang;
  onBack: () => void;
  onPrepareVisit: (visit: NurseVisit) => void;
}) {
  const [patient, setPatient] = useState<NursePatient | null>(initialPatient || null);
  const [nextVisit, setNextVisit] = useState<NurseVisit | null>(null);
  const [upcomingVisits, setUpcomingVisits] = useState<NurseVisit[]>([]);
  const [patientLocation, setPatientLocation] = useState<VisitPatientLocation | null>(null);
  const [checkins, setCheckins] = useState<PatientCheckinItem[]>([]);
  const [plans, setPlans] = useState<ApprovedPlanItem[]>([]);
  const [showOriginalMap, setShowOriginalMap] = useState<Record<number, boolean>>({});
  const [showExtraTestModal, setShowExtraTestModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [patientsRes, visitsRes, checkinsRes, plansRes] = await Promise.all([
          fetchNursePatients(token),
          fetchNurseVisits(token),
          fetchNursePatientCheckins(token, patientId, 14, lang).catch(() => [] as PatientCheckinItem[]),
          fetchApprovedPlans(token, patientId).catch(() => [] as ApprovedPlanItem[]),
        ]);
        const found = patientsRes.find((p) => p.id === patientId) || initialPatient || null;
        setPatient(found);
        const activeList = visitsRes
          .filter((v) => v.patient_id === patientId && isVisitActiveForNurse(v))
          .sort((a, b) => (a.visit_date !== b.visit_date ? (a.visit_date < b.visit_date ? -1 : 1) : a.id - b.id));
        setUpcomingVisits(activeList);
        const firstNext = activeList[0] || null;
        setNextVisit(firstNext);
        setCheckins(checkinsRes);
        setPlans(plansRes);
        if (firstNext) {
          fetchVisitPatientLocation(token, firstNext.id)
            .then((loc) => setPatientLocation(loc))
            .catch(() => setPatientLocation(null));
        } else {
          setPatientLocation(null);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load patient overview");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, patientId, initialPatient]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const latestCheckin = checkins[0] || null;
  const hasAdviseDoctor = checkins.some((c) => c.alert_level === "ADVISE_DOCTOR");
  const vitalsSummary = formatVitalsSummary(patient?.latest_report?.vitals);
  const latestPlan = plans[0]?.plan;
  const planLines: string[] = [];
  if (latestPlan) {
    for (const m of latestPlan.medicines || []) {
      planLines.push(`${m.name}${m.dose ? ` (${m.dose})` : ""}${m.timing ? ` · ${m.timing}` : ""}`);
    }
    for (const n of latestPlan.nutrition_advice || []) {
      planLines.push(n);
    }
  }

  const metaParts = patient
    ? [
        patient.age !== null && patient.age !== undefined ? String(patient.age) : "",
        patient.sex || "",
        patient.address || "",
      ].filter(Boolean)
    : [];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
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
          {getNurseStr(lang, "patientOverview")}
        </Text>
      </View>

      {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

      {loading && !patient ? (
        <LoadingState count={3} />
      ) : (
        <>
          {/* Identity Card */}
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 18,
              flexDirection: "row",
              alignItems: "center",
              gap: 14,
              marginBottom: 14,
              ...nurseTheme.shadow.card,
            }}
          >
            <View
              style={{
                width: 58,
                height: 58,
                borderRadius: 29,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 20,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: nurseTheme.colors.primary,
                }}
              >
                {getInitials(patient?.name || nextVisit?.patient_name)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  fontSize: 20,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: nurseTheme.colors.ink,
                }}
              >
                {patient?.name || nextVisit?.patient_name || "Patient"}
              </Text>
              {metaParts.length > 0 ? (
                <Text
                  style={{
                    fontSize: 14.5,
                    fontFamily: getNurseFont(lang, "regular"),
                    color: nurseTheme.colors.muted,
                    marginTop: 3,
                    marginBottom: 8,
                  }}
                >
                  {metaParts.join(" · ")}
                </Text>
              ) : null}
              <NurseStatusPill
                status={nextVisit?.status || patient?.next_visit_status || "CONFIRMED"}
                isNext={Boolean(nextVisit)}
                lang={lang}
              />
            </View>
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
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.badText,
                }}
              >
                {getNurseStr(lang, "adviseDoctorBanner")}
              </Text>
            </View>
          ) : null}

          {/* Patient Check-in Card */}
          <Text
            style={{
              fontSize: 18,
              fontFamily: getNurseFont(lang, "bold"),
              fontWeight: "700",
              color: nurseTheme.colors.ink,
              marginBottom: 8,
            }}
          >
            {getNurseStr(lang, "latestCheckin")}
          </Text>
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              marginBottom: 16,
              ...nurseTheme.shadow.card,
            }}
          >
            {latestCheckin ? (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <NurseStatusPill
                    status={
                      latestCheckin.alert_level === "ADVISE_DOCTOR"
                        ? "MISSED"
                        : latestCheckin.mood === "GOOD"
                        ? "DONE"
                        : "PROPOSED"
                    }
                    labelOverride={getMoodLabel(latestCheckin.mood, lang)}
                    lang={lang}
                  />
                  <Text
                    style={{
                      fontSize: 13,
                      fontFamily: getNurseFont(lang, "regular"),
                      color: nurseTheme.colors.muted,
                    }}
                  >
                    {formatFriendlyDate(latestCheckin.checkin_date, lang)}
                  </Text>
                </View>

                {(() => {
                  const orig = (latestCheckin.original_text || latestCheckin.note || "").trim();
                  const trans = (latestCheckin.translated_en || "").trim();
                  const isTranslated = Boolean(trans && trans !== orig);
                  const displayText = isTranslated && !showOriginalMap[latestCheckin.id] ? trans : orig;
                  if (!displayText) return null;
                  return (
                    <>
                      <Text
                        style={{
                          fontSize: 16,
                          fontFamily: getNurseFont(lang, "regular"),
                          color: nurseTheme.colors.ink,
                          lineHeight: 23,
                        }}
                      >
                        {displayText}
                      </Text>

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
                            <Languages size={14} color={nurseTheme.colors.primary} strokeWidth={2.2} />
                            <Text
                              style={{
                                fontSize: 12.5,
                                fontFamily: getNurseFont(lang, "semibold"),
                                fontWeight: "600",
                                color: nurseTheme.colors.primary,
                              }}
                            >
                              {getNurseStr(lang, "autoTranslated")}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() =>
                              setShowOriginalMap((prev) => ({
                                ...prev,
                                [latestCheckin.id]: !prev[latestCheckin.id],
                              }))
                            }
                            style={{ minHeight: 32, justifyContent: "center" }}
                          >
                            <Text
                              style={{
                                fontSize: 13,
                                fontFamily: getNurseFont(lang, "bold"),
                                fontWeight: "700",
                                color: nurseTheme.colors.primary,
                              }}
                            >
                              {showOriginalMap[latestCheckin.id]
                                ? getNurseStr(lang, "showTranslation")
                                : getNurseStr(lang, "showOriginal")}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </>
                  );
                })()}
              </>
            ) : (
              <Text
                style={{
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "regular"),
                  color: nurseTheme.colors.muted,
                }}
              >
                {getNurseStr(lang, "noCheckinsYet")}
              </Text>
            )}
          </View>

          {checkins.length > 0 ? (
            <CheckinHistoryStrip checkins={checkins} lang={lang} />
          ) : null}

          {/* Last Recorded Vitals */}
          <Text
            style={{
              fontSize: 18,
              fontFamily: getNurseFont(lang, "bold"),
              fontWeight: "700",
              color: nurseTheme.colors.ink,
              marginBottom: 8,
            }}
          >
            {getNurseStr(lang, "lastRecordedVitals")}
          </Text>
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              marginBottom: 16,
              ...nurseTheme.shadow.card,
            }}
          >
            {vitalsSummary ? (
              <>
                <Text
                  style={{
                    fontSize: 16,
                    fontFamily: getNurseFont(lang, "bold"),
                    fontWeight: "700",
                    color: nurseTheme.colors.ink,
                  }}
                >
                  {vitalsSummary}
                </Text>
                {patient?.latest_report?.visit_date ? (
                  <Text
                    style={{
                      fontSize: 13.5,
                      fontFamily: getNurseFont(lang, "regular"),
                      color: nurseTheme.colors.muted,
                      marginTop: 4,
                    }}
                  >
                    Recorded {formatFriendlyDate(patient.latest_report.visit_date, lang)}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text
                style={{
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "regular"),
                  color: nurseTheme.colors.muted,
                }}
              >
                {getNurseStr(lang, "noVitalsRecorded")}
              </Text>
            )}
          </View>

          {/* Approved Care Plan */}
          <Text
            style={{
              fontSize: 18,
              fontFamily: getNurseFont(lang, "bold"),
              fontWeight: "700",
              color: nurseTheme.colors.ink,
              marginBottom: 8,
            }}
          >
            {getNurseStr(lang, "carePlanToday")}
          </Text>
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
            {planLines.length === 0 ? (
              <Text
                style={{
                  paddingVertical: 16,
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "regular"),
                  color: nurseTheme.colors.muted,
                }}
              >
                {getNurseStr(lang, "noCarePlan")}
              </Text>
            ) : (
              planLines.map((line, idx) => (
                <View
                  key={`${idx}-${line}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingVertical: 14,
                    borderTopWidth: idx === 0 ? 0 : 1,
                    borderTopColor: nurseTheme.colors.line,
                  }}
                >
                  <Check size={17} color={nurseTheme.colors.primary} strokeWidth={2.4} />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 15.5,
                      fontFamily: getNurseFont(lang, "medium"),
                      color: nurseTheme.colors.ink,
                    }}
                  >
                    {line}
                  </Text>
                </View>
              ))
            )}
          </View>

          {/* Upcoming Visits for this patient */}
          {upcomingVisits.length > 0 ? (
            <>
              <Text
                style={{
                  fontSize: 18,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                  marginBottom: 8,
                }}
              >
                {getNurseStr(lang, "upcomingVisits")} ({upcomingVisits.length})
              </Text>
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
                {upcomingVisits.map((uv, idx) => (
                  <TouchableOpacity
                    key={uv.id}
                    onPress={() => onPrepareVisit(uv)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingVertical: 14,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: nurseTheme.colors.line,
                      minHeight: 54,
                      gap: 10,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        fontSize: 15.5,
                        fontFamily: getNurseFont(lang, "semibold"),
                        fontWeight: "600",
                        color: nurseTheme.colors.ink,
                      }}
                    >
                      {formatFriendlyDateTime(uv.visit_date, uv.visit_time, lang)}
                    </Text>
                    <NurseStatusPill status={uv.status} isNext={idx === 0} lang={lang} />
                  </TouchableOpacity>
                ))}
              </View>
            </>
          ) : null}

          {nextVisit && (patientLocation?.navigate_url || patient?.address) ? (
            <View style={{ marginBottom: 12, gap: 8 }}>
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
                onPress={() => {
                  if (patientLocation?.navigate_url) {
                    Linking.openURL(patientLocation.navigate_url).catch(() => {});
                  } else if (patient?.address) {
                    const url = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                      patient.address
                    )}`;
                    Linking.openURL(url).catch(() => {});
                  }
                }}
                style={{
                  backgroundColor: nurseTheme.colors.lavender,
                  borderRadius: nurseTheme.radii.control,
                  minHeight: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <Navigation size={16} color={nurseTheme.colors.primary} />
                <Text
                  style={{
                    fontSize: 15.5,
                    fontFamily: getNurseFont(lang, "bold"),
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

          <WoundPhotoComparisonCard token={token} patientId={patientId} lang={lang} />

          <TouchableOpacity
            accessibilityLabel={getNurseStr(lang, "addExtraTest")}
            onPress={() => setShowExtraTestModal(true)}
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderWidth: 1,
              borderColor: nurseTheme.colors.primary,
              borderRadius: nurseTheme.radii.control,
              minHeight: 48,
              alignItems: "center",
              justifyContent: "center",
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.primary }}>
              {getNurseStr(lang, "addExtraTest")}
            </Text>
          </TouchableOpacity>

          {nextVisit ? (
            <TouchableOpacity
              onPress={() => onPrepareVisit(nextVisit)}
              style={{
                backgroundColor: nurseTheme.colors.primary,
                borderRadius: nurseTheme.radii.control,
                minHeight: 50,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: "#FFFFFF",
                }}
              >
                {getNurseStr(lang, "prepareVisit")}
              </Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}

      <AddExtraTestModal
        visible={showExtraTestModal}
        token={token}
        visitId={nextVisit?.id ?? null}
        patientId={patientId}
        lang={lang}
        onClose={() => setShowExtraTestModal(false)}
        onSaved={() => load(false)}
      />
    </ScrollView>
  );
}
