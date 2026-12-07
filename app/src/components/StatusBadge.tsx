import React from "react";
import { Text, View } from "react-native";
import { AppLang } from "../i18n";
import { theme } from "../theme";

const STATUS_LABELS: Record<string, { en: string; hi: string; mr: string }> = {
  COMPLETED: { en: "Completed", hi: "पूर्ण", mr: "पूर्ण" },
  APPROVED: { en: "Approved", hi: "स्वीकृत", mr: "मंजूर" },
  DONE: { en: "Done", hi: "पूर्ण", mr: "पूर्ण" },
  MISSED: { en: "Missed", hi: "छूटा", mr: "चुकले" },
  CONFIRMED: { en: "Confirmed", hi: "पुष्ट", mr: "निश्चित" },
  PATIENT_ACCEPTED: { en: "Confirmed", hi: "पुष्ट", mr: "निश्चित" },
  NURSE_ACCEPTED: { en: "Nurse Accepted", hi: "नर्स ने स्वीकार किया", mr: "नर्सने स्वीकारले" },
  PROPOSED: { en: "Pending", hi: "लंबित", mr: "प्रलंबित" },
  PENDING: { en: "Pending", hi: "लंबित", mr: "प्रलंबित" },
  DRAFT: { en: "Draft", hi: "ड्राफ्ट", mr: "मसुदा" },
  CANCELLED: { en: "Cancelled", hi: "रद्द", mr: "रद्द" },
  REJECTED: { en: "Rejected", hi: "अस्वीकृत", mr: "नाकारले" },
  UNASSIGNED: { en: "Pending", hi: "लंबित", mr: "प्रलंबित" },
};

export function getFriendlyStatusLabel(status: string, lang: AppLang = "en"): string {
  const key = (status || "").toUpperCase().trim();
  const entry = STATUS_LABELS[key];
  if (entry) return entry[lang] || entry.en;
  return status || (lang === "mr" ? "अज्ञात" : lang === "hi" ? "अज्ञात" : "Unknown");
}

const STATUS_CFG: Record<string, { bg: string; text: string; border: string }> = {
  COMPLETED: { bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  APPROVED: { bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  DONE: { bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  CONFIRMED: { bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  PATIENT_ACCEPTED: { bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  MISSED: { bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  NURSE_ACCEPTED: { bg: theme.colors.infoBg, text: theme.colors.infoText, border: theme.colors.infoBorder },
  PROPOSED: { bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  PENDING: { bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  DRAFT: { bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  CANCELLED: { bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  REJECTED: { bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  UNASSIGNED: { bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
};

export function StatusBadge({
  status,
  labelOverride,
  lang = "en",
}: {
  status: string;
  labelOverride?: string;
  lang?: AppLang;
}) {
  const key = (status || "").toUpperCase().trim();
  const cfg = STATUS_CFG[key] || {
    bg: theme.colors.neutralBg,
    text: theme.colors.neutralText,
    border: theme.colors.neutralBorder,
  };
  return (
    <View
      style={{
        alignSelf: "flex-start",
        backgroundColor: cfg.bg,
        borderColor: cfg.border,
        borderWidth: 1,
        borderRadius: theme.radii.full,
        paddingHorizontal: 10,
        paddingVertical: 4,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: "700", color: cfg.text }}>
        {labelOverride || getFriendlyStatusLabel(status, lang)}
      </Text>
    </View>
  );
}
