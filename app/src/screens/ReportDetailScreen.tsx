import React, { useCallback, useEffect, useState } from "react";
import { Image, Modal, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Activity, Download, FileText, Share2, TrendingUp } from "lucide-react-native";
import { fetchPatientWoundPhotos, fetchVisitReport, VisitReportData, WoundPhotoItem } from "../api";
import { PatientAppHeader } from "../components/PatientAppHeader";
import { SectionHeader } from "../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../components/States";
import { StatusBadge } from "../components/StatusBadge";
import { API_BASE_URL } from "../config";
import { AppLang, getStr } from "../i18n";
import { downloadAndShareVisitReportPdf } from "../pdfReport";
import { theme } from "../theme";

export default function ReportDetailScreen({
  token,
  visitId,
  patientName = "Patient",
  lang = "en",
  onBack,
}: {
  token: string;
  visitId: number;
  patientName?: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const [report, setReport] = useState<VisitReportData | null>(null);
  const [woundLatest, setWoundLatest] = useState<WoundPhotoItem | null>(null);
  const [woundPrevious, setWoundPrevious] = useState<WoundPhotoItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [pdfBusy, setPdfBusy] = useState<"download" | "share" | null>(null);
  const [pdfMsg, setPdfMsg] = useState("");
  const [pdfErr, setPdfErr] = useState("");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [rep, wp] = await Promise.all([
        fetchVisitReport(token, visitId),
        fetchPatientWoundPhotos(token, 2).catch(() => ({ latest: null, previous: null, items: [] })),
      ]);
      setReport(rep);
      setWoundLatest(wp.latest);
      setWoundPrevious(wp.previous);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load visit report");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token, visitId]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handlePdfAction(mode: "download" | "share") {
    if (pdfBusy !== null) return;
    setPdfBusy(mode);
    setPdfMsg("");
    setPdfErr("");
    try {
      const res = await downloadAndShareVisitReportPdf(token, visitId, mode);
      if (res.shared) {
        setPdfMsg(mode === "download" ? "Report PDF downloaded and ready." : "Report PDF shared.");
      } else {
        setPdfMsg(`Saved PDF to ${res.fileName}.`);
      }
    } catch (e: unknown) {
      setPdfErr(e instanceof Error ? e.message : "Could not download report PDF");
    } finally {
      setPdfBusy(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={`Visit ${report?.visit_number ?? visitId} Report`} patientName={patientName} onBack={onBack} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !report ? (
          <EmptyState
            icon={<FileText size={24} color={theme.colors.primary} />}
            title="Report unavailable"
            description="Could not find details for this visit."
          />
        ) : (
          <>
            {/* PDF Attachment Card (Primary Action) */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.primarySoft,
                padding: 16,
                marginBottom: 12,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    backgroundColor: theme.colors.primaryTint,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <FileText size={22} color={theme.colors.primary} strokeWidth={2.2} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                    Visit #{visitId} Medical Report.pdf
                  </Text>
                  <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 }}>
                    {report.visit_date} • {report.nurse_name || "Nurse"} • PDF Document
                  </Text>
                </View>
              </View>

              {pdfErr ? (
                <Text style={{ fontSize: 13, color: theme.colors.dangerText, marginTop: 10, fontWeight: "600" }}>
                  {pdfErr}
                </Text>
              ) : null}
              {pdfMsg ? (
                <Text style={{ fontSize: 13, color: theme.colors.successText, marginTop: 10, fontWeight: "600" }}>
                  {pdfMsg}
                </Text>
              ) : null}

              <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
                <TouchableOpacity
                  disabled={pdfBusy !== null}
                  onPress={() => handlePdfAction("download")}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    backgroundColor: theme.colors.primary,
                    borderRadius: theme.radii.md,
                    paddingVertical: 11,
                    opacity: pdfBusy !== null ? 0.6 : 1,
                  }}
                >
                  <Download size={16} color="#FFFFFF" strokeWidth={2.2} />
                  <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                    {pdfBusy === "download" ? "Preparing..." : "Download PDF"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={pdfBusy !== null}
                  onPress={() => handlePdfAction("share")}
                  style={{
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    backgroundColor: "#FFFFFF",
                    borderWidth: 1,
                    borderColor: theme.colors.borderStrong,
                    borderRadius: theme.radii.md,
                    paddingVertical: 11,
                    opacity: pdfBusy !== null ? 0.6 : 1,
                  }}
                >
                  <Share2 size={16} color={theme.colors.textPrimary} strokeWidth={2.2} />
                  <Text style={{ color: theme.colors.textPrimary, fontSize: 14, fontWeight: "600" }}>
                    {pdfBusy === "share" ? "Sharing..." : "Share PDF"}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Patient & Visit Metadata Card */}
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                marginBottom: 8,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primary, textTransform: "uppercase" }}>
                    {report.patient_name || patientName}
                    {report.patient_age ? ` • ${report.patient_age} yrs` : ""}
                    {report.patient_sex ? ` • ${report.patient_sex}` : ""}
                  </Text>
                  <Text style={{ fontSize: 17, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                    {report.visit_date} • {report.visit_time}
                  </Text>
                </View>
                <StatusBadge status="COMPLETED" />
              </View>
              <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 6 }}>
                Recorded by {report.nurse_name || "Nurse"}
              </Text>
              {report.treating_doctor || report.doctor_review_status || report.follow_up_date ? (
                <View
                  style={{
                    marginTop: 10,
                    paddingTop: 10,
                    borderTopWidth: 1,
                    borderTopColor: theme.colors.border,
                    gap: 3,
                  }}
                >
                  {report.treating_doctor ? (
                    <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                      Treating Doctor: <Text style={{ fontWeight: "700", color: theme.colors.textPrimary }}>{report.treating_doctor}</Text>
                    </Text>
                  ) : null}
                  {report.doctor_review_status ? (
                    <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                      Care Plan Status: <Text style={{ fontWeight: "700", color: theme.colors.successText }}>{report.doctor_review_status}</Text>
                    </Text>
                  ) : null}
                  {report.follow_up_date ? (
                    <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                      Follow-Up Date: <Text style={{ fontWeight: "700", color: theme.colors.textPrimary }}>{report.follow_up_date}</Text>
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Vitals Grid */}
            <SectionHeader title="Vital Measurements" />
            {report.vitals.length === 0 ? (
              <EmptyState
                icon={<Activity size={24} color={theme.colors.primary} />}
                title="No vitals recorded"
                description="No vital sign measurements were attached to this report."
              />
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                {report.vitals.map((v, idx) => (
                  <View
                    key={idx}
                    style={{
                      width: "48%",
                      backgroundColor: v.highlight ? theme.colors.dangerBg : theme.colors.card,
                      borderRadius: theme.radii.md,
                      borderWidth: 1,
                      borderColor: v.highlight ? theme.colors.dangerBorder : theme.colors.border,
                      padding: 14,
                      ...theme.shadow.card,
                    }}
                  >
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 4 }}>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: v.highlight ? theme.colors.dangerText : theme.colors.textSecondary, flex: 1 }}>
                        {v.name}
                      </Text>
                      {v.highlight ? (
                        <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.dangerText }}>REVIEW</Text>
                      ) : null}
                    </View>
                    <Text style={{ fontSize: 19, fontWeight: "700", color: v.highlight ? theme.colors.dangerText : theme.colors.textPrimary, marginTop: 4 }}>
                      {v.value} {v.unit}
                    </Text>
                  </View>
                ))}
              </View>
            )}

            {/* Previous Visit Comparison */}
            {report.comparisons && report.comparisons.length > 0 ? (
              <>
                <SectionHeader title="Previous Visit Comparison" />
                <View
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 14,
                    ...theme.shadow.card,
                  }}
                >
                  {report.comparisons.map((c, idx) => {
                    const needsReview = c.status === "urgent" || c.status === "review" || c.status === "attention";
                    return (
                      <View
                        key={c.vital_key}
                        style={{
                          paddingVertical: 10,
                          borderBottomWidth: idx < report.comparisons!.length - 1 ? 1 : 0,
                          borderBottomColor: theme.colors.border,
                        }}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                            <TrendingUp
                              size={15}
                              color={needsReview ? theme.colors.warningText : theme.colors.primary}
                              strokeWidth={2.2}
                            />
                            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary }}>
                              {c.label}
                            </Text>
                          </View>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "700",
                              color: needsReview ? theme.colors.dangerText : theme.colors.textPrimary,
                            }}
                          >
                            {c.current_value} {c.unit}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 3 }}>
                          {c.previous_value
                            ? `Previous (${c.previous_date}): ${c.previous_value} ${c.unit} • ${c.change_text}`
                            : "No previous reading available"}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </>
            ) : null}

            {/* Condition-Specific Care Checks */}
            {report.answers && report.answers.length > 0 ? (
              <>
                <SectionHeader title="Condition Care Checks" />
                <View
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 16,
                    ...theme.shadow.card,
                  }}
                >
                  {report.answers.map((a, idx) => (
                    <View
                      key={a.key || idx}
                      style={{
                        paddingVertical: 10,
                        borderBottomWidth: idx < report.answers!.length - 1 ? 1 : 0,
                        borderBottomColor: theme.colors.border,
                        flexDirection: "row",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <Text style={{ fontSize: 14, color: theme.colors.textSecondary, flex: 1 }}>{a.label}</Text>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                        {a.value}
                      </Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            {/* Extra Tests */}
            {report.extra_tests && report.extra_tests.length > 0 ? (
              <>
                <SectionHeader title={getStr(lang, "extraTestsTitle")} />
                <View
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 14,
                    gap: 10,
                    marginBottom: 8,
                    ...theme.shadow.card,
                  }}
                >
                  {report.extra_tests.map((et) => (
                    <View
                      key={et.id}
                      style={{
                        borderBottomWidth: 1,
                        borderBottomColor: theme.colors.border,
                        paddingBottom: 8,
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                        {et.test_name}
                      </Text>
                      <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 2 }}>
                        {et.status === "AWAITING_RESULT"
                          ? getStr(lang, "awaitingResultLabel")
                          : et.result_value !== null
                          ? `${et.result_value} ${et.unit}`.trim()
                          : et.result_text || "—"}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: "700",
                          color: et.flag === "NEEDS_REVIEW" ? theme.colors.dangerText : theme.colors.textSecondary,
                          marginTop: 2,
                        }}
                      >
                        {et.flag === "NEEDS_REVIEW"
                          ? getStr(lang, "needsReviewLabel")
                          : !et.catalog_id || et.flag === "NOT_INTERPRETED"
                          ? getStr(lang, "recordedNotInterpreted")
                          : et.flag}
                      </Text>
                    </View>
                  ))}
                  <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary }}>
                    {getStr(lang, "disclaimerNoDiagnose")}
                  </Text>
                </View>
              </>
            ) : null}

            {/* Wound Photos side-by-side */}
            {woundPrevious || woundLatest ? (
              <>
                <SectionHeader title={getStr(lang, "woundPhotosTitle")} />
                <View style={{ flexDirection: "row", gap: 10, marginBottom: 8 }}>
                  {[
                    { label: getStr(lang, "previousLabel"), item: woundPrevious },
                    { label: getStr(lang, "latestLabel"), item: woundLatest },
                  ]
                    .filter((x) => x.item !== null)
                    .map(({ label, item }) =>
                      item ? (
                        <TouchableOpacity
                          key={item.id}
                          onPress={() => setLightboxUrl(`${API_BASE_URL}${item.signed_url}`)}
                          style={{
                            flex: 1,
                            backgroundColor: theme.colors.card,
                            borderRadius: theme.radii.md,
                            borderWidth: 1,
                            borderColor: theme.colors.border,
                            padding: 8,
                            gap: 6,
                          }}
                        >
                          <Image
                            source={{
                              uri: `${API_BASE_URL}${item.signed_url}`,
                              headers: { Authorization: `Bearer ${token}` },
                            }}
                            style={{ width: "100%", height: 110, borderRadius: 10, backgroundColor: theme.colors.neutralBg }}
                          />
                          <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary }}>
                            {label} • {item.wound_site}
                          </Text>
                        </TouchableOpacity>
                      ) : null
                    )}
                </View>
              </>
            ) : null}

            {/* Nurse Notes */}
            <SectionHeader title="Nurse Notes" />
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 16,
                ...theme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 15, color: theme.colors.textPrimary, lineHeight: 22 }}>
                {report.notes ? report.notes : "No additional notes were recorded for this visit."}
              </Text>
            </View>

            {/* Photos */}
            {report.photo_urls.length > 0 ? (
              <>
                <SectionHeader title={`Visit Photos (${report.photo_urls.length})`} />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {report.photo_urls.map((p, idx) => {
                    const fullUrl = `${API_BASE_URL}${p}`;
                    return (
                      <TouchableOpacity
                        key={idx}
                        onPress={() => setLightboxUrl(fullUrl)}
                        style={{
                          borderRadius: theme.radii.md,
                          overflow: "hidden",
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                        }}
                      >
                        <Image
                          source={{ uri: fullUrl, headers: { Authorization: `Bearer ${token}` } }}
                          style={{ width: 104, height: 104, backgroundColor: theme.colors.neutralBg }}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Enlarged Photo Modal */}
      <Modal visible={lightboxUrl !== null} transparent animationType="fade" onRequestClose={() => setLightboxUrl(null)}>
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(15, 23, 42, 0.92)",
            justifyContent: "center",
            alignItems: "center",
            padding: 16,
          }}
        >
          {lightboxUrl ? (
            <Image
              source={{ uri: lightboxUrl, headers: { Authorization: `Bearer ${token}` } }}
              resizeMode="contain"
              style={{ width: "100%", height: "75%" }}
            />
          ) : null}
          <TouchableOpacity
            onPress={() => setLightboxUrl(null)}
            style={{
              marginTop: 18,
              backgroundColor: "#FFFFFF",
              borderRadius: theme.radii.full,
              paddingHorizontal: 24,
              paddingVertical: 10,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>Close</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}
