import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Check, CloudOff, UploadCloud } from "lucide-react-native";
import { AppLang, getNurseStr } from "../../i18n";
import { useNurseConnectivity } from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import type { CanonicalVisitStatus } from "../../utils/visitStatus";
import { getFriendlyStatusLabel } from "../StatusBadge";

export function getInitials(name?: string | null): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "VQ";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatShortTime(timeStr?: string | null): string {
  const raw = (timeStr || "").trim();
  if (!raw) return "—";
  const m = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!m) return raw;
  const h24 = Number(m[1]);
  if (Number.isNaN(h24) || h24 < 0 || h24 > 23) return raw;
  const period = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${m[2]} ${period}`;
}

export function NurseSyncPill({
  lang = "en",
  token,
  pendingCount: pendingOverride,
  isOffline: offlineOverride,
  onPress,
}: {
  lang?: AppLang;
  token?: string | null;
  pendingCount?: number;
  isOffline?: boolean;
  onPress?: () => void;
}) {
  const net = useNurseConnectivity(token);
  const pendingCount = pendingOverride !== undefined ? pendingOverride : net.pendingCount;
  const isOffline = offlineOverride !== undefined ? offlineOverride : !net.isOnline;

  const isWarn = isOffline || pendingCount > 0;
  const bg = isWarn ? nurseTheme.colors.warnBg : nurseTheme.colors.okBg;
  const fg = isWarn ? nurseTheme.colors.warnText : nurseTheme.colors.okText;

  let label = getNurseStr(lang, "onlineSynced");
  if (isOffline && pendingCount > 0) {
    label = getNurseStr(lang, "offlineSyncing", { count: pendingCount });
  } else if (isOffline) {
    label = getNurseStr(lang, "offlineSavedDevice");
  } else if (pendingCount > 0) {
    label = getNurseStr(lang, "onlineWaitingUpload", { count: pendingCount });
  }

  const inner = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        backgroundColor: bg,
        borderRadius: nurseTheme.radii.pill,
        paddingHorizontal: 16,
        paddingVertical: 10,
        ...nurseTheme.shadow.card,
      }}
    >
      {isOffline ? (
        <CloudOff size={15} color={fg} strokeWidth={2.3} />
      ) : pendingCount > 0 ? (
        <UploadCloud size={15} color={fg} strokeWidth={2.3} />
      ) : (
        <Check size={15} color={fg} strokeWidth={2.5} />
      )}
      <Text
        style={{
          fontSize: 13.5,
          fontFamily: getNurseFont(lang, "semibold"),
          fontWeight: "600",
          color: fg,
        }}
      >
        {label}
      </Text>
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={onPress} style={{ marginBottom: 14 }}>
        {inner}
      </TouchableOpacity>
    );
  }
  return <View style={{ marginBottom: 14 }}>{inner}</View>;
}

export function NurseStatusPill({
  status,
  canonicalStatus,
  isNext = false,
  labelOverride,
  lang = "en",
}: {
  status: string;
  canonicalStatus?: CanonicalVisitStatus;
  isNext?: boolean;
  labelOverride?: string;
  lang?: AppLang;
}) {
  const upper = (status || "").toUpperCase().trim();
  let bg: string = nurseTheme.colors.lavender;
  let fg: string = nurseTheme.colors.primary;
  let label = labelOverride || getFriendlyStatusLabel(upper, lang);

  if (isNext && !labelOverride) {
    label = lang === "mr" ? "पुढील" : lang === "hi" ? "अगली" : "Next";
  } else if (canonicalStatus) {
    if (canonicalStatus === "completed") {
      bg = nurseTheme.colors.okBg;
      fg = nurseTheme.colors.okText;
      if (!labelOverride) label = lang === "mr" ? "पूर्ण" : lang === "hi" ? "पूर्ण" : "Done";
    } else if (canonicalStatus === "patient_pending") {
      bg = nurseTheme.colors.warnBg;
      fg = nurseTheme.colors.warnText;
      if (!labelOverride) {
        label =
          lang === "mr"
            ? "रुग्णाच्या प्रतीक्षेत"
            : lang === "hi"
            ? "मरीज़ की प्रतीक्षा"
            : "Waiting for patient";
      }
    } else if (canonicalStatus === "nurse_pending" || canonicalStatus === "patient_proposed") {
      bg = nurseTheme.colors.warnBg;
      fg = nurseTheme.colors.warnText;
      if (!labelOverride) {
        label =
          lang === "mr"
            ? "तुमच्या प्रतिसादाची गरज"
            : lang === "hi"
            ? "आपकी प्रतिक्रिया आवश्यक"
            : "Needs your response";
      }
    } else if (canonicalStatus === "cancelled") {
      bg = nurseTheme.colors.badBg;
      fg = nurseTheme.colors.badText;
      if (!labelOverride) label = getFriendlyStatusLabel("CANCELLED", lang);
    } else if (canonicalStatus === "confirmed") {
      bg = nurseTheme.colors.lavender;
      fg = nurseTheme.colors.primary;
      if (!labelOverride) label = lang === "mr" ? "निश्चित" : lang === "hi" ? "पुष्ट" : "Confirmed";
    }
  } else if (upper === "COMPLETED" || upper === "DONE") {
    bg = nurseTheme.colors.okBg;
    fg = nurseTheme.colors.okText;
    if (!labelOverride) label = lang === "mr" ? "पूर्ण" : lang === "hi" ? "पूर्ण" : "Done";
  } else if (upper === "PROPOSED" || upper === "PENDING" || upper === "NURSE_ACCEPTED") {
    bg = nurseTheme.colors.warnBg;
    fg = nurseTheme.colors.warnText;
    if (!labelOverride) {
      label =
        lang === "mr"
          ? "रुग्णाच्या प्रतीक्षेत"
          : lang === "hi"
          ? "मरीज़ की प्रतीक्षा"
          : "Waiting for patient";
    }
  } else if (upper === "CANCELLED" || upper === "REJECTED" || upper === "MISSED") {
    bg = nurseTheme.colors.badBg;
    fg = nurseTheme.colors.badText;
  } else if (upper === "PATIENT_ACCEPTED" || upper === "CONFIRMED") {
    bg = nurseTheme.colors.lavender;
    fg = nurseTheme.colors.primary;
    if (!labelOverride) label = lang === "mr" ? "निश्चित" : lang === "hi" ? "पुष्ट" : "Confirmed";
  }

  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: nurseTheme.radii.pill,
        paddingHorizontal: 12,
        paddingVertical: 5,
        alignSelf: "flex-start",
      }}
    >
      <Text
        style={{
          fontSize: 12.5,
          fontFamily: getNurseFont(lang, "bold"),
          fontWeight: "700",
          color: fg,
        }}
      >
        {label}
      </Text>
    </View>
  );
}
