import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AlertTriangle, Calendar, Clock, X } from "lucide-react-native";
import { ApiError, checkNurseSchedule, proposeVisitTime, Visit } from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const TIME_SLOTS = [
  "08:00 AM",
  "08:30 AM",
  "09:00 AM",
  "09:30 AM",
  "10:00 AM",
  "10:30 AM",
  "11:00 AM",
  "11:30 AM",
  "12:00 PM",
  "12:30 PM",
  "01:00 PM",
  "01:30 PM",
  "02:00 PM",
  "02:30 PM",
  "03:00 PM",
  "03:30 PM",
  "04:00 PM",
  "04:30 PM",
  "05:00 PM",
  "05:30 PM",
  "06:00 PM",
  "06:30 PM",
];

function slotTo24h(slot: string): { hour: number; minute: number } {
  const m = slot.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!m) return { hour: 10, minute: 0 };
  let hr = Number(m[1]);
  const mn = Number(m[2]);
  const ampm = m[3].toUpperCase();
  if (hr === 12) hr = ampm === "AM" ? 0 : 12;
  else if (ampm === "PM") hr += 12;
  return { hour: hr, minute: mn };
}

function getUpcomingDates(count = 7): string[] {
  const out: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i += 1) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    out.push(`${y}-${m}-${day}`);
  }
  return out;
}

export function ProposeTimeSheet({
  visible,
  token,
  visit,
  lang = "en",
  onClose,
  onProposed,
}: {
  visible: boolean;
  token: string;
  visit: Visit;
  lang?: AppLang;
  onClose: () => void;
  onProposed: (updated: Visit) => void;
}) {
  const dateOptions = useMemo(() => getUpcomingDates(7), []);
  const todayIso = dateOptions[0];
  const initialDate =
    visit.visit_date >= todayIso ? visit.visit_date : todayIso;

  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [selectedTime, setSelectedTime] = useState(visit.visit_time || "10:00 AM");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflictMsg, setConflictMsg] = useState("");
  const [suggestedSlots, setSuggestedSlots] = useState<string[]>([]);

  const availableSlots = useMemo(() => {
    if (selectedDate !== todayIso) return TIME_SLOTS;
    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();
    return TIME_SLOTS.filter((slot) => {
      const { hour, minute } = slotTo24h(slot);
      return hour * 60 + minute > nowMins;
    });
  }, [selectedDate, todayIso]);

  function handleConflictPayload(msg: string, slots: string[]) {
    setConflictMsg(msg);
    setSuggestedSlots(slots || []);
  }

  async function handleSubmit() {
    if (!reason.trim()) {
      setError("Please enter a short reason for the new time.");
      return;
    }
    setError("");
    setConflictMsg("");
    setSuggestedSlots([]);
    setBusy(true);

    try {
      const { hour, minute } = slotTo24h(selectedTime);
      const startIso = `${selectedDate}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00`;
      const check = await checkNurseSchedule(token, startIso, 60);
      if (!check.available) {
        const c = check.conflict;
        const msg = c?.visit_time
          ? `You already have a visit at ${c.visit_time} on ${formatFriendlyDate(c.visit_date || selectedDate, lang)}.`
          : "You already have a conflicting visit or care assignment at that time.";
        handleConflictPayload(msg, check.suggested_slots || []);
        setBusy(false);
        return;
      }

      const updated = await proposeVisitTime(
        token,
        visit.id,
        selectedDate,
        selectedTime,
        reason.trim()
      );
      onProposed(updated);
      onClose();
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409 && e.code === "NURSE_TIME_CONFLICT") {
        const d = e.detailObj || {};
        const pat = typeof d.patient_name === "string" ? d.patient_name : "";
        const tm = typeof d.conflicting_time === "string" ? d.conflicting_time : selectedTime;
        const msg = pat
          ? `You already have a visit with ${pat} at ${tm}.`
          : e.message;
        const slots = Array.isArray(d.suggested_slots)
          ? d.suggested_slots.map(String)
          : [];
        handleConflictPayload(msg, slots);
      } else {
        setError(e instanceof Error ? e.message : "Could not propose new time");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(23, 20, 58, 0.45)",
          justifyContent: "flex-end",
        }}
      >
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderTopLeftRadius: nurseTheme.radii.sheet,
            borderTopRightRadius: nurseTheme.radii.sheet,
            padding: 20,
            maxHeight: "88%",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: 14,
            }}
          >
            <Text
              style={{
                fontSize: 20,
                fontFamily: getNurseFont(lang, "extrabold"),
                fontWeight: "800",
                color: nurseTheme.colors.ink,
              }}
            >
              {getNurseStr(lang, "proposeNewTime")}
            </Text>
            <TouchableOpacity
              onPress={onClose}
              accessibilityLabel="Close"
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                backgroundColor: nurseTheme.colors.background,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <X size={20} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <Calendar size={16} color={nurseTheme.colors.primary} />
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                }}
              >
                Select date
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginBottom: 16 }}
            >
              <View style={{ flexDirection: "row", gap: 8 }}>
                {dateOptions.map((d) => {
                  const active = d === selectedDate;
                  return (
                    <TouchableOpacity
                      key={d}
                      onPress={() => {
                        setSelectedDate(d);
                        setConflictMsg("");
                      }}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 14,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: active
                          ? nurseTheme.colors.primary
                          : nurseTheme.colors.background,
                        borderWidth: 1,
                        borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, "bold"),
                          fontWeight: "700",
                          color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                        }}
                      >
                        {formatFriendlyDate(d, lang)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <Clock size={16} color={nurseTheme.colors.primary} />
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: nurseTheme.colors.ink,
                }}
              >
                Select time
              </Text>
            </View>
            {availableSlots.length === 0 ? (
              <Text style={{ fontSize: 15, color: nurseTheme.colors.muted, marginBottom: 16 }}>
                No remaining slots today. Choose another date.
              </Text>
            ) : (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
                {availableSlots.map((slot) => {
                  const active = slot === selectedTime;
                  return (
                    <TouchableOpacity
                      key={slot}
                      onPress={() => {
                        setSelectedTime(slot);
                        setConflictMsg("");
                      }}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 12,
                        borderRadius: nurseTheme.radii.control,
                        backgroundColor: active
                          ? nurseTheme.colors.primary
                          : nurseTheme.colors.background,
                        borderWidth: 1,
                        borderColor: active ? nurseTheme.colors.primary : nurseTheme.colors.line,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontFamily: getNurseFont(lang, "semibold"),
                          fontWeight: "600",
                          color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                        }}
                      >
                        {slot}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            <Text
              style={{
                fontSize: 16,
                fontFamily: getNurseFont(lang, "bold"),
                fontWeight: "700",
                color: nurseTheme.colors.ink,
                marginBottom: 8,
              }}
            >
              Reason
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
              {["Schedule conflict", "Patient requested", "Travel delay"].map((preset) => (
                <TouchableOpacity
                  key={preset}
                  onPress={() => setReason(preset)}
                  style={{
                    minHeight: 40,
                    paddingHorizontal: 12,
                    borderRadius: nurseTheme.radii.pill,
                    backgroundColor: nurseTheme.colors.lavender,
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14,
                      fontFamily: getNurseFont(lang, "semibold"),
                      fontWeight: "600",
                      color: nurseTheme.colors.primary,
                    }}
                  >
                    {preset}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={reason}
              onChangeText={setReason}
              placeholder="Enter reason for time change"
              placeholderTextColor={nurseTheme.colors.muted}
              style={{
                backgroundColor: nurseTheme.colors.background,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                borderRadius: nurseTheme.radii.control,
                paddingHorizontal: 14,
                paddingVertical: 12,
                fontSize: 16,
                minHeight: 48,
                color: nurseTheme.colors.ink,
                marginBottom: 14,
              }}
            />

            {conflictMsg ? (
              <View
                style={{
                  backgroundColor: nurseTheme.colors.badBg,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.badText,
                  borderRadius: nurseTheme.radii.control,
                  padding: 14,
                  marginBottom: 14,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <AlertTriangle size={18} color={nurseTheme.colors.badText} />
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 16,
                      fontFamily: getNurseFont(lang, "bold"),
                      fontWeight: "700",
                      color: nurseTheme.colors.badText,
                    }}
                  >
                    {conflictMsg}
                  </Text>
                </View>
                {suggestedSlots.length > 0 ? (
                  <>
                    <Text
                      style={{
                        fontSize: 14,
                        fontFamily: getNurseFont(lang, "medium"),
                        color: nurseTheme.colors.ink,
                        marginBottom: 8,
                      }}
                    >
                      Tap a free slot to select it:
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      {suggestedSlots.map((slot) => (
                        <TouchableOpacity
                          key={slot}
                          onPress={() => {
                            setSelectedTime(slot);
                            setConflictMsg("");
                          }}
                          style={{
                            minHeight: 48,
                            paddingHorizontal: 14,
                            borderRadius: nurseTheme.radii.pill,
                            backgroundColor: nurseTheme.colors.surface,
                            borderWidth: 1,
                            borderColor: nurseTheme.colors.primary,
                            justifyContent: "center",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 15,
                              fontFamily: getNurseFont(lang, "bold"),
                              fontWeight: "700",
                              color: nurseTheme.colors.primary,
                            }}
                          >
                            {slot}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                ) : null}
              </View>
            ) : null}

            {error ? (
              <Text
                style={{
                  fontSize: 15,
                  color: nurseTheme.colors.badText,
                  fontWeight: "600",
                  marginBottom: 12,
                }}
              >
                {error}
              </Text>
            ) : null}

            <TouchableOpacity
              disabled={busy || availableSlots.length === 0}
              onPress={handleSubmit}
              style={{
                backgroundColor: nurseTheme.colors.primary,
                borderRadius: nurseTheme.radii.control,
                minHeight: 50,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: busy || availableSlots.length === 0 ? 0.6 : 1,
                marginBottom: 8,
              }}
            >
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
              <Text
                style={{
                  fontSize: 16,
                  fontFamily: getNurseFont(lang, "bold"),
                  fontWeight: "700",
                  color: "#FFFFFF",
                }}
              >
                {busy ? "Checking & sending..." : "Send proposal"}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
