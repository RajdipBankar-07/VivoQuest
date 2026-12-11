import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AlertTriangle, Frown, Meh, MessageCircle, Mic, MicOff, Smile } from "lucide-react-native";
import {
  CheckinInputMethod,
  CheckinMood,
  fetchPatientCheckins,
  getLocalIsoDate,
  PatientCheckinItem,
  upsertPatientCheckin,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, STRINGS } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { detectLanguageCode, useVoiceDictation } from "../../utils/voiceInput";

const SYMPTOM_OPTIONS = ["Fever", "Pain", "Dizzy", "Breathless", "No appetite"];

export default function PatientFeelingScreen({
  token,
  patientName,
  lang = "en",
  onBack,
  onOpenMessages,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  onBack: () => void;
  onOpenMessages: () => void;
}) {
  const [checkins, setCheckins] = useState<PatientCheckinItem[]>([]);
  const [mood, setMood] = useState<CheckinMood | null>(null);
  const [symptoms, setSymptoms] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [inputMethod, setInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [originalLang, setOriginalLang] = useState<string>("en");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedItem, setSavedItem] = useState<PatientCheckinItem | null>(null);

  const t = STRINGS[lang];

  const handleVoiceTranscript = useCallback((spoken: string, detectedLang: string) => {
    setInputMethod("VOICE");
    setOriginalLang(detectedLang || detectLanguageCode(spoken));
    setNote((prev) => (prev.trim() ? `${prev.trim()} ${spoken}` : spoken));
  }, []);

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
      setError("");
      try {
        const list = await fetchPatientCheckins(token, 14);
        setCheckins(list);
        const todayIso = getLocalIsoDate();
        const todays = list.find((c) => c.checkin_date === todayIso);
        if (todays) {
          setMood(todays.mood);
          setSymptoms(todays.symptoms || []);
          setNote(todays.original_text || todays.note || "");
          setInputMethod(todays.input_method || "TYPED");
          if (todays.original_lang) {
            setOriginalLang(todays.original_lang);
          }
          setSavedItem(todays);
        } else {
          setMood(null);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load check-ins");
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

  function toggleSymptom(sym: string) {
    setSymptoms((prev) => (prev.includes(sym) ? prev.filter((s) => s !== sym) : [...prev, sym]));
  }

  async function handleSave() {
    if (saving || mood === null) return;
    setSaving(true);
    setError("");
    try {
      const cleanText = note.trim();
      const detected = inputMethod === "VOICE" ? originalLang : detectLanguageCode(cleanText);
      const saved = await upsertPatientCheckin(token, {
        mood,
        symptoms,
        note: cleanText,
        original_text: cleanText,
        original_lang: detected,
        input_method: inputMethod,
        checkin_date: getLocalIsoDate(),
      });
      setSavedItem(saved);
      setCheckins((prev) => {
        const filtered = prev.filter((c) => c.id !== saved.id && c.checkin_date !== saved.checkin_date);
        return [saved, ...filtered];
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not save check-in");
    } finally {
      setSaving(false);
    }
  }

  const showEscalationBanner = Boolean(savedItem?.escalated || savedItem?.alert_level === "ADVISE_DOCTOR");

  const moods: Array<{ key: CheckinMood; label: string; icon: typeof Smile }> = [
    { key: "GOOD", label: t.moodGood, icon: Smile },
    { key: "OKAY", label: t.moodOkay, icon: Meh },
    { key: "NOT_WELL", label: t.moodNotWell, icon: Frown },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={t.tileFeeling} patientName={patientName} onBack={onBack} />
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}
        {loading ? (
          <LoadingState count={4} />
        ) : (
          <>
            {/* Mood Selection */}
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
              <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary }}>
                {t.tileFeeling}
              </Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {moods.map(({ key, label, icon: IconComp }) => {
                  const selected = mood === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      accessibilityLabel={label}
                      onPress={() => setMood(key)}
                      style={{
                        flex: 1,
                        minHeight: 68,
                        borderRadius: theme.radii.lg,
                        borderWidth: selected ? 2 : 1,
                        borderColor: selected ? theme.colors.primary : theme.colors.border,
                        backgroundColor: selected ? theme.colors.primaryTint : theme.colors.card,
                        alignItems: "center",
                        justifyContent: "center",
                        paddingVertical: 10,
                        gap: 6,
                      }}
                    >
                      <IconComp size={24} color={selected ? theme.colors.primary : theme.colors.textSecondary} />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "700",
                          color: selected ? theme.colors.primaryDark : theme.colors.textPrimary,
                        }}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Symptom Chips */}
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 4 }}>
                Symptoms
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {SYMPTOM_OPTIONS.map((sym) => {
                  const active = symptoms.includes(sym);
                  return (
                    <TouchableOpacity
                      key={sym}
                      accessibilityLabel={sym}
                      onPress={() => toggleSymptom(sym)}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 14,
                        borderRadius: theme.radii.full,
                        borderWidth: 1,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                        backgroundColor: active ? theme.colors.primary : theme.colors.card,
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: active ? "#FFFFFF" : theme.colors.textPrimary,
                        }}
                      >
                        {sym}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Note + Large Microphone Button (auto-detect language, no language chips) */}
              <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 4 }}>
                {t.tellUsHowYouFeel}
              </Text>
              <View style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                <TextInput
                  accessibilityLabel={t.tellUsHowYouFeel}
                  value={note}
                  onChangeText={(txt) => {
                    setNote(txt);
                    if (inputMethod !== "VOICE") {
                      setInputMethod("TYPED");
                      setOriginalLang(detectLanguageCode(txt));
                    }
                  }}
                  placeholder={t.tellUsHowYouFeel}
                  placeholderTextColor={theme.colors.textMuted}
                  multiline
                  style={{
                    flex: 1,
                    minHeight: 96,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.md,
                    padding: 12,
                    fontSize: 16,
                    color: theme.colors.textPrimary,
                    backgroundColor: "#FFFFFF",
                    textAlignVertical: "top",
                  }}
                />
                <TouchableOpacity
                  accessibilityLabel="Speak instead of typing"
                  onPress={listening ? stopListening : startListening}
                  disabled={processing}
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: 27,
                    backgroundColor: listening ? theme.colors.dangerText : theme.colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {processing ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : listening ? (
                    <MicOff size={24} color="#FFFFFF" />
                  ) : (
                    <Mic size={24} color="#FFFFFF" />
                  )}
                </TouchableOpacity>
              </View>

              <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary }}>
                {listening
                  ? "Listening... tap to stop"
                  : processing
                    ? "Writing it down..."
                    : "VivoQuest uses your voice only to write down what you say."}
              </Text>
              {voiceError ? (
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 13, color: theme.colors.dangerText, fontWeight: "600" }}>
                    {voiceError}
                  </Text>
                  {permissionDenied ? (
                    <TouchableOpacity
                      onPress={openSettings}
                      style={{
                        alignSelf: "flex-start",
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 8,
                        borderWidth: 1,
                        borderColor: theme.colors.dangerBorder,
                        backgroundColor: theme.colors.dangerBg,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.colors.dangerText }}>
                        Open settings
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}

              {/* Save Button */}
              <TouchableOpacity
                accessibilityLabel={t.saveCheckin}
                disabled={saving || mood === null}
                onPress={handleSave}
                style={{
                  minHeight: 50,
                  backgroundColor: theme.colors.primary,
                  borderRadius: theme.radii.md,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  marginTop: 4,
                  opacity: saving || mood === null ? 0.5 : 1,
                }}
              >
                {saving ? <ActivityIndicator color="#FFFFFF" /> : null}
                <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>{t.saveCheckin}</Text>
              </TouchableOpacity>
            </View>

            {/* Escalation Alert Card */}
            {showEscalationBanner ? (
              <View
                style={{
                  backgroundColor: theme.colors.dangerBg,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1.5,
                  borderColor: theme.colors.dangerBorder,
                  padding: 16,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <AlertTriangle size={22} color={theme.colors.dangerText} />
                  <Text style={{ fontSize: 15.5, fontWeight: "700", color: theme.colors.dangerText, flex: 1 }}>
                    Your nurse has been notified. If this is an emergency, contact your hospital or local emergency services.
                  </Text>
                </View>
                <TouchableOpacity
                  accessibilityLabel={t.messageNurse}
                  onPress={onOpenMessages}
                  style={{
                    minHeight: 48,
                    backgroundColor: theme.colors.dangerText,
                    borderRadius: theme.radii.md,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                  }}
                >
                  <MessageCircle size={18} color="#FFFFFF" />
                  <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>{t.messageNurse}</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Past Check-ins (Last 14 days) */}
            <Text style={{ fontSize: 18, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 4 }}>
              {t.pastCheckins}
            </Text>
            {checkins.length === 0 ? (
              <EmptyState title="No check-ins yet" description="Save how you feel today to start your 14-day log." />
            ) : (
              <View style={{ gap: 10 }}>
                {checkins.map((c) => {
                  const MoodIcon = c.mood === "GOOD" ? Smile : c.mood === "OKAY" ? Meh : Frown;
                  const displayNote = c.original_text || c.note;
                  return (
                    <View
                      key={c.id}
                      style={{
                        backgroundColor: theme.colors.card,
                        borderRadius: theme.radii.lg,
                        borderWidth: 1,
                        borderColor: theme.colors.border,
                        padding: 14,
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
                          {formatFriendlyDate(c.checkin_date, lang)}
                        </Text>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <MoodIcon size={20} color={theme.colors.primary} />
                          <Text style={{ fontSize: 16, fontWeight: "600", color: theme.colors.primaryDark }}>
                            {c.mood === "GOOD" ? t.moodGood : c.mood === "OKAY" ? t.moodOkay : t.moodNotWell}
                          </Text>
                        </View>
                      </View>
                      {c.symptoms?.length > 0 ? (
                        <Text style={{ fontSize: 15, color: theme.colors.textSecondary }}>
                          Symptoms: {c.symptoms.join(", ")}
                        </Text>
                      ) : null}
                      {displayNote ? (
                        <Text style={{ fontSize: 15, color: theme.colors.textPrimary }}>{displayNote}</Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}
