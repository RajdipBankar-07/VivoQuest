import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { createInsurancePolicy, reuseInsuranceDocument, uploadInsuranceDocument } from "../../api";
import { AppLang, getStr } from "../../i18n";
import PatientInsuranceDocumentsScreen, { PendingDocumentSelection } from "./PatientInsuranceDocumentsScreen";
import PatientInsuranceReviewScreen, { PolicyDraftState } from "./PatientInsuranceReviewScreen";
import { INS_COLORS, InsuranceHeader } from "./insuranceShared";

export default function PatientInsuranceAddPolicyScreen({
  token,
  lang = "en",
  onBack,
  onCompleted,
}: {
  token: string;
  lang?: AppLang;
  onBack: () => void;
  onCompleted: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [draft, setDraft] = useState<PolicyDraftState>({
    insurerName: "",
    policyNumber: "",
    policyholderName: "",
    policyType: "individual",
    relationship: "self",
    sumInsuredInr: "",
    startDate: "2026-12-01",
    expiryDate: "2027-11-30",
  });
  const [selectedDocs, setSelectedDocs] = useState<PendingDocumentSelection[]>([]);
  const [createdPolicyId, setCreatedPolicyId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [error, setError] = useState("");

  function validateStep1(): boolean {
    if (
      !draft.insurerName.trim() ||
      draft.policyNumber.trim().length < 4 ||
      !draft.policyholderName.trim() ||
      !draft.relationship.trim() ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.startDate.trim()) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.expiryDate.trim()) ||
      draft.expiryDate.trim() < draft.startDate.trim()
    ) {
      setError(getStr(lang, "insPolicyValidationErr"));
      return false;
    }
    setError("");
    return true;
  }

  async function handleFinalSubmit(consentAccepted: boolean) {
    if (!consentAccepted || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      let policyId = createdPolicyId;
      if (!policyId) {
        setProgressText("Registering policy...");
        const sumPaise = Math.max(0, Math.round(Number(draft.sumInsuredInr || "0") * 100));
        const created = await createInsurancePolicy(token, {
          insurer_name: draft.insurerName.trim(),
          policy_number: draft.policyNumber.trim(),
          policyholder_name: draft.policyholderName.trim(),
          policy_type: draft.policyType,
          relationship_to_patient: draft.relationship.trim(),
          sum_insured_paise: Number.isFinite(sumPaise) ? sumPaise : 0,
          start_date: draft.startDate.trim(),
          expiry_date: draft.expiryDate.trim(),
          consent_given: true,
        });
        policyId = created.id;
        setCreatedPolicyId(policyId);
      }

      const pendingDocs = selectedDocs.filter((d) => !d.uploadedDocId);
      for (let i = 0; i < pendingDocs.length; i++) {
        const d = pendingDocs[i];
        setProgressText(`Uploading document ${i + 1} of ${pendingDocs.length}...`);
        setSelectedDocs((prev) =>
          prev.map((x) => (x.id === d.id ? { ...x, uploadStatus: "uploading", uploadError: undefined } : x))
        );
        try {
          if (d.sourceType === "uploaded" && d.pickedFile) {
            const uploaded = await uploadInsuranceDocument(token, {
              doc_type: d.docType,
              policy_id: policyId,
              fileUri: d.pickedFile.fileUri,
              webFile: d.pickedFile.webFile,
              fileName: d.pickedFile.fileName,
              mimeType: d.pickedFile.mimeType,
            });
            setSelectedDocs((prev) =>
              prev.map((x) =>
                x.id === d.id ? { ...x, uploadedDocId: uploaded.id, uploadStatus: "uploaded" } : x
              )
            );
          } else if (d.sourceType !== "uploaded" && d.sourceDocId) {
            const reused = await reuseInsuranceDocument(token, {
              doc_type: d.docType,
              source_type: d.sourceType,
              source_doc_id: d.sourceDocId,
              policy_id: policyId,
            });
            setSelectedDocs((prev) =>
              prev.map((x) =>
                x.id === d.id ? { ...x, uploadedDocId: reused.id, uploadStatus: "uploaded" } : x
              )
            );
          }
        } catch (docErr: unknown) {
          const msg = docErr instanceof Error ? docErr.message : "Document upload failed";
          setSelectedDocs((prev) =>
            prev.map((x) => (x.id === d.id ? { ...x, uploadStatus: "failed", uploadError: msg } : x))
          );
          throw new Error(`${d.fileName}: ${msg}. Tap Submit to retry without recreating the policy.`);
        }
      }
      setProgressText("");
      onCompleted();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not complete registration. Tap submit to retry.");
    } finally {
      setSubmitting(false);
    }
  }

  if (step === 2) {
    return (
      <PatientInsuranceDocumentsScreen
        token={token}
        lang={lang}
        selectedDocs={selectedDocs}
        onChangeSelectedDocs={setSelectedDocs}
        onBack={() => setStep(1)}
        onNext={() => setStep(3)}
      />
    );
  }

  if (step === 3) {
    return (
      <PatientInsuranceReviewScreen
        lang={lang}
        draft={draft}
        selectedDocs={selectedDocs}
        submitting={submitting}
        progressText={progressText}
        error={error}
        onBack={() => setStep(2)}
        onSubmit={handleFinalSubmit}
      />
    );
  }

  const inputStyle = {
    backgroundColor: INS_COLORS.cardBg,
    borderWidth: 1,
    borderColor: INS_COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    color: INS_COLORS.text,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <InsuranceHeader title={getStr(lang, "insAddPolicy")} onBack={onBack} lang={lang} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        {/* Stepper */}
        <View style={{ flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 8 }}>
          {[1, 2, 3].map((n) => (
            <View key={n} style={{ alignItems: "center", gap: 4, flex: 1 }}>
              <View
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor: n === 1 ? INS_COLORS.btnEnd : INS_COLORS.lightPurple,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: n === 1 ? "#FFFFFF" : INS_COLORS.textSecondary }}>
                  {n}
                </Text>
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: INS_COLORS.text }}>
                {n === 1 ? getStr(lang, "insStepDetails") : n === 2 ? getStr(lang, "insStepDocuments") : getStr(lang, "insStepReview")}
              </Text>
            </View>
          ))}
        </View>

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insCompanyLabel")}
        </Text>
        <TextInput
          value={draft.insurerName}
          onChangeText={(v) => setDraft({ ...draft, insurerName: v })}
          placeholder="Star Health / HDFC Ergo / ICICI Lombard"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insPolicyNumberLabel")}
        </Text>
        <TextInput
          value={draft.policyNumber}
          onChangeText={(v) => setDraft({ ...draft, policyNumber: v })}
          placeholder="e.g. SH123456789"
          autoCapitalize="characters"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insPolicyholderLabel")}
        </Text>
        <TextInput
          value={draft.policyholderName}
          onChangeText={(v) => setDraft({ ...draft, policyholderName: v })}
          placeholder="Full name on policy"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insPolicyTypeLabel")}
        </Text>
        <View style={{ flexDirection: "row", gap: 10 }}>
          {(["individual", "family_floater"] as const).map((pt) => {
            const active = draft.policyType === pt;
            return (
              <TouchableOpacity
                key={pt}
                onPress={() => setDraft({ ...draft, policyType: pt })}
                style={{
                  flex: 1,
                  backgroundColor: active ? INS_COLORS.btnEnd : INS_COLORS.cardBg,
                  borderRadius: 12,
                  paddingVertical: 11,
                  alignItems: "center",
                  borderWidth: 1,
                  borderColor: active ? INS_COLORS.btnEnd : INS_COLORS.border,
                }}
              >
                <Text style={{ fontWeight: "700", fontSize: 13, color: active ? "#FFFFFF" : INS_COLORS.text }}>
                  {pt === "individual" ? getStr(lang, "insIndividual") : getStr(lang, "insFamilyFloater")}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insRelationshipLabel")}
        </Text>
        <TextInput
          value={draft.relationship}
          onChangeText={(v) => setDraft({ ...draft, relationship: v })}
          placeholder="self / spouse / parent / child"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insSumInsuredLabel")}
        </Text>
        <TextInput
          value={draft.sumInsuredInr}
          onChangeText={(v) => setDraft({ ...draft, sumInsuredInr: v.replace(/[^0-9]/g, "") })}
          keyboardType="numeric"
          placeholder="500000"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insStartDateLabel")}
        </Text>
        <TextInput
          value={draft.startDate}
          onChangeText={(v) => setDraft({ ...draft, startDate: v })}
          placeholder="YYYY-MM-DD"
          style={inputStyle}
        />

        <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.text }}>
          {getStr(lang, "insExpiryDateLabel")}
        </Text>
        <TextInput
          value={draft.expiryDate}
          onChangeText={(v) => setDraft({ ...draft, expiryDate: v })}
          placeholder="YYYY-MM-DD"
          style={inputStyle}
        />

        {error ? (
          <View style={{ backgroundColor: INS_COLORS.dangerBg, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: INS_COLORS.dangerText, fontSize: 12.5, fontWeight: "600" }}>{error}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          onPress={() => {
            if (validateStep1()) setStep(2);
          }}
          style={{
            backgroundColor: INS_COLORS.btnEnd,
            borderRadius: 16,
            paddingVertical: 14,
            alignItems: "center",
            marginTop: 4,
          }}
        >
          <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14.5 }}>
            {getStr(lang, "insNextDocuments")}
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
