import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { AlertTriangle, CheckCircle2, Download, FileText } from "lucide-react-native";
import { fetchLatestVisitSummary, LatestVisitSummaryResponse, Visit } from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, STRINGS } from "../../i18n";
import { downloadAndShareVisitReportPdf } from "../../pdfReport";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

export default function PatientLastVisitScreen({
  token,
  patientName,
  lang = "en",
  onBack,
  onViewFullReport,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  onBack: () => void;
  onViewFullReport: (visit: Visit) => void;
}) {
  const [summary, setSummary] = useState<LatestVisitSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfMsg, setPdfMsg] = useState("");
  const [pdfErr, setPdfErr] = useState("");
  const [navBusy, setNavBusy] = useState(false);

  const t = STRINGS[lang];

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setSummary(await fetchLatestVisitSummary(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load last visit summary");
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

  async function handleDownloadPdf() {
    if (!summary?.visit || pdfBusy) return;
    setPdfBusy(true);
    setPdfMsg("");
    setPdfErr("");
    try {
      const res = await downloadAndShareVisitReportPdf(token, summary.visit.visit_id, "download");
      setPdfMsg(res.shared ? "Report PDF ready." : `Saved PDF to ${res.fileName}.`);
    } catch (e: unknown) {
      setPdfErr(e instanceof Error ? e.message : "Could not download report PDF");
    } finally {
      setPdfBusy(false);
    }
  }

  function handleOpenFullReport() {
    if (!summary?.visit || navBusy) return;
    setNavBusy(true);
    onViewFullReport({
      id: summary.visit.visit_id,
      visit_date: summary.visit.visit_date,
      visit_time: summary.visit.visit_time,
      nurse_name: summary.visit.nurse_name || "",
      status: "COMPLETED",
    } as Visit);
  }

  const vitals = summary?.vitals || [];
  const inRangeCount = vitals.filter((v) => !v.out_of_range).length;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={t.tileLastVisit} patientName={patientName} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {loading ? (
          <LoadingState count={4} />
        ) : !summary?.visit ? (
          <EmptyState
            title="No completed visit yet"
            description="Your vitals and visit summary will appear here after your first nurse visit."
          />
        ) : (
          <>
            {/* Visit Header Card */}
            <View
              style={{
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radii.xl,
                padding: 18,
                ...theme.shadow.elevated,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primarySoft }}>
                Visit #{summary.visit.visit_id}
              </Text>
              <Text style={{ fontSize: 20, fontWeight: "700", color: "#FFFFFF", marginTop: 4 }}>
                {formatFriendlyDate(summary.visit.visit_date, lang)} • {summary.visit.visit_time}
              </Text>
              {summary.visit.nurse_name ? (
                <Text style={{ fontSize: 16, color: "#FFFFFF", marginTop: 6 }}>
                  Nurse: {summary.visit.nurse_name}
                </Text>
              ) : null}
            </View>

            {/* One-line summary */}
            {vitals.length > 0 ? (
              <View
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 14,
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {inRangeCount} of {vitals.length} readings are in range
                </Text>
              </View>
            ) : null}

            {/* Vital Cards */}
            {vitals.length === 0 ? (
              <EmptyState title="No vital readings recorded" description="Check back after your next visit." />
            ) : (
              <View style={{ gap: 10 }}>
                {vitals.map((v, idx) => {
                  const isRed = v.out_of_range;
                  return (
                    <View
                      key={`${v.name}-${idx}`}
                      style={{
                        backgroundColor: isRed ? theme.colors.dangerBg : theme.colors.card,
                        borderRadius: theme.radii.lg,
                        borderWidth: isRed ? 1.5 : 1,
                        borderColor: isRed ? theme.colors.dangerBorder : theme.colors.border,
                        padding: 16,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                          {v.name}
                        </Text>
                        <Text style={{ fontSize: 20, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 4 }}>
                          {v.value} {v.unit}
                        </Text>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        {isRed ? (
                          <AlertTriangle size={20} color={theme.colors.dangerText} />
                        ) : (
                          <CheckCircle2 size={20} color={theme.colors.successText} />
                        )}
                        <Text
                          style={{
                            fontSize: 16,
                            fontWeight: "700",
                            color: isRed ? theme.colors.dangerText : theme.colors.successText,
                          }}
                        >
                          {isRed ? t.needsReview : t.inNormalRange}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {/* Action Buttons */}
            <View style={{ gap: 10, marginTop: 4 }}>
              <TouchableOpacity
                accessibilityLabel={t.viewFullReport}
                disabled={navBusy}
                onPress={handleOpenFullReport}
                style={{
                  minHeight: 50,
                  backgroundColor: theme.colors.primary,
                  borderRadius: theme.radii.md,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: navBusy ? 0.65 : 1,
                }}
              >
                {navBusy ? <ActivityIndicator color="#FFFFFF" /> : <FileText size={19} color="#FFFFFF" />}
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>{t.viewFullReport}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityLabel={t.downloadPdf}
                disabled={pdfBusy}
                onPress={handleDownloadPdf}
                style={{
                  minHeight: 50,
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.primary,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  opacity: pdfBusy ? 0.65 : 1,
                }}
              >
                {pdfBusy ? <ActivityIndicator color={theme.colors.primary} /> : <Download size={19} color={theme.colors.primary} />}
                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primary }}>{t.downloadPdf}</Text>
              </TouchableOpacity>

              {pdfMsg ? (
                <Text style={{ fontSize: 16, color: theme.colors.successText, fontWeight: "600" }}>{pdfMsg}</Text>
              ) : null}
              {pdfErr ? (
                <Text style={{ fontSize: 16, color: theme.colors.dangerText, fontWeight: "600" }}>{pdfErr}</Text>
              ) : null}
            </View>

            {/* Non-diagnostic Footer */}
            <Text style={{ fontSize: 16, color: theme.colors.textSecondary, textAlign: "center", marginTop: 6 }}>
              {summary.disclaimer || t.noDiagnosisDisclaimer}
            </Text>
          </>
        )}
      </ScrollView>
    </View>
  );
}
