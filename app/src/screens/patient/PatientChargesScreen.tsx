import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { HelpCircle, Receipt } from "lucide-react-native";
import {
  ApiError,
  fetchPatientCharges,
  fetchPatientVisitCharges,
  PatientChargeEpisode,
  PatientChargeExtraItem,
  PatientVisitCharges,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

export default function PatientChargesScreen({
  token,
  patientName,
  lang = "en",
  visitId = null,
  onBack,
  onAskAboutCharge,
  onOpenNotifications,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  visitId?: number | null;
  onBack: () => void;
  onAskAboutCharge: (ctx: {
    itemId: number;
    itemName: string;
    itemTotal: number;
    visitId: number;
  }) => void;
  onOpenNotifications?: () => void;
}) {
  const [scope, setScope] = useState<"current" | "history">("current");
  const [episodes, setEpisodes] = useState<PatientChargeEpisode[]>([]);
  const [singleVisit, setSingleVisit] = useState<PatientVisitCharges | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        if (visitId) {
          const v = await fetchPatientVisitCharges(token, visitId);
          setSingleVisit(v);
          setEpisodes([]);
        } else {
          const res = await fetchPatientCharges(token, scope);
          setEpisodes(res.episodes || []);
          setSingleVisit(null);
        }
      } catch (e: unknown) {
        if (e instanceof ApiError && e.status === 404) {
          setEpisodes([]);
          setSingleVisit(null);
          setError("");
        } else {
          const msg = e instanceof Error ? e.message : "Could not load charges";
          if (msg.trim().toLowerCase() === "not found") {
            setEpisodes([]);
            setSingleVisit(null);
            setError("");
          } else {
            setError(msg);
          }
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, scope, visitId]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  function getItemChip(it: PatientChargeExtraItem, visitStatus: "OPEN" | "SETTLED") {
    if (visitStatus === "SETTLED") {
      return {
        label: getStr(lang, "statusSettled"),
        bg: theme.colors.successBg,
        border: theme.colors.successBorder,
        text: theme.colors.successText,
      };
    }
    if (it.status === "WITHDRAWN") {
      return {
        label: getStr(lang, "statusWithdrawn"),
        bg: theme.colors.neutralBg,
        border: theme.colors.border,
        text: theme.colors.textSecondary,
      };
    }
    if (it.status === "PENDING") {
      return {
        label: getStr(lang, "statusPendingConfirmation"),
        bg: theme.colors.warningBg,
        border: theme.colors.warningBorder,
        text: theme.colors.warningText,
      };
    }
    if (it.updated_by_vivoquest) {
      return {
        label: getStr(lang, "updatedByVivoQuest"),
        bg: theme.colors.primaryTint,
        border: theme.colors.primarySoft,
        text: theme.colors.primaryDark,
      };
    }
    return {
      label: getStr(lang, "statusConfirmed"),
      bg: theme.colors.successBg,
      border: theme.colors.successBorder,
      text: theme.colors.successText,
    };
  }

  function renderVisitBlock(v: PatientVisitCharges) {
    const isSettled = v.status === "SETTLED";
    return (
      <View
        key={v.visit_id}
        style={{
          backgroundColor: theme.colors.card,
          borderRadius: theme.radii.lg,
          borderWidth: 1,
          borderColor: theme.colors.border,
          padding: 15,
          gap: 10,
          ...theme.shadow.card,
        }}
      >
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.textPrimary }}>
              {formatFriendlyDate(v.visit_date, lang)}
            </Text>
            <Text style={{ fontSize: 13.5, color: theme.colors.textSecondary, marginTop: 2 }}>
              {v.nurse_first_name}
            </Text>
          </View>
          <View
            style={{
              backgroundColor: isSettled ? theme.colors.successBg : theme.colors.warningBg,
              borderColor: isSettled ? theme.colors.successBorder : theme.colors.warningBorder,
              borderWidth: 1,
              borderRadius: theme.radii.full,
              paddingHorizontal: 10,
              paddingVertical: 4,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: "700",
                color: isSettled ? theme.colors.successText : theme.colors.warningText,
              }}
            >
              {isSettled ? getStr(lang, "statusSettled") : getStr(lang, "statusOpen")}
            </Text>
          </View>
        </View>

        {v.approved_extra_items.length === 0 ? (
          <Text style={{ fontSize: 13.5, color: theme.colors.textSecondary }}>
            {getStr(lang, "noChargesTitle")}
          </Text>
        ) : (
          v.approved_extra_items.map((it: PatientChargeExtraItem) => (
            <View
              key={it.id}
              style={{
                borderTopWidth: 1,
                borderTopColor: theme.colors.border,
                paddingTop: 10,
                gap: 6,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 14.5, fontWeight: "600", color: theme.colors.textPrimary }}>
                  {it.name} × {it.quantity}
                </Text>
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                  ₹{it.total}
                </Text>
              </View>
              {(() => {
                const chip = getItemChip(it, v.status);
                return (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                    <View
                      style={{
                        backgroundColor: chip.bg,
                        borderColor: chip.border,
                        borderWidth: 1,
                        borderRadius: theme.radii.full,
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "700", color: chip.text }}>
                        {chip.label}
                      </Text>
                    </View>
                    {it.patient_update_note ? (
                      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                        {it.patient_update_note}
                      </Text>
                    ) : null}
                  </View>
                );
              })()}
              <TouchableOpacity
                onPress={() =>
                  onAskAboutCharge({
                    itemId: it.id,
                    itemName: it.name,
                    itemTotal: it.total,
                    visitId: v.visit_id,
                  })
                }
                accessibilityLabel={`${getStr(lang, "askAboutThisCharge")}: ${it.name}`}
                style={{
                  minHeight: 48,
                  borderRadius: theme.radii.md,
                  borderWidth: 1,
                  borderColor: theme.colors.primarySoft,
                  backgroundColor: theme.colors.primaryTint,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  paddingHorizontal: 12,
                }}
              >
                <HelpCircle size={16} color={theme.colors.primaryDark} />
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primaryDark }}>
                  {getStr(lang, "askAboutThisCharge")}
                </Text>
              </TouchableOpacity>
            </View>
          ))
        )}

        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            paddingTop: 10,
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "600", color: theme.colors.textSecondary }}>
            Subtotal
          </Text>
          <Text style={{ fontSize: 16.5, fontWeight: "800", color: theme.colors.textPrimary }}>
            ₹{v.subtotal}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title={getStr(lang, "chargesAndPaymentsTitle")}
        patientName={patientName}
        lang={lang}
        onBack={onBack}
        onOpenNotifications={onOpenNotifications}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        <View
          style={{
            backgroundColor: theme.colors.primaryTint,
            borderRadius: theme.radii.md,
            borderWidth: 1,
            borderColor: theme.colors.primarySoft,
            padding: 12,
          }}
        >
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primaryDark }}>
            {getStr(lang, "chargesNoPaymentsHere")}
          </Text>
        </View>

        {!visitId ? (
          <View
            style={{
              flexDirection: "row",
              backgroundColor: theme.colors.card,
              borderRadius: theme.radii.md,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 4,
              gap: 4,
            }}
          >
            {(
              [
                { key: "current" as const, label: getStr(lang, "currentPeriodTab") },
                { key: "history" as const, label: getStr(lang, "historyTab") },
              ]
            ).map((tab) => {
              const active = scope === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setScope(tab.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: theme.radii.sm,
                    backgroundColor: active ? theme.colors.primary : "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 14.5,
                      fontWeight: "700",
                      color: active ? "#FFFFFF" : theme.colors.textPrimary,
                    }}
                  >
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}

        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : visitId ? (
          singleVisit ? (
            renderVisitBlock(singleVisit)
          ) : (
            <EmptyState
              icon={<Receipt size={24} color={theme.colors.primary} />}
              title={getStr(lang, "noChargesTitle")}
              description={getStr(lang, "noChargesEmptyDesc")}
            />
          )
        ) : episodes.length === 0 ? (
          <EmptyState
            icon={<Receipt size={24} color={theme.colors.primary} />}
            title={getStr(lang, "noChargesTitle")}
            description={getStr(lang, "noChargesEmptyDesc")}
          />
        ) : (
          episodes.map((ep) => (
            <View key={ep.episode_id} style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.textPrimary }}>
                  {ep.started_at
                    ? `Care period · ${formatFriendlyDate(ep.started_at, lang)}`
                    : "Care period"}
                </Text>
                <Text style={{ fontSize: 15, fontWeight: "800", color: theme.colors.primaryDark }}>
                  ₹{ep.episode_subtotal}
                </Text>
              </View>
              {ep.visits.map(renderVisitBlock)}
            </View>
          ))
        )}

        <Text
          style={{
            fontSize: 13,
            fontWeight: "600",
            color: theme.colors.textSecondary,
            textAlign: "center",
            marginTop: 8,
          }}
        >
          {getStr(lang, "chargesNoPaymentsHere")}
        </Text>
      </ScrollView>
    </View>
  );
}
