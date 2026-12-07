import React, { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { ClipboardList, Edit3, FileText, FlaskConical } from "lucide-react-native";
import {
  ExtraTestItem,
  fetchNurseExtraTests,
  fetchNurseReports,
  fetchNurseVisits,
  NurseReportItem,
  NurseVisit,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AddExtraTestModal } from "../../components/nurse/AddExtraTestModal";
import {
  getInitials,
  NurseStatusPill,
  NurseSyncPill,
} from "../../components/nurse/NurseSyncPill";
import { AppLang, getNurseStr } from "../../i18n";
import { listAllVisitDrafts, VisitDraftData } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDateTime } from "../../utils/dateFormat";

type ReportSegment = "to_fill" | "drafts" | "submitted" | "awaiting";

function timeToMinutes(timeStr: string): number {
  const m = (timeStr || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return 0;
  let hr = Number(m[1]);
  const mn = Number(m[2]);
  const ampm = (m[3] || "").toUpperCase();
  if (ampm === "AM" && hr === 12) hr = 0;
  else if (ampm === "PM" && hr !== 12) hr += 12;
  return hr * 60 + mn;
}

export default function NurseReportsScreen({
  token,
  lang = "en",
  onOpenForm,
  onViewReport,
  onEditReport,
}: {
  token: string;
  lang?: AppLang;
  onOpenForm: (visit: NurseVisit) => void;
  onViewReport: (visit: NurseVisit) => void;
  onEditReport: (visit: NurseVisit) => void;
}) {
  const [segment, setSegment] = useState<ReportSegment>("to_fill");
  const [searchQuery, setSearchQuery] = useState("");
  const [toFill, setToFill] = useState<NurseReportItem[]>([]);
  const [submitted, setSubmitted] = useState<NurseReportItem[]>([]);
  const [awaitingTests, setAwaitingTests] = useState<ExtraTestItem[]>([]);
  const [editingExtraTest, setEditingExtraTest] = useState<ExtraTestItem | null>(null);
  const [drafts, setDrafts] = useState<VisitDraftData[]>([]);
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
        const [tf, sub, allVisits, localDrafts, awaitList] = await Promise.all([
          fetchNurseReports(token, "to_fill", { q: searchQuery }),
          fetchNurseReports(token, "submitted", { q: searchQuery }),
          fetchNurseVisits(token),
          listAllVisitDrafts(),
          fetchNurseExtraTests(token, "awaiting").catch(() => [] as ExtraTestItem[]),
        ]);
        setToFill(tf);
        setSubmitted(sub);
        setVisits(allVisits);
        setDrafts(localDrafts);
        setAwaitingTests(awaitList);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load reports");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, searchQuery]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const visitById = useMemo(() => {
    const map: Record<number, NurseVisit> = {};
    for (const v of visits) map[v.id] = v;
    return map;
  }, [visits]);

  const sortedToFill = useMemo(() => {
    return [...toFill].sort((a, b) => {
      if (a.visit_date !== b.visit_date) return a.visit_date < b.visit_date ? -1 : 1;
      return timeToMinutes(a.visit_time) - timeToMinutes(b.visit_time);
    });
  }, [toFill]);

  function makeFallbackVisit(item: NurseReportItem): NurseVisit {
    return (
      visitById[item.visit_id] || {
        id: item.visit_id,
        patient_id: item.patient_id,
        patient_name: item.patient_name,
        nurse_name: "",
        visit_date: item.visit_date,
        visit_time: item.visit_time,
        status: item.visit_status || "CONFIRMED",
        nurse_accepted: true,
        patient_accepted: true,
        change_reason: "",
      }
    );
  }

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
        {lang === "mr" ? "अहवाल" : lang === "hi" ? "रिपोर्ट" : "Reports"}
      </Text>

      <TextInput
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder={getNurseStr(lang, "searchPatientPlaceholder")}
        placeholderTextColor={nurseTheme.colors.muted}
        style={{
          minHeight: 48,
          backgroundColor: nurseTheme.colors.surface,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          borderRadius: nurseTheme.radii.control,
          paddingHorizontal: 14,
          fontSize: 16,
          color: nurseTheme.colors.ink,
          marginBottom: 12,
        }}
      />

      {/* 4 Segments: To fill | Drafts | Submitted | Awaiting results */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 4,
          backgroundColor: nurseTheme.colors.lavender,
          borderRadius: nurseTheme.radii.control,
          padding: 4,
          marginBottom: 16,
        }}
      >
        {(
          [
            { key: "to_fill", label: `To fill (${sortedToFill.length})` },
            { key: "drafts", label: `Drafts (${drafts.length})` },
            { key: "submitted", label: `Submitted (${submitted.length})` },
            { key: "awaiting", label: `${getNurseStr(lang, "awaitingResultsTab")} (${awaitingTests.length})` },
          ] as { key: ReportSegment; label: string }[]
        ).map((tab) => {
          const active = segment === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setSegment(tab.key)}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 10,
                backgroundColor: active ? nurseTheme.colors.surface : "transparent",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 6,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 13.5,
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
      ) : segment === "to_fill" ? (
        sortedToFill.length === 0 ? (
          <EmptyState
            icon={<ClipboardList size={26} color={nurseTheme.colors.primary} />}
            title="No reports to fill"
            description="Today's and past visits needing a report will appear here in time order."
          />
        ) : (
          sortedToFill.map((item) => {
            const v = makeFallbackVisit(item);
            const tpls = v.template_names || [];
            return (
              <TouchableOpacity
                key={item.visit_id}
                onPress={() => onOpenForm(v)}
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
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
                    <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {getInitials(item.patient_name)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {item.patient_name}
                    </Text>
                    <Text style={{ fontSize: 14.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                      {formatFriendlyDateTime(item.visit_date, item.visit_time, lang)}
                    </Text>
                  </View>
                  <NurseStatusPill status={v.status} lang={lang} />
                </View>

                {tpls.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 }}>
                    {tpls.map((t) => (
                      <View
                        key={t}
                        style={{
                          backgroundColor: nurseTheme.colors.lavender,
                          borderRadius: nurseTheme.radii.pill,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                          {t}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })
        )
      ) : segment === "drafts" ? (
        drafts.length === 0 ? (
          <EmptyState
            icon={<FileText size={26} color={nurseTheme.colors.primary} />}
            title="No saved drafts"
            description="Unfinished visit reports saved on this device appear here."
          />
        ) : (
          drafts.map((d) => {
            const v = visitById[d.visitId];
            if (!v) return null;
            const tpls = v.template_names || [];
            return (
              <TouchableOpacity
                key={d.visitId}
                onPress={() => onOpenForm(v)}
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: nurseTheme.colors.warnBg,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                      {getInitials(v.patient_name)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {v.patient_name}
                    </Text>
                    <Text style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}>
                      {formatFriendlyDateTime(v.visit_date, v.visit_time, lang)} · Saved locally
                    </Text>
                  </View>
                  <NurseStatusPill status="DRAFT" lang={lang} />
                </View>

                {tpls.length > 0 ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                    {tpls.map((t) => (
                      <View
                        key={t}
                        style={{
                          backgroundColor: nurseTheme.colors.lavender,
                          borderRadius: nurseTheme.radii.pill,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                          {t}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </TouchableOpacity>
            );
          })
        )
      ) : segment === "awaiting" ? (
        awaitingTests.length === 0 ? (
          <EmptyState
            icon={<FlaskConical size={26} color={nurseTheme.colors.primary} />}
            title={getNurseStr(lang, "awaitingResultsTab")}
            description="No extra tests are waiting for results right now."
          />
        ) : (
          awaitingTests.map((et) => (
            <View
              key={et.id}
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.card,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                padding: 16,
                marginBottom: 12,
                gap: 10,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {et.test_name}
              </Text>
              <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
                {et.source} · {et.note || "Awaiting result"}
              </Text>
              <TouchableOpacity
                onPress={() => setEditingExtraTest(et)}
                style={{
                  minHeight: 48,
                  borderRadius: nurseTheme.radii.control,
                  backgroundColor: nurseTheme.colors.primary,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                  {getNurseStr(lang, "addResultBtn")}
                </Text>
              </TouchableOpacity>
            </View>
          ))
        )
      ) : submitted.length === 0 ? (
        <EmptyState
          icon={<FileText size={26} color={nurseTheme.colors.primary} />}
          title="No submitted reports"
          description="Reports you submit in the last 7 days or for active patients appear here."
        />
      ) : (
        submitted.map((item) => {
          const v = makeFallbackVisit(item);
          const ver = item.version || 1;
          return (
            <View
              key={item.visit_id}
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
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: nurseTheme.colors.okBg,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.okText }}>
                    {getInitials(item.patient_name)}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                    {item.patient_name}
                  </Text>
                  <Text style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}>
                    {formatFriendlyDateTime(item.visit_date, item.visit_time, lang)}
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                    {item.overdue ? (
                      <View style={{ backgroundColor: nurseTheme.colors.badBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.badText }}>
                          {getNurseStr(lang, "overdueBadge")}
                        </Text>
                      </View>
                    ) : null}
                    {(item.extra_tests_count || 0) > 0 ? (
                      <View style={{ backgroundColor: nurseTheme.colors.lavender, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.primary }}>
                          Extra tests ({item.extra_tests_count})
                        </Text>
                      </View>
                    ) : null}
                    {(item.extra_items_pending || 0) > 0 || (item.extra_items_approved || 0) > 0 ? (
                      <View style={{ backgroundColor: nurseTheme.colors.warnBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                          Extra items ({(item.extra_items_approved || 0) > 0 ? "approved" : "pending"})
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
                {ver > 1 ? (
                  <View
                    style={{
                      backgroundColor: nurseTheme.colors.lavender,
                      borderRadius: nurseTheme.radii.pill,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      Edited · v{ver}
                    </Text>
                  </View>
                ) : (
                  <NurseStatusPill status="COMPLETED" lang={lang} />
                )}
              </View>

              {item.can_edit && item.edit_deadline ? (
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginBottom: 10 }}>
                  Editable until{" "}
                  {(() => {
                    const dl = new Date(item.edit_deadline);
                    const t = dl.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
                    return formatFriendlyDateTime(dl, t, lang);
                  })()}
                </Text>
              ) : (
                <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginBottom: 10 }}>
                  {getNurseStr(lang, "askAdminToEdit")}
                </Text>
              )}

              <View style={{ flexDirection: "row", gap: 10 }}>
                <TouchableOpacity
                  onPress={() => onViewReport(v)}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: nurseTheme.radii.control,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                    {getNurseStr(lang, "viewReport")}
                  </Text>
                </TouchableOpacity>

                {item.can_edit ? (
                  <TouchableOpacity
                    onPress={() => onEditReport(v)}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      borderRadius: nurseTheme.radii.control,
                      backgroundColor: nurseTheme.colors.lavender,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    <Edit3 size={16} color={nurseTheme.colors.primary} />
                    <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {getNurseStr(lang, "editReport")}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          );
        })
      )}

      {editingExtraTest ? (
        <AddExtraTestModal
          visible={Boolean(editingExtraTest)}
          token={token}
          visitId={editingExtraTest.visit_id}
          patientId={editingExtraTest.patient_id}
          existingTest={editingExtraTest}
          lang={lang}
          onClose={() => setEditingExtraTest(null)}
          onSaved={() => {
            setEditingExtraTest(null);
            load(false);
          }}
        />
      ) : null}
    </ScrollView>
  );
}
