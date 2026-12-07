import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Calendar, Check, ChevronLeft, CloudOff, Lock, RefreshCw } from "lucide-react-native";
import { fetchNursePatients, fetchNurseVisits } from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { AppLang } from "../../i18n";
import {
  flushPendingReports,
  listPendingReports,
  PendingReportEntry,
  useNurseConnectivity,
} from "../../storage/nurseOffline";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDateTime } from "../../utils/dateFormat";
import { filterActiveNursePatients } from "../../utils/nurseAccess";

export default function NurseSyncScreen({
  token,
  lang = "en",
  onBack,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const [pending, setPending] = useState<PendingReportEntry[]>([]);
  const [activePatientsCount, setActivePatientsCount] = useState(0);
  const [todaysVisitsCount, setTodaysVisitsCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const { isOnline, refreshPending } = useNurseConnectivity(token);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [queue, visits, patients] = await Promise.all([
          listPendingReports(),
          fetchNurseVisits(token).catch(() => []),
          fetchNursePatients(token).catch(() => []),
        ]);
        setPending(queue);
        setActivePatientsCount(filterActiveNursePatients(visits, patients).length);
        const d = new Date();
        const todayIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        setTodaysVisitsCount(visits.filter((v) => v.visit_date === todayIso).length);
        await refreshPending();
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load sync status");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, refreshPending]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  async function handleSyncNow() {
    if (syncing || !isOnline) return;
    setSyncing(true);
    setError("");
    try {
      await flushPendingReports(token);
      await load(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Sync failed. Will retry automatically.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
    >
      <NurseSyncPill lang={lang} token={token} />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 }}>
        <TouchableOpacity
          onPress={onBack}
          accessibilityLabel="Back"
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            backgroundColor: nurseTheme.colors.surface,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ChevronLeft size={22} color={nurseTheme.colors.ink} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 24,
              fontFamily: getNurseFont(lang, "extrabold"),
              fontWeight: "800",
              color: nurseTheme.colors.ink,
            }}
          >
            Sync centre
          </Text>
          <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
            Everything you record is saved on this device first.
          </Text>
        </View>
      </View>

      <View style={{ height: 10 }} />

      {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

      {loading ? (
        <LoadingState count={2} />
      ) : (
        <>
          <View
            style={{
              backgroundColor:
                isOnline && pending.length === 0
                  ? nurseTheme.colors.okBg
                  : nurseTheme.colors.warnBg,
              borderRadius: nurseTheme.radii.card,
              padding: 18,
              marginBottom: 18,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: nurseTheme.colors.surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {isOnline ? (
                  <Check
                    size={22}
                    color={
                      pending.length === 0
                        ? nurseTheme.colors.okText
                        : nurseTheme.colors.warnText
                    }
                  />
                ) : (
                  <CloudOff size={22} color={nurseTheme.colors.warnText} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: "800",
                    color:
                      isOnline && pending.length === 0
                        ? nurseTheme.colors.okText
                        : nurseTheme.colors.warnText,
                  }}
                >
                  {!isOnline
                    ? "Offline"
                    : pending.length === 0
                    ? "All synced"
                    : `${pending.length} waiting to upload`}
                </Text>
                <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
                  {isOnline
                    ? "Connected to VivoQuest server"
                    : "Reports will upload automatically when online"}
                </Text>
              </View>
            </View>

            <TouchableOpacity
              disabled={syncing || !isOnline}
              onPress={handleSyncNow}
              style={{
                backgroundColor: nurseTheme.colors.surface,
                borderRadius: nurseTheme.radii.control,
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: syncing || !isOnline ? 0.6 : 1,
              }}
            >
              {syncing ? (
                <ActivityIndicator size="small" color={nurseTheme.colors.primary} />
              ) : (
                <RefreshCw size={17} color={nurseTheme.colors.primary} />
              )}
              <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {syncing ? "Syncing..." : "Sync now"}
              </Text>
            </TouchableOpacity>
          </View>

          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 8,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: "700", color: nurseTheme.colors.ink }}>
              Waiting to upload
            </Text>
            <Text style={{ fontSize: 14, color: nurseTheme.colors.muted }}>
              {pending.length} open
            </Text>
          </View>

          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 18,
              marginBottom: 18,
              ...nurseTheme.shadow.card,
            }}
          >
            {pending.length === 0 ? (
              <View style={{ alignItems: "center", paddingVertical: 12 }}>
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    backgroundColor: nurseTheme.colors.okBg,
                    alignItems: "center",
                    justifyContent: "center",
                    marginBottom: 10,
                  }}
                >
                  <Check size={22} color={nurseTheme.colors.okText} />
                </View>
                <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  Nothing waiting
                </Text>
                <Text
                  style={{
                    fontSize: 14.5,
                    color: nurseTheme.colors.muted,
                    textAlign: "center",
                    marginTop: 4,
                  }}
                >
                  New visit records appear here when you work offline.
                </Text>
              </View>
            ) : (
              pending.map((item, idx) => (
                <View
                  key={item.visitId}
                  style={{
                    paddingVertical: 12,
                    borderTopWidth: idx === 0 ? 0 : 1,
                    borderTopColor: nurseTheme.colors.line,
                  }}
                >
                  <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                    {item.patientName}
                  </Text>
                  <Text style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}>
                    {formatFriendlyDateTime(item.visitDate, item.visitTime, lang)} · Queued{" "}
                    {new Date(item.queuedAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Text>
                </View>
              ))
            )}
          </View>

          <Text
            style={{
              fontSize: 18,
              fontWeight: "700",
              color: nurseTheme.colors.ink,
              marginBottom: 8,
            }}
          >
            Available offline
          </Text>
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              paddingHorizontal: 16,
              ...nurseTheme.shadow.card,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 14,
              }}
            >
              <Lock size={18} color={nurseTheme.colors.okText} />
              <Text style={{ flex: 1, fontSize: 16, color: nurseTheme.colors.ink }}>
                {activePatientsCount} active patient records cached
              </Text>
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 14,
                borderTopWidth: 1,
                borderTopColor: nurseTheme.colors.line,
              }}
            >
              <Calendar size={18} color={nurseTheme.colors.okText} />
              <Text style={{ flex: 1, fontSize: 16, color: nurseTheme.colors.ink }}>
                {todaysVisitsCount} visits scheduled today
              </Text>
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
}
