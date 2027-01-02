import React, { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { CheckCircle2, Clock, Download } from "lucide-react-native";
import {
  fetchInsuranceClaimDetail,
  getInsuranceDocumentDownloadUrl,
  InsuranceClaimItem,
  resubmitInsuranceDocument,
  uploadInsuranceDocument,
  withdrawInsuranceClaim,
} from "../../api";
import { ErrorState, LoadingState } from "../../components/States";
import { AppLang, getStr } from "../../i18n";
import {
  formatInrFromPaise,
  formatInsuranceStatusLabel,
  getInsuranceStatusStyle,
  INS_COLORS,
  InsuranceHeader,
  openAuthorizedDocumentDownload,
  pickInsuranceDocumentFromPicker,
} from "./insuranceShared";

export default function PatientInsuranceClaimDetailScreen({
  token,
  claimId,
  lang = "en",
  onBack,
}: {
  token: string;
  claimId: number;
  lang?: AppLang;
  onBack: () => void;
}) {
  const [claim, setClaim] = useState<InsuranceClaimItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setClaim(await fetchInsuranceClaimDetail(token, claimId));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load claim details");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, claimId]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const tracks = claim
    ? [
        { label: getStr(lang, "insTrackDocLabel"), status: claim.doc_verification_status },
        { label: getStr(lang, "insTrackClaimLabel"), status: claim.claim_status },
        { label: getStr(lang, "insTrackSettlementLabel"), status: claim.settlement_status },
        { label: getStr(lang, "insTrackRefundLabel"), status: claim.refund_status },
      ]
    : [];

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader
        title={claim ? claim.claim_number : getStr(lang, "insTrackClaims")}
        onBack={onBack}
        lang={lang}
      />
      {loading ? (
        <LoadingState />
      ) : error || !claim ? (
        <ErrorState message={error || "Claim not found"} onRetry={() => load(false)} />
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
        >
          {/* Financial Summary */}
          <View
            style={{
              backgroundColor: INS_COLORS.cardBg,
              borderRadius: 18,
              padding: 15,
              borderWidth: 1,
              borderColor: INS_COLORS.border,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: "700", color: INS_COLORS.text }}>
              {claim.insurer_name} ({claim.policy_number_masked})
            </Text>
            <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary }}>
              Submitted: {claim.created_at ? claim.created_at.slice(0, 10) : "-"} · {formatInsuranceStatusLabel(claim.service_category || "home_nursing_visits")}
            </Text>
            {claim.insurer_reference_no ? (
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                {getStr(lang, "insExternalRefLabel")}: {claim.insurer_reference_no}
              </Text>
            ) : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4 }}>
              <View style={{ minWidth: "45%" }}>
                <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>{getStr(lang, "insOriginalPaidLabel")}</Text>
                <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>{formatInrFromPaise(claim.patient_paid_paise)}</Text>
              </View>
              <View style={{ minWidth: "45%" }}>
                <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>{getStr(lang, "insRequestedAmountLabel")}</Text>
                <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>{formatInrFromPaise(claim.requested_claim_paise)}</Text>
              </View>
              {claim.approved_amount_paise > 0 ? (
                <View style={{ minWidth: "45%" }}>
                  <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>{getStr(lang, "insApprovedLabel")}</Text>
                  <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.successText }}>{formatInrFromPaise(claim.approved_amount_paise)}</Text>
                </View>
              ) : null}
              {claim.approved_amount_paise > 0 && claim.settlement_status === "pending" ? (
                <Text style={{ fontSize: 11.5, color: INS_COLORS.warnText, width: "100%" }}>
                  {getStr(lang, "insApprovalNotPaidNote")}
                </Text>
              ) : null}
              {claim.settlement_received_paise > 0 ? (
                <View style={{ minWidth: "45%" }}>
                  <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>{getStr(lang, "insSettlementReceivedLabel")}</Text>
                  <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.btnEnd }}>{formatInrFromPaise(claim.settlement_received_paise)}</Text>
                </View>
              ) : null}
            </View>
            {claim.settlement_receiver === "patient" ? (
              <Text style={{ fontSize: 12, fontWeight: "600", color: INS_COLORS.btnEnd, marginTop: 4 }}>
                {getStr(lang, "insDirectToPatientNote")}
              </Text>
            ) : null}
            {claim.rejection_reason ? (
              <View style={{ backgroundColor: INS_COLORS.dangerBg, borderRadius: 10, padding: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: INS_COLORS.dangerText }}>{claim.rejection_reason}</Text>
              </View>
            ) : null}
          </View>

          {/* 4 Independent Status Tracks */}
          <View
            style={{
              backgroundColor: INS_COLORS.cardBg,
              borderRadius: 18,
              padding: 15,
              borderWidth: 1,
              borderColor: INS_COLORS.border,
              gap: 10,
            }}
          >
            {tracks.map((tr) => {
              const st = getInsuranceStatusStyle(tr.status);
              return (
                <View key={tr.label} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: INS_COLORS.text }}>{tr.label}</Text>
                  <View style={{ backgroundColor: st.bg, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 }}>
                    <Text style={{ fontSize: 11, fontWeight: "700", color: st.text }}>
                      {formatInsuranceStatusLabel(tr.status)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Actual Backend Status History Timeline */}
          <View
            style={{
              backgroundColor: INS_COLORS.cardBg,
              borderRadius: 18,
              padding: 15,
              borderWidth: 1,
              borderColor: INS_COLORS.border,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>
              {getStr(lang, "insTimelineTitle")}
            </Text>
            {(claim.status_history || []).map((h) => (
              <View key={h.id} style={{ flexDirection: "row", gap: 10, alignItems: "flex-start" }}>
                <CheckCircle2 size={16} color={INS_COLORS.btnEnd} style={{ marginTop: 2 }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.text }}>
                    {formatInsuranceStatusLabel(h.track)}: {formatInsuranceStatusLabel(h.to_status)}
                  </Text>
                  {h.reason ? (
                    <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary }}>{h.reason}</Text>
                  ) : null}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 }}>
                    <Clock size={11} color={INS_COLORS.textSecondary} />
                    <Text style={{ fontSize: 11, color: INS_COLORS.textSecondary }}>
                      {h.created_at ? h.created_at.replace("T", " ").slice(0, 16) : "-"}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>

          {/* Insurer Queries */}
          {(claim.insurer_queries || [])
            .filter((q) => q.status === "open")
            .map((q) => (
              <View
                key={q.id}
                style={{
                  backgroundColor: INS_COLORS.warnBg,
                  borderRadius: 16,
                  padding: 13,
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "800", color: INS_COLORS.warnText }}>
                  {getStr(lang, "insQueryTitle")} {q.query_reference ? `(${q.query_reference})` : ""}
                </Text>
                <Text style={{ fontSize: 12.5, color: INS_COLORS.text }}>{q.patient_instructions}</Text>
                {q.response_deadline ? (
                  <Text style={{ fontSize: 11.5, color: INS_COLORS.textSecondary }}>Deadline: {q.response_deadline}</Text>
                ) : null}
              </View>
            ))}

          {/* Open Additional Document Requests + Resubmit */}
          {(claim.document_requests || [])
            .filter((r) => r.status === "open")
            .map((req) => (
              <View
                key={req.id}
                style={{
                  backgroundColor: INS_COLORS.warnBg,
                  borderRadius: 16,
                  padding: 13,
                  gap: 6,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "800", color: INS_COLORS.warnText }}>
                  {getStr(lang, "insDocRequestsTitle")} · {formatInsuranceStatusLabel(req.doc_type)}
                </Text>
                <Text style={{ fontSize: 12.5, color: INS_COLORS.text }}>{req.instructions}</Text>
                <TouchableOpacity
                  onPress={async () => {
                    const picked = await pickInsuranceDocumentFromPicker();
                    if (picked.error) {
                      setError(picked.error);
                      return;
                    }
                    if (!picked.file) return;
                    try {
                      await uploadInsuranceDocument(token, {
                        doc_type: req.doc_type,
                        policy_id: claim.policy_id,
                        claim_id: claim.id,
                        fileUri: picked.file.fileUri,
                        webFile: picked.file.webFile,
                        fileName: picked.file.fileName,
                        mimeType: picked.file.mimeType,
                      });
                      await load(true);
                    } catch (e: unknown) {
                      setError(e instanceof Error ? e.message : "Resubmission failed");
                    }
                  }}
                  style={{
                    backgroundColor: INS_COLORS.btnEnd,
                    borderRadius: 12,
                    paddingVertical: 9,
                    alignItems: "center",
                    marginTop: 4,
                  }}
                >
                  <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 12.5 }}>
                    {getStr(lang, "insResubmitAction")}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}

          {/* Attached Documents */}
          {(claim.documents || []).length > 0 ? (
            <View
              style={{
                backgroundColor: INS_COLORS.cardBg,
                borderRadius: 18,
                padding: 15,
                borderWidth: 1,
                borderColor: INS_COLORS.border,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "700", color: INS_COLORS.text }}>
                {getStr(lang, "insStepDocuments")}
              </Text>
              {(claim.documents || []).map((d) => (
                <View
                  key={d.id}
                  style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 6, gap: 10 }}
                >
                  <TouchableOpacity
                    onPress={() =>
                      openAuthorizedDocumentDownload(
                        getInsuranceDocumentDownloadUrl(d.id),
                        token,
                        d.file_name,
                        d.mime_type
                      ).catch(() => {})
                    }
                    style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                  >
                    <Text style={{ fontSize: 13, color: INS_COLORS.text }}>
                      {d.file_name} (v{d.version_number || 1})
                    </Text>
                    <Download size={16} color={INS_COLORS.btnEnd} />
                  </TouchableOpacity>
                  {d.verification_status !== "verified" || claim.doc_verification_status === "additional_docs_required" ? (
                    <TouchableOpacity
                      onPress={async () => {
                        const picked = await pickInsuranceDocumentFromPicker();
                        if (!picked.file) return;
                        try {
                          await resubmitInsuranceDocument(token, d.id, {
                            fileUri: picked.file.fileUri,
                            webFile: picked.file.webFile,
                            fileName: picked.file.fileName,
                            mimeType: picked.file.mimeType,
                          });
                          await load(true);
                        } catch (e: unknown) {
                          setError(e instanceof Error ? e.message : "Resubmission failed");
                        }
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                        {getStr(lang, "insResubmitAction")}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null}
          {!["rejected", "withdrawn", "closed", "approved", "partially_approved"].includes(claim.claim_status) ? (
            <View
              style={{
                backgroundColor: INS_COLORS.cardBg,
                borderRadius: 18,
                padding: 15,
                borderWidth: 1,
                borderColor: INS_COLORS.border,
                gap: 8,
              }}
            >
              {!withdrawOpen ? (
                <TouchableOpacity onPress={() => setWithdrawOpen(true)}>
                  <Text style={{ fontSize: 13, fontWeight: "700", color: INS_COLORS.dangerText, textAlign: "center" }}>
                    {getStr(lang, "insWithdrawClaimBtn")}
                  </Text>
                </TouchableOpacity>
              ) : (
                <>
                  <TextInput
                    value={withdrawReason}
                    onChangeText={setWithdrawReason}
                    placeholder={getStr(lang, "insWithdrawReasonPlaceholder")}
                    style={{
                      backgroundColor: INS_COLORS.pageBg,
                      borderWidth: 1,
                      borderColor: INS_COLORS.border,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      fontSize: 13,
                    }}
                  />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TouchableOpacity
                      onPress={async () => {
                        if (withdrawReason.trim().length < 3) return;
                        try {
                          await withdrawInsuranceClaim(token, claim.id, withdrawReason.trim());
                          setWithdrawOpen(false);
                          await load(true);
                        } catch (e: unknown) {
                          setError(e instanceof Error ? e.message : "Could not withdraw claim");
                        }
                      }}
                      style={{ flex: 1, backgroundColor: INS_COLORS.dangerText, borderRadius: 10, paddingVertical: 10, alignItems: "center" }}
                    >
                      <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 12.5 }}>{getStr(lang, "insWithdrawClaimBtn")}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setWithdrawOpen(false)}
                      style={{ flex: 1, backgroundColor: INS_COLORS.lightPurple, borderRadius: 10, paddingVertical: 10, alignItems: "center" }}
                    >
                      <Text style={{ color: INS_COLORS.btnEnd, fontWeight: "700", fontSize: 12.5 }}>{getStr(lang, "insBackBtn")}</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}
