import React, { useCallback } from "react";
import { Text, TextInput, TouchableOpacity, View } from "react-native";
import { Mic, MicOff } from "lucide-react-native";
import { CheckinInputMethod } from "../api";
import { AppLang, STRINGS } from "../i18n";
import { theme } from "../theme";
import { useVoiceDictation } from "../utils/voiceInput";

export type VoiceLangChoice = "en" | "mr" | "hi";

const LANG_OPTIONS: Array<{ key: VoiceLangChoice; label: string }> = [
  { key: "mr", label: "मराठी" },
  { key: "hi", label: "हिन्दी" },
  { key: "en", label: "English" },
];

export function VoiceNoteInput({
  value,
  onChangeText,
  inputMethod,
  onChangeInputMethod,
  originalLang,
  onChangeOriginalLang,
  appLang = "en",
  placeholder,
  accessibilityLabel,
  multiline = true,
  minHeight = 84,
}: {
  value: string;
  onChangeText: (text: string) => void;
  inputMethod: CheckinInputMethod;
  onChangeInputMethod: (m: CheckinInputMethod) => void;
  originalLang: VoiceLangChoice;
  onChangeOriginalLang: (l: VoiceLangChoice) => void;
  appLang?: AppLang;
  placeholder?: string;
  accessibilityLabel?: string;
  multiline?: boolean;
  minHeight?: number;
}) {
  const t = STRINGS[appLang];

  const handleVoiceText = useCallback(
    (spoken: string) => {
      onChangeInputMethod("VOICE");
      onChangeText(value.trim() ? `${value.trim()} ${spoken}` : spoken);
    },
    [onChangeInputMethod, onChangeText, value]
  );

  const { voiceAvailable, listening, voiceError, startListening, stopListening } = useVoiceDictation({
    lang: originalLang,
    onTranscript: handleVoiceText,
  });

  return (
    <View style={{ gap: 8 }}>
      {/* Small language selector for original_lang & speech recognition locale */}
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        {LANG_OPTIONS.map((opt) => {
          const active = originalLang === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              accessibilityLabel={`Speech language ${opt.label}`}
              onPress={() => onChangeOriginalLang(opt.key)}
              style={{
                minHeight: 36,
                paddingHorizontal: 10,
                borderRadius: theme.radii.full,
                borderWidth: 1,
                borderColor: active ? theme.colors.primary : theme.colors.border,
                backgroundColor: active ? theme.colors.primaryTint : "#FFFFFF",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: "700",
                  color: active ? theme.colors.primaryDark : theme.colors.textSecondary,
                }}
              >
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
        <TextInput
          accessibilityLabel={accessibilityLabel || placeholder}
          value={value}
          onChangeText={(txt) => {
            onChangeText(txt);
            if (!txt.trim() && inputMethod !== "TYPED") {
              onChangeInputMethod("TYPED");
            } else if (inputMethod !== "VOICE") {
              onChangeInputMethod("TYPED");
            }
          }}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.textMuted}
          multiline={multiline}
          style={{
            flex: 1,
            minHeight,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radii.md,
            padding: 12,
            fontSize: 16,
            color: theme.colors.textPrimary,
            backgroundColor: "#FFFFFF",
            textAlignVertical: multiline ? "top" : "center",
          }}
        />
        {voiceAvailable ? (
          <TouchableOpacity
            accessibilityLabel={listening ? t.stopVoice : t.speakNote}
            onPress={listening ? stopListening : startListening}
            style={{
              minWidth: 52,
              minHeight: 52,
              borderRadius: theme.radii.md,
              backgroundColor: listening ? theme.colors.dangerText : theme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {listening ? <MicOff size={22} color="#FFFFFF" /> : <Mic size={22} color="#FFFFFF" />}
          </TouchableOpacity>
        ) : null}
      </View>

      {listening ? (
        <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.primary }}>
          {t.listening}
        </Text>
      ) : null}
      {voiceError ? <Text style={{ fontSize: 16, color: theme.colors.dangerText }}>{voiceError}</Text> : null}
      <Text style={{ fontSize: 14, color: theme.colors.textSecondary }}>{t.sharedWithCareTeam}</Text>
    </View>
  );
}
