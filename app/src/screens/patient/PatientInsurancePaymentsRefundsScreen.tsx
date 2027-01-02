import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { Wallet } from "lucide-react-native";
import { fetchInsurancePaymentsRefunds, InsurancePaymentsRefundsResponse } from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import {
  formatInrFromPaise,
  formatInsuranceStatusLabel,
  getInsuranceStatusStyle,
  INS_COLORS,
  InsuranceHeader,
} from "./insuranceShared";

export default function PatientInsurancePaymentsRefundsScreen({
  token,
  lang = "en",
  onBack,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
}) {
  const [data, setData] = useState<InsurancePaymentsRefundsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setData(await fetchInsurancePaymentsRefunds(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load payments and refunds");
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

  const items = data?.items || [];

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insPaymentsRefunds")} onBack={onBack} lang={lang} />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => load(false)} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        >
          <View style={{ backgroundColor: INS_COLORS.lightPurple, borderRadius: 16, padding: 13 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: INS_COLORS.btnEnd, lineHeight: 18 }}>
              {getStr(lang, "insIntroNotice")}
            </Text>
          </View>

          {items.length === 0 ? (
            <EmptyState
              icon={<Wallet size={32} color={INS_COLORS.btnEnd} />}
              title={getStr(lang, "insNoClaimsTitle")}
              description={getStr(lang, "insNoClaimsDesc")}
            />
          ) : (
            items.map((item) => {
              const rStyle = getInsuranceStatusStyle(item.refund_status);
              const sStyle = getInsuranceStatusStyle(item.settlement_status);
              return (
                <View
                  key={item.id}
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
                      {item.claim_number}
                    </Text>
                    <View style={{ backgroundColor: rStyle.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                      <Text style={{ fontSize: 11, fontWeight: "700", color: rStyle.text }}>
                        {formatInsuranceStatusLabel(item.refund_status)}
                      </Text>
                    </View>
                  </View>

                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    {getStr(lang, "insOriginalPaidLabel")}: {formatInrFromPaise(item.patient_paid_paise)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    {getStr(lang, "insApprovedLabel")}: {formatInrFromPaise(item.approved_amount_paise)}
                  </Text>
                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    {getStr(lang, "insSettlementReceivedLabel")}: {formatInrFromPaise(item.settlement_received_paise)} ({formatInsuranceStatusLabel(item.settlement_status)})
                  </Text>
                  <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                    {getStr(lang, "insCancellationRefundLabel")}: {formatInrFromPaise(item.cancellation_refunded_paise)}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.text }}>
                    {getStr(lang, "insInsuranceRefundLabel")}: {formatInrFromPaise(item.eligible_refund_paise)}
                  </Text>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                    {getStr(lang, "insOutOfPocketLabel")}: {formatInrFromPaise(item.patient_out_of_pocket_paise)}
                  </Text>
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: INS_COLORS.btnEnd }}>
                    {item.settlement_receiver === "patient"
                      ? getStr(lang, "insDirectToPatientNote")
                      : ["completed", "processed"].includes(item.refund_status)
                        ? getStr(lang, "insStatusRefundProcessed")
                        : ["processing", "initiating", "reserved"].includes(item.refund_status)
                          ? getStr(lang, "insStatusRefundProcessing")
                          : ["failed", "reconciliation_required"].includes(item.refund_status)
                            ? getStr(lang, "insStatusRefundReview")
                            : item.refund_status === "eligible" || item.refund_status === "pending"
                              ? getStr(lang, "insStatusRefundEligible")
                              : item.settlement_status === "verification_pending"
                                ? getStr(lang, "insStatusSettlementVerifying")
                                : getStr(lang, "insStatusAwaitingSettlement")}
                  </Text>
                  {item.refund_transaction_ref ? (
                    <Text style={{ fontSize: 12, color: INS_COLORS.successText, fontWeight: "600" }}>
                      {getStr(lang, "insRefundRefLabel")}: {item.refund_transaction_ref}
                    </Text>
                  ) : null}
                  {item.settlement_receiver === "patient" ? (
                    <View style={{ backgroundColor: sStyle.bg, borderRadius: 10, padding: 9 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: sStyle.text }}>
                        {getStr(lang, "insDirectToPatientNote")}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
