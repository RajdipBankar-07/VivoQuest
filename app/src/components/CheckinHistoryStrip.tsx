import React, { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Languages } from "lucide-react-native";
import { getLocalIsoDate, PatientCheckinItem } from "../api";
import { AppLang } from "../i18n";
import { theme } from "../theme";
import { formatFriendlyDate } from "../utils/dateFormat";

const LANG_NAMES: Record<string, string> = {
  en: "English",
  mr: "Marathi",
  hi: "Hindi",
  ta: "Tamil",
  bn: "Bengali",
  te: "Telugu",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
};

function getMoodLabel(mood: string, lang: AppLang): string {
  if (mood === "GOOD") return lang === "mr" ? "चांगले" : lang === "hi" ? "अच्छा" : "Good";
  if (mood === "OKAY") return lang === "mr" ? "ठीक" : lang === "hi" ? "ठीक" : "Okay";
  return lang === "mr" ? "बरे नाही" : lang === "hi" ? "ठीक नहीं" : "Not well";
}

function getMoodDotColor(mood?: string): string {
  if (mood === "GOOD") return "#16A34A";
  if (mood === "OKAY") return "#D97706";
  if (mood === "NOT_WELL") return "#DC2626";
  return "#D1D5DB";
}

const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function CheckinHistoryStrip({
  checkins,
  lang = "en",
}: {
  checkins: PatientCheckinItem[];
  lang?: AppLang;
}) {
  const [showOriginalMap, setShowOriginalMap] = useState<Record<number, boolean>>({});
  const byDate = new Map(checkins.map((c) => [c.checkin_date, c]));

  // Last 7 days ending today
  const stripDays = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - idx));
    const iso = getLocalIsoDate(d);
    const item = byDate.get(iso);
    return {
      iso,
      dayLabel: SHORT_DAYS[d.getDay()],
      item,
    };
  });

  return (
    <View style={{ gap: 12 }}>
      {/* 7-day strip: one coloured dot per day with text label */}
      <View
        style={{
          backgroundColor: "#FFFFFF",
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.colors.border,
          padding: 12,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary, marginBottom: 10 }}>
          LAST 7 DAYS
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 4 }}>
          {stripDays.map((d) => {
            const dotColor = getMoodDotColor(d.item?.mood);
            const moodTxt = d.item ? getMoodLabel(d.item.mood, lang) : "—";
            return (
              <View key={d.iso} style={{ flex: 1, alignItems: "center", gap: 4 }}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.textSecondary }}>
                  {d.dayLabel}
                </Text>
                <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: dotColor }} />
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 10, fontWeight: "600", color: theme.colors.textPrimary }}
                >
                  {moodTxt}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* Check-in list */}
      {checkins.map((c) => {
        const orig = (c.original_text || c.note || "").trim();
        const trans = (c.translated_text || c.translated_en || "").trim();
        const origLangCode = (c.original_lang || "en").toLowerCase();
        const isTranslated = Boolean(trans && orig && trans !== orig);
        const showOrig = Boolean(showOriginalMap[c.id]);
        const displayText = isTranslated && !showOrig ? trans : orig;
        const srcLangName = LANG_NAMES[origLangCode] || origLangCode.toUpperCase();

        return (
          <View
            key={c.id}
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 16,
              borderWidth: 1,
              borderColor: c.alert_level === "ADVISE_DOCTOR" ? "#F5C2C7" : theme.colors.border,
              padding: 12,
              gap: 6,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary }}>
                {formatFriendlyDate(c.checkin_date, lang)}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: getMoodDotColor(c.mood) }} />
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {getMoodLabel(c.mood, lang)}
                </Text>
              </View>
            </View>

            {c.symptoms && c.symptoms.length > 0 ? (
              <Text style={{ fontSize: 13, color: theme.colors.textSecondary }}>
                Symptoms: {c.symptoms.join(", ")}
              </Text>
            ) : null}

            {displayText ? (
              <Text style={{ fontSize: 14.5, color: theme.colors.textPrimary, lineHeight: 20 }}>
                {displayText}
              </Text>
            ) : null}

            {isTranslated ? (
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Languages size={13} color={theme.colors.primary} />
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: theme.colors.primary }}>
                    Translated automatically from {srcLangName}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() =>
                    setShowOriginalMap((prev) => ({ ...prev, [c.id]: !prev[c.id] }))
                  }
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primary }}>
                    {showOrig ? "Show translation" : "Show original"}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
