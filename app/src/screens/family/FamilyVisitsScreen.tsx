import React, { useCallback, useEffect, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Calendar, ClipboardList, LogOut, Pill, Shield, ShoppingBag } from "lucide-react-native";
import {
  fetchFamilyMe,
  fetchReminders,
  fetchVisits,
  markReminderDone,
  ReminderItem,
  Visit,
} from "../../api";
import { MedicineCard, VisitCard } from "../../components/Cards";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { WEB_BASE_URL } from "../../config";
import { theme } from "../../theme";

export default function FamilyVisitsScreen({
  token,
  onOpenReports,
  onSelectReport,
  onOpenPlan,
  onLogout,
}: {
  token: string;
  onOpenReports: () => void;
  onSelectReport?: (v: Visit) => void;
  onOpenPlan: (patientId: number) => void;
  onLogout: () => void;
}) {
  const [patientId, setPatientId] = useState<number | null>(null);
  const [patientName, setPatientName] = useState("");
  const [canViewPlan, setCanViewPlan] = useState(false);
  const [canTickReminders, setCanTickReminders] = useState(false);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyRemId, setBusyRemId] = useState<number | null>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      const me = await fetchFamilyMe(token);
      setPatientId(me.patient_id);
      setPatientName(me.patient_name);
      setCanViewPlan(me.can_view_plan);
      setCanTickReminders(me.can_tick_reminders);
      setVisits(await fetchVisits(token));
      if (me.can_tick_reminders) {
        setReminders(await fetchReminders(token));
      } else {
        setReminders([]);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Access denied");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleDone(id: number) {
    if (busyRemId !== null) return;
    setBusyRemId(id);
    setError("");
    try {
      await markReminderDone(token, id);
      setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, done_today: true } : r)));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not mark item done");
    } finally {
      setBusyRemId(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title="Family Care View"
        patientName={patientName || "Family"}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        <View
          style={{
            backgroundColor: theme.colors.primaryTint,
            borderColor: theme.colors.primarySoft,
            borderWidth: 1,
            borderRadius: theme.radii.lg,
            padding: 14,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <Shield size={18} color={theme.colors.primary} />
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.primaryDark, flex: 1 }}>
            {patientName
              ? `Viewing authorized updates for ${patientName}. Clinical notes remain restricted to care professionals.`
              : "Authorized read-only family view."}
          </Text>
        </View>

        {/* Quick Navigation */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
          <TouchableOpacity
            disabled={!!error}
            onPress={onOpenReports}
            style={{
              flex: 1,
              minWidth: "45%",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              backgroundColor: theme.colors.primary,
              borderRadius: theme.radii.md,
              paddingVertical: 12,
              opacity: error ? 0.5 : 1,
            }}
          >
            <ClipboardList size={16} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>Reports</Text>
          </TouchableOpacity>

          {canViewPlan && patientId ? (
            <TouchableOpacity
              disabled={!!error}
              onPress={() => onOpenPlan(patientId)}
              style={{
                flex: 1,
                minWidth: "45%",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                backgroundColor: theme.colors.card,
                borderWidth: 1,
                borderColor: theme.colors.primarySoft,
                borderRadius: theme.radii.md,
                paddingVertical: 12,
              }}
            >
              <Pill size={16} color={theme.colors.primaryDark} />
              <Text style={{ color: theme.colors.primaryDark, fontSize: 14, fontWeight: "700" }}>Care Plan</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            onPress={() => Linking.openURL(`${WEB_BASE_URL}/store`)}
            style={{
              flex: 1,
              minWidth: "45%",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              backgroundColor: theme.colors.card,
              borderWidth: 1,
              borderColor: theme.colors.borderStrong,
              borderRadius: theme.radii.md,
              paddingVertical: 12,
            }}
          >
            <ShoppingBag size={16} color={theme.colors.textPrimary} />
            <Text style={{ color: theme.colors.textPrimary, fontSize: 14, fontWeight: "600" }}>Store</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setConfirmLogout(true)}
            style={{
              flex: 1,
              minWidth: "45%",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              backgroundColor: theme.colors.dangerBg,
              borderWidth: 1,
              borderColor: theme.colors.dangerBorder,
              borderRadius: theme.radii.md,
              paddingVertical: 12,
            }}
          >
            <LogOut size={16} color={theme.colors.dangerText} />
            <Text style={{ color: theme.colors.dangerText, fontSize: 14, fontWeight: "700" }}>Log Out</Text>
          </TouchableOpacity>
        </View>

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : (
          <>
            {canTickReminders ? (
              <>
                <SectionHeader title={`Today's Reminders (${reminders.length})`} />
                {reminders.length === 0 ? (
                  <EmptyState
                    icon={<Pill size={24} color={theme.colors.primary} />}
                    title="No active reminders"
                    description="Medicine and care reminders will appear here when scheduled."
                  />
                ) : (
                  reminders.map((r) => (
                    <MedicineCard
                      key={r.id}
                      reminder={r}
                      busy={busyRemId === r.id}
                      onMarkDone={r.done_today ? undefined : () => handleDone(r.id)}
                    />
                  ))
                )}
              </>
            ) : null}

            <SectionHeader title={`Scheduled Visits (${visits.length})`} />
            {visits.length === 0 ? (
              <EmptyState
                icon={<Calendar size={24} color={theme.colors.primary} />}
                title="No visits scheduled"
                description="Upcoming and completed visits will appear here."
              />
            ) : (
              visits.map((v) => (
                <VisitCard
                  key={v.id}
                  visit={v}
                  onViewReport={v.status === "COMPLETED" ? () => (onSelectReport ? onSelectReport(v) : onOpenReports()) : undefined}
                />
              ))
            )}
          </>
        )}
      </ScrollView>

      <ConfirmDialog
        visible={confirmLogout}
        title="Log Out?"
        message="You will need to sign in again to view family care updates."
        confirmLabel="Log Out"
        danger
        onConfirm={() => {
          setConfirmLogout(false);
          onLogout();
        }}
        onCancel={() => setConfirmLogout(false)}
      />
    </View>
  );
}
