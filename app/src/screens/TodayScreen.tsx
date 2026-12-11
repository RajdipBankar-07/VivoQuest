import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  Bell,
  Calendar,
  CheckCircle2,
  FileText,
  Home,
  MapPin,
  WifiOff,
} from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { fetchNurseReports, fetchNurseVisits, NurseVisit } from "../api";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { formatShortTime, getInitials } from "../components/nurse/NurseSyncPill";
import { IncomingCoverRequestsCard } from "../components/nurse/IncomingCoverRequestsCard";
import { AppLang, getNurseStr } from "../i18n";
import { useNurseConnectivity } from "../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../theme";
import { formatFriendlyDate } from "../utils/dateFormat";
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

function parseTimeToMinutes(timeStr: string | null | undefined): number {
  const s = String(timeStr || "").trim().toUpperCase();
  const m = s.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
  if (!m) return 9999;
  let hr = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  const ap = m[3];
  if (ap === "PM" && hr < 12) hr += 12;
  if (ap === "AM" && hr === 12) hr = 0;
  return hr * 60 + min;
}

function formatClockParts(timeStr: string | null | undefined): {
  main: string;
  ampm: string;
  endRange: string;
} {
  const mins = parseTimeToMinutes(timeStr);
  if (mins >= 9999) {
    const raw = formatShortTime(timeStr);
    return { main: raw || "TBD", ampm: "", endRange: "" };
  }
  const fmt = (totalM: number) => {
    const h24 = Math.floor((totalM % 1440) / 60);
    const mn = totalM % 60;
    const ap = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 || 12;
    return { hm: `${h12}:${String(mn).padStart(2, "0")}`, ap };
  };
  const start = fmt(mins);
  const end = fmt(mins + 60);
  return {
    main: start.hm,
    ampm: start.ap,
    endRange: `to ${end.hm} ${end.ap}`,
  };
}

function getVisitTypeSubtitle(v: NurseVisit): string {
  if (v.template_names && v.template_names.length > 0) {
    return v.template_names.join(" · ");
  }
  return "General · Care visit";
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
  onOpenReports,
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
  onOpenReports?: () => void;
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
  const [pendingReportVisitIds, setPendingReportVisitIds] = useState<Set<number>>(new Set());
  const [reportsToFillCount, setReportsToFillCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  const [visitsSectionY, setVisitsSectionY] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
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
        setPendingReportVisitIds(new Set(toFill.map((x) => x.visit_id)));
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

  const todaysVisits = useMemo(
    () =>
      visits
        .filter((v) => v.visit_date === todayIso && (v.status || "").toUpperCase() !== "CANCELLED")
        .sort((a, b) => parseTimeToMinutes(a.visit_time) - parseTimeToMinutes(b.visit_time)),
    [visits, todayIso]
  );

  const activeTodays = useMemo(
    () => todaysVisits.filter(isVisitActiveForNurse),
    [todaysVisits]
  );

  const doneToday = useMemo(
    () => todaysVisits.filter((v) => (v.status || "").toUpperCase() === "COMPLETED").length,
    [todaysVisits]
  );

  const nextTodayVisit = activeTodays[0] || null;
  const activeAll = useMemo(
    () =>
      visits
        .filter(isVisitActiveForNurse)
        .sort((a, b) =>
          a.visit_date !== b.visit_date
            ? a.visit_date < b.visit_date
              ? -1
              : 1
            : parseTimeToMinutes(a.visit_time) - parseTimeToMinutes(b.visit_time)
        ),
    [visits]
  );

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
  const leftCount = activeTodays.length;
  const visitsLeftText =
    leftCount === 1 ? "1 visit left today" : `${leftCount} visits left today`;

  const topPad = Platform.OS === "android" ? (StatusBar.currentHeight || 24) + 10 : 50;
  const visibleTodays = todaysVisits.slice(0, 5);
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1, backgroundColor: "#F5F3FF" }}
      contentContainerStyle={{ paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Sync / Offline banner ONLY when offline or changes waiting */}
      {!isOnline ? (
        <View style={styles.offlineBanner}>
          <WifiOff size={14} color="#92400E" />
          <Text style={styles.offlineBannerText}>Offline · changes will sync later</Text>
        </View>
      ) : pendingCount > 0 ? (
        <View style={styles.syncingBanner}>
          <Text style={styles.syncingBannerText}>Syncing...</Text>
        </View>
      ) : null}

      {/* Purple Gradient Header */}
      <View
        style={[styles.hero, { paddingTop: topPad }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== heroSize.width || height !== heroSize.height) {
            setHeroSize({ width, height });
          }
        }}
      >
        {heroSize.width > 0 && heroSize.height > 0 && (
          <Svg
            width={heroSize.width}
            height={heroSize.height}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="nurseTodayHeroGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#3F1FA8" />
                <Stop offset="1" stopColor="#6D42E8" />
              </LinearGradient>
            </Defs>
            <Rect
              x="0"
              y="0"
              width={heroSize.width}
              height={heroSize.height}
              fill="url(#nurseTodayHeroGrad)"
            />
          </Svg>
        )}

        {/* Top bar: Logo + VivoQuest + Bell */}
        <View style={styles.topRow}>
          <View style={styles.brandRow}>
            <View style={styles.logoTile}>
              <Home size={20} color="#5B33D6" strokeWidth={2.3} />
            </View>
            <Text style={styles.brandTitle}>VivoQuest</Text>
          </View>
          <TouchableOpacity
            onPress={onOpenNotifications}
            accessibilityLabel={getNurseStr(lang, "notifications")}
            style={styles.bellBtn}
            activeOpacity={0.75}
          >
            <Bell size={20} color="#FFFFFF" strokeWidth={2.1} />
            {unreadNotifs > 0 ? (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {unreadNotifs > 9 ? "9+" : unreadNotifs}
                </Text>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Greeting */}
        <View style={styles.greetingRow}>
          <View style={styles.avatarCircle}>
            <Text style={styles.avatarText}>{getInitials(firstName)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dateLabel}>{todayLabel}</Text>
            <Text
              numberOfLines={1}
              style={[styles.greetingTitle, { fontFamily: getNurseFont(lang, "extrabold") }]}
            >
              {getTimeGreeting(lang)}, {firstName}
            </Text>
          </View>
        </View>

        <Text style={styles.visitsLeftText}>{visitsLeftText}</Text>

        {/* White NEXT VISIT · TODAY card inside header */}
        <View style={styles.nextCard}>
          {nextTodayVisit ? (
            <>
              <View style={styles.nextCardTopRow}>
                <Text style={styles.nextCardEyebrow}>NEXT VISIT · TODAY</Text>
                <View style={styles.nextTimeChip}>
                  <Text style={styles.nextTimeChipText}>
                    {formatShortTime(nextTodayVisit.visit_time)}
                  </Text>
                </View>
              </View>

              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.nextPatientName}>
                {nextTodayVisit.patient_name}
              </Text>
              <Text numberOfLines={1} ellipsizeMode="tail" style={styles.nextVisitType}>
                {getVisitTypeSubtitle(nextTodayVisit)}
              </Text>
              <View style={styles.locationRow}>
                <MapPin size={14} color="#6D42E8" />
                <Text numberOfLines={1} ellipsizeMode="tail" style={styles.locationText}>
                  {nextTodayVisit.patient_address || "Home visit"}
                </Text>
              </View>

              <TouchableOpacity
                onPress={() =>
                  onStartReport ? onStartReport(nextTodayVisit) : onSelectVisit(nextTodayVisit)
                }
                style={styles.primaryActionBtn}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryActionText}>Start report</Text>
              </TouchableOpacity>

              <View style={styles.secondaryActionsRow}>
                <TouchableOpacity
                  onPress={() => onSelectVisit(nextTodayVisit)}
                  style={styles.secondaryActionBtn}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryActionText}>Prepare visit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => onOpenPatientOverview(nextTodayVisit.patient_id)}
                  style={styles.secondaryActionBtn}
                  activeOpacity={0.8}
                >
                  <Text style={styles.secondaryActionText}>Patient overview</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <View style={{ paddingVertical: 10, alignItems: "center" }}>
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#1E1540" }}>
                No more visits today
              </Text>
            </View>
          )}
        </View>
      </View>

      {/* Body Content */}
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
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

            {/* ONE Row of THREE Equal Summary Tiles */}
            <View style={styles.summaryRow}>
              <TouchableOpacity
                onPress={() => scrollRef.current?.scrollTo({ y: visitsSectionY, animated: true })}
                activeOpacity={0.8}
                style={[styles.summaryTile, { backgroundColor: "#EFEBFD" }]}
              >
                <View style={styles.summaryIconCircle}>
                  <Calendar size={18} color="#5B33D6" />
                </View>
                <Text numberOfLines={1} style={[styles.summaryBigNum, { color: "#3F1FA8" }]}>
                  {todaysVisits.length}
                </Text>
                <Text numberOfLines={2} style={[styles.summaryLabel, { color: "#4B27B8" }]}>
                  Today's visits
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => scrollRef.current?.scrollTo({ y: visitsSectionY, animated: true })}
                activeOpacity={0.8}
                style={[styles.summaryTile, { backgroundColor: "#E6F6EC" }]}
              >
                <View style={styles.summaryIconCircle}>
                  <CheckCircle2 size={18} color="#14693A" />
                </View>
                <Text numberOfLines={1} style={[styles.summaryBigNum, { color: "#14693A" }]}>
                  {doneToday}
                  <Text style={styles.summaryDenom}> /{todaysVisits.length}</Text>
                </Text>
                <Text numberOfLines={2} style={[styles.summaryLabel, { color: "#14693A" }]}>
                  Visits done
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => (onOpenReports ? onOpenReports() : onSeeAllVisits())}
                activeOpacity={0.8}
                style={[
                  styles.summaryTile,
                  { backgroundColor: reportsToFillCount > 0 ? "#FDE8E6" : "#EFEBFD" },
                ]}
              >
                <View style={styles.summaryIconCircle}>
                  <FileText
                    size={18}
                    color={reportsToFillCount > 0 ? "#B3261E" : "#5B33D6"}
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.summaryBigNum,
                    { color: reportsToFillCount > 0 ? "#B3261E" : "#3F1FA8" },
                  ]}
                >
                  {reportsToFillCount}
                </Text>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.summaryLabel,
                    { color: reportsToFillCount > 0 ? "#B3261E" : "#4B27B8" },
                  ]}
                >
                  Reports to fill
                </Text>
              </TouchableOpacity>
            </View>

            {/* Today's visits */}
            <View
              onLayout={(e) => setVisitsSectionY(e.nativeEvent.layout.y)}
              style={styles.sectionHeaderRow}
            >
              <Text style={styles.sectionTitle}>Today's visits</Text>
              <TouchableOpacity
                onPress={onSeeAllVisits}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
              >
                <Text style={styles.seeAllText}>
                  {todaysVisits.length > 5 ? `See all (${todaysVisits.length})` : "See all"}
                </Text>
              </TouchableOpacity>
            </View>

            {todaysVisits.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>No visits scheduled for today.</Text>
              </View>
            ) : (
              <View style={{ gap: 10, marginBottom: 20 }}>
                {visibleTodays.map((v) => {
                  const isCompleted = (v.status || "").toUpperCase() === "COMPLETED";
                  const isReportPending = isCompleted && pendingReportVisitIds.has(v.id);
                  const isNext = nextTodayVisit?.id === v.id;
                  const clock = formatClockParts(v.visit_time);
                  const visitMins = parseTimeToMinutes(v.visit_time);
                  const diffMins = visitMins - nowMinutes;
                  const showStartsIn = isNext && diffMins > 0 && diffMins <= 60;

                  let tagText = "Later";
                  let tagBg = "#F1EFF8";
                  let tagColor = "#5B5478";
                  if (isReportPending) {
                    tagText = "Report pending";
                    tagBg = "#FDE8E6";
                    tagColor = "#B3261E";
                  } else if (isCompleted) {
                    tagText = "Done";
                    tagBg = "#E6F6EC";
                    tagColor = "#14693A";
                  } else if (isNext) {
                    tagText = "Next";
                    tagBg = "#EDE7FF";
                    tagColor = "#4B27B8";
                  }

                  return (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => onSelectVisit(v)}
                      activeOpacity={0.8}
                      style={[
                        styles.visitCard,
                        isNext ? styles.visitCardNext : styles.visitCardNormal,
                      ]}
                    >
                      <View
                        style={[
                          styles.timeBlock,
                          isNext ? styles.timeBlockNext : styles.timeBlockNormal,
                        ]}
                      >
                        {showStartsIn ? (
                          <>
                            <Text style={[styles.timeBlockSub, { color: "#FFFFFF" }]}>
                              Starts in
                            </Text>
                            <Text style={[styles.timeBlockMain, { color: "#FFFFFF" }]}>
                              {diffMins} min
                            </Text>
                          </>
                        ) : (
                          <>
                            <Text
                              style={[
                                styles.timeBlockMain,
                                { color: isNext ? "#FFFFFF" : "#3F1FA8" },
                              ]}
                            >
                              {clock.main}
                            </Text>
                            {!!clock.endRange && (
                              <Text
                                style={[
                                  styles.timeBlockSub,
                                  { color: isNext ? "#EDE7FF" : "#5B5478" },
                                ]}
                              >
                                {clock.endRange}
                              </Text>
                            )}
                          </>
                        )}
                      </View>

                      <View style={{ flex: 1 }}>
                        <View style={styles.visitCardTopRow}>
                          <Text
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            style={styles.visitPatientName}
                          >
                            {v.patient_name}
                          </Text>
                          <View style={[styles.statusTag, { backgroundColor: tagBg }]}>
                            <Text style={[styles.statusTagText, { color: tagColor }]}>
                              {tagText}
                            </Text>
                          </View>
                        </View>
                        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitSub}>
                          {getVisitTypeSubtitle(v)}
                        </Text>
                        <View style={styles.locationRowCompact}>
                          <MapPin size={12.5} color="#6D42E8" />
                          <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitLocText}>
                            {v.patient_address || "Home visit"}
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {/* Coming up */}
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Coming up</Text>
              <TouchableOpacity
                onPress={onSeeAllVisits}
                style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 4 }}
              >
                <Text style={styles.seeAllText}>See all</Text>
              </TouchableOpacity>
            </View>

            {comingUpByDay.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>No upcoming visits in the next 7 days.</Text>
              </View>
            ) : (
              comingUpByDay.map(([dayIso, dayVisits]) => (
                <View key={dayIso} style={{ marginBottom: 14 }}>
                  <Text style={styles.dayGroupLabel}>
                    {formatFriendlyDate(dayIso, lang).toUpperCase()}
                  </Text>
                  <View style={{ gap: 10 }}>
                    {dayVisits.map((v) => {
                      const clock = formatClockParts(v.visit_time);
                      const st = (v.status || "").toUpperCase();
                      const isConfirmed =
                        st === "CONFIRMED" || st === "PATIENT_ACCEPTED" || st === "IN_PROGRESS";
                      return (
                        <TouchableOpacity
                          key={v.id}
                          onPress={() => onSelectVisit(v)}
                          activeOpacity={0.8}
                          style={styles.comingCard}
                        >
                          <View style={styles.comingTimeBlock}>
                            <Text style={styles.comingTimeMain}>{clock.main}</Text>
                            {!!clock.ampm && (
                              <Text style={styles.comingTimeAp}>{clock.ampm}</Text>
                            )}
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text
                              numberOfLines={1}
                              ellipsizeMode="tail"
                              style={styles.visitPatientName}
                            >
                              {v.patient_name}
                            </Text>
                            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.visitSub}>
                              {getVisitTypeSubtitle(v)}
                            </Text>
                            <View
                              style={[
                                styles.comingStatusPill,
                                {
                                  backgroundColor: isConfirmed ? "#E6F6EC" : "#FEF3C7",
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.comingStatusText,
                                  { color: isConfirmed ? "#14693A" : "#92400E" },
                                ]}
                              >
                                {isConfirmed ? "Confirmed" : "Waiting for patient"}
                              </Text>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  offlineBannerText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#92400E",
  },
  syncingBanner: {
    backgroundColor: "#EDE7FF",
    paddingHorizontal: 14,
    paddingVertical: 7,
    alignItems: "center",
  },
  syncingBannerText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: "hidden",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  logoTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  bellBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  bellBadge: {
    position: "absolute",
    top: 4,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#EF4444",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 3,
  },
  bellBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "700",
  },
  greetingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 8,
  },
  avatarCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  dateLabel: {
    fontSize: 12.5,
    fontWeight: "500",
    color: "rgba(255,255,255,0.85)",
  },
  greetingTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  visitsLeftText: {
    fontSize: 14,
    fontWeight: "600",
    color: "rgba(255,255,255,0.92)",
    marginBottom: 14,
  },
  nextCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    padding: 18,
    shadowColor: "#1E1147",
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 4,
  },
  nextCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  nextCardEyebrow: {
    fontSize: 11.5,
    fontWeight: "800",
    color: "#6D42E8",
    letterSpacing: 0.6,
  },
  nextTimeChip: {
    backgroundColor: "#EDE7FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  nextTimeChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#4B27B8",
  },
  nextPatientName: {
    fontSize: 20,
    fontWeight: "800",
    color: "#1E1540",
    marginBottom: 2,
  },
  nextVisitType: {
    fontSize: 13.5,
    fontWeight: "500",
    color: "#5B5478",
    marginBottom: 4,
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginBottom: 14,
  },
  locationText: {
    flex: 1,
    fontSize: 13,
    color: "#5B5478",
  },
  primaryActionBtn: {
    minHeight: 48,
    borderRadius: 16,
    backgroundColor: "#5B33D6",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  primaryActionText: {
    fontSize: 15.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  secondaryActionsRow: {
    flexDirection: "row",
    gap: 10,
  },
  secondaryActionBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E5DEFF",
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  secondaryActionText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#4B27B8",
  },
  summaryRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 18,
  },
  summaryTile: {
    flex: 1,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  summaryIconCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  summaryBigNum: {
    fontSize: 24,
    fontWeight: "800",
    marginBottom: 3,
  },
  summaryDenom: {
    fontSize: 14,
    fontWeight: "700",
  },
  summaryLabel: {
    fontSize: 11.5,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 15,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: "#1E1540",
  },
  seeAllText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#5B33D6",
  },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 18,
    marginBottom: 18,
  },
  emptyText: {
    fontSize: 14.5,
    color: "#5B5478",
  },
  visitCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  visitCardNext: {
    borderWidth: 1.5,
    borderColor: "#5B33D6",
  },
  visitCardNormal: {
    borderWidth: 1,
    borderColor: "#ECE8FA",
  },
  timeBlock: {
    width: 72,
    minHeight: 64,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  timeBlockNext: {
    backgroundColor: "#5B33D6",
  },
  timeBlockNormal: {
    backgroundColor: "#EFEBFD",
  },
  timeBlockMain: {
    fontSize: 15.5,
    fontWeight: "800",
  },
  timeBlockSub: {
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 2,
    textAlign: "center",
  },
  visitCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  visitPatientName: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: "#1E1540",
  },
  statusTag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusTagText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  visitSub: {
    fontSize: 13,
    color: "#5B5478",
    marginTop: 2,
  },
  locationRowCompact: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 3,
  },
  visitLocText: {
    flex: 1,
    fontSize: 12.5,
    color: "#5B5478",
  },
  dayGroupLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#5B5478",
    letterSpacing: 0.5,
    marginBottom: 6,
    paddingHorizontal: 2,
  },
  comingCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#ECE8FA",
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  comingTimeBlock: {
    width: 66,
    minHeight: 58,
    borderRadius: 16,
    backgroundColor: "#EFEBFD",
    alignItems: "center",
    justifyContent: "center",
  },
  comingTimeMain: {
    fontSize: 15,
    fontWeight: "800",
    color: "#3F1FA8",
  },
  comingTimeAp: {
    fontSize: 11,
    fontWeight: "700",
    color: "#5B5478",
    marginTop: 1,
  },
  comingStatusPill: {
    alignSelf: "flex-start",
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  comingStatusText: {
    fontSize: 11.5,
    fontWeight: "700",
  },
});
