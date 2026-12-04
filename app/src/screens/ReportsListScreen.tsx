import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { ClipboardList, FileText } from "lucide-react-native";
import { fetchVisits, Visit } from "../api";
import { ReportCard } from "../components/Cards";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { SectionHeader } from "../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { downloadAndShareVisitReportPdf } from "../pdfReport";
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
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [pdfNotice, setPdfNotice] = useState("");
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

  async function handlePdf(visitId: number, mode: "download" | "share") {
    if (busyVisitId !== null) return;
    setBusyVisitId(visitId);
    setError("");
    setPdfNotice("");
    try {
      const res = await downloadAndShareVisitReportPdf(token, visitId, mode);
      setPdfNotice(
        mode === "download"
          ? `Visit #${visitId} report PDF (${res.fileName}) is ready.`
          : `Visit #${visitId} report PDF shared.`
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not download report PDF");
    } finally {
      setBusyVisitId(null);
    }
  }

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
        {pdfNotice ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderColor: theme.colors.successBorder,
              borderWidth: 1,
              borderRadius: theme.radii.md,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>{pdfNotice}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : visits.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={24} color={theme.colors.primary} />}
            title="No completed visit reports yet"
            description="Once a nurse completes a home visit, your vitals, notes, and downloadable PDF report will appear here."
          />
        ) : (
          <>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                backgroundColor: theme.colors.primaryTint,
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.primarySoft,
                padding: 12,
                marginBottom: 4,
              }}
            >
              <FileText size={16} color={theme.colors.primary} />
              <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.primaryDark, flex: 1 }}>
                Open any report below to view vitals and download or share the PDF.
              </Text>
            </View>

            {latest ? (
              <>
                <SectionHeader title="Latest Report" />
                <ReportCard
                  visit={latest}
                  pdfBusy={busyVisitId === latest.id}
                  onPress={() => onSelectVisit(latest)}
                  onDownloadPdf={() => handlePdf(latest.id, "download")}
                  onSharePdf={() => handlePdf(latest.id, "share")}
                />
              </>
            ) : null}

            {previous.length > 0 ? (
              <>
                <SectionHeader title={`Previous Reports (${previous.length})`} />
                {previous.map((v) => (
                  <ReportCard
                    key={v.id}
                    visit={v}
                    pdfBusy={busyVisitId === v.id}
                    onPress={() => onSelectVisit(v)}
                    onDownloadPdf={() => handlePdf(v.id, "download")}
                    onSharePdf={() => handlePdf(v.id, "share")}
                  />
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
