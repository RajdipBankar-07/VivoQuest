import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { CalendarDays, ChevronLeft, MapPin } from "lucide-react-native";
import { fetchNurseVisits, NurseVisit } from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import {
  formatShortTime,
  getInitials,
  NurseStatusPill,
  NurseSyncPill,
} from "../../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import {
  getActiveNursePatientIds,
  isVisitActiveForNurse,
  wipeInactivePatientCaches,
} from "../../utils/nurseAccess";

function getLocalTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function TodaysVisitsScreen({
  token,
  lang = "en",
  onBack,
  onSelectVisit,
  onOpenPatientOverview,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onSelectVisit: (v: NurseVisit) => void;
  onOpenPatientOverview: (patientId: number) => void;
}) {
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const data = await fetchNurseVisits(token);
        setVisits(data);
        await wipeInactivePatientCaches(getActiveNursePatientIds(data));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load visits");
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

  const todayIso = getLocalTodayIso();

  // Full schedule: all today's visits + all upcoming non-terminal visits, grouped by day
  const scheduleByDay = useMemo(() => {
    const relevant = visits
      .filter((v) => v.visit_date === todayIso || (v.visit_date > todayIso && isVisitActiveForNurse(v)))
      .sort((a, b) => {
        if (a.visit_date !== b.visit_date) return a.visit_date < b.visit_date ? -1 : 1;
        return a.id - b.id;
      });
    const map = new Map<string, NurseVisit[]>();
    for (const v of relevant) {
      const list = map.get(v.visit_date) || [];
      list.push(v);
      map.set(v.visit_date, list);
    }
    return Array.from(map.entries());
  }, [visits, todayIso]);

  const firstActiveId = useMemo(() => {
    for (const [, list] of scheduleByDay) {
      const found = list.find(isVisitActiveForNurse);
      if (found) return found.id;
    }
    return undefined;
  }, [scheduleByDay]);

  const totalCount = scheduleByDay.reduce((sum, [, list]) => sum + list.length, 0);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
    >
      <NurseSyncPill lang={lang} token={token} />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 }}>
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
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 24,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
            }}
          >
            Schedule
          </Text>
          <Text
            style={{
              fontSize: 14,
              fontFamily: getNurseFont(lang, "regular"),
              color: nurseTheme.colors.muted,
            }}
          >
            {formatFriendlyDate(todayIso, lang)} · {totalCount} {totalCount === 1 ? "visit" : "visits"}
          </Text>
        </View>
      </View>

      <View style={{ height: 10 }} />

      {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

      {loading ? (
        <LoadingState count={3} />
      ) : scheduleByDay.length === 0 ? (
        <EmptyState
          icon={<CalendarDays size={26} color={nurseTheme.colors.primary} strokeWidth={2} />}
          title={getNurseStr(lang, "noVisitsToday")}
          description={getNurseStr(lang, "noVisitsLeftToday")}
        />
      ) : (
        scheduleByDay.map(([dayIso, dayVisits]) => (
          <View key={dayIso} style={{ marginBottom: 18 }}>
            <Text
              style={{
                fontSize: 13.5,
                fontWeight: "700",
                color: dayIso === todayIso ? nurseTheme.colors.primary : nurseTheme.colors.muted,
                marginBottom: 8,
                paddingHorizontal: 4,
              }}
            >
              {dayIso === todayIso
                ? `Today · ${formatFriendlyDate(dayIso, lang)}`
                : formatFriendlyDate(dayIso, lang)}
            </Text>

            {dayVisits.map((v) => {
              const statusUpper = (v.status || "").toUpperCase();
              const isCompleted = statusUpper === "COMPLETED";
              const isNext = firstActiveId === v.id;

              return (
                <View
                  key={v.id}
                  style={{
                    backgroundColor: nurseTheme.colors.surface,
                    borderRadius: nurseTheme.radii.card,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    padding: 16,
                    marginBottom: 12,
                    ...nurseTheme.shadow.card,
                  }}
                >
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
                        fontSize: 18,
                        fontFamily: getNurseFont(lang, "extrabold"),
                        fontWeight: "800",
                        color: nurseTheme.colors.ink,
                      }}
                    >
                      {formatShortTime(v.visit_time)}
                    </Text>
                    <NurseStatusPill status={v.status} isNext={isNext} lang={lang} />
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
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
                        {getInitials(v.patient_name)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 17,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {v.patient_name}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 14,
                          fontFamily: getNurseFont(lang, "regular"),
                          color: nurseTheme.colors.muted,
                          marginTop: 2,
                        }}
                      >
                        {v.template_names && v.template_names.length > 0
                          ? v.template_names.join(" · ")
                          : "Home nursing visit"}
                      </Text>
                    </View>
                  </View>

                  {v.covering_for ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: nurseTheme.colors.lavender,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        marginBottom: 10,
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
                          name: v.covering_for.trim().split(/\s+/)[0],
                        })}
                      </Text>
                    </View>
                  ) : null}
                  {v.covered_by ? (
                    <View
                      style={{
                        alignSelf: "flex-start",
                        backgroundColor: nurseTheme.colors.okBg,
                        borderRadius: 999,
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        marginBottom: 10,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: nurseTheme.colors.okText,
                        }}
                      >
                        {getNurseStr(lang, "coveredBy", { name: v.covered_by })}
                      </Text>
                    </View>
                  ) : null}

                  {v.patient_address ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 14 }}>
                      <MapPin size={15} color={nurseTheme.colors.muted} strokeWidth={2} />
                      <Text
                        numberOfLines={1}
                        style={{
                          flex: 1,
                          fontSize: 14,
                          fontFamily: getNurseFont(lang, "regular"),
                          color: nurseTheme.colors.muted,
                        }}
                      >
                        {v.patient_address}
                      </Text>
                    </View>
                  ) : null}

                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => onOpenPatientOverview(v.patient_id)}
                      style={{
                        flex: 1,
                        minHeight: 48,
                        borderRadius: nurseTheme.radii.control,
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        backgroundColor: nurseTheme.colors.surface,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: nurseTheme.colors.ink,
                        }}
                      >
                        {getNurseStr(lang, "overviewBtn")}
                      </Text>
                    </TouchableOpacity>

                    {!isCompleted ? (
                      <TouchableOpacity
                        onPress={() => onSelectVisit(v)}
                        style={{
                          flex: 1,
                          minHeight: 48,
                          borderRadius: nurseTheme.radii.control,
                          backgroundColor: nurseTheme.colors.primary,
                          alignItems: "center",
                          justifyContent: "center",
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
                          {getNurseStr(lang, "prepareBtn")}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        ))
      )}
    </ScrollView>
  );
}
