import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { fetchVisits, Visit } from "../api";
import { ReportCard } from "../components/Cards";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { SectionHeader } from "../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { theme } from "../theme";

export default function ReportsListScreen({
  token,
  patientName = "Patient",
  onSelectVisit,
  onBack,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName?: string;
  onSelectVisit: (v: Visit) => void;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const all = await fetchVisits(token);
      setVisits(all.filter((v) => v.status === "COMPLETED"));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load reports");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  const latest = visits[0] || null;
  const previous = visits.slice(1);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title={`Medical Reports (${visits.length})`}
        patientName={patientName}
        onBack={onBack}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : visits.length === 0 ? (
          <EmptyState
            icon="📋"
            title="No completed visit reports yet"
            description="Once a nurse completes a home visit, your vitals, notes, and photos will appear here."
          />
        ) : (
          <>
            {latest ? (
              <>
                <SectionHeader title="Latest Report" />
                <ReportCard visit={latest} onPress={() => onSelectVisit(latest)} />
              </>
            ) : null}

            {previous.length > 0 ? (
              <>
                <SectionHeader title={`Previous Reports (${previous.length})`} />
                {previous.map((v) => (
                  <ReportCard key={v.id} visit={v} onPress={() => onSelectVisit(v)} />
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
