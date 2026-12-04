import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Calendar, CheckCircle2 } from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchPatientMe,
  fetchVisits,
  getLocalIsoDate,
  Visit,
} from "../../api";
import { VisitCard } from "../../components/Cards";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

export default function PatientScheduleScreen({
  token,
  patientName,
  onBack,
  onSelectReport,
}: {
  token: string;
  patientName: string;
  onBack: () => void;
  onSelectReport: (v: Visit) => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [plan, setPlan] = useState<ApprovedPlanItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [v, me] = await Promise.all([
        fetchVisits(token),
        fetchPatientMe(token).catch(() => null),
      ]);
      setVisits(v);
      if (me?.id) {
        const plans = await fetchApprovedPlans(token, me.id).catch(() => []);
        setPlan(plans[0] || null);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load schedule");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  const today = getLocalIsoDate();
  const upcoming = visits.filter((v) => v.status !== "COMPLETED" && v.status !== "CANCELLED" && v.visit_date >= today);
  const completed = visits.filter((v) => v.status === "COMPLETED");

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="Care Schedule" patientName={patientName} onBack={onBack} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            <SectionHeader title="Doctor Follow-Up" />
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                ...theme.shadow.card,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 11,
                  backgroundColor: theme.colors.primaryTint,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Calendar size={20} color={theme.colors.primary} strokeWidth={2.2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {plan?.plan?.follow_up?.date || "No follow-up date set"}
                </Text>
                <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 2 }}>
                  Doctor: {plan?.plan?.follow_up?.doctor || "—"}
                </Text>
              </View>
            </View>

            <SectionHeader title={`Upcoming Nurse Visits (${upcoming.length})`} />
            {upcoming.length === 0 ? (
              <EmptyState
                icon={<Calendar size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No upcoming visits"
                description="New scheduled visits will appear here."
              />
            ) : (
              upcoming.map((v) => <VisitCard key={v.id} visit={v} />)
            )}

            <SectionHeader title={`Completed Visits (${completed.length})`} />
            {completed.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={26} color={theme.colors.successText} strokeWidth={2} />}
                title="No completed visits yet"
                description="Completed visits will appear here."
              />
            ) : (
              completed.map((v) => (
                <VisitCard key={v.id} visit={v} onViewReport={() => onSelectReport(v)} />
              ))
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
