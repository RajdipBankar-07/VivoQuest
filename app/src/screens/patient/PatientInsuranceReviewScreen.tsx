import React, { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { CheckSquare, Square } from "lucide-react-native";
import { AppLang, getStr } from "../../i18n";
import { PendingDocumentSelection } from "./PatientInsuranceDocumentsScreen";
import { INS_COLORS, InsuranceHeader } from "./insuranceShared";

export interface PolicyDraftState {
  insurerName: string;
  policyNumber: string;
  policyholderName: string;
  policyType: "individual" | "family_floater";
  relationship: string;
  sumInsuredInr: string;
  startDate: string;
  expiryDate: string;
}

export default function PatientInsuranceReviewScreen({
  lang = "en",
  draft,
  selectedDocs,
  submitting,
  progressText,
  error,
  onBack,
  onSubmit,
}: {
  lang?: AppLang;
  draft: PolicyDraftState;
  selectedDocs: PendingDocumentSelection[];
  submitting: boolean;
  progressText?: string;
  error?: string;
  onBack: () => void;
  onSubmit: (consentAccepted: boolean) => void;
}) {
  const [consent, setConsent] = useState(false);
  const [localError, setLocalError] = useState("");

  const masked =
    draft.policyNumber.trim().length >= 4
      ? `****${draft.policyNumber.trim().slice(-4)}`
      : "****";

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insStepReview")} onBack={onBack} lang={lang} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        <View
          style={{
            backgroundColor: INS_COLORS.cardBg,
            borderRadius: 18,
            padding: 15,
            borderWidth: 1,
            borderColor: INS_COLORS.border,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "700", color: INS_COLORS.text }}>
            {draft.insurerName}
          </Text>
          <Text style={{ fontSize: 13, color: INS_COLORS.textSecondary }}>
            Policy: {masked} · {draft.policyType === "family_floater" ? getStr(lang, "insFamilyFloater") : getStr(lang, "insIndividual")}
          </Text>
          <Text style={{ fontSize: 13, color: INS_COLORS.textSecondary }}>
            Holder: {draft.policyholderName} ({draft.relationship})
          </Text>
          <Text style={{ fontSize: 13, color: INS_COLORS.textSecondary }}>
            Validity: {draft.startDate} → {draft.expiryDate}
          </Text>
          {draft.sumInsuredInr ? (
            <Text style={{ fontSize: 13, color: INS_COLORS.text }}>
              Sum Insured: ₹{draft.sumInsuredInr}
            </Text>
          ) : null}
        </View>

        <View
          style={{
            backgroundColor: INS_COLORS.cardBg,
            borderRadius: 18,
            padding: 15,
            borderWidth: 1,
            borderColor: INS_COLORS.border,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>
            {getStr(lang, "insStepDocuments")} ({selectedDocs.length})
          </Text>
          {selectedDocs.map((d) => (
            <Text key={d.id} style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
              • {d.fileName} ({d.docType})
            </Text>
          ))}
        </View>

        <View
          style={{
            backgroundColor: INS_COLORS.lightPurple,
            borderRadius: 16,
            padding: 13,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 12, color: INS_COLORS.text, lineHeight: 18 }}>
            {getStr(lang, "insConsentDisclosure")}
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          onPress={() => {
            setConsent((v) => !v);
            setLocalError("");
          }}
          style={{
            backgroundColor: INS_COLORS.cardBg,
            borderRadius: 16,
            padding: 14,
            borderWidth: 1,
            borderColor: INS_COLORS.border,
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          {consent ? (
            <CheckSquare size={20} color={INS_COLORS.btnEnd} />
          ) : (
            <Square size={20} color={INS_COLORS.textSecondary} />
          )}
          <Text style={{ flex: 1, fontSize: 12.5, color: INS_COLORS.text, lineHeight: 18 }}>
            {getStr(lang, "insConsentLabel")}
          </Text>
        </TouchableOpacity>

        {localError || error ? (
          <View style={{ backgroundColor: INS_COLORS.dangerBg, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: INS_COLORS.dangerText, fontSize: 12.5, fontWeight: "600" }}>
              {localError || error}
            </Text>
          </View>
        ) : null}

        {progressText ? (
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: INS_COLORS.btnEnd, textAlign: "center" }}>
            {progressText}
          </Text>
        ) : null}

        <TouchableOpacity
          disabled={submitting}
          onPress={() => {
            if (!consent) {
              setLocalError(getStr(lang, "insConsentRequiredErr"));
              return;
            }
            onSubmit(true);
          }}
          style={{
            backgroundColor: INS_COLORS.btnEnd,
            borderRadius: 16,
            paddingVertical: 14,
            alignItems: "center",
            opacity: submitting ? 0.65 : 1,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14.5 }}>
            {submitting ? "Submitting..." : getStr(lang, "insSubmitPolicy")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
