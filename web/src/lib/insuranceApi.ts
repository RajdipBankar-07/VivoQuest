"use client";

import { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { API_URL, clearSessionAndRedirect } from "./adminAuth";

export interface AdminInsuranceOverview {
  pending_policies: number;
  pending_doc_verification: number;
  patient_resubmissions?: number;
  additional_docs_required: number;
  claims_ready_for_submission?: number;
  claims_under_review: number;
  open_insurer_queries?: number;
  settlements_pending: number;
  settlements_awaiting_verification?: number;
  refunds_pending: number;
  refunds_awaiting_approval?: number;
  refunds_requiring_reconciliation?: number;
  docs_pending_scan?: number;
  docs_scan_failed?: number;
  docs_quarantined?: number;
}

export interface AdminInsurancePolicyRow {
  id: number;
  patient_id: number;
  patient_name?: string;
  insurer_name: string;
  policy_number_masked: string;
  policyholder_name: string;
  policy_type: string;
  relationship_to_patient: string;
  sum_insured_paise: number;
  start_date: string;
  expiry_date: string;
  verification_status: string;
  verification_notes: string;
  verified_at: string | null;
  consent_given: boolean;
  consent_text_version?: string;
  consent_timestamp: string | null;
  consent_withdrawn_at?: string | null;
  is_active: boolean;
  created_at: string | null;
  documents?: AdminInsuranceDocRow[];
  document_requests?: AdminInsuranceDocRequestRow[];
}

export interface AdminInsuranceDocRequestRow {
  id: number;
  patient_id: number;
  policy_id: number | null;
  claim_id: number | null;
  doc_type: string;
  reason: string;
  instructions: string;
  status: string;
  resolved_at: string | null;
  created_at: string | null;
}

export interface AdminInsuranceDocRow {
  id: number;
  patient_id: number;
  policy_id: number | null;
  claim_id: number | null;
  doc_type: string;
  source_type: string;
  reused_care_case_doc_id: number | null;
  reused_patient_file_id: number | null;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  version_number?: number;
  previous_document_id?: number | null;
  is_current_version?: boolean;
  verification_status: string;
  malware_scan_status?: string;
  rejection_reason: string;
  verified_at: string | null;
  created_at: string | null;
}

export interface AdminInsuranceStatusHistory {
  id: number;
  track: string;
  from_status: string;
  to_status: string;
  reason: string;
  created_at: string | null;
}

export interface AdminInsuranceSettlementRow {
  id: number;
  receiver_type: string;
  received_amount_paise: number;
  utr_or_reference: string;
  received_at: string | null;
  notes: string;
}

export interface AdminInsuranceQueryRow {
  id: number;
  query_reference: string;
  received_date: string;
  requested_info: string;
  requested_doc_type: string;
  response_deadline: string;
  status: string;
  supporting_evidence: string;
  patient_instructions: string;
  response_notes: string;
  responded_at: string | null;
  created_at: string | null;
}

export interface AdminInsuranceClaimRow {
  id: number;
  claim_number: string;
  patient_id: number;
  patient_name?: string;
  policy_id: number;
  insurer_name: string;
  policy_number_masked: string;
  source_payment_type: string;
  source_payment_id: number;
  total_service_fee_paise: number;
  patient_paid_paise: number;
  requested_claim_paise: number;
  approved_amount_paise: number;
  disallowed_amount_paise?: number;
  settlement_received_paise: number;
  eligible_refund_paise: number;
  patient_out_of_pocket_paise: number;
  doc_verification_status: string;
  claim_status: string;
  settlement_status: string;
  refund_status: string;
  settlement_receiver: string;
  insurer_reference_no: string;
  tpa_name?: string;
  tpa_reference_no?: string;
  service_category?: string;
  coverage_status?: string;
  submission_method?: string;
  submission_channel?: string;
  submitted_at?: string | null;
  submission_evidence?: string;
  decision_date?: string;
  decision_evidence?: string;
  package_ready?: boolean;
  package_manifest?: Record<string, unknown>;
  withdrawal_requested_at?: string | null;
  withdrawal_reason?: string;
  rejection_reason: string;
  refund_transaction_ref: string;
  created_at: string | null;
  updated_at: string | null;
  status_history?: AdminInsuranceStatusHistory[];
  documents?: AdminInsuranceDocRow[];
  document_requests?: AdminInsuranceDocRequestRow[];
  settlements?: AdminInsuranceSettlementRow[];
  insurer_queries?: AdminInsuranceQueryRow[];
}

export interface AdminInsuranceReports {
  total_claims: number;
  total_requested_paise: number;
  total_approved_paise: number;
  total_settlement_received_paise: number;
  total_refunded_paise: number;
  paid_directly_to_patient_count: number;
}

export interface AdminInsuranceAuditRow {
  id: number;
  action: string;
  user_id: number | null;
  resource: string;
  details: string;
  ip_address: string;
  created_at: string | null;
}

export async function adminInsuranceFetch<T>(
  path: string,
  token: string,
  router: AppRouterInstance,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 401 || res.status === 403) {
    clearSessionAndRedirect(router);
    throw new Error("Session expired or unauthorized");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = typeof data?.detail === "string" ? data.detail : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchAdminPatientMap(
  _token: string,
  _router: AppRouterInstance
): Promise<Record<number, string>> {
  // Patient display names are now returned directly in insurance serializers without scanning /admin/patients.
  return {};
}

export async function fetchAdminInsuranceDocBlobUrl(token: string, docId: number): Promise<string> {
  const res = await fetch(`${API_URL}/admin/insurance/documents/${docId}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Document download failed (${res.status})`);
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export function formatInsStatus(s: string): string {
  return (s || "pending").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function insStatusBadgeClass(s: string): string {
  const v = (s || "").toLowerCase();
  if (["verified", "approved", "received", "completed"].includes(v)) {
    return "bg-[#E6F4EC] text-[#1B6E3C] border-[#B7E4C7]";
  }
  if (["rejected", "failed"].includes(v)) {
    return "bg-[#FEF2F2] text-[#B42318] border-[#FECDCA]";
  }
  if (["paid_directly_to_patient", "not_eligible", "not_applicable"].includes(v)) {
    return "bg-[#F3F0FF] text-[#4520B8] border-[#D8D2EC]";
  }
  return "bg-[#FFF7E6] text-[#8A5A00] border-[#FFE7A8]";
}

export function isPolicyExpired(expiryDate: string): boolean {
  if (!expiryDate) return false;
  const today = new Date().toISOString().slice(0, 10);
  return expiryDate < today;
}
