import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Check, ChevronRight, Clock, Download, FileText, Share2 } from "lucide-react-native";
import { ReminderItem, Visit } from "../api";
import { getSlotScheduleInfo } from "../notifications";
import { theme } from "../theme";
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
      <Text style={{ fontSize: 21, fontWeight: "800", color: palette.text, marginTop: 6 }}>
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
  busy = false,
  onAccept,
  onPropose,
  onViewReport,
}: {
  visit: Visit;
  busy?: boolean;
  onAccept?: () => void;
  onPropose?: () => void;
  onViewReport?: () => void;
}) {
  const isDone = visit.status === "COMPLETED";
  const isLocked = isDone || visit.status === "CANCELLED" || visit.status === "UNASSIGNED";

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
            {visit.visit_date} • {visit.visit_time}
          </Text>
          <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 3 }}>
            Nurse: {visit.nurse_name || "Assigned soon"}
          </Text>
          {isDone && visit.completed_at ? (
            <Text style={{ fontSize: 13, color: theme.colors.successText, marginTop: 3, fontWeight: "600" }}>
              Completed on {new Date(visit.completed_at).toLocaleDateString()}
            </Text>
          ) : null}
          {visit.change_reason ? (
            <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 4 }}>
              Note: {visit.change_reason}
            </Text>
          ) : null}
        </View>
        <StatusBadge status={visit.status} />
      </View>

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
            View Visit Report
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function MedicineCard({
  reminder,
  busy = false,
  onMarkDone,
}: {
  reminder: ReminderItem;
  busy?: boolean;
  onMarkDone?: () => void;
}) {
  const sched = getSlotScheduleInfo(reminder.time_of_day, reminder.timing, reminder.done_today);
  const isDone = sched.doseState === "COMPLETED";
  const isMissed = sched.doseState === "MISSED";

  return (
    <View
      style={{
        backgroundColor: isDone ? "#F0FDF4" : isMissed ? "#FEF2F2" : theme.colors.card,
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
            <Clock size={11} color={theme.colors.infoText} strokeWidth={2.2} />
            <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.infoText }}>
              {sched.slotLabel} • {sched.timeText}
            </Text>
          </View>
          {isMissed ? <StatusBadge status="MISSED" /> : null}
        </View>
        <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4 }}>
          {[reminder.dose, reminder.timing, reminder.duration].filter(Boolean).join(" • ")}
        </Text>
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
      ) : onMarkDone ? (
        <TouchableOpacity
          disabled={busy}
          onPress={onMarkDone}
          style={{
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radii.md,
            paddingHorizontal: 14,
            paddingVertical: 10,
            opacity: busy ? 0.6 : 1,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>
            {busy ? "Please wait..." : "Mark Done"}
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
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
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
              Visit #{visit.id} Medical Report
            </Text>
            <StatusBadge status="COMPLETED" />
          </View>
          <Text style={{ fontSize: 13, color: theme.colors.textSecondary, marginTop: 3 }}>
            {visit.visit_date} • {visit.visit_time} • Nurse: {visit.nurse_name || "Assigned Nurse"}
          </Text>
          <View
            style={{
              alignSelf: "flex-start",
              marginTop: 7,
              backgroundColor: theme.colors.infoBg,
              borderRadius: theme.radii.full,
              paddingHorizontal: 8,
              paddingVertical: 2,
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: "700", color: theme.colors.infoText }}>
              PDF Medical Document
            </Text>
          </View>
        </View>
      </View>

      <View style={{ flexDirection: "row", gap: 8, marginTop: 14 }}>
        <TouchableOpacity
          onPress={onPress}
          style={{
            flex: 1.2,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            backgroundColor: theme.colors.primary,
            borderRadius: theme.radii.md,
            paddingVertical: 10,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "700" }}>View Report</Text>
          <ChevronRight size={15} color="#FFFFFF" strokeWidth={2.4} />
        </TouchableOpacity>
        {onDownloadPdf ? (
          <TouchableOpacity
            disabled={pdfBusy}
            onPress={onDownloadPdf}
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              backgroundColor: theme.colors.primaryTint,
              borderRadius: theme.radii.md,
              borderWidth: 1,
              borderColor: theme.colors.primarySoft,
              paddingVertical: 10,
              opacity: pdfBusy ? 0.6 : 1,
            }}
          >
            <Download size={14} color={theme.colors.primaryDark} strokeWidth={2.2} />
            <Text style={{ color: theme.colors.primaryDark, fontSize: 13, fontWeight: "700" }}>
              {pdfBusy ? "..." : "PDF"}
            </Text>
          </TouchableOpacity>
        ) : null}
        {onSharePdf ? (
          <TouchableOpacity
            disabled={pdfBusy}
            onPress={onSharePdf}
            style={{
              flex: 1,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 5,
              backgroundColor: "#FFFFFF",
              borderRadius: theme.radii.md,
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              paddingVertical: 10,
              opacity: pdfBusy ? 0.6 : 1,
            }}
          >
            <Share2 size={14} color={theme.colors.textPrimary} strokeWidth={2.2} />
            <Text style={{ color: theme.colors.textPrimary, fontSize: 13, fontWeight: "600" }}>
              Share
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}
