import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Check, ChevronRight, Clock } from "lucide-react-native";
import { ReminderItem, Visit } from "../api";
import { getSlotScheduleInfo } from "../notifications";
import { theme } from "../theme";
import { StatusBadge } from "./StatusBadge";

export function HealthSummaryCard({
  label,
  value,
  subtext,
  tone = "teal",
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: "teal" | "blue" | "green" | "amber";
}) {
  const accent = {
    teal: theme.colors.primary,
    blue: theme.colors.infoText,
    green: theme.colors.successText,
    amber: theme.colors.warningText,
  }[tone];

  return (
    <View
      style={{
        flex: 1,
        minWidth: "46%",
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.md,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 14,
        ...theme.shadow.card,
      }}
    >
      <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.textSecondary }}>
        {label}
      </Text>
      <Text style={{ fontSize: 20, fontWeight: "800", color: accent, marginTop: 4 }}>
        {value}
      </Text>
      {subtext ? (
        <Text style={{ fontSize: 12, color: theme.colors.textSecondary, marginTop: 2 }} numberOfLines={1}>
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
}: {
  visit: Visit;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.8}
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 16,
        marginBottom: 12,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        ...theme.shadow.card,
      }}
    >
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
          Visit #{visit.id} • {visit.visit_date}
        </Text>
        <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 3 }}>
          Nurse: {visit.nurse_name || "—"} • {visit.visit_time}
        </Text>
        <View style={{ marginTop: 8 }}>
          <StatusBadge status="COMPLETED" />
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.primary }}>View</Text>
        <ChevronRight size={16} color={theme.colors.primary} strokeWidth={2.4} />
      </View>
    </TouchableOpacity>
  );
}
