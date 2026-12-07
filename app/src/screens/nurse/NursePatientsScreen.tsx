import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Lock, Search, Users } from "lucide-react-native";
import {
  fetchNursePatientCheckins,
  fetchNursePatients,
  fetchNurseVisits,
  NursePatient,
  NurseVisit,
  PatientCheckinItem,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { getInitials, NurseStatusPill, NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDateTime } from "../../utils/dateFormat";
import {
  filterActiveNursePatients,
  getActiveNursePatientIds,
  getFriendlyNurseVisitStatusLabel,
  getNextActiveVisitForPatient,
  wipeInactivePatientCaches,
} from "../../utils/nurseAccess";

type PatientFilter = "all" | "today" | "attention";

function getLocalTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function NursePatientsScreen({
  token,
  lang = "en",
  onSelectPatient,
}: {
  token: string;
  lang?: AppLang;
  onSelectPatient: (patient: NursePatient) => void;
}) {
  const [patients, setPatients] = useState<NursePatient[]>([]);
  const [visits, setVisits] = useState<NurseVisit[]>([]);
  const [checkinsByPatient, setCheckinsByPatient] = useState<Record<number, PatientCheckinItem[]>>({});
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<PatientFilter>("all");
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

  const todayIso = getLocalTodayIso();

  const todayPatientIds = useMemo(() => {
    const s = new Set<number>();
    for (const v of visits) {
      if (v.visit_date === todayIso) {
        s.add(v.patient_id);
      }
    }
    return s;
  }, [visits, todayIso]);

  const attentionPatientIds = useMemo(() => {
    const s = new Set<number>();
    for (const p of patients) {
      const checkins = checkinsByPatient[p.id] || [];
      const hasDoctorAlert = checkins.some((c) => c.alert_level === "ADVISE_DOCTOR");
      const hasOutOfRangeVitals = Boolean(
        p.latest_report?.vitals?.some((v) => v.highlight === true)
      );
      if (hasDoctorAlert || hasOutOfRangeVitals) s.add(p.id);
    }
    return s;
  }, [patients, checkinsByPatient]);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (filter === "today" && !todayPatientIds.has(p.id)) return false;
      if (filter === "attention" && !attentionPatientIds.has(p.id)) return false;
      if (!q) return true;
      return (
        (p.name || "").toLowerCase().includes(q) ||
        (p.address || "").toLowerCase().includes(q)
      );
    });
  }, [patients, filter, search, todayPatientIds, attentionPatientIds]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
    >
      <NurseSyncPill lang={lang} token={token} />

      <Text
        style={{
          fontSize: 26,
          fontFamily: getNurseFont(lang, "extrabold"),
          fontWeight: "800",
          color: nurseTheme.colors.ink,
          marginBottom: 14,
        }}
      >
        {getNurseStr(lang, "assignedPatients")}
      </Text>

      {/* Search bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: nurseTheme.radii.control,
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
          placeholder={getNurseStr(lang, "searchPatientsPlaceholder")}
          placeholderTextColor={nurseTheme.colors.muted}
          style={{
            flex: 1,
            fontSize: 16,
            fontFamily: getNurseFont(lang, "regular"),
            color: nurseTheme.colors.ink,
            paddingVertical: 10,
          }}
        />
      </View>

      {/* Segmented filter */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: nurseTheme.colors.lavender,
          borderRadius: nurseTheme.radii.control,
          padding: 4,
          marginBottom: 16,
        }}
      >
        {(
          [
            { key: "all", label: getNurseStr(lang, "filterAll") },
            { key: "today", label: getNurseStr(lang, "filterToday") },
            { key: "attention", label: getNurseStr(lang, "filterNeedsAttention") },
          ] as { key: PatientFilter; label: string }[]
        ).map((tab) => {
          const active = filter === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setFilter(tab.key)}
              style={{
                flex: 1,
                minHeight: 40,
                borderRadius: 10,
                backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 8,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 14,
                  fontFamily: getNurseFont(lang, active ? "bold" : "medium"),
                  fontWeight: active ? "700" : "500",
                  color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                }}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

      {loading ? (
        <LoadingState count={3} />
      ) : filteredPatients.length === 0 ? (
        <EmptyState
          icon={<Users size={26} color={nurseTheme.colors.primary} strokeWidth={2} />}
          title={getNurseStr(lang, "noActivePatients")}
          description="Only patients with active upcoming or in-progress visits are shown here."
        />
      ) : (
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
          {filteredPatients.map((p, idx) => {
            const checkins = checkinsByPatient[p.id] || [];
            const hasDoctorAlert = checkins.some((c) => c.alert_level === "ADVISE_DOCTOR");
            const hasOutOfRangeVitals = Boolean(
              p.latest_report?.vitals?.some((v) => v.highlight === true)
            );
            const nextVisit = getNextActiveVisitForPatient(visits, p.id);
            const metaParts = [
              p.age !== null && p.age !== undefined ? String(p.age) : "",
              p.sex || "",
              p.address || "",
            ].filter(Boolean);

            const isTodayActive = nextVisit?.visit_date === todayIso;
            const statusForPill = hasDoctorAlert
              ? "MISSED"
              : hasOutOfRangeVitals
              ? "PROPOSED"
              : nextVisit?.status || "CONFIRMED";
            const labelOverride = hasDoctorAlert
              ? "Urgent"
              : hasOutOfRangeVitals
              ? "Needs review"
              : isTodayActive
              ? "Today"
              : nextVisit
              ? getFriendlyNurseVisitStatusLabel(nextVisit.status, lang)
              : "Done";

            return (
              <TouchableOpacity
                key={p.id}
                onPress={() => onSelectPatient(p)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  paddingVertical: 14,
                  borderTopWidth: idx === 0 ? 0 : 1,
                  borderTopColor: nurseTheme.colors.line,
                  gap: 12,
                  minHeight: 74,
                }}
              >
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
                    {p.name}
                  </Text>
                  {metaParts.length > 0 ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13.5,
                        fontFamily: getNurseFont(lang, "regular"),
                        color: nurseTheme.colors.muted,
                        marginTop: 2,
                      }}
                    >
                      {metaParts.join(" · ")}
                    </Text>
                  ) : null}
                  {nextVisit ? (
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13.5,
                        fontFamily: getNurseFont(lang, "semibold"),
                        fontWeight: "600",
                        color: nurseTheme.colors.primary,
                        marginTop: 3,
                      }}
                    >
                      Next: {formatFriendlyDateTime(nextVisit.visit_date, nextVisit.visit_time, lang)}
                    </Text>
                  ) : null}
                </View>

                <NurseStatusPill
                  status={statusForPill}
                  labelOverride={labelOverride}
                  lang={lang}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      {!loading && patients.length > 0 ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            marginTop: 14,
          }}
        >
          <Lock size={14} color={nurseTheme.colors.okText} strokeWidth={2.2} />
          <Text
            style={{
              fontSize: 13,
              fontFamily: getNurseFont(lang, "medium"),
              color: nurseTheme.colors.muted,
            }}
          >
            {getNurseStr(lang, "offlineCachedPatients", { count: patients.length })}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
