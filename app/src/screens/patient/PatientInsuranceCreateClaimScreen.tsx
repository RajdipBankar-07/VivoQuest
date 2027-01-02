import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { CheckCircle2 } from "lucide-react-native";
import {
  createInsuranceClaim,
  fetchInsuranceEligiblePayments,
  fetchInsurancePolicies,
  InsuranceClaimItem,
  InsuranceEligiblePaymentItem,
  InsurancePolicyItem,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import { formatInrFromPaise, INS_COLORS, InsuranceHeader } from "./insuranceShared";

const SERVICE_CATEGORIES = [
  { key: "home_nursing_visits", label: "Home Nursing Visits" },
  { key: "home_healthcare_services", label: "Home Healthcare Services" },
  { key: "doctor_consultations", label: "Doctor Consultations" },
  { key: "post_hospitalization_care", label: "Post-Hospitalization Care" },
  { key: "rehabilitation_services", label: "Rehabilitation Services" },
  { key: "physiotherapy", label: "Physiotherapy" },
  { key: "medical_procedures", label: "Medical Procedures" },
  { key: "prescribed_medical_services", label: "Prescribed Medical Services" },
  { key: "eligible_medical_supplies", label: "Eligible Medical Supplies" },
  { key: "other_healthcare_services", label: "Other Healthcare Services" },
];

export default function PatientInsuranceCreateClaimScreen({
  token,
  lang = "en",
  onBack,
  onCreated,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onCreated: (claimId: number) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [policies, setPolicies] = useState<InsurancePolicyItem[]>([]);
  const [payments, setPayments] = useState<InsuranceEligiblePaymentItem[]>([]);
  const [selectedPolicyId, setSelectedPolicyId] = useState<number | null>(null);
  const [selectedPaymentKey, setSelectedPaymentKey] = useState<string>("");
  const [serviceCategory, setServiceCategory] = useState<string>("home_nursing_visits");
  const [requestedInr, setRequestedInr] = useState<string>("");
  const [createdClaim, setCreatedClaim] = useState<InsuranceClaimItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pols, pays] = await Promise.all([
        fetchInsurancePolicies(token),
        fetchInsuranceEligiblePayments(token),
      ]);
      const activePols = pols.filter((p) => p.consent_given && !p.consent_withdrawn_at && p.is_active);
      setPolicies(activePols);
      setPayments(pays.filter((p) => !p.already_claimed && p.remaining_refundable_paise > 0));
      if (activePols.length > 0) setSelectedPolicyId(activePols[0].id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load eligible policies or payments");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const chosenPolicy = policies.find((p) => p.id === selectedPolicyId);
  const chosenPayment = payments.find(
    (p) => `${p.source_payment_type}_${p.source_payment_id}` === selectedPaymentKey
  );

  async function handleSubmit() {
    if (!selectedPolicyId || !chosenPayment || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const reqPaise = requestedInr.trim()
        ? Math.round(Number(requestedInr) * 100)
        : chosenPayment.remaining_refundable_paise;
      const created = await createInsuranceClaim(token, {
        policy_id: selectedPolicyId,
        source_payment_type: chosenPayment.source_payment_type,
        source_payment_id: chosenPayment.source_payment_id,
        service_category: serviceCategory,
        requested_claim_paise: reqPaise,
        submit_now: true,
      });
      setCreatedClaim(created);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not submit claim");
    } finally {
      setSubmitting(false);
    }
  }

  if (createdClaim) {
    return (
      <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
        <InsuranceHeader title={getStr(lang, "insClaimSubmittedTitle")} onBack={() => onCreated(createdClaim.id)} lang={lang} />
        <View style={{ padding: 20, gap: 14 }}>
          <View style={{ backgroundColor: INS_COLORS.cardBg, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: INS_COLORS.border, gap: 8, alignItems: "center" }}>
            <CheckCircle2 size={42} color={INS_COLORS.successText} />
            <Text style={{ fontSize: 17, fontWeight: "800", color: INS_COLORS.text }}>{createdClaim.claim_number}</Text>
            <Text style={{ fontSize: 13, color: INS_COLORS.textSecondary, textAlign: "center" }}>
              {createdClaim.insurer_name} ({createdClaim.policy_number_masked}) · {formatInrFromPaise(createdClaim.requested_claim_paise)}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => onCreated(createdClaim.id)}
            style={{ backgroundColor: INS_COLORS.btnEnd, borderRadius: 16, paddingVertical: 14, alignItems: "center" }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14.5 }}>{getStr(lang, "insTrackClaims")}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insRaiseClaim")} onBack={step > 1 ? () => setStep((s) => (s - 1) as 1 | 2 | 3) : onBack} lang={lang} />
      {loading ? (
        <LoadingState />
      ) : error && policies.length === 0 && payments.length === 0 ? (
        <ErrorState message={error} onRetry={load} />
      ) : policies.length === 0 ? (
        <EmptyState title={getStr(lang, "insNoPoliciesTitle")} description={getStr(lang, "insNoPoliciesDesc")} />
      ) : payments.length === 0 ? (
        <EmptyState title={getStr(lang, "insRaiseClaim")} description={getStr(lang, "insNoEligiblePayments")} />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
          <Text style={{ fontSize: 12, fontWeight: "700", color: INS_COLORS.btnEnd }}>
            Step {step} of 4
          </Text>

          {step === 1 && (
            <>
              <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>
                {getStr(lang, "insSelectPolicyLabel")}
              </Text>
              {policies.map((p) => {
                const active = selectedPolicyId === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setSelectedPolicyId(p.id)}
                    style={{
                      backgroundColor: INS_COLORS.cardBg,
                      borderRadius: 16,
                      padding: 13,
                      borderWidth: 1.5,
                      borderColor: active ? INS_COLORS.btnEnd : INS_COLORS.border,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <CheckCircle2 size={18} color={active ? INS_COLORS.btnEnd : INS_COLORS.border} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>{p.insurer_name}</Text>
                      <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary }}>{p.policy_number_masked} · {p.start_date} → {p.expiry_date}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <TouchableOpacity
                disabled={!selectedPolicyId}
                onPress={() => setStep(2)}
                style={{ backgroundColor: INS_COLORS.btnEnd, borderRadius: 16, paddingVertical: 14, alignItems: "center" }}
              >
                <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>Next: Select Paid Service</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 2 && (
            <>
              <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>
                {getStr(lang, "insSelectPaymentLabel")}
              </Text>
              {payments.map((pay) => {
                const key = `${pay.source_payment_type}_${pay.source_payment_id}`;
                const active = selectedPaymentKey === key;
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => {
                      setSelectedPaymentKey(key);
                      setRequestedInr(String(Math.round(pay.remaining_refundable_paise / 100)));
                    }}
                    style={{
                      backgroundColor: INS_COLORS.cardBg,
                      borderRadius: 16,
                      padding: 13,
                      borderWidth: 1.5,
                      borderColor: active ? INS_COLORS.btnEnd : INS_COLORS.border,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <CheckCircle2 size={18} color={active ? INS_COLORS.btnEnd : INS_COLORS.border} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>{pay.label}</Text>
                      <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary }}>
                        Paid: {formatInrFromPaise(pay.original_paid_paise)} · Claimable: {formatInrFromPaise(pay.remaining_refundable_paise)}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}

              <Text style={{ fontSize: 13.5, fontWeight: "700", color: INS_COLORS.text, marginTop: 4 }}>
                {getStr(lang, "insServiceCategoryLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {SERVICE_CATEGORIES.map((sc) => {
                  const active = serviceCategory === sc.key;
                  return (
                    <TouchableOpacity
                      key={sc.key}
                      onPress={() => setServiceCategory(sc.key)}
                      style={{
                        backgroundColor: active ? INS_COLORS.btnEnd : INS_COLORS.cardBg,
                        borderRadius: 999,
                        paddingHorizontal: 11,
                        paddingVertical: 7,
                        borderWidth: 1,
                        borderColor: active ? INS_COLORS.btnEnd : INS_COLORS.border,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "700", color: active ? "#FFFFFF" : INS_COLORS.text }}>
                        {sc.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                disabled={!chosenPayment}
                onPress={() => setStep(3)}
                style={{ backgroundColor: INS_COLORS.btnEnd, borderRadius: 16, paddingVertical: 14, alignItems: "center", opacity: chosenPayment ? 1 : 0.55 }}
              >
                <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>Next: Amount &amp; Review</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 3 && chosenPayment && chosenPolicy && (
            <>
              <View style={{ backgroundColor: INS_COLORS.cardBg, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: INS_COLORS.border, gap: 6 }}>
                <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>{chosenPayment.label}</Text>
                <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                  {getStr(lang, "insOriginalPaidLabel")}: {formatInrFromPaise(chosenPayment.original_paid_paise)}
                </Text>
                <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
                  {getStr(lang, "insCancellationRefundLabel")}: {formatInrFromPaise(chosenPayment.cancellation_refunded_paise)}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                  {getStr(lang, "insRemainingClaimableLabel")}: {formatInrFromPaise(chosenPayment.remaining_refundable_paise)}
                </Text>
              </View>

              <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.text }}>
                {getStr(lang, "insRequestedAmountLabel")}
              </Text>
              <TextInput
                value={requestedInr}
                onChangeText={(v) => setRequestedInr(v.replace(/[^0-9]/g, ""))}
                keyboardType="numeric"
                style={{
                  backgroundColor: INS_COLORS.cardBg,
                  borderWidth: 1,
                  borderColor: INS_COLORS.border,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 11,
                  fontSize: 14,
                  color: INS_COLORS.text,
                }}
              />

              <TouchableOpacity
                onPress={() => setStep(4)}
                style={{ backgroundColor: INS_COLORS.btnEnd, borderRadius: 16, paddingVertical: 14, alignItems: "center" }}
              >
                <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>Next: Confirm Consent &amp; Submit</Text>
              </TouchableOpacity>
            </>
          )}

          {step === 4 && chosenPayment && chosenPolicy && (
            <>
              <View style={{ backgroundColor: INS_COLORS.lightPurple, borderRadius: 16, padding: 13, gap: 6 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                  {chosenPolicy.insurer_name} ({chosenPolicy.policy_number_masked}) · ₹{requestedInr}
                </Text>
                <Text style={{ fontSize: 12, color: INS_COLORS.text, lineHeight: 17 }}>
                  {getStr(lang, "insIntroNotice")}
                </Text>
              </View>

              {error ? (
                <View style={{ backgroundColor: INS_COLORS.dangerBg, borderRadius: 12, padding: 12 }}>
                  <Text style={{ color: INS_COLORS.dangerText, fontSize: 12.5, fontWeight: "600" }}>{error}</Text>
                </View>
              ) : null}

              <TouchableOpacity
                disabled={submitting}
                onPress={handleSubmit}
                style={{
                  backgroundColor: INS_COLORS.btnEnd,
                  borderRadius: 16,
                  paddingVertical: 14,
                  alignItems: "center",
                  opacity: submitting ? 0.55 : 1,
                }}
              >
                <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14.5 }}>
                  {submitting ? "Submitting..." : getStr(lang, "insSubmitClaimBtn")}
                </Text>
              </TouchableOpacity>
            </>
          )}
        </ScrollView>
      )}
    </View>
  );
}
