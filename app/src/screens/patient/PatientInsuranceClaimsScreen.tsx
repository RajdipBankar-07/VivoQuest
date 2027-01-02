import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ChevronRight, FileText, Plus } from "lucide-react-native";
import { fetchInsuranceClaims, InsuranceClaimItem } from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import {
  formatInrFromPaise,
  formatInsuranceStatusLabel,
  getInsuranceStatusStyle,
  INS_COLORS,
  InsuranceHeader,
} from "./insuranceShared";

export default function PatientInsuranceClaimsScreen({
  token,
  lang = "en",
  onBack,
  onSelectClaim,
  onCreateClaim,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onSelectClaim: (claimId: number) => void;
  onCreateClaim: () => void;
}) {
  const [claims, setClaims] = useState<InsuranceClaimItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setClaims(await fetchInsuranceClaims(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load claims");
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
      <InsuranceHeader title={getStr(lang, "insTrackClaims")} onBack={onBack} lang={lang} />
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
            onPress={onCreateClaim}
            style={{
              backgroundColor: INS_COLORS.btnEnd,
              borderRadius: 16,
              paddingVertical: 13,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
            }}
          >
            <Plus size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>
              {getStr(lang, "insRaiseClaim")}
            </Text>
          </TouchableOpacity>

          {claims.length === 0 ? (
            <EmptyState
              icon={<FileText size={32} color={INS_COLORS.btnEnd} />}
              title={getStr(lang, "insNoClaimsTitle")}
              description={getStr(lang, "insNoClaimsDesc")}
            />
          ) : (
            claims.map((c) => {
              const cBadge = getInsuranceStatusStyle(c.claim_status);
              const rBadge = getInsuranceStatusStyle(c.refund_status);
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => onSelectClaim(c.id)}
                  style={{
                    backgroundColor: INS_COLORS.cardBg,
                    borderRadius: 18,
                    padding: 15,
                    borderWidth: 1,
                    borderColor: INS_COLORS.border,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: INS_COLORS.text }}>
                      {c.claim_number}
                    </Text>
                    <ChevronRight size={18} color={INS_COLORS.textSecondary} />
                  </View>
                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    {c.insurer_name} ({c.policy_number_masked})
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                    <View style={{ backgroundColor: cBadge.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: cBadge.text }}>
                        Claim: {formatInsuranceStatusLabel(c.claim_status)}
                      </Text>
                    </View>
                    <View style={{ backgroundColor: rBadge.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: rBadge.text }}>
                        Refund: {formatInsuranceStatusLabel(c.refund_status)}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: INS_COLORS.text }}>
                    Paid: {formatInrFromPaise(c.patient_paid_paise)} · Requested: {formatInrFromPaise(c.requested_claim_paise)}
                  </Text>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
