import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Info,
  Pill,
  X,
} from "lucide-react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  fetchPatientMedicineHistory,
  getLocalIsoDate,
  MedicineHistoryDay,
  MedicineHistoryDose,
  MedicineHistoryResponse,
} from "../../api";
import { getPatientHeaderTopPad } from "../../components/PatientAppHeader";
import { theme } from "../../theme";

interface Props {
  token: string;
  patientName?: string;
  lang?: string;
  topInset?: number;
  onBack: () => void;
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function addDaysIso(iso: string, delta: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d + delta);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function getMondayOfWeekIso(todayIso: string, weekOffset = 0): string {
  const [y, m, d] = todayIso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0=Sun, 1=Mon
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(todayIso, diffToMonday + weekOffset * 7);
}

function formatDayShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${DAY_SHORT[dt.getDay()]} ${d} ${MONTH_SHORT[m - 1]}`;
}

function formatWeekRange(monIso: string, sunIso: string): string {
  return `${formatDayShortDate(monIso)} – ${formatDayShortDate(sunIso)}`;
}

function formatMarkedTime(iso: string | null): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function slotRank(slot: string): number {
  const s = slot.trim().toLowerCase();
  if (s === "morning") return 1;
  if (s === "afternoon") return 2;
  if (s === "evening") return 3;
  if (s === "night") return 4;
  if (s === "when needed" || s === "as needed" || s === "prn" || s === "sos") return 5;
  return 6;
}

function slotSectionTitle(slot: string, scheduledTime: string | null): string {
  const s = slot.trim().toLowerCase();
  if (s === "when needed" || s === "as needed" || s === "prn" || s === "sos") {
    return "WHEN NEEDED";
  }
  const upper = slot.trim().toUpperCase();
  return scheduledTime ? `${upper} · ${scheduledTime}` : upper;
}

function isWhenNeededDose(dose: MedicineHistoryDose): boolean {
  const s = dose.slot.trim().toLowerCase();
  return (
    dose.status === "AS_NEEDED" ||
    dose.status === "AS_NEEDED_TAKEN" ||
    s === "when needed" ||
    s === "as needed" ||
    s === "prn" ||
    s === "sos"
  );
}

export default function PatientMedicinesWeekScreen({ token, topInset, onBack }: Props) {
  const topPad = getPatientHeaderTopPad(topInset);
  const todayIso = useMemo(() => getLocalIsoDate(), []);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [history, setHistory] = useState<MedicineHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [headerSize, setHeaderSize] = useState({ width: 0, height: 0 });

  const monIso = useMemo(() => getMondayOfWeekIso(todayIso, weekOffset), [todayIso, weekOffset]);
  const sunIso = useMemo(() => addDaysIso(monIso, 6), [monIso]);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const res = await fetchPatientMedicineHistory(token, monIso, sunIso);
        setHistory(res);
      } catch (e: any) {
        setError(e?.message || "Could not load medicine history");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, monIso, sunIso]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  useEffect(() => {
    if (weekOffset === 0) {
      setSelectedDate(todayIso);
    } else {
      setSelectedDate(monIso);
    }
  }, [weekOffset, monIso, todayIso]);

  const days = history?.days || [];
  const weekTotals = useMemo(() => {
    let taken = 0;
    let expected = 0;
    for (const d of days) {
      taken += d.taken;
      expected += d.expected;
    }
    return { taken, expected };
  }, [days]);

  const pct =
    weekTotals.expected > 0
      ? Math.min(100, Math.round((weekTotals.taken / weekTotals.expected) * 100))
      : 0;

  const selectedDay: MedicineHistoryDay | undefined = useMemo(
    () => days.find((d) => d.date === selectedDate) || days.find((d) => d.date === todayIso) || days[0],
    [days, selectedDate, todayIso]
  );

  const groupedSections = useMemo(() => {
    if (!selectedDay) return [];
    const sorted = [...selectedDay.doses].sort((a, b) => slotRank(a.slot) - slotRank(b.slot));
    const groups: { key: string; title: string; items: MedicineHistoryDose[] }[] = [];
    for (const dose of sorted) {
      const title = slotSectionTitle(dose.slot, dose.scheduled_time);
      const key = isWhenNeededDose(dose) ? "WHEN_NEEDED" : `${dose.slot.toLowerCase()}__${dose.scheduled_time || ""}`;
      const existing = groups.find((g) => g.key === key);
      if (existing) existing.items.push(dose);
      else groups.push({ key, title, items: [dose] });
    }
    return groups;
  }, [selectedDay]);

  const weekTitle =
    weekOffset === 0 ? "This Week" : weekOffset === -1 ? "Last Week" : `${Math.abs(weekOffset)} Weeks Ago`;
  const rangeLabel = formatWeekRange(monIso, sunIso);

  return (
    <View style={styles.root}>
      {/* Purple Gradient Header with Summary Card */}
      <View
        style={[styles.hero, { paddingTop: topPad }]}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          if (width !== headerSize.width || height !== headerSize.height) {
            setHeaderSize({ width, height });
          }
        }}
      >
        {headerSize.width > 0 && headerSize.height > 0 && (
          <Svg
            width={headerSize.width}
            height={headerSize.height}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          >
            <Defs>
              <LinearGradient id="medWeekHeroGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#5B33D6" />
                <Stop offset="1" stopColor="#7C5CFA" />
              </LinearGradient>
            </Defs>
            <Rect
              x="0"
              y="0"
              width={headerSize.width}
              height={headerSize.height}
              fill="url(#medWeekHeroGrad)"
            />
          </Svg>
        )}

        <View style={styles.topNavRow}>
          <TouchableOpacity
            onPress={onBack}
            accessibilityLabel="Back"
            style={styles.backBtn}
            activeOpacity={0.75}
          >
            <ArrowLeft size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>This Week's Medicines</Text>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryRangeUpper}>{rangeLabel.toUpperCase()}</Text>
          <View style={styles.summaryCountRow}>
            <Text style={styles.summaryCountBig}>{weekTotals.taken}</Text>
            <Text style={styles.summaryCountSub}>
              {" "}
              of {weekTotals.expected} doses taken
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${pct}%` }]} />
          </View>
          <View style={styles.streakPill}>
            <Flame size={16} color="#5B33D6" />
            <Text style={styles.streakText}>
              Current streak: {history?.streak ?? 0}{" "}
              {(history?.streak ?? 0) === 1 ? "day" : "days"}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 36 }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={theme.colors.primary} />
        }
        showsVerticalScrollIndicator={false}
      >
        {loading && !history ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
          </View>
        ) : error ? (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity onPress={() => load(false)} style={styles.retryBtn}>
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Week Card */}
            <View style={styles.weekCard}>
              <View style={styles.weekNavRow}>
                <TouchableOpacity
                  onPress={() => setWeekOffset((w) => w - 1)}
                  accessibilityLabel="Previous week"
                  style={styles.weekArrowBtn}
                  activeOpacity={0.7}
                >
                  <ChevronLeft size={18} color="#5B33D6" />
                </TouchableOpacity>

                <View style={styles.weekNavCenter}>
                  <Text style={styles.weekNavTitle}>{weekTitle}</Text>
                  <Text style={styles.weekNavSub}>{rangeLabel}</Text>
                </View>

                <TouchableOpacity
                  onPress={() => setWeekOffset((w) => Math.min(0, w + 1))}
                  disabled={weekOffset >= 0}
                  accessibilityLabel="Next week"
                  style={[styles.weekArrowBtn, weekOffset >= 0 && styles.weekArrowDisabled]}
                  activeOpacity={0.7}
                >
                  <ChevronRight
                    size={18}
                    color={weekOffset >= 0 ? "#B8B2D4" : "#5B33D6"}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.daysGrid}>
                {days.map((d) => {
                  const [yy, mm, dd] = d.date.split("-").map(Number);
                  const dt = new Date(yy, mm - 1, dd);
                  const dowShort = DAY_SHORT[dt.getDay()];
                  const isToday = d.date === todayIso;
                  const isSelected = d.date === selectedDate;
                  const isFuture = d.date > todayIso;
                  const hasMissed = d.doses.some((x) => x.status === "MISSED");
                  const allTaken = !isFuture && d.expected > 0 && d.taken === d.expected;
                  const noDataOnly =
                    d.doses.length > 0 && d.doses.every((x) => x.status === "NO_DATA" || isWhenNeededDose(x));

                  let tileBg = "#FAF9FD";
                  let tileBorder = "#ECE8FA";
                  let labelColor = "#4B476B";

                  if (isToday) {
                    tileBg = "#5B33D6";
                    tileBorder = "#5B33D6";
                    labelColor = "#FFFFFF";
                  } else if (isSelected) {
                    tileBg = "#F3F0FF";
                    tileBorder = "#5B33D6";
                    labelColor = "#5B33D6";
                  }

                  return (
                    <TouchableOpacity
                      key={d.date}
                      onPress={() => setSelectedDate(d.date)}
                      activeOpacity={0.75}
                      style={[
                        styles.dayTile,
                        { backgroundColor: tileBg, borderColor: tileBorder },
                      ]}
                    >
                      <Text style={[styles.dayTileDow, { color: labelColor }]}>{dowShort}</Text>

                      {isToday ? (
                        <Text style={styles.todayRatioText}>
                          {d.taken}/{d.expected}
                        </Text>
                      ) : allTaken ? (
                        <View style={styles.iconCircleGreen}>
                          <Check size={13} color="#FFFFFF" strokeWidth={3} />
                        </View>
                      ) : hasMissed ? (
                        <View style={styles.iconCircleRed}>
                          <X size={13} color="#DC2626" strokeWidth={2.5} />
                        </View>
                      ) : isFuture || noDataOnly || d.expected === 0 ? (
                        <View style={styles.dotUpcoming} />
                      ) : (
                        <View style={styles.dotUpcoming} />
                      )}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Legend row */}
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View style={[styles.legendIconCircle, { backgroundColor: "#FDE8E6" }]}>
                    <X size={10} color="#DC2626" strokeWidth={2.5} />
                  </View>
                  <Text style={styles.legendText}>Missed</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={styles.legendDot} />
                  <Text style={styles.legendText}>Coming up</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendIconCircle, { backgroundColor: "#15803D" }]}>
                    <Check size={10} color="#FFFFFF" strokeWidth={3} />
                  </View>
                  <Text style={styles.legendText}>All taken</Text>
                </View>
              </View>
            </View>

            {/* Selected Day Section */}
            {selectedDay && (
              <View style={styles.selectedSection}>
                <View style={styles.selectedHeaderRow}>
                  <Text style={styles.selectedDateTitle}>{formatDayShortDate(selectedDay.date)}</Text>
                  {selectedDay.date === todayIso && (
                    <View style={styles.todayBadge}>
                      <Text style={styles.todayBadgeText}>Today</Text>
                    </View>
                  )}
                </View>

                {groupedSections.length === 0 ? (
                  <View style={styles.emptyCard}>
                    <Text style={styles.emptyText}>No medicines scheduled for this day.</Text>
                  </View>
                ) : (
                  groupedSections.map((group) => (
                    <View key={group.key} style={styles.groupWrap}>
                      <Text style={styles.groupHeader}>{group.title}</Text>
                      {group.items.map((dose, idx) => {
                        const whenNeeded = isWhenNeededDose(dose);
                        const markedTime = formatMarkedTime(dose.taken_at);
                        const slotCap = dose.slot.charAt(0).toUpperCase() + dose.slot.slice(1);
                        const subtitle = whenNeeded
                          ? "When needed"
                          : dose.scheduled_time
                            ? `${slotCap} · ${dose.scheduled_time}`
                            : slotCap;

                        let pillBg = "#FEF3C7";
                        let pillColor = "#92400E";
                        let pillText = "Upcoming";

                        if (dose.status === "TAKEN") {
                          if (dose.taken_late) {
                            pillBg = "#FEF3C7";
                            pillColor = "#92400E";
                            pillText = "Taken late";
                          } else {
                            pillBg = "#E6F6EC";
                            pillColor = "#14693A";
                            pillText = "Taken";
                          }
                        } else if (dose.status === "MISSED") {
                          pillBg = "#FDE8E6";
                          pillColor = "#A31F18";
                          pillText = "Missed";
                        } else if (dose.status === "AS_NEEDED_TAKEN") {
                          pillBg = "#E6F6EC";
                          pillColor = "#14693A";
                          pillText = "Taken";
                        } else if (dose.status === "AS_NEEDED") {
                          pillBg = "#EDE7FF";
                          pillColor = "#5B33D6";
                          pillText = "As needed";
                        } else if (dose.status === "NO_DATA") {
                          pillBg = "#F1F0F7";
                          pillColor = "#6B6687";
                          pillText = "Not tracked";
                        }

                        const showAvailableHint =
                          dose.status === "UPCOMING" &&
                          selectedDay.date === todayIso &&
                          !!dose.scheduled_time &&
                          slotRank(dose.slot) >= 2;

                        return (
                          <View
                            key={`${dose.medicine}_${dose.slot}_${idx}`}
                            style={styles.doseCard}
                          >
                            <View style={styles.doseIconBox}>
                              <Pill size={20} color="#5B33D6" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.doseName}>{dose.medicine}</Text>
                              <Text style={styles.doseSub}>{subtitle}</Text>
                              {(dose.status === "TAKEN" || dose.status === "AS_NEEDED_TAKEN") &&
                                !!markedTime && (
                                  <Text
                                    style={[
                                      styles.markedText,
                                      dose.taken_late && { color: "#B45309" },
                                    ]}
                                  >
                                    {dose.taken_late
                                      ? `Taken late · Marked at ${markedTime}`
                                      : `Marked at ${markedTime}`}
                                  </Text>
                                )}
                              {showAvailableHint && (
                                <Text style={styles.availableHint}>
                                  Available from {dose.scheduled_time}
                                </Text>
                              )}
                            </View>
                            <View style={[styles.statusPill, { backgroundColor: pillBg }]}>
                              <Text style={[styles.statusPillText, { color: pillColor }]}>
                                {pillText}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  ))
                )}
              </View>
            )}

            {/* Bottom info banner */}
            <View style={styles.infoBanner}>
              <Info
                size={18}
                color="#5B33D6"
                style={{ marginTop: 1 }}
              />
              <Text style={styles.infoBannerText}>
                Mark a medicine as taken from Today's Care or My Plan. It will show here on the day
                you marked it.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#F5F3FF",
  },
  hero: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: "hidden",
  },
  topNavRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    gap: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  summaryCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 18,
    shadowColor: "#1E1147",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  summaryRangeUpper: {
    fontSize: 11,
    fontWeight: "700",
    color: "#5B33D6",
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  summaryCountRow: {
    flexDirection: "row",
    alignItems: "baseline",
    marginBottom: 10,
  },
  summaryCountBig: {
    fontSize: 30,
    fontWeight: "800",
    color: "#5B33D6",
  },
  summaryCountSub: {
    fontSize: 16,
    fontWeight: "600",
    color: "#4B476B",
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#ECE8FA",
    overflow: "hidden",
    marginBottom: 12,
  },
  progressFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: "#5B33D6",
  },
  streakPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F5F3FF",
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 12,
  },
  streakText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#2C2559",
  },
  scrollContent: {
    padding: 16,
    gap: 16,
  },
  loadingWrap: {
    paddingVertical: 48,
    alignItems: "center",
  },
  errorCard: {
    backgroundColor: "#FDE8E6",
    borderRadius: 16,
    padding: 16,
    alignItems: "center",
    gap: 10,
  },
  errorText: {
    fontSize: 14,
    color: "#A31F18",
    textAlign: "center",
  },
  retryBtn: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#A31F18",
  },
  weekCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 16,
    shadowColor: "#1E1147",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  weekNavRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  weekArrowBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F3F0FF",
    alignItems: "center",
    justifyContent: "center",
  },
  weekArrowDisabled: {
    backgroundColor: "#F7F6FC",
  },
  weekNavCenter: {
    alignItems: "center",
  },
  weekNavTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1A1633",
  },
  weekNavSub: {
    fontSize: 12,
    fontWeight: "500",
    color: "#6B6687",
    marginTop: 2,
  },
  daysGrid: {
    flexDirection: "row",
    gap: 6,
  },
  dayTile: {
    flex: 1,
    minHeight: 64,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingHorizontal: 2,
  },
  dayTileDow: {
    fontSize: 12,
    fontWeight: "700",
  },
  todayRatioText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  iconCircleGreen: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#15803D",
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircleRed: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FDE8E6",
    alignItems: "center",
    justifyContent: "center",
  },
  dotUpcoming: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#DCD6F7",
    marginBottom: 4,
  },
  legendRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 18,
    marginTop: 14,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendIconCircle: {
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#DCD6F7",
  },
  legendText: {
    fontSize: 12,
    fontWeight: "500",
    color: "#5C567A",
  },
  selectedSection: {
    gap: 12,
  },
  selectedHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  selectedDateTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#1A1633",
  },
  todayBadge: {
    backgroundColor: "#EDE7FF",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  todayBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#5B33D6",
  },
  groupWrap: {
    gap: 8,
  },
  groupHeader: {
    fontSize: 12,
    fontWeight: "700",
    color: "#6B6687",
    letterSpacing: 0.6,
    marginTop: 2,
  },
  doseCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: "#1E1147",
    shadowOpacity: 0.04,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  doseIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#F3F0FF",
    alignItems: "center",
    justifyContent: "center",
  },
  doseName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#1A1633",
  },
  doseSub: {
    fontSize: 13,
    fontWeight: "500",
    color: "#6B6687",
    marginTop: 2,
  },
  markedText: {
    fontSize: 12,
    fontWeight: "600",
    color: "#15803D",
    marginTop: 3,
  },
  availableHint: {
    fontSize: 12,
    fontWeight: "600",
    color: "#5B33D6",
    marginTop: 3,
  },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: "700",
  },
  emptyCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 20,
    alignItems: "center",
  },
  emptyText: {
    fontSize: 14,
    color: "#6B6687",
  },
  infoBanner: {
    backgroundColor: "#EFEBFD",
    borderRadius: 16,
    padding: 14,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "500",
    color: "#3F3A60",
  },
});
