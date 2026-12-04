import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { AlertTriangle, CheckCircle2 } from "lucide-react-native";
import {
  ApprovedPlanItem,
  fetchApprovedPlans,
  fetchNotifications,
  fetchPatientMe,
  NotificationItem,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { StatusBadge } from "../../components/StatusBadge";
import { theme } from "../../theme";

export default function PatientAlertsScreen({
  token,
  patientName,
  onBack,
}: {
  token: string;
  patientName: string;
  onBack: () => void;
}) {
  const [plan, setPlan] = useState<ApprovedPlanItem | null>(null);
  const [notifs, setNotifs] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const [me, nList] = await Promise.all([
        fetchPatientMe(token).catch(() => null),
        fetchNotifications(token),
      ]);
      setNotifs(nList);
      if (me?.id) {
        const plans = await fetchApprovedPlans(token, me.id).catch(() => []);
        setPlan(plans[0] || null);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load health alerts");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  const unread = notifs.filter((n) => !n.is_read);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="Health Alerts" patientName={patientName} onBack={onBack} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            {/* Important Care Instruction from Doctor-Approved Plan */}
            <View
              style={{
                backgroundColor: theme.colors.warningBg,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.warningBorder,
                padding: 16,
                marginBottom: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <AlertTriangle size={18} color={theme.colors.warningText} strokeWidth={2.2} />
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.warningText }}>
                  Important Care Instruction
                </Text>
              </View>
              <Text style={{ fontSize: 14, color: theme.colors.textPrimary, marginTop: 6, lineHeight: 20 }}>
                Follow your doctor&apos;s instructions. Contact the hospital immediately if you feel worse.
              </Text>
              {plan?.plan?.follow_up?.date ? (
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 8 }}>
                  Hospital Follow-Up: {plan.plan.follow_up.date}{" "}
                  {plan.plan.follow_up.doctor ? `with ${plan.plan.follow_up.doctor}` : ""}
                </Text>
              ) : null}
            </View>

            <SectionHeader title={`Unread Care Updates (${unread.length})`} />
            {unread.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={26} color={theme.colors.successText} strokeWidth={2} />}
                title="No unread alerts"
                description="All visit and care-team updates have been reviewed."
              />
            ) : (
              unread.map((n) => (
                <View
                  key={n.id}
                  style={{
                    backgroundColor: theme.colors.card,
                    borderRadius: theme.radii.lg,
                    borderWidth: 1,
                    borderColor: theme.colors.warningBorder,
                    padding: 14,
                    marginBottom: 10,
                    ...theme.shadow.card,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <StatusBadge status="PENDING" labelOverride="Unread Update" />
                    <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                      {new Date(n.created_at).toLocaleDateString()}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: theme.colors.textPrimary }}>
                    {n.text}
                  </Text>
                </View>
              ))
            )}

            <View
              style={{
                backgroundColor: theme.colors.infoBg,
                borderRadius: theme.radii.md,
                borderWidth: 1,
                borderColor: theme.colors.infoBorder,
                padding: 12,
                marginTop: 12,
              }}
            >
              <Text style={{ fontSize: 12, color: theme.colors.infoText, lineHeight: 18 }}>
                Note: The current backend provides general notifications and follow-up dates without dedicated clinical alert severity categories.
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}
