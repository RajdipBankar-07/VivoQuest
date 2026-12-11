import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import {
  ArrowLeft,
  BedDouble,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Mic,
  MicOff,
  MoreHorizontal,
  Stethoscope,
  Sun,
} from "lucide-react-native";
import {
  agreePatientCareRequest,
  cancelPatientCareRequest,
  CareRequestItem,
  CareRequestType,
  CheckinInputMethod,
  createPatientCareRequest,
  declinePatientCareRequest,
  fetchPatientCareRequests,
  getLocalIsoDate,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { detectLanguageCode, useVoiceDictation } from "../../utils/voiceInput";

const CARE_TYPE_OPTIONS: Array<{
  key: CareRequestType;
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string }>;
}> = [
  { key: "CHECKUP_VISIT", label: "Checkup visit", Icon: Stethoscope },
  { key: "FEW_HOURS", label: "Stay a few hours", Icon: Clock },
  { key: "FULL_DAY", label: "Full day care", Icon: Sun },
  { key: "BED_CARE", label: "Bed care", Icon: BedDouble },
  { key: "OTHER", label: "Other", Icon: MoreHorizontal },
];

const HOURS_PER_DAY_OPTIONS = [4, 8, 12, 24] as const;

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

function addDaysToIso(baseIso: string, days: number): string {
  const parts = baseIso.split("-").map(Number);
  if (parts.length !== 3) return baseIso;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  d.setDate(d.getDate() + days);
  return getLocalIsoDate(d);
}

function formatInr(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "₹0";
  return `₹${amount.toLocaleString("en-IN")}`;
}

function getStatusBadge(status: string): { label: string; bg: string; text: string } {
  switch (status) {
    case "price_offered":
      return { label: "Your reply needed", bg: "#FEF3C7", text: "#92400E" };
    case "patient_agreed":
      return { label: "Agreed · Assigning nurse", bg: "#EDE7FF", text: "#3F1FA8" };
    case "confirmed":
    case "ASSIGNED":
      return { label: "Confirmed", bg: "#E6F6EC", text: "#14693A" };
    case "patient_declined":
      return { label: "Declined", bg: "#FDE8E6", text: "#A31F18" };
    case "admin_declined":
    case "NOT_AVAILABLE":
      return { label: "Unavailable", bg: "#FDE8E6", text: "#A31F18" };
    case "cancelled":
    case "CANCELLED":
      return { label: "Cancelled", bg: "#F1F5F9", text: "#475569" };
    case "expired":
      return { label: "Expired", bg: "#F1F5F9", text: "#475569" };
    default:
      return { label: "Sent to us", bg: "#EDE7FF", text: "#4B27B8" };
  }
}

function getProgressStep(status: string): number {
  if (status === "confirmed" || status === "ASSIGNED") return 3;
  if (status === "price_offered" || status === "patient_agreed") return 2;
  return 1;
}

export default function PatientExtraCareScreen({
  token,
  patientName: _patientName,
  lang = "en",
  initialTab = "request",
  readOnly = false,
  onBack,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  initialTab?: "request" | "requests";
  readOnly?: boolean;
  onBack: () => void;
}) {
  const tomorrowIso = addDaysIso(1);
  const in3DaysIso = addDaysIso(3);

  const [viewMode, setViewMode] = useState<"request" | "requests">(
    readOnly ? "requests" : initialTab
  );
  const [requests, setRequests] = useState<CareRequestItem[]>([]);
  const [careType, setCareType] = useState<CareRequestType>("CHECKUP_VISIT");
  const [startDate, setStartDate] = useState(tomorrowIso);
  const [durationUnit, setDurationUnit] = useState<"hours" | "days">("hours");
  const [durationValue, setDurationValue] = useState(2);
  const [hoursPerDay, setHoursPerDay] = useState<number>(8);
  const [note, setNote] = useState("");
  const [inputMethod, setInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [originalLang, setOriginalLang] = useState<string>("en");

  const [pickerVisible, setPickerVisible] = useState(false);
  const tmrDate = new Date();
  tmrDate.setDate(tmrDate.getDate() + 1);
  const [calYear, setCalYear] = useState(tmrDate.getFullYear());
  const [calMonth, setCalMonth] = useState(tmrDate.getMonth());

  const [agreeModalItem, setAgreeModalItem] = useState<CareRequestItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [listError, setListError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [success, setSuccess] = useState("");
  const [headerSize, setHeaderSize] = useState({ width: 0, height: 0 });

  const handleVoiceTranscript = useCallback(
    (spoken: string, detectedLang: string) => {
      setInputMethod("VOICE");
      setOriginalLang(detectedLang || detectLanguageCode(spoken));
      setNote((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
    },
    []
  );

  const {
    listening,
    processing,
    permissionDenied,
    voiceError,
    startListening,
    stopListening,
    openSettings,
  } = useVoiceDictation({
    token,
    lang: "auto",
    onTranscript: handleVoiceTranscript,
  });

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setListError("");
      try {
        const list = await fetchPatientCareRequests(token);
        setRequests(Array.isArray(list) ? list : []);
      } catch (e: unknown) {
        console.warn("[ExtraCare] Failed to load requests:", e);
        setListError("We could not load your requests right now. Please try again in a moment.");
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

  const cleanNote = note.trim();
  const isDateValid = startDate >= tomorrowIso;
  const isFormValid = Boolean(careType) && isDateValid && durationValue >= 1 && cleanNote.length >= 10;

  async function handleSubmit() {
    if (submitting || !isFormValid) return;
    if (startDate < tomorrowIso) {
      setSubmitError("Requests need at least 1 day's notice. Care cannot start today.");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    setSuccess("");
    try {
      const detected = inputMethod === "VOICE" ? originalLang : detectLanguageCode(cleanNote);
      const created = await createPatientCareRequest(token, {
        care_type: careType,
        start_date: startDate,
        duration_value: durationValue,
        duration_unit: durationUnit,
        hours_per_day: durationUnit === "days" ? hoursPerDay : null,
        note: cleanNote,
        original_text: cleanNote,
        original_lang: detected,
        input_method: inputMethod,
      });
      setRequests((prev) => [created, ...prev]);
      setNote("");
      setInputMethod("TYPED");
      setSuccess("Request sent. We will send you the price shortly.");
      setViewMode("requests");
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to submit request:", e);
      setSubmitError("We could not send your request right now. Please try again in a moment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmAgree() {
    if (!agreeModalItem || busyId !== null) return;
    const item = agreeModalItem;
    setAgreeModalItem(null);
    setBusyId(item.id);
    setListError("");
    try {
      const updated = await agreePatientCareRequest(token, item.id);
      setRequests((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to agree:", e);
      setListError("We could not confirm your reply right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDecline(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setListError("");
    try {
      const updated = await declinePatientCareRequest(token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to decline:", e);
      setListError("We could not update your request right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(id: number) {
    if (busyId !== null) return;
    setBusyId(id);
    setListError("");
    try {
      const updated = await cancelPatientCareRequest(token, id);
      setRequests((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (e: unknown) {
      console.warn("[ExtraCare] Failed to cancel:", e);
      setListError("We could not cancel your request right now. Please try again.");
    } finally {
      setBusyId(null);
    }
  }

  function renderCalendarGrid() {
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<number | null> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);

    const rows: Array<Array<number | null>> = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));

    return (
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <TouchableOpacity
            accessibilityLabel="Previous month"
            onPress={() => {
              if (calMonth === 0) {
                setCalYear((y) => y - 1);
                setCalMonth(11);
              } else setCalMonth((m) => m - 1);
            }}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronLeft size={20} color={theme.colors.textPrimary} />
          </TouchableOpacity>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
            {MONTHS[calMonth]} {calYear}
          </Text>
          <TouchableOpacity
            accessibilityLabel="Next month"
            onPress={() => {
              if (calMonth === 11) {
                setCalYear((y) => y + 1);
                setCalMonth(0);
              } else setCalMonth((m) => m + 1);
            }}
            style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
          >
            <ChevronRight size={20} color={theme.colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: "row" }}>
          {WEEKDAYS.map((w) => (
            <Text
              key={w}
              style={{ flex: 1, textAlign: "center", fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary }}
            >
              {w}
            </Text>
          ))}
        </View>
        {rows.map((row, rIdx) => (
          <View key={rIdx} style={{ flexDirection: "row", gap: 4 }}>
            {row.map((day, cIdx) => {
              if (!day) return <View key={cIdx} style={{ flex: 1, height: 40 }} />;
              const iso = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const disabled = iso < tomorrowIso;
              const selected = iso === startDate;
              return (
                <TouchableOpacity
                  key={cIdx}
                  disabled={disabled}
                  onPress={() => {
                    setStartDate(iso);
                    setPickerVisible(false);
                  }}
                  style={{
                    flex: 1,
                    height: 40,
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: selected ? theme.colors.primary : "transparent",
                    opacity: disabled ? 0.3 : 1,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: selected ? "700" : "500",
                      color: selected ? "#FFFFFF" : theme.colors.textPrimary,
                    }}
                  >
                    {day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
    );
  }

  const priceReadyCount = requests.filter((r) => r.status === "price_offered").length;

  return (
    <View style={{ flex: 1, backgroundColor: "#F4F1FF" }}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 36 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {/* Purple Gradient Header */}
        <View
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            if (width !== headerSize.width || height !== headerSize.height) {
              setHeaderSize({ width, height });
            }
          }}
          style={{
            paddingTop: 16,
            paddingBottom: 22,
            paddingHorizontal: 16,
            borderBottomLeftRadius: 28,
            borderBottomRightRadius: 28,
            overflow: "hidden",
            backgroundColor: "#4B27B8",
            gap: 14,
          }}
        >
          {headerSize.width > 0 && headerSize.height > 0 ? (
            <Svg
              width={headerSize.width}
              height={headerSize.height}
              style={{ position: "absolute", top: 0, left: 0 }}
            >
              <Defs>
                <LinearGradient id="extraCareGrad" x1="0" y1="0" x2="1" y2="1">
                  <Stop offset="0" stopColor="#3F1FA8" />
                  <Stop offset="1" stopColor="#6D42E8" />
                </LinearGradient>
              </Defs>
              <Rect x="0" y="0" width={headerSize.width} height={headerSize.height} fill="url(#extraCareGrad)" />
            </Svg>
          ) : null}

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <TouchableOpacity
                accessibilityLabel="Go back"
                onPress={onBack}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: "rgba(255,255,255,0.18)",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <ArrowLeft size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <Text style={{ fontSize: 20, fontWeight: "800", color: "#FFFFFF" }}>
                {viewMode === "requests" ? "Your requests" : "Need Extra Care"}
              </Text>
            </View>

            {!readOnly ? (
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: "rgba(255,255,255,0.18)",
                  borderRadius: 999,
                  padding: 3,
                }}
              >
                <TouchableOpacity
                  onPress={() => setViewMode("request")}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: viewMode === "request" ? "#FFFFFF" : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: viewMode === "request" ? "#3F1FA8" : "#FFFFFF",
                    }}
                  >
                    Request
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setViewMode("requests")}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: viewMode === "requests" ? "#FFFFFF" : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: viewMode === "requests" ? "#3F1FA8" : "#FFFFFF",
                    }}
                  >
                    Your requests ({requests.length})
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {viewMode === "request" ? (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 20,
                padding: 16,
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#3F1FA8", textAlign: "center" }}>
                Need a nurse or care provider beyond your scheduled visits?
              </Text>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                {[
                  { n: "1", label: "Send your request" },
                  { n: "2", label: "We send you the price" },
                  { n: "3", label: "You agree, care starts" },
                ].map((step) => (
                  <View key={step.n} style={{ flex: 1, alignItems: "center", gap: 6 }}>
                    <View
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        backgroundColor: "#5B33D6",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "800", color: "#FFFFFF" }}>{step.n}</Text>
                    </View>
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: "#1E1540", textAlign: "center" }}>
                      {step.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 20,
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <View
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: 14,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Stethoscope size={20} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "800", color: "#1E1540" }}>
                  {priceReadyCount > 0
                    ? `${priceReadyCount} ${priceReadyCount === 1 ? "request needs" : "requests need"} your reply`
                    : "Track your extra care requests"}
                </Text>
                <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                  {priceReadyCount > 0
                    ? "Check the price and tap Agree or Decline."
                    : "You will be notified as soon as your price is ready."}
                </Text>
              </View>
            </View>
          )}
        </View>

        <View style={{ padding: 16, gap: 14 }}>
          {viewMode === "requests" && listError ? (
            <ErrorState message={listError} onRetry={() => load(false)} />
          ) : null}
          {viewMode === "request" && submitError ? (
            <ErrorState message={submitError} onRetry={handleSubmit} />
          ) : null}
          {success ? (
            <View
              style={{
                backgroundColor: "#E6F6EC",
                borderRadius: 14,
                padding: 12,
                borderWidth: 1,
                borderColor: "#A7DFBE",
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#14693A" }}>{success}</Text>
            </View>
          ) : null}

          {viewMode === "request" && !readOnly ? (
            <>
              {/* 1. Type of care */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  What kind of care do you need? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
                  {CARE_TYPE_OPTIONS.map((opt) => {
                    const active = careType === opt.key;
                    const isOther = opt.key === "OTHER";
                    const IconComp = opt.Icon;
                    return (
                      <TouchableOpacity
                        key={opt.key}
                        accessibilityLabel={opt.label}
                        onPress={() => setCareType(opt.key)}
                        style={{
                          width: isOther ? "100%" : "48%",
                          minHeight: 54,
                          borderRadius: 14,
                          borderWidth: active ? 1.8 : 1,
                          borderColor: active ? "#5B33D6" : "#E5E7EB",
                          backgroundColor: active ? "#F8F6FF" : "#FFFFFF",
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        <View
                          style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            backgroundColor: active ? "#5B33D6" : "#EDE7FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <IconComp size={18} color={active ? "#FFFFFF" : "#5B33D6"} />
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540", flex: 1 }}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              {/* 2. Start date */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  Start date <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {[
                    { label: "Tomorrow", iso: tomorrowIso },
                    { label: "In 3 days", iso: in3DaysIso },
                  ].map((dopt) => {
                    const active = startDate === dopt.iso;
                    return (
                      <TouchableOpacity
                        key={dopt.label}
                        onPress={() => setStartDate(dopt.iso)}
                        style={{
                          flex: 1,
                          minHeight: 42,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? "#5B33D6" : "#E5E7EB",
                          backgroundColor: active ? "#5B33D6" : "#FFFFFF",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: active ? "#FFFFFF" : "#1E1540" }}>
                          {dopt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity
                    onPress={() => setPickerVisible(true)}
                    style={{
                      flex: 1.1,
                      minHeight: 42,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: startDate !== tomorrowIso && startDate !== in3DaysIso ? "#5B33D6" : "#E5E7EB",
                      backgroundColor: startDate !== tomorrowIso && startDate !== in3DaysIso ? "#5B33D6" : "#FFFFFF",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    <Calendar
                      size={15}
                      color={startDate !== tomorrowIso && startDate !== in3DaysIso ? "#FFFFFF" : "#1E1540"}
                    />
                    <Text
                      style={{
                        fontSize: 13.5,
                        fontWeight: "700",
                        color: startDate !== tomorrowIso && startDate !== in3DaysIso ? "#FFFFFF" : "#1E1540",
                      }}
                    >
                      Pick a date
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={{ backgroundColor: "#EDE7FF", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#3F1FA8" }}>
                    Selected: {formatFriendlyDate(startDate, lang)} ({startDate})
                  </Text>
                </View>

                <Text style={{ fontSize: 12.5, color: "#5B5478" }}>
                  Requests need at least 1 day&apos;s notice. Care cannot start today.
                </Text>
              </View>

              {/* 3. Duration */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 14 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  For how long? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>

                <View style={{ flexDirection: "row", backgroundColor: "#EDE7FF", borderRadius: 12, padding: 4 }}>
                  {(["hours", "days"] as const).map((unit) => {
                    const active = durationUnit === unit;
                    return (
                      <TouchableOpacity
                        key={unit}
                        onPress={() => {
                          setDurationUnit(unit);
                          setDurationValue((v) => Math.max(1, v));
                        }}
                        style={{
                          flex: 1,
                          paddingVertical: 9,
                          borderRadius: 9,
                          backgroundColor: active ? "#FFFFFF" : "transparent",
                          alignItems: "center",
                        }}
                      >
                        <Text style={{ fontSize: 14, fontWeight: "700", color: active ? "#3F1FA8" : "#5B5478" }}>
                          {unit === "hours" ? "Hours" : "Days"}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 20 }}>
                  <TouchableOpacity
                    accessibilityLabel="Decrease duration"
                    onPress={() => setDurationValue((v) => Math.max(1, v - 1))}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: "#EDE7FF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 22, fontWeight: "700", color: "#3F1FA8" }}>−</Text>
                  </TouchableOpacity>

                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6, minWidth: 90, justifyContent: "center" }}>
                    <Text style={{ fontSize: 28, fontWeight: "800", color: "#3F1FA8" }}>{durationValue}</Text>
                    <Text style={{ fontSize: 15, fontWeight: "600", color: "#5B5478" }}>
                      {durationUnit === "hours"
                        ? durationValue === 1
                          ? "hour"
                          : "hours"
                        : durationValue === 1
                          ? "day"
                          : "days"}
                    </Text>
                  </View>

                  <TouchableOpacity
                    accessibilityLabel="Increase duration"
                    onPress={() => setDurationValue((v) => Math.min(30, v + 1))}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 12,
                      backgroundColor: "#EDE7FF",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 22, fontWeight: "700", color: "#3F1FA8" }}>+</Text>
                  </TouchableOpacity>
                </View>

                {durationUnit === "days" ? (
                  <View style={{ gap: 8 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#1E1540" }}>
                      Hours per day <Text style={{ color: "#B3261E" }}>*</Text>
                    </Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {HOURS_PER_DAY_OPTIONS.map((h) => {
                        const active = hoursPerDay === h;
                        return (
                          <TouchableOpacity
                            key={h}
                            onPress={() => setHoursPerDay(h)}
                            style={{
                              flex: 1,
                              paddingVertical: 9,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: active ? "#5B33D6" : "#E5E7EB",
                              backgroundColor: active ? "#5B33D6" : "#FFFFFF",
                              alignItems: "center",
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: active ? "#FFFFFF" : "#1E1540" }}>
                              {h} hrs
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                ) : null}
              </View>

              {/* 4. What help is needed */}
              <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>
                  What help is needed? <Text style={{ color: "#B3261E" }}>*</Text>
                </Text>

                <TextInput
                  accessibilityLabel="What help is needed"
                  value={note}
                  onChangeText={(txt) => {
                    setNote(txt);
                    if (inputMethod !== "VOICE") {
                      setInputMethod("TYPED");
                      setOriginalLang(detectLanguageCode(txt));
                    }
                  }}
                  placeholder="Tell us exactly what help is needed, for example: patient is on bed rest, nobody is at home, needs help with food, medicines and washing."
                  placeholderTextColor="#9CA3AF"
                  multiline
                  style={{
                    minHeight: 112,
                    borderWidth: 1,
                    borderColor: "#E5E7EB",
                    borderRadius: 14,
                    padding: 12,
                    fontSize: 15,
                    color: "#1E1540",
                    textAlignVertical: "top",
                    backgroundColor: "#FAFAFC",
                  }}
                />

                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <TouchableOpacity
                    accessibilityLabel="Speak instead of typing"
                    onPress={listening ? stopListening : startListening}
                    disabled={processing}
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 25,
                      backgroundColor: listening ? "#B3261E" : "#5B33D6",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {processing ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : listening ? (
                      <MicOff size={22} color="#FFFFFF" />
                    ) : (
                      <Mic size={22} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                  <Text style={{ flex: 1, fontSize: 12.5, color: "#5B5478", lineHeight: 17 }}>
                    {listening
                      ? "Listening... tap to stop"
                      : processing
                        ? "Writing it down..."
                        : "Tap and speak in any language. We write down what you say. Your words are shared with your care team."}
                  </Text>
                </View>

                {voiceError ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12.5, color: "#B3261E", fontWeight: "600" }}>{voiceError}</Text>
                    {permissionDenied ? (
                      <TouchableOpacity
                        onPress={openSettings}
                        style={{
                          alignSelf: "flex-start",
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                          borderRadius: 8,
                          borderWidth: 1,
                          borderColor: "#F5C2C7",
                          backgroundColor: "#FFF4F3",
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#B3261E" }}>Open settings</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                ) : null}
                {cleanNote.length > 0 && cleanNote.length < 10 ? (
                  <Text style={{ fontSize: 12, color: "#B3261E" }}>
                    Please write at least 10 characters ({10 - cleanNote.length} more).
                  </Text>
                ) : null}
              </View>

              {/* Notice box */}
              <View
                style={{
                  backgroundColor: "#FEF3C7",
                  borderRadius: 14,
                  padding: 14,
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: "600", color: "#78350F", lineHeight: 19 }}>
                  Tell us how many hours or days of care you need. After you send the request, we will send you the price based on that. Care starts only if you agree.
                </Text>
              </View>

              <TouchableOpacity
                accessibilityLabel="Send request"
                disabled={submitting || !isFormValid}
                onPress={handleSubmit}
                style={{
                  minHeight: 52,
                  borderRadius: 16,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: submitting || !isFormValid ? 0.5 : 1,
                }}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>Send request</Text>
                )}
              </TouchableOpacity>

              <Text style={{ fontSize: 12.5, color: "#5B5478", textAlign: "center" }}>
                We will confirm availability and assign a nurse.
              </Text>
            </>
          ) : (
            /* YOUR REQUESTS LIST */
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: "800", color: "#5B5478", letterSpacing: 0.7 }}>
                YOUR REQUESTS
              </Text>

              {loading ? (
                <LoadingState count={3} />
              ) : requests.length === 0 ? (
                <EmptyState
                  title="No extra care requests yet"
                  description="Tap Request above to ask for extra care."
                />
              ) : (
                requests.map((r) => {
                  const typeMeta = CARE_TYPE_OPTIONS.find((o) => o.key === r.care_type) || CARE_TYPE_OPTIONS[4];
                  const IconComp = typeMeta.Icon;
                  const badge = getStatusBadge(r.status);
                  const step = getProgressStep(r.status);
                  const isClosed =
                    r.status === "patient_declined" ||
                    r.status === "admin_declined" ||
                    r.status === "cancelled" ||
                    r.status === "expired" ||
                    r.status === "NOT_AVAILABLE" ||
                    r.status === "CANCELLED";
                  const endDateIso =
                    r.duration_unit === "days" && (r.duration_value || 1) > 1
                      ? addDaysToIso(r.start_date, (r.duration_value || 1) - 1)
                      : null;
                  const dateRangeLabel = endDateIso
                    ? `${formatFriendlyDate(r.start_date, lang)} – ${formatFriendlyDate(endDateIso, lang)} · ${r.duration_text}`
                    : `${formatFriendlyDate(r.start_date, lang)} · ${r.duration_text}`;
                  const canAct = r.can_act !== false && !readOnly;

                  return (
                    <View
                      key={r.id}
                      style={{
                        backgroundColor: "#FFFFFF",
                        borderRadius: 20,
                        padding: 16,
                        gap: 12,
                      }}
                    >
                      {/* Top row */}
                      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                        <View
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 12,
                            backgroundColor: "#EDE7FF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <IconComp size={19} color="#5B33D6" />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 16, fontWeight: "700", color: "#1E1540" }}>
                            {typeMeta.label}
                          </Text>
                          <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                            {dateRangeLabel}
                          </Text>
                        </View>
                        <View
                          style={{
                            backgroundColor: badge.bg,
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: "700", color: badge.text }}>
                            {badge.label}
                          </Text>
                        </View>
                      </View>

                      {r.note ? (
                        <Text style={{ fontSize: 13.5, color: "#1E1540", lineHeight: 19 }}>{r.note}</Text>
                      ) : null}

                      {/* Progress bar: Sent, Price ready, Confirmed */}
                      {!isClosed ? (
                        <View style={{ gap: 4 }}>
                          <View style={{ flexDirection: "row", gap: 6 }}>
                            {[1, 2, 3].map((idx) => (
                              <View
                                key={idx}
                                style={{
                                  flex: 1,
                                  height: 4,
                                  borderRadius: 2,
                                  backgroundColor: step >= idx ? "#5B33D6" : "#E5E7EB",
                                }}
                              />
                            ))}
                          </View>
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            {["Sent", "Price ready", "Confirmed"].map((lbl, idx) => (
                              <Text
                                key={lbl}
                                style={{
                                  flex: 1,
                                  fontSize: 11,
                                  fontWeight: step >= idx + 1 ? "700" : "500",
                                  color: step >= idx + 1 ? "#3F1FA8" : "#6B7280",
                                  textAlign: idx === 0 ? "left" : idx === 1 ? "center" : "right",
                                }}
                              >
                                {lbl}
                              </Text>
                            ))}
                          </View>
                        </View>
                      ) : null}

                      {/* Price offered box */}
                      {r.status === "price_offered" && r.price_total != null ? (
                        <View
                          style={{
                            backgroundColor: "#F4F1FF",
                            borderRadius: 16,
                            padding: 14,
                            gap: 10,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "800", color: "#5B5478", letterSpacing: 0.6 }}>
                            PRICE FOR YOUR REQUEST
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
                            <Text style={{ fontSize: 26, fontWeight: "800", color: "#3F1FA8" }}>
                              {formatInr(r.price_total)}
                            </Text>
                            <Text style={{ fontSize: 13, color: "#5B5478" }}>
                              for {r.duration_text}
                              {r.price_per_day != null ? ` · ${formatInr(r.price_per_day)} per day` : ""}
                            </Text>
                          </View>
                          {r.admin_message ? (
                            <Text style={{ fontSize: 13, color: "#1E1540" }}>{r.admin_message}</Text>
                          ) : null}
                          <Text style={{ fontSize: 12.5, color: "#5B5478" }}>
                            The nurse will come only after you agree.
                          </Text>

                          {canAct ? (
                            <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
                              <TouchableOpacity
                                accessibilityLabel="Agree and confirm"
                                disabled={busyId === r.id}
                                onPress={() => setAgreeModalItem(r)}
                                style={{
                                  flex: 1.3,
                                  minHeight: 44,
                                  borderRadius: 12,
                                  backgroundColor: "#5B33D6",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>
                                  Agree & confirm
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                accessibilityLabel="Decline price"
                                disabled={busyId === r.id}
                                onPress={() => handleDecline(r.id)}
                                style={{
                                  flex: 1,
                                  minHeight: 44,
                                  borderRadius: 12,
                                  borderWidth: 1,
                                  borderColor: "#D1D5DB",
                                  backgroundColor: "#FFFFFF",
                                  alignItems: "center",
                                  justifyContent: "center",
                                }}
                              >
                                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>
                                  Decline
                                </Text>
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#5B5478" }}>
                              Read-only access: only the patient can agree or decline.
                            </Text>
                          )}
                        </View>
                      ) : null}

                      {/* Confirmed green box */}
                      {(r.status === "confirmed" || r.status === "ASSIGNED") ? (
                        <View
                          style={{
                            backgroundColor: "#E6F6EC",
                            borderRadius: 14,
                            padding: 12,
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#14693A" }}>
                            You agreed · {r.assigned_nurse_name ? `Nurse ${r.assigned_nurse_name}` : "Your care provider"} will visit on {formatFriendlyDate(r.start_date, lang)}.
                          </Text>
                        </View>
                      ) : null}

                      {/* Declined / Unavailable reason */}
                      {(r.status === "admin_declined" || r.status === "NOT_AVAILABLE") && r.admin_message ? (
                        <View style={{ backgroundColor: "#FFF4F3", borderRadius: 12, padding: 10 }}>
                          <Text style={{ fontSize: 13, color: "#A31F18" }}>{r.admin_message}</Text>
                        </View>
                      ) : null}

                      {/* Cancel button while open */}
                      {canAct && (r.status === "sent" || r.status === "admin_reviewing" || r.status === "REQUESTED") ? (
                        <TouchableOpacity
                          disabled={busyId === r.id}
                          onPress={() => handleCancel(r.id)}
                          style={{
                            alignSelf: "flex-start",
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: "#E5E7EB",
                          }}
                        >
                          <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#5B5478" }}>
                            {busyId === r.id ? "Cancelling..." : "Cancel request"}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  );
                })
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {/* Date Picker Modal */}
      <Modal visible={pickerVisible} transparent animationType="fade" onRequestClose={() => setPickerVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 16, gap: 12 }}>
            {renderCalendarGrid()}
            <TouchableOpacity
              onPress={() => setPickerVisible(false)}
              style={{
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: "#E5E7EB",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Agree Confirmation Modal */}
      <Modal
        visible={Boolean(agreeModalItem)}
        transparent
        animationType="fade"
        onRequestClose={() => setAgreeModalItem(null)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", padding: 20 }}>
          <View style={{ backgroundColor: "#FFFFFF", borderRadius: 20, padding: 20, gap: 14 }}>
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>
              Confirm {formatInr(agreeModalItem?.price_total)} for{" "}
              {agreeModalItem ? formatFriendlyDate(agreeModalItem.start_date, lang) : ""} ({agreeModalItem?.duration_text})?
            </Text>
            <Text style={{ fontSize: 13.5, color: "#5B5478" }}>
              Once you confirm, we will assign your care provider and schedule the visit(s).
            </Text>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => setAgreeModalItem(null)}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D1D5DB",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmAgree}
                style={{
                  flex: 1,
                  minHeight: 44,
                  borderRadius: 12,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#FFFFFF" }}>Confirm</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
