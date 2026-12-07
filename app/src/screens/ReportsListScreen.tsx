import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ChevronDown, ChevronUp, ClipboardList, Download, FileText, Share2, Trash2 } from "lucide-react-native";
import {
  deletePatientReport,
  fetchPatientReportHistory,
  fetchVisits,
  PatientReportHistoryEntry,
  PatientReportHistoryEpisode,
  Visit,
} from "../api";
import { ReportCard } from "../components/Cards";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { SectionHeader } from "../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { AppLang, getStr, STRINGS } from "../i18n";
import { downloadAndShareVisitReportPdf } from "../pdfReport";
import { theme } from "../theme";
import { formatFriendlyDate } from "../utils/dateFormat";

export default function ReportsListScreen({
  token,
  patientName = "Patient",
  isPatient = false,
  lang = "en",
  onSelectVisit,
  onBack,
  onOpenNotifications,
  onOpenSettings,
}: {
  token: string;
  patientName?: string;
  isPatient?: boolean;
  lang?: AppLang;
  onSelectVisit: (v: Visit) => void;
  onBack?: () => void;
  onOpenNotifications?: () => void;
  onOpenSettings?: () => void;
}) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [episodes, setEpisodes] = useState<PatientReportHistoryEpisode[]>([]);
  const [openEpIds, setOpenEpIds] = useState<Record<number, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<PatientReportHistoryEntry | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyVisitId, setBusyVisitId] = useState<number | null>(null);
  const [pdfNotice, setPdfNotice] = useState("");
  const [error, setError] = useState("");

  const t = STRINGS[lang];

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        if (isPatient) {
          const hist = await fetchPatientReportHistory(token);
          setEpisodes(hist);
          if (hist.length > 0) {
            setOpenEpIds((prev) => (Object.keys(prev).length === 0 ? { [hist[0].episode_id]: true } : prev));
          }
        } else {
          const all = await fetchVisits(token);
          setVisits(all.filter((v) => v.status === "COMPLETED"));
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load reports");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isPatient, token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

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

  async function handleConfirmDelete() {
    if (!confirmDelete || deleting) return;
    setDeleting(true);
    setError("");
    try {
      await deletePatientReport(token, confirmDelete.report_id);
      const removedId = confirmDelete.report_id;
      setEpisodes((prev) =>
        prev.map((ep) => ({
          ...ep,
          reports: ep.reports.filter((r) => r.report_id !== removedId),
        }))
      );
      setConfirmDelete(null);
    } catch (e: unknown) {
      setConfirmDelete(null);
      setError(e instanceof Error ? e.message : "Could not remove report");
    } finally {
      setDeleting(false);
    }
  }

  const totalCount = isPatient
    ? episodes.reduce((acc, ep) => acc + ep.reports.length, 0)
    : visits.length;
  const latest = visits[0] || null;
  const previous = visits.slice(1);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title={`${getStr(lang, "pastReports")} (${totalCount})`}
        patientName={patientName}
        lang={lang}
        onBack={onBack}
        onOpenNotifications={onOpenNotifications}
        onOpenSettings={onOpenSettings}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 12 }}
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
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.successText }}>{pdfNotice}</Text>
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : isPatient ? (
          episodes.length === 0 ? (
            <EmptyState
              icon={<ClipboardList size={24} color={theme.colors.primary} />}
              title={getStr(lang, "pastReports")}
              description={getStr(lang, "pastReportsEmptyDesc")}
            />
          ) : (
            episodes.map((ep) => {
              const isOpen = Boolean(openEpIds[ep.episode_id]);
              const rangeLabel = `${formatFriendlyDate(ep.date_range.from, lang)} – ${formatFriendlyDate(ep.date_range.to, lang)}`;
              return (
                <View
                  key={ep.episode_id}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.xl,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 14,
                    gap: 10,
                  }}
                >
                  <TouchableOpacity
                    accessibilityLabel={`Care period ${rangeLabel}`}
                    onPress={() => setOpenEpIds((p) => ({ ...p, [ep.episode_id]: !p[ep.episode_id] }))}
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, flex: 1 }}>
                      Care period: {rangeLabel} · {ep.visit_count} {ep.visit_count === 1 ? "visit" : "visits"}
                    </Text>
                    {isOpen ? (
                      <ChevronUp size={20} color={theme.colors.primary} />
                    ) : (
                      <ChevronDown size={20} color={theme.colors.primary} />
                    )}
                  </TouchableOpacity>

                  {isOpen ? (
                    ep.reports.length === 0 ? (
                      <Text style={{ fontSize: 15, color: theme.colors.textSecondary }}>
                        No visible reports in this care period.
                      </Text>
                    ) : (
                      ep.reports.map((rep) => {
                        const isBusy = busyVisitId === rep.visit_id;
                        return (
                          <View
                            key={rep.report_id}
                            style={{
                              borderRadius: theme.radii.lg,
                              borderWidth: 1,
                              borderColor: theme.colors.border,
                              padding: 12,
                              gap: 10,
                              backgroundColor: theme.colors.background,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                              <FileText size={20} color={theme.colors.primary} />
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                                  Visit {(rep as { visit_number?: number }).visit_number ?? rep.visit_id} Medical Report
                                </Text>
                                <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>
                                  {formatFriendlyDate(rep.visit_date, lang)} • {rep.visit_time}
                                  {rep.nurse_name ? ` • ${rep.nurse_name}` : ""}
                                </Text>
                              </View>
                            </View>

                            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                              <TouchableOpacity
                                accessibilityLabel={`View report ${rep.visit_id}`}
                                onPress={() =>
                                  onSelectVisit({
                                    id: rep.visit_id,
                                    visit_date: rep.visit_date,
                                    visit_time: rep.visit_time,
                                    nurse_name: rep.nurse_name,
                                    status: "COMPLETED",
                                  } as Visit)
                                }
                                style={{
                                  minHeight: 48,
                                  paddingHorizontal: 14,
                                  borderRadius: theme.radii.md,
                                  backgroundColor: theme.colors.primary,
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>View</Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                accessibilityLabel={`Download PDF for visit ${rep.visit_id}`}
                                disabled={isBusy}
                                onPress={() => handlePdf(rep.visit_id, "download")}
                                style={{
                                  minHeight: 48,
                                  paddingHorizontal: 12,
                                  borderRadius: theme.radii.md,
                                  borderWidth: 1,
                                  borderColor: theme.colors.primary,
                                  backgroundColor: "#FFFFFF",
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  opacity: isBusy ? 0.6 : 1,
                                }}
                              >
                                {isBusy ? (
                                  <ActivityIndicator size="small" color={theme.colors.primary} />
                                ) : (
                                  <Download size={16} color={theme.colors.primary} />
                                )}
                                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.primary }}>
                                  Download PDF
                                </Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                accessibilityLabel={`Share PDF for visit ${rep.visit_id}`}
                                disabled={isBusy}
                                onPress={() => handlePdf(rep.visit_id, "share")}
                                style={{
                                  minHeight: 48,
                                  paddingHorizontal: 12,
                                  borderRadius: theme.radii.md,
                                  borderWidth: 1,
                                  borderColor: theme.colors.border,
                                  backgroundColor: "#FFFFFF",
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  opacity: isBusy ? 0.6 : 1,
                                }}
                              >
                                <Share2 size={16} color={theme.colors.textPrimary} />
                                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                                  Share
                                </Text>
                              </TouchableOpacity>

                              <TouchableOpacity
                                accessibilityLabel={`${t.deleteReport} report ${rep.report_id}`}
                                onPress={() => setConfirmDelete(rep)}
                                style={{
                                  minHeight: 48,
                                  paddingHorizontal: 12,
                                  borderRadius: theme.radii.md,
                                  borderWidth: 1,
                                  borderColor: theme.colors.dangerBorder,
                                  backgroundColor: theme.colors.dangerBg,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                }}
                              >
                                <Trash2 size={16} color={theme.colors.dangerText} />
                                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.dangerText }}>
                                  {t.deleteReport}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        );
                      })
                    )
                  ) : null}
                </View>
              );
            })
          )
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
                padding: 12,
                marginBottom: 4,
              }}
            >
              <FileText size={18} color={theme.colors.primary} />
              <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.primaryDark, flex: 1 }}>
                Tap any report to view vitals & clinical notes, or download / share as PDF.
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

      <ConfirmDialog
        visible={confirmDelete !== null}
        title={t.deleteReport}
        message={t.deleteReportConfirm}
        confirmLabel={t.deleteReport}
        danger
        busy={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </View>
  );
}
