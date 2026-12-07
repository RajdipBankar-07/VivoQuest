import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Bell, CheckCircle2, MapPin } from "lucide-react-native";
import { fetchNurseReports, fetchNurseVisits, NurseVisit } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { VivoQuestLogo } from "../components/VivoQuestLogo";
import {
  formatShortTime,
  getInitials,
  NurseStatusPill,
  NurseSyncPill,
} from "../components/nurse/NurseSyncPill";
import { IncomingCoverRequestsCard } from "../components/nurse/IncomingCoverRequestsCard";
import { AppLang, getNurseStr } from "../i18n";
import { useNurseConnectivity } from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { formatFriendlyDate, formatFriendlyDateTime } from "../utils/dateFormat";
import { getCanonicalVisitStatus } from "../utils/visitStatus";
import {
  getActiveNursePatientIds,
  getNurseDisplayFirstName,
  isVisitActiveForNurse,
  wipeInactivePatientCaches,
} from "../utils/nurseAccess";

function getTimeGreeting(lang: AppLang): string {
  const hour = new Date().getHours();
  if (hour < 12) return lang === "mr" ? "शुभ प्रभात" : lang === "hi" ? "सुप्रभात" : "Good morning";
  if (hour < 17) return lang === "mr" ? "शुभ दुपार" : lang === "hi" ? "नमस्ते" : "Good afternoon";
  return lang === "mr" ? "शुभ संध्या" : lang === "hi" ? "शुभ संध्या" : "Good evening";
}

function getLocalIsoOffset(daysOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function TodayScreen({
  token,
  nurseName = "Nurse",
  lang = "en",
  unreadNotifs = 0,
  onSelectVisit,
  onStartReport,
  onOpenPatientOverview,
  onSeeAllVisits,
  onOpenNotifications,
  onOpenNurseChat,
}: {
  token: string;
  nurseName?: string;
  lang?: AppLang;
  unreadNotifs?: number;
  onSelectVisit: (v: NurseVisit) => void;
  onStartReport?: (v: NurseVisit) => void;
  onOpenPatientOverview: (patientId: number) => void;
  onSeeAllVisits: () => void;
  onOpenNotifications: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
}) {
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [reportsToFillCount, setReportsToFillCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const { isOnline, pendingCount, refreshPending } = useNurseConnectivity(token);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [data, toFill] = await Promise.all([
          fetchNurseVisits(token),
          fetchNurseReports(token, "to_fill").catch(() => []),
          refreshPending(),
        ]);
        setVisits(data);
        setReportsToFillCount(toFill.length);
        await wipeInactivePatientCaches(getActiveNursePatientIds(data));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visits");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, refreshPending]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const todayIso = getLocalIsoOffset(0);
  const plus7Iso = getLocalIsoOffset(7);
  const todaysVisits = visits.filter((v) => v.visit_date === todayIso);
  const activeTodays = todaysVisits.filter(isVisitActiveForNurse);
  const doneToday = todaysVisits.filter((v) => (v.status || "").toUpperCase() === "COMPLETED").length;

  const activeAll = visits.filter(isVisitActiveForNurse);
  const nextVisit = activeTodays[0] || activeAll.find((v) => v.visit_date >= todayIso) || activeAll[0] || null;

  const comingUpByDay = useMemo(() => {
    const upcoming7 = activeAll.filter(
      (v) => v.visit_date > todayIso && v.visit_date <= plus7Iso
    );
    const map = new Map<string, NurseVisit[]>();
    for (const v of upcoming7) {
      const list = map.get(v.visit_date) || [];
      list.push(v);
      map.set(v.visit_date, list);
    }
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  }, [activeAll, todayIso, plus7Iso]);

  const firstName = getNurseDisplayFirstName(nurseName);
  const todayLabel = formatFriendlyDate(todayIso, lang);

  let greetingSub = "";
  if (activeTodays.length === 1) {
    greetingSub = "1 visit left today. Your records are up to date.";
  } else if (activeTodays.length > 1) {
    greetingSub = getNurseStr(lang, "visitsLeftToday", { count: activeTodays.length });
  } else if (nextVisit && nextVisit.visit_date > todayIso) {
    greetingSub = `All done for today. Next: ${formatFriendlyDateTime(
      nextVisit.visit_date,
      nextVisit.visit_time,
      lang
    )}`;
  } else {
    greetingSub = getNurseStr(lang, "noVisitsLeftToday");
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
    >
      <NurseSyncPill lang={lang} token={token} pendingCount={pendingCount} isOffline={!isOnline} />

      {/* Top brand + bell header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 16,
        }}
      >
        <VivoQuestLogo size={32} showWordmark />
        <TouchableOpacity
          onPress={onOpenNotifications}
          accessibilityLabel={getNurseStr(lang, "notifications")}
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
          <Bell size={20} color={nurseTheme.colors.ink} strokeWidth={2.1} />
          {unreadNotifs > 0 ? (
            <View
              style={{
                position: "absolute",
                top: 8,
                right: 8,
                minWidth: 16,
                height: 16,
                borderRadius: 8,
                backgroundColor: nurseTheme.colors.badText,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 3,
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>
                {unreadNotifs > 9 ? "9+" : unreadNotifs}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Greeting row */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: nurseTheme.colors.lavender,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              fontSize: 16,
              fontFamily: getNurseFont(lang, "bold"),
              fontWeight: "700",
              color: nurseTheme.colors.primary,
            }}
          >
            {getInitials(firstName)}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 13.5,
              fontFamily: getNurseFont(lang, "medium"),
              color: nurseTheme.colors.muted,
            }}
          >
            {todayLabel}
          </Text>
          <Text
            style={{
              fontSize: 23,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
              letterSpacing: -0.3,
            }}
          >
            {getTimeGreeting(lang)}, {firstName}
          </Text>
        </View>
      </View>

      <Text
        style={{
          fontSize: 15,
          fontFamily: getNurseFont(lang, "regular"),
          color: nurseTheme.colors.muted,
          marginBottom: 18,
          lineHeight: 21,
        }}
      >
        {greetingSub}
      </Text>

      {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

      {loading ? (
        <LoadingState count={3} />
      ) : (
        <>
          <IncomingCoverRequestsCard
            token={token}
            lang={lang}
            onAccepted={() => load(true)}
            onOpenNurseChat={onOpenNurseChat}
          />

          {/* Hero Next Visit Card */}
          {nextVisit ? (
            <View
              style={{
                backgroundColor: nurseTheme.colors.primary,
                borderRadius: nurseTheme.radii.hero,
                padding: 20,
                marginBottom: 16,
                overflow: "hidden",
                ...nurseTheme.shadow.hero,
              }}
            >
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  top: -36,
                  right: -36,
                  width: 150,
                  height: 150,
                  borderRadius: 75,
                  backgroundColor: "rgba(255,255,255,0.08)",
                }}
              />
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontFamily: getNurseFont(lang, "bold"),
                    fontWeight: "700",
                    letterSpacing: 1.1,
                    color: "rgba(255,255,255,0.86)",
                  }}
                >
                  {getNurseStr(lang, "nextVisitEyebrow")} ·{" "}
                  {nextVisit.visit_date === todayIso
                    ? "TODAY"
                    : formatFriendlyDate(nextVisit.visit_date, lang).toUpperCase()}
                </Text>
                <View
                  style={{
                    backgroundColor: "rgba(255,255,255,0.2)",
                    borderRadius: nurseTheme.radii.pill,
                    paddingHorizontal: 12,
                    paddingVertical: 5,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: "#FFFFFF",
                    }}
                  >
                    {formatShortTime(nextVisit.visit_time)}
                  </Text>
                </View>
              </View>

              <Text
                style={{
                  fontSize: 24,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: "#FFFFFF",
                  marginBottom: 4,
                }}
              >
                {nextVisit.patient_name}
              </Text>

              <Text
                style={{
                  fontSize: 15,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: "rgba(255,255,255,0.9)",
                  marginBottom: 10,
                }}
              >
                {nextVisit.template_names && nextVisit.template_names.length > 0
                  ? nextVisit.template_names.join(" · ")
                  : "Home nursing visit"}
              </Text>

              {nextVisit.patient_address ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 16 }}>
                  <MapPin size={15} color="rgba(255,255,255,0.9)" strokeWidth={2.2} />
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontSize: 14,
                      fontFamily: getNurseFont(lang, "medium"),
                      color: "rgba(255,255,255,0.9)",
                    }}
                  >
                    {nextVisit.patient_address}
                  </Text>
                </View>
              ) : (
                <View style={{ height: 8 }} />
              )}

              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  onPress={() => onSelectVisit(nextVisit)}
                  style={{
                    flex: 1,
                    backgroundColor: "#FFFFFF",
                    borderRadius: nurseTheme.radii.control,
                    minHeight: 48,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 12,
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
                    {getNurseStr(lang, "prepareVisit")}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onOpenPatientOverview(nextVisit.patient_id)}
                  style={{
                    flex: 1,
                    backgroundColor: "rgba(255,255,255,0.16)",
                    borderWidth: 1,
                    borderColor: "rgba(255,255,255,0.5)",
                    borderRadius: nurseTheme.radii.control,
                    minHeight: 48,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 12,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 15,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: "#FFFFFF",
                    }}
                  >
                    {getNurseStr(lang, "patientOverview")}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <EmptyState
              icon={<CheckCircle2 size={28} color={nurseTheme.colors.okText} strokeWidth={2} />}
              title={getNurseStr(lang, "noVisitsLeftToday")}
              description={getNurseStr(lang, "noVisitsToday")}
            />
          )}

          {/* 3 Stat Cards */}
          <View style={{ flexDirection: "row", gap: 10, marginBottom: 20 }}>
            <TouchableOpacity
              onPress={onSeeAllVisits}
              accessibilityLabel={getNurseStr(lang, "visitsDone")}
              style={{
                flex: 1,
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 14,
                minHeight: 84,
                ...nurseTheme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "baseline" }}>
                <Text
                  style={{
                    fontSize: 26,
                    fontFamily: getNurseFont(lang, "extrabold"),
                    fontWeight: "800",
                    color: nurseTheme.colors.ink,
                  }}
                >
                  {doneToday}
                </Text>
                <Text
                  style={{
                    fontSize: 15,
                    fontFamily: getNurseFont(lang, "semibold"),
                    color: nurseTheme.colors.muted,
                    marginLeft: 2,
                  }}
                >
                  /{todaysVisits.length}
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 12.5,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.muted,
                  marginTop: 4,
                }}
              >
                {getNurseStr(lang, "visitsDone")}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onSeeAllVisits}
              accessibilityLabel={getNurseStr(lang, "awaitingSync")}
              style={{
                flex: 1,
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 14,
                minHeight: 84,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text
                style={{
                  fontSize: 26,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: pendingCount > 0 ? nurseTheme.colors.warnText : nurseTheme.colors.ink,
                }}
              >
                {pendingCount}
              </Text>
              <Text
                style={{
                  fontSize: 12.5,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.muted,
                  marginTop: 4,
                }}
              >
                {getNurseStr(lang, "awaitingSync")}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={onSeeAllVisits}
              accessibilityLabel={getNurseStr(lang, "reportsToFill")}
              style={{
                flex: 1,
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 14,
                minHeight: 84,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text
                style={{
                  fontSize: 26,
                  fontFamily: getNurseFont(lang, "extrabold"),
                  fontWeight: "800",
                  color: reportsToFillCount > 0 ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                }}
              >
                {reportsToFillCount}
              </Text>
              <Text
                style={{
                  fontSize: 12.5,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.muted,
                  marginTop: 4,
                }}
              >
                {getNurseStr(lang, "reportsToFill")}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Today's Visits Section */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 10,
            }}
          >
            <Text
              style={{
                fontSize: 19,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.ink,
              }}
            >
              {getNurseStr(lang, "todaysVisits")}
            </Text>
            <TouchableOpacity onPress={onSeeAllVisits} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text
                style={{
                  fontSize: 14,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.primary,
                }}
              >
                {getNurseStr(lang, "seeAll")}
              </Text>
            </TouchableOpacity>
          </View>

          {todaysVisits.length === 0 ? (
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 18,
                marginBottom: 18,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text
                style={{
                  fontSize: 15.5,
                  fontFamily: getNurseFont(lang, "medium"),
                  color: nurseTheme.colors.muted,
                }}
              >
                {getNurseStr(lang, "noVisitsToday")}
              </Text>
            </View>
          ) : (
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                paddingHorizontal: 16,
                marginBottom: 20,
                ...nurseTheme.shadow.card,
              }}
            >
              {todaysVisits.map((v, idx) => {
                const isNext = nextVisit?.id === v.id;
                const canStartReport =
                  (v.status === "CONFIRMED" || v.status === "PATIENT_ACCEPTED") &&
                  v.visit_date <= todayIso;
                const subtitleParts = [
                  v.patient_address || "",
                  v.template_names?.[0] || "",
                ].filter(Boolean);

                return (
                  <TouchableOpacity
                    key={v.id}
                    onPress={() => onSelectVisit(v)}
                    style={{
                      paddingVertical: 14,
                      borderTopWidth: idx === 0 ? 0 : 1,
                      borderTopColor: nurseTheme.colors.line,
                      minHeight: 62,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <Text
                        style={{
                          width: 68,
                          fontSize: 13.5,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {formatShortTime(v.visit_time)}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 16,
                            fontFamily: getNurseFont(lang, "bold"),
                            fontWeight: "700",
                            color: nurseTheme.colors.ink,
                          }}
                        >
                          {v.patient_name}
                        </Text>
                        {subtitleParts.length > 0 ? (
                          <Text
                            numberOfLines={1}
                            style={{
                              fontSize: 13.5,
                              fontFamily: getNurseFont(lang, "regular"),
                              color: nurseTheme.colors.muted,
                              marginTop: 2,
                            }}
                          >
                            {subtitleParts.join(" · ")}
                          </Text>
                        ) : null}
                      </View>
                      <NurseStatusPill status={v.status} canonicalStatus={getCanonicalVisitStatus(v)} isNext={isNext} lang={lang} />
                    </View>

                    {canStartReport ? (
                      <TouchableOpacity
                        onPress={() => (onStartReport ? onStartReport(v) : onSelectVisit(v))}
                        style={{
                          marginTop: 10,
                          backgroundColor: nurseTheme.colors.lavender,
                          borderRadius: nurseTheme.radii.control,
                          minHeight: 48,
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
                          {getNurseStr(lang, "startReport")}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {/* Coming up (next 7 days grouped by day) */}
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 10,
            }}
          >
            <Text
              style={{
                fontSize: 19,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.ink,
              }}
            >
              Coming up
            </Text>
            <TouchableOpacity onPress={onSeeAllVisits} style={{ minHeight: 40, justifyContent: "center" }}>
              <Text
                style={{
                  fontSize: 14,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.primary,
                }}
              >
                {getNurseStr(lang, "seeAll")}
              </Text>
            </TouchableOpacity>
          </View>

          {comingUpByDay.length === 0 ? (
            <View
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 18,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 15.5, color: nurseTheme.colors.muted }}>
                No upcoming visits in the next 7 days.
              </Text>
            </View>
          ) : (
            comingUpByDay.map(([dayIso, dayVisits]) => (
              <View key={dayIso} style={{ marginBottom: 12 }}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: nurseTheme.colors.muted,
                    marginBottom: 6,
                    paddingHorizontal: 4,
                  }}
                >
                  {formatFriendlyDate(dayIso, lang)}
                </Text>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    paddingHorizontal: 16,
                    ...nurseTheme.shadow.card,
                  }}
                >
                  {dayVisits.map((v, idx) => (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => onSelectVisit(v)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        paddingVertical: 14,
                        borderTopWidth: idx === 0 ? 0 : 1,
                        borderTopColor: nurseTheme.colors.line,
                        gap: 12,
                        minHeight: 62,
                      }}
                    >
                      <Text
                        style={{
                          width: 68,
                          fontSize: 13.5,
                          fontWeight: "700",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {formatShortTime(v.visit_time)}
                      </Text>
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}
                        >
                          {v.patient_name}
                        </Text>
                        {v.template_names && v.template_names.length > 0 ? (
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginTop: 2 }}
                          >
                            {v.template_names.join(" · ")}
                          </Text>
                        ) : null}
                      </View>
                      <NurseStatusPill status={v.status} canonicalStatus={getCanonicalVisitStatus(v)} lang={lang} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}
