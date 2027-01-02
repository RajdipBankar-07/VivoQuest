import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Plus, ShieldCheck } from "lucide-react-native";
import { fetchInsurancePolicies, InsurancePolicyItem, withdrawInsurancePolicyConsent } from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import {
  formatInrFromPaise,
  formatInsuranceStatusLabel,
  getInsuranceStatusStyle,
  INS_COLORS,
  InsuranceHeader,
} from "./insuranceShared";

export default function PatientInsurancePoliciesScreen({
  token,
  lang = "en",
  onBack,
  onAddPolicy,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onAddPolicy: () => void;
}) {
  const [policies, setPolicies] = useState<InsurancePolicyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setPolicies(await fetchInsurancePolicies(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load policies");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insMyPolicies")} onBack={onBack} lang={lang} />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(false)} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        >
          <TouchableOpacity
            accessibilityRole="button"
            onPress={onAddPolicy}
            style={{
              backgroundColor: INS_COLORS.btnEnd,
              borderRadius: 16,
              paddingVertical: 13,
              paddingHorizontal: 16,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <Plus size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>
              {getStr(lang, "insAddPolicy")}
            </Text>
          </TouchableOpacity>

          {policies.length === 0 ? (
            <EmptyState
              icon={<ShieldCheck size={32} color={INS_COLORS.btnEnd} />}
              title={getStr(lang, "insNoPoliciesTitle")}
              description={getStr(lang, "insNoPoliciesDesc")}
            />
          ) : (
            policies.map((p) => {
              const badge = getInsuranceStatusStyle(p.verification_status);
              return (
                <View
                  key={p.id}
                  style={{
                    backgroundColor: INS_COLORS.cardBg,
                    borderRadius: 18,
                    padding: 15,
                    borderWidth: 1,
                    borderColor: INS_COLORS.border,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <Text style={{ flex: 1, fontSize: 15, fontWeight: "700", color: INS_COLORS.text }}>
                      {p.insurer_name}
                    </Text>
                    <View style={{ backgroundColor: badge.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: badge.text }}>
                        {formatInsuranceStatusLabel(p.verification_status)}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: INS_COLORS.textSecondary }}>
                    Policy: {p.policy_number_masked} · {formatInsuranceStatusLabel(p.policy_type)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    Valid: {p.start_date} → {p.expiry_date}
                  </Text>
                  {p.sum_insured_paise > 0 ? (
                    <Text style={{ fontSize: 12.5, color: INS_COLORS.text }}>
                      Sum Insured: {formatInrFromPaise(p.sum_insured_paise)}
                    </Text>
                  ) : null}
                  {p.verification_notes ? (
                    <Text style={{ fontSize: 12, color: INS_COLORS.dangerText }}>{p.verification_notes}</Text>
                  ) : null}
                  {p.consent_given && !p.consent_withdrawn_at ? (
                    <TouchableOpacity
                      onPress={async () => {
                        try {
                          await withdrawInsurancePolicyConsent(token, p.id);
                          load(true);
                        } catch (e: unknown) {
                          setError(e instanceof Error ? e.message : "Could not withdraw consent");
                        }
                      }}
                      style={{ alignSelf: "flex-start", paddingTop: 4 }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: INS_COLORS.dangerText }}>
                        {getStr(lang, "insWithdrawConsent")}
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: INS_COLORS.dangerText }}>
                      {getStr(lang, "insConsentWithdrawnLabel")}
                    </Text>
                  )}
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
