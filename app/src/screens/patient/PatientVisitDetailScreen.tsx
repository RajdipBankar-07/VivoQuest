import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Calendar, CheckCircle2, FileText, MessageCircle, UserCheck } from "lucide-react-native";
import { acceptVisit, ApiError, cancelPatientCareRequest, Visit } from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { getFriendlyStatusLabel, StatusBadge } from "../../components/StatusBadge";
import { AppLang, getStr } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { getRescheduleStatusText } from "../../utils/visitStatus";

const PREP_ITEMS = [
  "Keep your recent medicine strips and prescriptions nearby.",
  "Note any new symptoms or changes since the last nurse visit.",
  "Keep a calm, well-lit space ready for vital checks.",
];

const EXTRA_CARE_PREP_ITEMS = [
  "Keep daily care items ready (such as wheelchair, walker, water, clothes, or regular medicines).",
  "Your care provider will help you with your requested daily care as soon as they arrive.",
];

export default function PatientVisitDetailScreen({
  token,
  visit,
  patientName,
  lang = "en",
  onBack,
  onUpdated,
  onOpenMessages,
  onOpenVisitsReschedule,
  onOpenVisitCharges,
  onViewReport,
}: {
  token: string;
  visit: Visit;
  patientName: string;
  lang?: AppLang;
  onBack: () => void;
  onUpdated: (v: Visit) => void;
  onOpenMessages?: () => void;
  onOpenVisitsReschedule?: () => void;
  onOpenVisitCharges?: (visitId: number) => void;
  onViewReport: (v: Visit) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const isDone = visit.status === "COMPLETED";
  const isExtraCare = Boolean((visit as Visit & { care_request_id?: number | null }).care_request_id);
  const isLocked = isDone || visit.status === "CANCELLED" || visit.status === "UNASSIGNED";
  const visitTitle =
    visit.visit_number && visit.visits_in_plan
      ? `Visit ${visit.visit_number} of ${visit.visits_in_plan}`
      : `Visit #${visit.id} Details`;

  async function handleAccept() {
    if (busy || isLocked) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const updated = await acceptVisit(token, visit.id, visit.proposal_version);
      onUpdated(updated);
      setSuccess(`${visitTitle} is now ${getFriendlyStatusLabel(updated.status)}.`);
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 409 && e.code === "NURSE_TIME_CONFLICT") {
        setError("This nurse isn't available at that time. Please choose another time.");
      } else {
        setError(e instanceof Error ? e.message : "Could not accept visit");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title={visitTitle} patientName={patientName} onBack={onBack} />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 14 }}>
        {error ? (
          <View style={{ backgroundColor: theme.colors.dangerBg, borderColor: theme.colors.dangerBorder, borderWidth: 1, borderRadius: theme.radii.md, padding: 12 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.dangerText }}>{error}</Text>
          </View>
        ) : null}
        {success ? (
          <View style={{ backgroundColor: theme.colors.successBg, borderColor: theme.colors.successBorder, borderWidth: 1, borderRadius: theme.radii.md, padding: 12 }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>{success}</Text>
          </View>
        ) : null}

        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.xl,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 18,
            ...theme.shadow.card,
          }}
        >
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Calendar size={15} color={theme.colors.primary} />
              <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primary, textTransform: "uppercase" }}>
                {isExtraCare ? "Extra Care Visit" : "Home Care Visit"}
              </Text>
            </View>
            <View
              style={{
                backgroundColor:
                  getRescheduleStatusText(visit, "patient") === "Confirmed"
                    ? "#E6F6EC"
                    : getRescheduleStatusText(visit, "patient") === "Cancelled"
                    ? "#FDE8E6"
                    : "#FEF3C7",
                borderRadius: 999,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "700",
                  color:
                    getRescheduleStatusText(visit, "patient") === "Confirmed"
                      ? "#14693A"
                      : getRescheduleStatusText(visit, "patient") === "Cancelled"
                      ? "#B3261E"
                      : "#92400E",
                }}
              >
                {getRescheduleStatusText(visit, "patient")}
              </Text>
            </View>
          </View>

          <Text style={{ fontSize: 22, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 10 }}>
            {formatFriendlyDate(visit.visit_date)} • {visit.visit_time}
          </Text>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              marginTop: 14,
              paddingTop: 14,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
            }}
          >
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                backgroundColor: theme.colors.primaryTint,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <UserCheck size={20} color={theme.colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                {visit.nurse_name
                  ? getStr(lang, "yourNurseForVisit").replace("{name}", visit.nurse_name)
                  : "Assigned soon"}
              </Text>
              <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                Assigned Home Nurse
              </Text>
              {visit.status === "PROPOSED" && (visit.proposed_by_role === "nurse" || (visit.nurse_accepted && !visit.patient_accepted)) ? (
                <View style={{ marginTop: 8, backgroundColor: "#FEF3C7", borderRadius: 12, padding: 10, gap: 3 }}>
                  <Text style={{ fontSize: 13, fontWeight: "800", color: "#92400E" }}>
                    New time, please confirm
                  </Text>
                  {visit.previous_visit_date || visit.previous_visit_time ? (
                    <Text style={{ fontSize: 12.5, color: "#78350F" }}>
                      Old time: {formatFriendlyDate(visit.previous_visit_date || visit.visit_date, lang)} · {visit.previous_visit_time || ""}
                    </Text>
                  ) : null}
                  <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.textPrimary }}>
                    New time: {formatFriendlyDate(visit.visit_date, lang)} · {visit.visit_time}
                  </Text>
                  {visit.change_reason ? (
                    <Text style={{ fontSize: 12.5, color: "#78350F" }}>
                      Reason: {visit.change_reason}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              {visit.arrived_at ? (
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.colors.primaryDark, marginTop: 4 }}>
                  {getStr(lang, "nurseArrivedAt").replace(
                    "{time}",
                    new Date(visit.arrived_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                  )}
                </Text>
              ) : null}
              {visit.finished_at ? (
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.colors.successText, marginTop: 2 }}>
                  {getStr(lang, "visitFinishedAt").replace(
                    "{time}",
                    new Date(visit.finished_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                  )}
                </Text>
              ) : null}
              {visit.finished_at && visit.status !== "COMPLETED" && visit.status !== "CANCELLED" ? (
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#9A5B00", marginTop: 2 }}>
                  Visit done, report pending
                </Text>
              ) : null}
              {visit.accepted_by_name ? (
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: theme.colors.successText, marginTop: 2 }}>
                  Accepted by {visit.accepted_by_name}
                </Text>
              ) : null}
              {((visit.extra_charges_total || 0) > 0 ||
                visit.has_pending_extra_charges ||
                (visit.extra_charges_pending_count || 0) > 0) &&
              onOpenVisitCharges ? (
                <TouchableOpacity
                  onPress={() => onOpenVisitCharges(visit.id)}
                  accessibilityLabel={
                    (visit.extra_charges_total || 0) > 0
                      ? getStr(lang, "extraChargesChip").replace(
                          "{amount}",
                          String(visit.extra_charges_total)
                        )
                      : getStr(lang, "extraChargesNotedChip")
                  }
                  style={{
                    marginTop: 8,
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
            </View>
            {visit.nurse_name && onOpenMessages ? (
              <TouchableOpacity
                onPress={onOpenMessages}
                style={{
                  backgroundColor: theme.colors.primaryTint,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.primarySoft,
                  padding: 10,
                }}
              >
                <MessageCircle size={18} color={theme.colors.primaryDark} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        <View
          style={{
            backgroundColor: theme.colors.card,
            borderRadius: theme.radii.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: 16,
            ...theme.shadow.card,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary, marginBottom: 10 }}>
            {isExtraCare ? "Care Notes" : "How to Prepare"}
          </Text>
          {(isExtraCare ? EXTRA_CARE_PREP_ITEMS : PREP_ITEMS).map((item, idx) => (
            <View key={idx} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
              <CheckCircle2 size={16} color={theme.colors.successText} style={{ marginTop: 2 }} />
              <Text style={{ fontSize: 14, color: theme.colors.textPrimary, flex: 1, lineHeight: 20 }}>{item}</Text>
            </View>
          ))}
        </View>

        {!isLocked ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: "row", gap: 10 }}>
              {!visit.patient_accepted && visit.proposed_by_role !== "patient" ? (
                <TouchableOpacity
                  disabled={busy}
                  onPress={handleAccept}
                  style={{
                    flex: 1,
                    backgroundColor: theme.colors.primary,
                    borderRadius: theme.radii.md,
                    paddingVertical: 14,
                    alignItems: "center",
                    opacity: busy ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>
                    {busy ? "Please wait..." : "Accept"}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {onOpenVisitsReschedule ? (
                <TouchableOpacity
                  onPress={onOpenVisitsReschedule}
                  style={{
                    flex: 1,
                    backgroundColor: "#FFFFFF",
                    borderRadius: theme.radii.md,
                    borderWidth: 1,
                    borderColor: theme.colors.borderStrong,
                    paddingVertical: 14,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: theme.colors.textPrimary, fontSize: 15, fontWeight: "700" }}>
                    Choose another time
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {isExtraCare ? (
              <TouchableOpacity
                disabled={busy}
                onPress={async () => {
                  const crId = (visit as Visit & { care_request_id?: number | null }).care_request_id;
                  if (!crId) return;
                  setBusy(true);
                  setError("");
                  try {
                    const res = await cancelPatientCareRequest(token, crId);
                    setSuccess(
                      res.admin_message || "Extra Care cancelled & refund applied."
                    );
                    setTimeout(() => onBack(), 900);
                  } catch (e: unknown) {
                    setError(e instanceof Error ? e.message : "Could not cancel Extra Care visit");
                  } finally {
                    setBusy(false);
                  }
                }}
                style={{
                  backgroundColor: "#FEF2F2",
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: "#FCA5A5",
                  paddingVertical: 13,
                  alignItems: "center",
                }}
              >
                <Text style={{ color: "#B91C1C", fontSize: 14.5, fontWeight: "700" }}>
                  Cancel Extra Care &amp; Apply Refund
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {isDone ? (
          <TouchableOpacity
            onPress={() => onViewReport(visit)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              backgroundColor: theme.colors.primary,
              borderRadius: theme.radii.md,
              paddingVertical: 14,
            }}
          >
            <FileText size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 15, fontWeight: "700" }}>View Medical Report &amp; PDF</Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </View>
  );
}
