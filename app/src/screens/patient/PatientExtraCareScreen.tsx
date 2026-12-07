import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Calendar, ChevronLeft, ChevronRight, Stethoscope } from "lucide-react-native";
import {
  cancelPatientCareRequest,
  CareRequestItem,
  CareRequestType,
  CheckinInputMethod,
  createPatientCareRequest,
  fetchPatientCareRequests,
  getLocalIsoDate,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { VoiceLangChoice, VoiceNoteInput } from "../../components/VoiceNoteInput";
import { AppLang, STRINGS } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const CARE_TYPE_OPTIONS: Array<{ key: CareRequestType; label: string }> = [
  { key: "CHECKUP_VISIT", label: "Checkup visit" },
  { key: "FEW_HOURS", label: "Stay a few hours" },
  { key: "FULL_DAY", label: "Full day care" },
  { key: "BED_CARE", label: "Bed care" },
  { key: "OTHER", label: "Other" },
];

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

export default function PatientExtraCareScreen({
  token,
  patientName,
  lang = "en",
  onBack,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const tomorrowIso = addDaysIso(1);
  const in3DaysIso = addDaysIso(3);

  const [requests, setRequests] = useState<CareRequestItem[]>([]);
  const [careType, setCareType] = useState<CareRequestType>("CHECKUP_VISIT");
  const [startDate, setStartDate] = useState(tomorrowIso);
  const [durationText, setDurationText] = useState("2 hours");
  const [note, setNote] = useState("");
  const [inputMethod, setInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [originalLang, setOriginalLang] = useState<VoiceLangChoice>(lang === "mr" ? "mr" : "en");

  const [pickerVisible, setPickerVisible] = useState(false);
  const tmrDate = new Date();
  tmrDate.setDate(tmrDate.getDate() + 1);
  const [calYear, setCalYear] = useState(tmrDate.getFullYear());
  const [calMonth, setCalMonth] = useState(tmrDate.getMonth());

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const t = STRINGS[lang];

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setRequests(await fetchPatientCareRequests(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load care requests");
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

  async function handleSubmit() {
    if (submitting) return;
    if (startDate < tomorrowIso) {
      setError("Please choose tomorrow or a later date. Requests need at least 1 day's notice.");
      return;
    }
    if (!durationText.trim()) {
      setError("Please enter duration (e.g. 4 hours or 2 days).");
      return;
    }
    setSubmitting(true);
    setError("");
    setSuccess("");
    try {
      const cleanNote = note.trim();
      const created = await createPatientCareRequest(token, {
        care_type: careType,
        start_date: startDate,
        duration_text: durationText.trim(),
        note: cleanNote,
        original_text: cleanNote,
        original_lang: originalLang,
        input_method: inputMethod,
      });
      setRequests((prev) => [created, ...prev]);
      setNote("");
      setSuccess("Request sent to admin.");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Could not send request";
      if (msg.includes("422") || msg.toLowerCase().includes("tomorrow")) {
        setError("Please choose tomorrow or a later date. Requests need at least 1 day's notice.");
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancel(id: number) {
    if (cancellingId !== null) return;
    setCancellingId(id);
    setError("");
    try {
      const updated = await cancelPatientCareRequest(token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not cancel request");
    } finally {
      setCancellingId(null);
    }
  }

  const firstWeekday = new Date(calYear, calMonth, 1).getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const calCells: Array<number | null> = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={t.tileExtraCare} patientName={patientName} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {success ? (
          <View
            style={{
              backgroundColor: theme.colors.successBg,
              borderRadius: theme.radii.md,
              padding: 12,
              borderWidth: 1,
              borderColor: theme.colors.successBorder,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.successText }}>{success}</Text>
          </View>
        ) : null}

        {/* Form Card */}
        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.xl,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 16,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Stethoscope size={20} color={theme.colors.primary} />
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
              {t.tileExtraCare}
            </Text>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {CARE_TYPE_OPTIONS.map((opt) => {
              const selected = careType === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  accessibilityLabel={opt.label}
                  onPress={() => setCareType(opt.key)}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 14,
                    borderRadius: theme.radii.md,
                    borderWidth: selected ? 2 : 1,
                    borderColor: selected ? theme.colors.primary : theme.colors.border,
                    backgroundColor: selected ? theme.colors.primaryTint : "#FFFFFF",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "700",
                      color: selected ? theme.colors.primaryDark : theme.colors.textPrimary,
                    }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>Start date</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <TouchableOpacity
              accessibilityLabel={t.tomorrow}
              onPress={() => setStartDate(tomorrowIso)}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                borderRadius: theme.radii.md,
                borderWidth: startDate === tomorrowIso ? 2 : 1,
                borderColor: startDate === tomorrowIso ? theme.colors.primary : theme.colors.border,
                backgroundColor: startDate === tomorrowIso ? theme.colors.primaryTint : "#FFFFFF",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>{t.tomorrow}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityLabel={t.in3Days}
              onPress={() => setStartDate(in3DaysIso)}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                borderRadius: theme.radii.md,
                borderWidth: startDate === in3DaysIso ? 2 : 1,
                borderColor: startDate === in3DaysIso ? theme.colors.primary : theme.colors.border,
                backgroundColor: startDate === in3DaysIso ? theme.colors.primaryTint : "#FFFFFF",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>{t.in3Days}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityLabel={t.pickDate}
              onPress={() => setPickerVisible(true)}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.primary,
                backgroundColor: "#FFFFFF",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Calendar size={18} color={theme.colors.primary} />
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primary }}>{t.pickDate}</Text>
            </TouchableOpacity>
          </View>

          <View
            style={{
              minHeight: 48,
              borderRadius: theme.radii.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.primarySoft,
              paddingHorizontal: 12,
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primaryDark }}>
              Selected: {formatFriendlyDate(startDate, lang)} ({startDate})
            </Text>
          </View>
          <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>{t.notice1Day}</Text>

          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>Duration</Text>
          <VoiceNoteInput
            value={durationText}
            onChangeText={setDurationText}
            inputMethod={inputMethod}
            onChangeInputMethod={setInputMethod}
            originalLang={originalLang}
            onChangeOriginalLang={setOriginalLang}
            appLang={lang}
            placeholder="e.g. 4 hours or 2 days"
            accessibilityLabel="Duration"
            multiline={false}
            minHeight={52}
          />

          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>Note</Text>
          <VoiceNoteInput
            value={note}
            onChangeText={setNote}
            inputMethod={inputMethod}
            onChangeInputMethod={setInputMethod}
            originalLang={originalLang}
            onChangeOriginalLang={setOriginalLang}
            appLang={lang}
            placeholder="Any specific care details"
            accessibilityLabel="Care request note"
          />

          <TouchableOpacity
            accessibilityLabel={t.sendToAdmin}
            disabled={submitting}
            onPress={handleSubmit}
            style={{
              minHeight: 50,
              backgroundColor: theme.colors.primary,
              borderRadius: theme.radii.md,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: submitting ? 0.65 : 1,
            }}
          >
            {submitting ? <ActivityIndicator color="#FFFFFF" /> : null}
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>{t.sendToAdmin}</Text>
          </TouchableOpacity>

          <Text style={{ fontSize: 16, color: theme.colors.textSecondary, textAlign: "center" }}>
            {t.adminWillConfirm}
          </Text>
        </View>

        {/* Your Requests List */}
        <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 4 }}>
          {t.yourRequests}
        </Text>
        {loading ? (
          <LoadingState count={3} />
        ) : requests.length === 0 ? (
          <EmptyState title="No extra care requests yet" description="Submit a request above when you need extra support." />
        ) : (
          <View style={{ gap: 10 }}>
            {requests.map((r) => {
              const typeLabel = CARE_TYPE_OPTIONS.find((o) => o.key === r.care_type)?.label || r.care_type;
              const statusBadgeKey =
                r.status === "ASSIGNED"
                  ? "CONFIRMED"
                  : r.status === "NOT_AVAILABLE" || r.status === "CANCELLED"
                    ? "CANCELLED"
                    : "PENDING";
              const statusLabel =
                r.status === "ASSIGNED"
                  ? "Assigned"
                  : r.status === "NOT_AVAILABLE"
                    ? "Not available"
                    : r.status === "CANCELLED"
                      ? "Cancelled"
                      : "Requested";
              return (
                <View
                  key={r.id}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    padding: 14,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                      {typeLabel}
                    </Text>
                    <StatusBadge status={statusBadgeKey} labelOverride={statusLabel} lang={lang} />
                  </View>
                  <Text style={{ fontSize: 16, color: theme.colors.textSecondary }}>
                    {formatFriendlyDate(r.start_date, lang)} • {r.duration_text}
                  </Text>
                  {r.assigned_nurse_name ? (
                    <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.successText }}>
                      Assigned nurse: {r.assigned_nurse_name}
                    </Text>
                  ) : null}
                  {r.admin_message ? (
                    <Text style={{ fontSize: 16, color: theme.colors.textPrimary }}>{r.admin_message}</Text>
                  ) : null}
                  {r.status === "REQUESTED" ? (
                    <TouchableOpacity
                      accessibilityLabel={`${t.cancelRequest} ${r.id}`}
                      disabled={cancellingId === r.id}
                      onPress={() => handleCancel(r.id)}
                      style={{
                        minHeight: 48,
                        borderRadius: theme.radii.md,
                        borderWidth: 1,
                        borderColor: theme.colors.dangerBorder,
                        backgroundColor: theme.colors.dangerBg,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        opacity: cancellingId === r.id ? 0.65 : 1,
                      }}
                    >
                      {cancellingId === r.id ? <ActivityIndicator color={theme.colors.dangerText} /> : null}
                      <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.dangerText }}>
                        {t.cancelRequest}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Date Picker Modal (minimumDate = tomorrow) */}
      <Modal visible={pickerVisible} transparent animationType="fade" onRequestClose={() => setPickerVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 16 }}>
          <View
            style={{
              backgroundColor: theme.colors.card,
              borderRadius: theme.radii.xl,
              padding: 16,
              gap: 12,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <TouchableOpacity
                accessibilityLabel="Previous month"
                onPress={() => {
                  if (calMonth === 0) {
                    setCalYear((y) => y - 1);
                    setCalMonth(11);
                  } else {
                    setCalMonth((m) => m - 1);
                  }
                }}
                style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
              >
                <ChevronLeft size={22} color={theme.colors.primary} />
              </TouchableOpacity>
              <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
                {MONTHS[calMonth]} {calYear}
              </Text>
              <TouchableOpacity
                accessibilityLabel="Next month"
                onPress={() => {
                  if (calMonth === 11) {
                    setCalYear((y) => y + 1);
                    setCalMonth(0);
                  } else {
                    setCalMonth((m) => m + 1);
                  }
                }}
                style={{ minWidth: 48, minHeight: 48, alignItems: "center", justifyContent: "center" }}
              >
                <ChevronRight size={22} color={theme.colors.primary} />
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: "row" }}>
              {WEEKDAYS.map((w) => (
                <Text
                  key={w}
                  style={{ flex: 1, textAlign: "center", fontSize: 13, fontWeight: "700", color: theme.colors.textSecondary }}
                >
                  {w}
                </Text>
              ))}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
              {calCells.map((dayNum, idx) => {
                if (!dayNum) {
                  return <View key={`empty-${idx}`} style={{ width: "14.28%", height: 48 }} />;
                }
                const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
                const disabled = iso < tomorrowIso;
                const selected = iso === startDate;
                return (
                  <TouchableOpacity
                    key={iso}
                    accessibilityLabel={`Select ${iso}`}
                    disabled={disabled}
                    onPress={() => {
                      setStartDate(iso);
                      setPickerVisible(false);
                    }}
                    style={{
                      width: "14.28%",
                      height: 48,
                      alignItems: "center",
                      justifyContent: "center",
                      borderRadius: theme.radii.md,
                      backgroundColor: selected ? theme.colors.primary : "transparent",
                      opacity: disabled ? 0.3 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: selected ? "700" : "600",
                        color: selected ? "#FFFFFF" : theme.colors.textPrimary,
                      }}
                    >
                      {dayNum}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              accessibilityLabel="Close date picker"
              onPress={() => setPickerVisible(false)}
              style={{
                minHeight: 48,
                borderRadius: theme.radii.md,
                backgroundColor: theme.colors.neutralBg,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
