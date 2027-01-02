import React, { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Camera, Eye, FileText, Image as ImageIcon, RefreshCw, RotateCcw, Trash2, Upload } from "lucide-react-native";
import {
  fetchInsuranceReusableDocuments,
  getInsuranceDocumentDownloadUrl,
  InsuranceReusableDocumentsResponse,
  reuseInsuranceDocument,
  uploadInsuranceDocument,
} from "../../api";
import { AppLang, getStr } from "../../i18n";
import {
  formatFileSize,
  formatInsuranceStatusLabel,
  getInsuranceStatusStyle,
  INS_COLORS,
  InsuranceHeader,
  openAuthorizedDocumentDownload,
  PickedDocFile,
  pickInsuranceDocumentFromPicker,
  pickInsuranceFromCamera,
  pickInsuranceFromGallery,
  previewLocalPickedFile,
} from "./insuranceShared";

export interface PendingDocumentSelection {
  id: string;
  docType: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceType: "uploaded" | "reused_patient_file" | "reused_care_case_doc";
  sourceDocId?: number;
  pickedFile?: PickedDocFile;
  uploadedDocId?: number;
  uploadStatus: "pending" | "uploading" | "uploaded" | "failed";
  uploadError?: string;
}

export default function PatientInsuranceDocumentsScreen({
  token,
  lang = "en",
  policyId,
  claimId,
  selectedDocs,
  onChangeSelectedDocs,
  onBack,
  onNext,
}: {
  token: string;
  lang?: AppLang;
  policyId?: number;
  claimId?: number;
  selectedDocs?: PendingDocumentSelection[];
  onChangeSelectedDocs?: (docs: PendingDocumentSelection[]) => void;
  onBack: () => void;
  onNext?: () => void;
}) {
  const [docType, setDocType] = useState<string>("insurance_card");
  const [reusable, setReusable] = useState<InsuranceReusableDocumentsResponse | null>(null);
  const [localDocs, setLocalDocs] = useState<PendingDocumentSelection[]>(selectedDocs || []);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const docs = selectedDocs ?? localDocs;
  const setDocs = (next: PendingDocumentSelection[]) => {
    setLocalDocs(next);
    onChangeSelectedDocs?.(next);
  };

  const loadReusable = useCallback(async () => {
    try {
      setReusable(await fetchInsuranceReusableDocuments(token));
    } catch {
      // Optional reusable list
    }
  }, [token]);

  useEffect(() => {
    loadReusable();
  }, [loadReusable]);

  const docTypes = [
    { key: "policy_document", label: getStr(lang, "insDocTypePolicy") },
    { key: "insurance_card", label: getStr(lang, "insDocTypeCard") },
    { key: "identity_doc", label: getStr(lang, "insDocTypeIdentity") },
    { key: "claim_form", label: getStr(lang, "insDocTypeClaimForm") },
    { key: "prescription", label: getStr(lang, "insDocTypePrescription") },
    { key: "medical_report", label: getStr(lang, "insDocTypeMedReport") },
    { key: "discharge_summary", label: getStr(lang, "insDocTypeDischarge") },
    { key: "service_invoice", label: getStr(lang, "insDocTypeInvoice") },
    { key: "payment_receipt", label: getStr(lang, "insDocTypeReceipt") },
    { key: "visit_report", label: getStr(lang, "insDocTypeVisitReport") },
    { key: "supporting_medical", label: getStr(lang, "insDocTypeSupporting") },
    { key: "insurer_other", label: getStr(lang, "insDocTypeOther") },
  ];

  async function processPickedFile(
    res: { file?: PickedDocFile; error?: string },
    replaceId?: string,
    overrideDocType?: string
  ) {
    setError("");
    if (res.error) {
      setError(res.error);
      return;
    }
    if (!res.file) return;

    const targetType = overrideDocType || docType;

    if (policyId || claimId) {
      const tempId = replaceId || `pend_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const uploadingEntry: PendingDocumentSelection = {
        id: tempId,
        docType: targetType,
        fileName: res.file.fileName,
        mimeType: res.file.mimeType,
        fileSizeBytes: res.file.sizeBytes,
        sourceType: "uploaded",
        pickedFile: res.file,
        uploadStatus: "uploading",
      };
      const baseDocs = replaceId ? docs.map((d) => (d.id === replaceId ? uploadingEntry : d)) : [...docs, uploadingEntry];
      setDocs(baseDocs);
      setUploading(true);
      try {
        const uploaded = await uploadInsuranceDocument(token, {
          doc_type: targetType,
          policy_id: policyId,
          claim_id: claimId,
          fileUri: res.file.fileUri,
          webFile: res.file.webFile,
          fileName: res.file.fileName,
          mimeType: res.file.mimeType,
        });
        setDocs(
          baseDocs.map((d) =>
            d.id === tempId
              ? {
                  ...d,
                  id: `up_${uploaded.id}`,
                  uploadedDocId: uploaded.id,
                  uploadStatus: "uploaded",
                  uploadError: undefined,
                }
              : d
          )
        );
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : "Upload failed";
        setDocs(
          baseDocs.map((d) =>
            d.id === tempId ? { ...d, uploadStatus: "failed", uploadError: msg } : d
          )
        );
        setError(msg);
      } finally {
        setUploading(false);
      }
      return;
    }

    const pendingEntry: PendingDocumentSelection = {
      id: replaceId || `pend_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      docType: targetType,
      fileName: res.file.fileName,
      mimeType: res.file.mimeType,
      fileSizeBytes: res.file.sizeBytes,
      sourceType: "uploaded",
      pickedFile: res.file,
      uploadStatus: "pending",
    };
    setDocs(replaceId ? docs.map((d) => (d.id === replaceId ? pendingEntry : d)) : [...docs, pendingEntry]);
  }

  async function retryUpload(item: PendingDocumentSelection) {
    if (!item.pickedFile || !(policyId || claimId)) return;
    await processPickedFile({ file: item.pickedFile }, item.id, item.docType);
  }

  async function handleReuse(
    sourceType: "reused_patient_file" | "reused_care_case_doc",
    sourceDocId: number,
    fileName: string,
    mimeType: string
  ) {
    setError("");
    if (docs.some((d) => d.sourceType === sourceType && d.sourceDocId === sourceDocId)) return;

    if (policyId || claimId) {
      setUploading(true);
      try {
        const saved = await reuseInsuranceDocument(token, {
          doc_type: docType,
          source_type: sourceType,
          source_doc_id: sourceDocId,
          policy_id: policyId,
          claim_id: claimId,
        });
        setDocs([
          ...docs,
          {
            id: `reuse_${saved.id}`,
            docType,
            fileName: saved.file_name,
            mimeType: saved.mime_type,
            fileSizeBytes: saved.file_size_bytes || 0,
            sourceType,
            sourceDocId,
            uploadedDocId: saved.id,
            uploadStatus: "uploaded",
          },
        ]);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not attach existing document");
      } finally {
        setUploading(false);
      }
      return;
    }

    setDocs([
      ...docs,
      {
        id: `reuse_${sourceType}_${sourceDocId}`,
        docType,
        fileName,
        mimeType,
        fileSizeBytes: 0,
        sourceType,
        sourceDocId,
        uploadStatus: "pending",
      },
    ]);
  }

  return (
    <View style={{ flex: 1, backgroundColor: INS_COLORS.pageBg }}>
      <InsuranceHeader title={getStr(lang, "insStepDocuments")} onBack={onBack} lang={lang} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}>
        <Text style={{ fontSize: 12.5, color: INS_COLORS.textSecondary }}>
          {getStr(lang, "insMaxFileNote")}
        </Text>

        {/* Document Type Selector */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {docTypes.map((dt) => {
            const active = docType === dt.key;
            return (
              <TouchableOpacity
                key={dt.key}
                onPress={() => setDocType(dt.key)}
                style={{
                  backgroundColor: active ? INS_COLORS.btnEnd : INS_COLORS.cardBg,
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  borderWidth: 1,
                  borderColor: active ? INS_COLORS.btnEnd : INS_COLORS.border,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "700", color: active ? "#FFFFFF" : INS_COLORS.text }}>
                  {dt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 3 Clear Selection Options */}
        <View style={{ gap: 8 }}>
          <TouchableOpacity
            disabled={uploading}
            onPress={async () => processPickedFile(await pickInsuranceDocumentFromPicker())}
            style={{
              backgroundColor: INS_COLORS.btnEnd,
              borderRadius: 16,
              paddingVertical: 13,
              paddingHorizontal: 14,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: uploading ? 0.65 : 1,
            }}
          >
            <Upload size={18} color="#FFFFFF" />
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14 }}>
              {uploading ? "Uploading..." : getStr(lang, "insChoosePdfDoc")}
            </Text>
          </TouchableOpacity>

          <View style={{ flexDirection: "row", gap: 8 }}>
            <TouchableOpacity
              disabled={uploading}
              onPress={async () => processPickedFile(await pickInsuranceFromGallery())}
              style={{
                flex: 1,
                backgroundColor: INS_COLORS.cardBg,
                borderWidth: 1,
                borderColor: INS_COLORS.btnEnd,
                borderRadius: 14,
                paddingVertical: 11,
                paddingHorizontal: 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                opacity: uploading ? 0.65 : 1,
              }}
            >
              <ImageIcon size={16} color={INS_COLORS.btnEnd} />
              <Text style={{ color: INS_COLORS.btnEnd, fontWeight: "700", fontSize: 12.5 }}>
                {getStr(lang, "insChooseGallery")}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={uploading}
              onPress={async () => processPickedFile(await pickInsuranceFromCamera())}
              style={{
                flex: 1,
                backgroundColor: INS_COLORS.cardBg,
                borderWidth: 1,
                borderColor: INS_COLORS.btnEnd,
                borderRadius: 14,
                paddingVertical: 11,
                paddingHorizontal: 10,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                opacity: uploading ? 0.65 : 1,
              }}
            >
              <Camera size={16} color={INS_COLORS.btnEnd} />
              <Text style={{ color: INS_COLORS.btnEnd, fontWeight: "700", fontSize: 12.5 }}>
                {getStr(lang, "insTakePhoto")}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {error ? (
          <View style={{ backgroundColor: INS_COLORS.dangerBg, borderRadius: 12, padding: 12 }}>
            <Text style={{ color: INS_COLORS.dangerText, fontSize: 12.5, fontWeight: "600" }}>{error}</Text>
          </View>
        ) : null}

        {/* Reusable Clinical Documents */}
        {reusable && (reusable.patient_files.length > 0 || reusable.care_case_documents.length > 0) ? (
          <View
            style={{
              backgroundColor: INS_COLORS.cardBg,
              borderRadius: 18,
              padding: 14,
              borderWidth: 1,
              borderColor: INS_COLORS.border,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: INS_COLORS.text }}>
              {getStr(lang, "insReuseDoc")}
            </Text>
            {reusable.patient_files.map((pf) => (
              <TouchableOpacity
                key={`pf_${pf.source_doc_id}`}
                onPress={() => handleReuse("reused_patient_file", pf.source_doc_id, pf.file_name, pf.mime_type)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingVertical: 8,
                  borderTopWidth: 1,
                  borderTopColor: INS_COLORS.border,
                }}
              >
                <FileText size={16} color={INS_COLORS.btnEnd} />
                <Text style={{ flex: 1, fontSize: 13, color: INS_COLORS.text }}>{pf.file_name}</Text>
                <RefreshCw size={15} color={INS_COLORS.btnEnd} />
              </TouchableOpacity>
            ))}
            {reusable.care_case_documents.map((cd) => (
              <TouchableOpacity
                key={`cd_${cd.source_doc_id}`}
                onPress={() => handleReuse("reused_care_case_doc", cd.source_doc_id, cd.file_name, cd.mime_type)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingVertical: 8,
                  borderTopWidth: 1,
                  borderTopColor: INS_COLORS.border,
                }}
              >
                <FileText size={16} color={INS_COLORS.btnEnd} />
                <Text style={{ flex: 1, fontSize: 13, color: INS_COLORS.text }}>{cd.file_name}</Text>
                <RefreshCw size={15} color={INS_COLORS.btnEnd} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        {/* Selected / Uploaded Documents List (no local paths exposed) */}
        {docs.map((d) => {
          const badge = getInsuranceStatusStyle(d.uploadStatus);
          const shortType = d.mimeType === "application/pdf" ? "PDF" : d.mimeType === "image/png" ? "PNG" : "JPEG";
          return (
            <View
              key={d.id}
              style={{
                backgroundColor: INS_COLORS.cardBg,
                borderRadius: 16,
                padding: 13,
                borderWidth: 1,
                borderColor: INS_COLORS.border,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "700", color: INS_COLORS.text }} numberOfLines={1}>
                  {d.fileName}
                </Text>
                <View style={{ backgroundColor: badge.bg, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 }}>
                  <Text style={{ fontSize: 11, fontWeight: "700", color: badge.text }}>
                    {formatInsuranceStatusLabel(d.uploadStatus)}
                  </Text>
                </View>
              </View>

              <Text style={{ fontSize: 12, color: INS_COLORS.textSecondary }}>
                {shortType} · {formatFileSize(d.fileSizeBytes)} · {formatInsuranceStatusLabel(d.docType)}
              </Text>

              {d.uploadError ? (
                <Text style={{ fontSize: 12, color: INS_COLORS.dangerText }}>{d.uploadError}</Text>
              ) : null}

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
                {d.uploadedDocId ? (
                  <TouchableOpacity
                    onPress={() =>
                      openAuthorizedDocumentDownload(
                        getInsuranceDocumentDownloadUrl(d.uploadedDocId!),
                        token,
                        d.fileName,
                        d.mimeType
                      ).catch((e) => setError(e instanceof Error ? e.message : "Could not open file"))
                    }
                    style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                  >
                    <Eye size={15} color={INS_COLORS.btnEnd} />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                      {getStr(lang, "insViewDoc")}
                    </Text>
                  </TouchableOpacity>
                ) : d.pickedFile ? (
                  <TouchableOpacity
                    onPress={() =>
                      previewLocalPickedFile(d.pickedFile!).catch((e) =>
                        setError(e instanceof Error ? e.message : "Could not preview file")
                      )
                    }
                    style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                  >
                    <Eye size={15} color={INS_COLORS.btnEnd} />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.btnEnd }}>
                      {getStr(lang, "insViewDoc")}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {d.uploadStatus === "failed" && d.pickedFile && (policyId || claimId) ? (
                  <TouchableOpacity
                    onPress={() => retryUpload(d)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                  >
                    <RotateCcw size={14} color={INS_COLORS.warnText} />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.warnText }}>
                      {getStr(lang, "insRetryUpload")}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {!d.uploadedDocId ? (
                  <>
                    <TouchableOpacity
                      onPress={async () => processPickedFile(await pickInsuranceDocumentFromPicker(), d.id, d.docType)}
                      style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                    >
                      <RefreshCw size={14} color={INS_COLORS.textSecondary} />
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.textSecondary }}>
                        {getStr(lang, "insReplaceDoc")}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => setDocs(docs.filter((x) => x.id !== d.id))}
                      style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                    >
                      <Trash2 size={14} color={INS_COLORS.dangerText} />
                      <Text style={{ fontSize: 12.5, fontWeight: "700", color: INS_COLORS.dangerText }}>
                        {getStr(lang, "insRemoveDoc")}
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </View>
          );
        })}

        {onNext ? (
          <TouchableOpacity
            onPress={onNext}
            style={{
              backgroundColor: INS_COLORS.btnEnd,
              borderRadius: 16,
              paddingVertical: 14,
              alignItems: "center",
              marginTop: 4,
            }}
          >
            <Text style={{ color: "#FFFFFF", fontWeight: "700", fontSize: 14.5 }}>
              {getStr(lang, "insNextReview")}
            </Text>
          </TouchableOpacity>
        ) : null}
      </ScrollView>
    </View>
  );
}
