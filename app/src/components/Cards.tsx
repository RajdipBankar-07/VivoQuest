import React from "react";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import { Check, ChevronRight, Clock, Download, FileText, Share2 } from "lucide-react-native";
import { ReminderItem, Visit } from "../api";
import { AppLang, formatStr, getStr } from "../i18n";
import { getSlotScheduleInfo } from "../notifications";
import { theme } from "../theme";
import { formatFriendlyDate } from "../utils/dateFormat";
import { StatusBadge } from "./StatusBadge";

export function HealthSummaryCard({
  label,
  value,
  subtext,
  tone = "teal",
  icon,
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: "teal" | "blue" | "green" | "amber";
  icon?: React.ReactNode;
}) {
  const palette = {
    teal: { text: theme.colors.primary, bg: theme.colors.primaryTint },
    blue: { text: theme.colors.infoText, bg: theme.colors.infoBg },
    green: { text: theme.colors.successText, bg: theme.colors.successBg },
    amber: { text: theme.colors.warningText, bg: theme.colors.warningBg },
  }[tone];

  return (
    <View
      style={{
        flex: 1,
        minWidth: "46%",
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 14,
        ...theme.shadow.card,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.textSecondary, flex: 1 }}>
          {label}
        </Text>
        {icon ? (
          <View
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              backgroundColor: palette.bg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {icon}
          </View>
        ) : null}
      </View>
      <Text style={{ fontSize: 21, fontWeight: "700", color: palette.text, marginTop: 6 }}>
        {value}
      </Text>
      {subtext ? (
        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 3 }} numberOfLines={1}>
          {subtext}
        </Text>
      ) : null}
    </View>
  );
}

export function VisitCard({
  visit,
  lang = "en",
  busy = false,
  onAccept,
  onPropose,
  onViewReport,
  onViewCharges,
}: {
  visit: Visit;
  lang?: AppLang;
  busy?: boolean;
  onAccept?: () => void;
  onPropose?: () => void;
  onViewReport?: () => void;
  onViewCharges?: () => void;
}) {
  const isDone = visit.status === "COMPLETED";
  const isLocked = isDone || visit.status === "CANCELLED" || visit.status === "UNASSIGNED";
  const isConfirmedWithNurse =
    visit.status === "CONFIRMED" ||
    (Boolean(visit.nurse_name?.trim()) &&
      visit.status === "PATIENT_ACCEPTED" &&
      !visit.cover_needed &&
      !visit.needs_nurse);
  const isArrangingNurse =
    !isDone &&
    visit.status !== "CANCELLED" &&
    !visit.nurse_name?.trim() &&
    (Boolean(visit.needs_nurse) || Boolean(visit.cover_needed));
  const isNurseReschedule =
    visit.status === "PROPOSED" && Boolean(visit.nurse_accepted) && !visit.patient_accepted;

  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 16,
        marginBottom: 12,
        ...theme.shadow.card,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
            {formatFriendlyDate(visit.visit_date, lang)} • {visit.visit_time}
          </Text>
          {visit.nurse_name ? (
            <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 3 }}>
              {getStr(lang, "yourNurseForVisit").replace("{name}", visit.nurse_name)}
            </Text>
          ) : null}
          {isDone && visit.completed_at ? (
            <Text style={{ fontSize: 13, color: theme.colors.successText, marginTop: 3, fontWeight: "600" }}>
              Completed on {formatFriendlyDate(visit.completed_at, lang)}
            </Text>
          ) : null}
          {visit.arrived_at ? (
            <Text style={{ fontSize: 12.5, color: theme.colors.primaryDark, marginTop: 3, fontWeight: "600" }}>
              {getStr(lang, "nurseArrivedAt").replace(
                "{time}",
                new Date(visit.arrived_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
              )}
            </Text>
          ) : null}
          {visit.finished_at ? (
            <Text style={{ fontSize: 12.5, color: theme.colors.successText, marginTop: 2, fontWeight: "600" }}>
              {getStr(lang, "visitFinishedAt").replace(
                "{time}",
                new Date(visit.finished_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
              )}
            </Text>
          ) : null}
          {visit.accepted_by_name ? (
            <Text style={{ fontSize: 12.5, color: theme.colors.successText, marginTop: 2, fontWeight: "700" }}>
              Accepted by {visit.accepted_by_name}
            </Text>
          ) : null}
        </View>
        {visit.finished_at && !isDone && visit.status !== "CANCELLED" ? (
          <View
            style={{
              backgroundColor: "#FFF4E5",
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#9A5B00" }}>
              Visit done, report pending
            </Text>
          </View>
        ) : (
          <StatusBadge status={visit.status} />
        )}
      </View>

      {isNurseReschedule ? (
        <View
          style={{
            marginTop: 8,
            alignSelf: "flex-start",
            backgroundColor: theme.colors.primaryTint,
            borderRadius: theme.radii.full,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primaryDark }}>
            {getStr(lang, "nurseAskedToMove")}
          </Text>
        </View>
      ) : null}

      {((visit.extra_charges_total || 0) > 0 ||
        visit.has_pending_extra_charges ||
        (visit.extra_charges_pending_count || 0) > 0) &&
      onViewCharges ? (
        <TouchableOpacity
          onPress={onViewCharges}
          accessibilityLabel={
            (visit.extra_charges_total || 0) > 0
              ? getStr(lang, "extraChargesChip").replace(
                  "{amount}",
                  String(visit.extra_charges_total)
                )
              : getStr(lang, "extraChargesNotedChip")
          }
          style={{
            marginTop: 10,
            alignSelf: "flex-start",
            minHeight: 40,
            backgroundColor: theme.colors.primaryTint,
            borderColor: theme.colors.primarySoft,
            borderWidth: 1,
            borderRadius: theme.radii.full,
            paddingHorizontal: 12,
            paddingVertical: 6,
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.colors.primaryDark }}>
            {(visit.extra_charges_total || 0) > 0
              ? `${getStr(lang, "extraChargesNotedChip")} · Rs ${visit.extra_charges_total}`
              : getStr(lang, "extraChargesNotedChip")}
          </Text>
        </TouchableOpacity>
      ) : null}

      {isArrangingNurse ? (
        <View
          style={{
            marginTop: 10,
            backgroundColor: theme.colors.infoBg,
            borderColor: theme.colors.infoBorder,
            borderWidth: 1,
            borderRadius: theme.radii.md,
            padding: 10,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.infoText, lineHeight: 18 }}>
            {formatStr(lang, "arrangingNurseBanner", {
              date: formatFriendlyDate(visit.visit_date, lang),
            })}
          </Text>
        </View>
      ) : null}

      {!isLocked && (onAccept || onPropose) ? (
        <View style={{ flexDirection: "row", gap: 10, marginTop: 14 }}>
          {!visit.patient_accepted && onAccept ? (
            <TouchableOpacity
              disabled={busy}
              onPress={onAccept}
              style={{
                flex: 1,
                backgroundColor: theme.colors.primary,
                borderRadius: theme.radii.md,
                paddingVertical: 10,
                alignItems: "center",
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                {busy ? "Please wait..." : "Accept"}
              </Text>
            </TouchableOpacity>
          ) : null}
          {onPropose ? (
            <TouchableOpacity
              disabled={busy}
              onPress={onPropose}
              style={{
                flex: 1,
                backgroundColor: "#FFFFFF",
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
                paddingVertical: 10,
                alignItems: "center",
                opacity: busy ? 0.6 : 1,
              }}
            >
              <Text style={{ color: theme.colors.textPrimary, fontSize: 14, fontWeight: "600" }}>
                Propose New Time
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {isDone && onViewReport ? (
        <TouchableOpacity
          onPress={onViewReport}
          style={{
            marginTop: 12,
            backgroundColor: theme.colors.primaryTint,
            borderRadius: theme.radii.md,
            borderWidth: 1,
            borderColor: theme.colors.primarySoft,
            paddingVertical: 10,
            alignItems: "center",
          }}
        >
          <Text style={{ color: theme.colors.primaryDark, fontSize: 14, fontWeight: "700" }}>
            {getStr(lang, "viewVisitReport")}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function MedicineCard({
  reminder,
  busy = false,
  canTick = true,
  availableFrom = null,
  onMarkDone,
}: {
  reminder: ReminderItem;
  busy?: boolean;
  canTick?: boolean;
  availableFrom?: string | null;
  onMarkDone?: () => void;
}) {
  const sched = getSlotScheduleInfo(reminder.time_of_day, reminder.timing, reminder.done_today);
  const isDone = sched.doseState === "COMPLETED";
  const isMissed = sched.doseState === "MISSED";
  const isLockedEarly = !isDone && !isMissed && !canTick;

  return (
    <View
      style={{
        backgroundColor: isDone ? theme.colors.successBg : isMissed ? theme.colors.dangerBg : theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: isDone ? theme.colors.successBorder : isMissed ? theme.colors.dangerBorder : theme.colors.border,
        padding: 14,
        marginBottom: 10,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        ...theme.shadow.card,
      }}
    >
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
            {reminder.title}
          </Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              backgroundColor: theme.colors.infoBg,
              borderRadius: theme.radii.full,
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <Clock size={12} color={theme.colors.infoText} strokeWidth={2.2} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.infoText }}>
              {sched.slotLabel} • {sched.timeText}
            </Text>
          </View>
          {isMissed ? <StatusBadge status="MISSED" /> : null}
        </View>
        <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4 }}>
          {[reminder.dose, reminder.timing, reminder.duration].filter(Boolean).join(" • ")}
        </Text>
        {isLockedEarly && availableFrom ? (
          <Text style={{ fontSize: 13, color: theme.colors.textMuted, fontWeight: "600", marginTop: 4 }}>
            Available from {availableFrom}
          </Text>
        ) : null}
      </View>

      {isDone ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            backgroundColor: theme.colors.successBg,
            borderColor: theme.colors.successBorder,
            borderWidth: 1,
            borderRadius: theme.radii.full,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}
        >
          <Check size={13} color={theme.colors.successText} strokeWidth={2.5} />
          <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.successText }}>Done</Text>
        </View>
      ) : isLockedEarly ? (
        <StatusBadge status="PENDING" labelOverride="Upcoming" />
      ) : onMarkDone ? (
        <TouchableOpacity
          disabled={busy}
          onPress={onMarkDone}
          accessibilityRole="button"
          accessibilityLabel={`Mark ${reminder.title} done`}
          style={{
            minHeight: 48,
            minWidth: 96,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radii.md,
            paddingHorizontal: 14,
            paddingVertical: 10,
            opacity: busy ? 0.6 : 1,
          }}
        >
          {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
          <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
            {busy ? "Saving..." : "Mark Done"}
          </Text>
        </TouchableOpacity>
      ) : (
        <StatusBadge status={sched.doseState} />
      )}
    </View>
  );
}

export function ReportCard({
  visit,
  onPress,
  onDownloadPdf,
  onSharePdf,
  pdfBusy = false,
}: {
  visit: Visit;
  onPress: () => void;
  onDownloadPdf?: () => void;
  onSharePdf?: () => void;
  pdfBusy?: boolean;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.84}
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 16,
        marginBottom: 12,
        ...theme.shadow.card,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 11,
            backgroundColor: theme.colors.primaryTint,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <FileText size={20} color={theme.colors.primary} strokeWidth={2.2} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, flex: 1 }}>
              Visit {visit.visit_number ?? visit.id} Medical Report
            </Text>
            <ChevronRight size={17} color={theme.colors.primary} strokeWidth={2.3} />
          </View>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 }}>
            {formatFriendlyDate(visit.visit_date)} • {visit.visit_time} • {visit.nurse_name || "Assigned Nurse"}
          </Text>
        </View>
      </View>

      {onDownloadPdf || onSharePdf ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            marginTop: 12,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            gap: 8,
          }}
        >
          <StatusBadge status="COMPLETED" />
          <View style={{ flexDirection: "row", gap: 8 }}>
            {onDownloadPdf ? (
              <TouchableOpacity
                disabled={pdfBusy}
                onPress={onDownloadPdf}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  backgroundColor: theme.colors.primaryTint,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.primarySoft,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  opacity: pdfBusy ? 0.6 : 1,
                }}
              >
                <Download size={14} color={theme.colors.primaryDark} strokeWidth={2.2} />
                <Text style={{ color: theme.colors.primaryDark, fontSize: 12, fontWeight: "700" }}>
                  {pdfBusy ? "..." : "Download PDF"}
                </Text>
              </TouchableOpacity>
            ) : null}
            {onSharePdf ? (
              <TouchableOpacity
                disabled={pdfBusy}
                onPress={onSharePdf}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  backgroundColor: "#FFFFFF",
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.borderStrong,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  opacity: pdfBusy ? 0.6 : 1,
                }}
              >
                <Share2 size={14} color={theme.colors.textPrimary} strokeWidth={2.2} />
                <Text style={{ color: theme.colors.textPrimary, fontSize: 12, fontWeight: "600" }}>
                  Share
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}
