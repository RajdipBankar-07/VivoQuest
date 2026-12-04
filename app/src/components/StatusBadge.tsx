import React from "react";
import { Text, View } from "react-native";
import { theme } from "../theme";

const STATUS_CFG: Record<string, { label: string; bg: string; text: string; border: string }> = {
  COMPLETED: { label: "Completed", bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  APPROVED: { label: "Approved", bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  DONE: { label: "Done", bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  MISSED: { label: "Missed", bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  CONFIRMED: { label: "Confirmed", bg: theme.colors.successBg, text: theme.colors.successText, border: theme.colors.successBorder },
  NURSE_ACCEPTED: { label: "Nurse Accepted", bg: theme.colors.infoBg, text: theme.colors.infoText, border: theme.colors.infoBorder },
  PATIENT_ACCEPTED: { label: "You Accepted", bg: theme.colors.infoBg, text: theme.colors.infoText, border: theme.colors.infoBorder },
  PROPOSED: { label: "Proposed", bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  PENDING: { label: "Pending", bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  DRAFT: { label: "Draft", bg: theme.colors.warningBg, text: theme.colors.warningText, border: theme.colors.warningBorder },
  CANCELLED: { label: "Cancelled", bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  REJECTED: { label: "Rejected", bg: theme.colors.dangerBg, text: theme.colors.dangerText, border: theme.colors.dangerBorder },
  UNASSIGNED: { label: "Unassigned", bg: theme.colors.neutralBg, text: theme.colors.neutralText, border: theme.colors.neutralBorder },
};

export function StatusBadge({ status, labelOverride }: { status: string; labelOverride?: string }) {
  const cfg = STATUS_CFG[(status || "").toUpperCase()] || {
    label: status || "Unknown",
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
        {labelOverride || cfg.label}
      </Text>
    </View>
  );
}
