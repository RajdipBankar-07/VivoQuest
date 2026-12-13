import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  MessageSquare,
  Phone,
  RefreshCw,
  UserPlus,
  X,
} from "lucide-react-native";
import {
  ApiError,
  cannotAttendVisit,
  CoverCandidate,
  CoverRequestItem,
  createCoverRequest,
  createSupportRequest,
  fetchCoverCandidates,
  fetchNurseVisits,
  NurseVisit,
  requestVisitReschedule,
  Visit,
  VisitCoverOptions,
} from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const REASONS = [
  { key: "SICK", labelKey: "reasonSick" as const },
  { key: "EMERGENCY", labelKey: "reasonEmergency" as const },
  { key: "TRANSPORT", labelKey: "reasonTransport" as const },
  { key: "OTHER", labelKey: "reasonOther" as const },
];

type Step2Mode = "cover" | "reschedule" | "support";

function formatCountdown(expiresAtIso: string): { text: string; expired: boolean } {
  const ms = Date.parse(expiresAtIso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return { text: "00:00", expired: true };
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    text: `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`,
    expired: false,
  };
}

export function CannotAttendSheet({
  visible,
  token,
  visit,
  otherVisits = [],
  initialOptions = null,
  lang = "en",
  onClose,
  onRescheduled,
  onSupportSent,
  onCoverSent,
  onOpenNurseChat,
  onOpenAskCover,
}: {
  visible: boolean;
  token: string;
  visit: NurseVisit;
  otherVisits?: NurseVisit[];
  initialOptions?: VisitCoverOptions | null;
  lang?: AppLang;
  onClose: () => void;
  onRescheduled?: (updated: Visit) => void;
  onSupportSent?: () => void;
  onCoverSent?: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
  onOpenAskCover?: (visit: NurseVisit, reasonNote?: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(initialOptions ? 2 : 1);
  const [reason, setReason] = useState<string>("SICK");
  const [note, setNote] = useState("");
  const [selectedExtraIds, setSelectedExtraIds] = useState<number[]>([]);
  const [options, setOptions] = useState<VisitCoverOptions | null>(initialOptions);
  const [candidates, setCandidates] = useState<CoverCandidate[]>(
    initialOptions?.cover_candidates || []
  );
  const [mode, setMode] = useState<Step2Mode>("cover");

  // Cover request state
  const [sentCoverReq, setSentCoverReq] = useState<CoverRequestItem | null>(null);
  const [sentCandidateName, setSentCandidateName] = useState("");
  const [sentCandidateId, setSentCandidateId] = useState<number | null>(null);
  const [sentCandidatePhone, setSentCandidatePhone] = useState<string | null>(null);
  const [coverAcceptedByColleague, setCoverAcceptedByColleague] = useState(false);
  const [cancelNotice, setCancelNotice] = useState("");
  const [countdownText, setCountdownText] = useState("60:00");
  const [isExpired, setIsExpired] = useState(false);

  // Reschedule state
  const [newDate, setNewDate] = useState(visit.visit_date);
  const [newTime, setNewTime] = useState(visit.visit_time);

  // Support state
  const [supportNote, setSupportNote] = useState("");
  const [supportDone, setSupportDone] = useState(false);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (visible) {
      if (initialOptions) {
        setStep(2);
        setOptions(initialOptions);
        setCandidates(initialOptions.cover_candidates || []);
      } else {
        setStep(1);
        setOptions(null);
        setCandidates([]);
      }
      setNewDate(visit.visit_date);
      setNewTime(visit.visit_time);
      setError("");
      setSupportDone(false);
    }
  }, [visible, initialOptions, visit.visit_date, visit.visit_time]);

  useEffect(() => {
    if (!sentCoverReq?.expires_at) return;
    const tick = () => {
      const c = formatCountdown(sentCoverReq.expires_at);
      setCountdownText(c.text);
      setIsExpired(c.expired);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [sentCoverReq]);

  useEffect(() => {
    if (!visible || !sentCoverReq || coverAcceptedByColleague || isExpired) return;
    const poll = setInterval(async () => {
      try {
        const visits = await fetchNurseVisits(token);
        const stillMine = visits.some((v) => v.id === visit.id);
        if (!stillMine) {
          setCoverAcceptedByColleague(true);
          onCoverSent?.();
        }
      } catch {
        // ignore transient poll error
      }
    }, 8000);
    return () => clearInterval(poll);
  }, [visible, sentCoverReq, coverAcceptedByColleague, isExpired, token, visit.id, onCoverSent]);

  function resetAndClose() {
    if (busyKey) return;
    setError("");
    setCancelNotice("");
    setNote("");
    setSupportNote("");
    setSelectedExtraIds([]);
    setSentCoverReq(null);
    setSentCandidateName("");
    setSentCandidateId(null);
    setSentCandidatePhone(null);
    setCoverAcceptedByColleague(false);
    setSupportDone(false);
    setMode("cover");
    onClose();
  }

  async function handleStep1Continue() {
    if (busyKey) return;
    if (onOpenAskCover) {
      const reasonText = [reason, note.trim()].filter(Boolean).join(": ");
      resetAndClose();
      onOpenAskCover(visit, reasonText);
      return;
    }
    setError("");
    setBusyKey("step1");
    try {
      const res = await cannotAttendVisit(
        token,
        visit.id,
        reason,
        note.trim(),
        selectedExtraIds.length ? selectedExtraIds : undefined
      );
      setOptions(res);
      setCandidates(res.cover_candidates || []);
      setStep(2);
    } catch {
      setError("We could not load nurses right now. Please try again.");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRefreshCandidates() {
    if (busyKey) return;
    setError("");
    setBusyKey("refresh");
    try {
      const list = await fetchCoverCandidates(token, visit.id);
      setCandidates(list);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not refresh candidates");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendCoverRequest(cand: CoverCandidate) {
    if (busyKey) return;
    setError("");
    setCancelNotice("");
    setBusyKey(`cover_${cand.nurse_id}`);
    try {
      const req = await createCoverRequest(token, visit.id, cand.nurse_id, note.trim());
      setSentCoverReq(req);
      setSentCandidateName(cand.display_name || cand.first_name);
      setSentCandidateId(cand.nurse_id);
      setSentCandidatePhone(cand.phone || null);
      setCoverAcceptedByColleague(false);
      setIsExpired(false);
      onCoverSent?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send cover request");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleOpenMessage(
    otherNurseId: number,
    coverRequestId?: number | null,
    otherNurseName?: string | null
  ) {
    if (busyKey || !onOpenNurseChat) return;
    setError("");
    setBusyKey(`msg_${otherNurseId}`);
    try {
      await onOpenNurseChat(
        otherNurseId,
        coverRequestId ?? null,
        visit.id,
        otherNurseName ?? null,
        visit.visit_date
      );
      resetAndClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not open chat");
    } finally {
      setBusyKey(null);
    }
  }

  function handleCallPhone(phone: string) {
    Linking.openURL(`tel:${phone}`).catch(() => {
      setError("Could not open phone dialer on this device.");
    });
  }

  async function handleReschedule() {
    if (busyKey) return;
    setError("");
    setBusyKey("reschedule");
    try {
      const updated = await requestVisitReschedule(token, visit.id, {
        visit_date: newDate.trim(),
        visit_time: newTime.trim(),
        reason: note.trim() || reason,
      });
      onRescheduled?.(updated);
      resetAndClose();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.code) {
        if (e.code === "CRITICAL_VISIT") setError(getNurseStr(lang, "blockCriticalVisit"));
        else if (e.code === "FIRST_VISIT") setError(getNurseStr(lang, "blockFirstVisit"));
        else if (e.code === "TOO_FAR") setError(getNurseStr(lang, "blockTooFar"));
        else setError(e.message);
      } else {
        setError(e instanceof Error ? e.message : "Could not reschedule visit");
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendSupport() {
    if (busyKey) return;
    setError("");
    setBusyKey("support");
    try {
      await createSupportRequest(token, visit.id, {
        type: "NO_COVER",
        note: supportNote.trim() || note.trim() || reason,
        visit_ids: selectedExtraIds.length ? [visit.id, ...selectedExtraIds] : undefined,
      });
      setSupportDone(true);
      onSupportSent?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send support request");
    } finally {
      setBusyKey(null);
    }
  }

  function getRescheduleBlockText(code: string | null | undefined): string {
    if (code === "CRITICAL_VISIT") return getNurseStr(lang, "blockCriticalVisit");
    if (code === "FIRST_VISIT") return getNurseStr(lang, "blockFirstVisit");
    if (code === "TOO_FAR") return getNurseStr(lang, "blockTooFar");
    return getNurseStr(lang, "blockFirstVisit");
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={resetAndClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(15, 23, 42, 0.45)",
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: "88%",
            padding: 20,
            paddingBottom: 28,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 8,
            }}
          >
            <Text
              style={{
                flex: 1,
                fontSize: 19,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.ink,
              }}
            >
              {getNurseStr(lang, "cantAttendTitle")}
            </Text>
            <TouchableOpacity
              onPress={resetAndClose}
              disabled={busyKey !== null}
              style={{ width: 48, height: 48, alignItems: "center", justifyContent: "center" }}
            >
              <X size={22} color={nurseTheme.colors.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {step === 1 ? (
              <View style={{ gap: 12 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontFamily: getNurseFont(lang, "regular"),
                    color: nurseTheme.colors.muted,
                  }}
                >
                  {getNurseStr(lang, "cantAttendSubtitle")}
                </Text>

                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {REASONS.map((r) => {
                    const active = reason === r.key;
                    return (
                      <TouchableOpacity
                        key={r.key}
                        disabled={busyKey !== null}
                        onPress={() => setReason(r.key)}
                        style={{
                          minHeight: 48,
                          paddingHorizontal: 14,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                          backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 14,
                            fontWeight: active ? "700" : "600",
                            color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                          }}
                        >
                          {getNurseStr(lang, r.labelKey)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TextInput
                  value={note}
                  onChangeText={setNote}
                  editable={busyKey === null}
                  placeholder={getNurseStr(lang, "noteOptional")}
                  placeholderTextColor={nurseTheme.colors.muted}
                  multiline
                  style={{
                    minHeight: 70,
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: nurseTheme.radii.control,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    fontSize: 15,
                    color: nurseTheme.colors.ink,
                    backgroundColor: nurseTheme.colors.background,
                    textAlignVertical: "top",
                  }}
                />

                {otherVisits.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {getNurseStr(lang, "selectVisitsOptional")}
                    </Text>
                    {otherVisits.slice(0, 5).map((ov) => {
                      const checked = selectedExtraIds.includes(ov.id);
                      return (
                        <TouchableOpacity
                          key={ov.id}
                          onPress={() =>
                            setSelectedExtraIds((prev) =>
                              checked ? prev.filter((x) => x !== ov.id) : [...prev, ov.id]
                            )
                          }
                          style={{
                            minHeight: 48,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            paddingHorizontal: 12,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: checked ? nurseTheme.colors.primary : nurseTheme.colors.line,
                            backgroundColor: checked ? nurseTheme.colors.lavender : "#FFFFFF",
                          }}
                        >
                          <View
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 6,
                              borderWidth: 2,
                              borderColor: checked ? nurseTheme.colors.primary : nurseTheme.colors.line,
                              backgroundColor: checked ? nurseTheme.colors.primary : "#FFFFFF",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            {checked ? <Check size={14} color="#FFFFFF" /> : null}
                          </View>
                          <Text style={{ flex: 1, fontSize: 14, fontWeight: "600", color: nurseTheme.colors.ink }}>
                            {formatFriendlyDate(ov.visit_date, lang)} · {ov.visit_time}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ) : null}

                {error ? (
                  <Text style={{ color: nurseTheme.colors.badText, fontSize: 14, fontWeight: "600" }}>
                    {error}
                  </Text>
                ) : null}

                <TouchableOpacity
                  disabled={busyKey !== null}
                  onPress={handleStep1Continue}
                  style={{
                    backgroundColor: nurseTheme.colors.primary,
                    borderRadius: nurseTheme.radii.control,
                    minHeight: 48,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    opacity: busyKey !== null ? 0.65 : 1,
                  }}
                >
                  {busyKey === "step1" ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                    {getNurseStr(lang, "continueBtn")}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={{ gap: 12 }}>
                <View
                  style={{
                    backgroundColor: nurseTheme.colors.lavender,
                    borderRadius: 12,
                    padding: 12,
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                    {getNurseStr(lang, "otherVisitsStayWithYou")}
                  </Text>
                </View>

                {/* Step 2 Choice Tabs */}
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {(
                    [
                      { key: "cover", label: getNurseStr(lang, "findCoverNurse") },
                      { key: "reschedule", label: getNurseStr(lang, "moveToAnotherDay") },
                      { key: "support", label: getNurseStr(lang, "noNurseAskAdmin") },
                    ] as { key: Step2Mode; label: string }[]
                  ).map((tab) => {
                    const active = mode === tab.key;
                    return (
                      <TouchableOpacity
                        key={tab.key}
                        onPress={() => {
                          setMode(tab.key);
                          setError("");
                        }}
                        style={{
                          flex: 1,
                          minHeight: 48,
                          paddingHorizontal: 8,
                          paddingVertical: 8,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                          backgroundColor: active ? nurseTheme.colors.lavender : "#FFFFFF",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text
                          numberOfLines={2}
                          style={{
                            fontSize: 12.5,
                            fontWeight: "700",
                            textAlign: "center",
                            color: active ? nurseTheme.colors.primary : nurseTheme.colors.ink,
                          }}
                        >
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {error ? (
                  <Text style={{ color: nurseTheme.colors.badText, fontSize: 14, fontWeight: "600" }}>
                    {error}
                  </Text>
                ) : null}

                {mode === "cover" ? (
                  sentCoverReq ? (
                    <View
                      style={{
                        backgroundColor: coverAcceptedByColleague
                          ? nurseTheme.colors.okBg
                          : isExpired
                          ? nurseTheme.colors.warnBg
                          : nurseTheme.colors.lavender,
                        borderRadius: nurseTheme.radii.card,
                        padding: 16,
                        gap: 12,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15.5,
                          fontWeight: "700",
                          color: coverAcceptedByColleague
                            ? nurseTheme.colors.okText
                            : isExpired
                            ? nurseTheme.colors.warnText
                            : nurseTheme.colors.primary,
                        }}
                      >
                        {coverAcceptedByColleague
                          ? getNurseStr(lang, "coverAcceptedBanner", {
                              name: sentCandidateName,
                              date: formatFriendlyDate(visit.visit_date, lang),
                            })
                          : isExpired
                          ? getNurseStr(lang, "coverExpiredBanner", { name: sentCandidateName })
                          : getNurseStr(lang, "waitingForCover", {
                              name: sentCandidateName,
                              time: countdownText,
                            })}
                      </Text>

                      {cancelNotice ? (
                        <Text style={{ fontSize: 13.5, fontWeight: "600", color: nurseTheme.colors.warnText }}>
                          {cancelNotice}
                        </Text>
                      ) : null}

                      {!coverAcceptedByColleague ? (
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                          {sentCandidatePhone ? (
                            <TouchableOpacity
                              disabled={busyKey !== null}
                              onPress={() => handleCallPhone(sentCandidatePhone)}
                              accessibilityLabel={`${getNurseStr(lang, "callBtn")} ${sentCandidateName}`}
                              style={{
                                minHeight: 48,
                                paddingHorizontal: 14,
                                borderRadius: nurseTheme.radii.control,
                                borderWidth: 1,
                                borderColor: nurseTheme.colors.line,
                                backgroundColor: "#FFFFFF",
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                              }}
                            >
                              <Phone size={16} color={nurseTheme.colors.primary} />
                              <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                                {getNurseStr(lang, "callBtn")}
                              </Text>
                            </TouchableOpacity>
                          ) : null}

                          {sentCandidateId && onOpenNurseChat ? (
                            <TouchableOpacity
                              disabled={busyKey !== null}
                              onPress={() =>
                                handleOpenMessage(sentCandidateId, sentCoverReq.id, sentCandidateName)
                              }
                              accessibilityLabel={`${getNurseStr(lang, "messageBtn")} ${sentCandidateName}`}
                              style={{
                                minHeight: 48,
                                paddingHorizontal: 14,
                                borderRadius: nurseTheme.radii.control,
                                borderWidth: 1,
                                borderColor: nurseTheme.colors.line,
                                backgroundColor: "#FFFFFF",
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                              }}
                            >
                              {busyKey === `msg_${sentCandidateId}` ? (
                                <ActivityIndicator size="small" color={nurseTheme.colors.primary} />
                              ) : (
                                <MessageSquare size={16} color={nurseTheme.colors.primary} />
                              )}
                              <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                                {getNurseStr(lang, "messageBtn")}
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      ) : null}

                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        {!coverAcceptedByColleague ? (
                          <TouchableOpacity
                            disabled={busyKey !== null}
                            onPress={() => {
                              setSentCoverReq(null);
                              setCancelNotice("");
                              handleRefreshCandidates();
                            }}
                            style={{
                              flex: 1,
                              minHeight: 48,
                              borderRadius: nurseTheme.radii.control,
                              backgroundColor: nurseTheme.colors.primary,
                              alignItems: "center",
                              justifyContent: "center",
                              paddingHorizontal: 12,
                            }}
                          >
                            <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                              {getNurseStr(lang, "pickAnotherNurse")}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        {!coverAcceptedByColleague ? (
                          <TouchableOpacity
                            disabled={busyKey !== null}
                            onPress={() => setCancelNotice(getNurseStr(lang, "cancelCoverNeedsBackend"))}
                            accessibilityLabel={getNurseStr(lang, "cancelRequestBtn")}
                            style={{
                              minHeight: 48,
                              paddingHorizontal: 14,
                              borderRadius: nurseTheme.radii.control,
                              borderWidth: 1,
                              borderColor: nurseTheme.colors.badText,
                              backgroundColor: "#FFFFFF",
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
                              {getNurseStr(lang, "cancelRequestBtn")}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          onPress={resetAndClose}
                          style={{
                            minHeight: 48,
                            paddingHorizontal: 16,
                            borderRadius: nurseTheme.radii.control,
                            borderWidth: 1,
                            borderColor: nurseTheme.colors.line,
                            backgroundColor: "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                            OK
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                        <TouchableOpacity
                          disabled={busyKey !== null}
                          onPress={handleRefreshCandidates}
                          style={{
                            minHeight: 40,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            paddingHorizontal: 10,
                          }}
                        >
                          <RefreshCw size={15} color={nurseTheme.colors.primary} />
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                            Refresh
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {(() => {
                        const validCandidates = candidates.filter((c) => Boolean(c.phone));
                        const hadMissingPhone = candidates.length > validCandidates.length;
                        if (hadMissingPhone && validCandidates.length === 0) {
                          return (
                            <View
                              style={{
                                backgroundColor: nurseTheme.colors.badBg,
                                borderRadius: 14,
                                padding: 16,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.badText, textAlign: "center" }}>
                                {getNurseStr(lang, "candidatePhoneMissingError")}
                              </Text>
                            </View>
                          );
                        }
                        if (validCandidates.length === 0) {
                          return (
                            <View
                              style={{
                                backgroundColor: nurseTheme.colors.background,
                                borderRadius: 14,
                                padding: 16,
                                alignItems: "center",
                              }}
                            >
                              <Text style={{ fontSize: 14.5, color: nurseTheme.colors.muted, textAlign: "center" }}>
                                {getNurseStr(lang, "noCoverCandidates")}
                              </Text>
                            </View>
                          );
                        }
                        return validCandidates.map((c) => {
                          const isSending = busyKey === `cover_${c.nurse_id}`;
                          const isOpeningMsg = busyKey === `msg_${c.nurse_id}`;
                          const fullName = c.display_name || c.first_name;
                          return (
                            <View
                              key={c.nurse_id}
                              style={{
                                borderWidth: 1,
                                borderColor: nurseTheme.colors.line,
                                borderRadius: 16,
                                padding: 14,
                                backgroundColor: "#FFFFFF",
                                gap: 8,
                              }}
                            >
                              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                                <Text style={{ fontSize: 16.5, fontWeight: "800", color: nurseTheme.colors.ink }}>
                                  {fullName}
                                </Text>
                                <Text style={{ fontSize: 13, fontWeight: "600", color: nurseTheme.colors.muted }}>
                                  {c.area}
                                  {c.distance_km !== null ? ` · ${c.distance_km} km` : ""}
                                </Text>
                              </View>
                              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                                {c.seen_before ? (
                                  <View style={{ backgroundColor: nurseTheme.colors.okBg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: nurseTheme.colors.okText }}>
                                      {getNurseStr(lang, "seenPatientBefore")}
                                    </Text>
                                  </View>
                                ) : null}
                                <View style={{ backgroundColor: nurseTheme.colors.lavender, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                                  <Text style={{ fontSize: 11.5, fontWeight: "700", color: nurseTheme.colors.primary }}>
                                    {getNurseStr(lang, "visitsTodayLoad", { count: c.todays_load })}
                                  </Text>
                                </View>
                                {c.skills.map((sk) => (
                                  <View key={sk} style={{ backgroundColor: nurseTheme.colors.background, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: nurseTheme.colors.muted }}>
                                      {sk}
                                    </Text>
                                  </View>
                                ))}
                              </View>
                              <View style={{ flexDirection: "row", gap: 8 }}>
                                <TouchableOpacity
                                  disabled={busyKey !== null}
                                  onPress={() => handleCallPhone(c.phone!)}
                                  accessibilityLabel={`${getNurseStr(lang, "callBtn")} ${fullName}`}
                                  style={{
                                    minHeight: 48,
                                    paddingHorizontal: 14,
                                    borderRadius: nurseTheme.radii.control,
                                    borderWidth: 1,
                                    borderColor: nurseTheme.colors.line,
                                    backgroundColor: nurseTheme.colors.surface,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 6,
                                    opacity: busyKey !== null ? 0.65 : 1,
                                  }}
                                >
                                  <Phone size={16} color={nurseTheme.colors.primary} />
                                  <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                                    {getNurseStr(lang, "callBtn")}
                                  </Text>
                                </TouchableOpacity>

                                {onOpenNurseChat ? (
                                  <TouchableOpacity
                                    disabled={busyKey !== null}
                                    onPress={() => handleOpenMessage(c.nurse_id, null, fullName)}
                                    accessibilityLabel={`${getNurseStr(lang, "messageBtn")} ${fullName}`}
                                    style={{
                                      minHeight: 48,
                                      paddingHorizontal: 14,
                                      borderRadius: nurseTheme.radii.control,
                                      borderWidth: 1,
                                      borderColor: nurseTheme.colors.line,
                                      backgroundColor: nurseTheme.colors.surface,
                                      flexDirection: "row",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      gap: 6,
                                      opacity: busyKey !== null ? 0.65 : 1,
                                    }}
                                  >
                                    {isOpeningMsg ? (
                                      <ActivityIndicator size="small" color={nurseTheme.colors.primary} />
                                    ) : (
                                      <MessageSquare size={16} color={nurseTheme.colors.primary} />
                                    )}
                                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                                      {getNurseStr(lang, "messageBtn")}
                                    </Text>
                                  </TouchableOpacity>
                                ) : null}

                                <TouchableOpacity
                                  disabled={busyKey !== null}
                                  onPress={() => handleSendCoverRequest(c)}
                                  accessibilityLabel={`${getNurseStr(lang, "sendRequest")} ${fullName}`}
                                  style={{
                                    flex: 1,
                                    minHeight: 48,
                                    borderRadius: nurseTheme.radii.control,
                                    backgroundColor: nurseTheme.colors.primary,
                                    flexDirection: "row",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    gap: 8,
                                    opacity: busyKey !== null ? 0.65 : 1,
                                  }}
                                >
                                  {isSending ? (
                                    <ActivityIndicator size="small" color="#FFFFFF" />
                                  ) : (
                                    <UserPlus size={16} color="#FFFFFF" />
                                  )}
                                  <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                                    {getNurseStr(lang, "sendRequest")}
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          );
                        });
                      })()}
                    </View>
                  )
                ) : mode === "reschedule" ? (
                  !options?.can_reschedule ? (
                    <View
                      style={{
                        backgroundColor: nurseTheme.colors.warnBg,
                        borderRadius: 14,
                        padding: 14,
                        gap: 8,
                      }}
                    >
                      <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                        {getRescheduleBlockText(options?.reschedule_block_reason)}
                      </Text>
                    </View>
                  ) : (
                    <View style={{ gap: 10 }}>
                      <Text style={{ fontSize: 13.5, fontWeight: "600", color: nurseTheme.colors.muted }}>
                        {getNurseStr(lang, "patientMustAcceptTime")}
                      </Text>
                      <TextInput
                        value={newDate}
                        onChangeText={setNewDate}
                        placeholder="YYYY-MM-DD"
                        style={{
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: nurseTheme.colors.line,
                          borderRadius: nurseTheme.radii.control,
                          paddingHorizontal: 14,
                          fontSize: 15,
                          color: nurseTheme.colors.ink,
                        }}
                      />
                      <TextInput
                        value={newTime}
                        onChangeText={setNewTime}
                        placeholder="10:00 AM"
                        style={{
                          minHeight: 48,
                          borderWidth: 1,
                          borderColor: nurseTheme.colors.line,
                          borderRadius: nurseTheme.radii.control,
                          paddingHorizontal: 14,
                          fontSize: 15,
                          color: nurseTheme.colors.ink,
                        }}
                      />
                      <TouchableOpacity
                        disabled={busyKey !== null}
                        onPress={handleReschedule}
                        style={{
                          minHeight: 48,
                          borderRadius: nurseTheme.radii.control,
                          backgroundColor: nurseTheme.colors.primary,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "center",
                          gap: 8,
                          opacity: busyKey !== null ? 0.65 : 1,
                        }}
                      >
                        {busyKey === "reschedule" ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <CalendarClock size={16} color="#FFFFFF" />
                        )}
                        <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                          {getNurseStr(lang, "moveToAnotherDay")}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )
                ) : supportDone ? (
                  <View
                    style={{
                      backgroundColor: nurseTheme.colors.okBg,
                      borderRadius: 14,
                      padding: 16,
                      gap: 12,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                      <CheckCircle2 size={20} color={nurseTheme.colors.okText} />
                      <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.okText }}>
                        {getNurseStr(lang, "adminInformedResponsible")}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={resetAndClose}
                      style={{
                        minHeight: 48,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: nurseTheme.colors.primary,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>OK</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <TextInput
                      value={supportNote}
                      onChangeText={setSupportNote}
                      placeholder={getNurseStr(lang, "noteOptional")}
                      placeholderTextColor={nurseTheme.colors.muted}
                      multiline
                      style={{
                        minHeight: 76,
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: nurseTheme.radii.control,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        fontSize: 15,
                        color: nurseTheme.colors.ink,
                        textAlignVertical: "top",
                      }}
                    />
                    <TouchableOpacity
                      disabled={busyKey !== null}
                      onPress={handleSendSupport}
                      style={{
                        minHeight: 48,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: nurseTheme.colors.badText,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: 8,
                        opacity: busyKey !== null ? 0.65 : 1,
                      }}
                    >
                      {busyKey === "support" ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <AlertTriangle size={16} color="#FFFFFF" />
                      )}
                      <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                        {getNurseStr(lang, "sendToAdmin")}
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
