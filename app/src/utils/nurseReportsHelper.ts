import { NurseReportItem, NurseVisit } from "../api";
import { VisitDraftData } from "../storage/nurseOffline";

export type ReportLifecycleStatus = "not_started" | "draft" | "submitted";

export interface UnifiedNurseReportEntry {
  visitId: number;
  patientId: number;
  patientName: string;
  visitDate: string;
  visitTime: string;
  visitStatus: string;
  status: ReportLifecycleStatus;
  visitNumber: number;
  totalVisits: number;
  templateNames: string[];
  extraTestsAwaiting: number;
  draftStep?: number;
  reportItem?: NurseReportItem;
  draft?: VisitDraftData;
  visit?: NurseVisit;
}

function parseTimeMin(timeStr: string): number {
  const m = (timeStr || "").trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return 0;
  let hr = Number(m[1]);
  const mn = Number(m[2]);
  const ap = (m[3] || "").toUpperCase();
  if (ap === "AM" && hr === 12) hr = 0;
  else if (ap === "PM" && hr !== 12) hr += 12;
  return hr * 60 + mn;
}

/**
 * Single source of truth: each visitId receives EXACTLY ONE status:
 * 'submitted' | 'draft' | 'not_started'.
 * A visit can never appear in two tabs at the same time.
 */
export function buildUnifiedNurseReports({
  toFill,
  submitted,
  drafts,
  visits,
  awaitingVisitIds,
}: {
  toFill: NurseReportItem[];
  submitted: NurseReportItem[];
  drafts: VisitDraftData[];
  visits: NurseVisit[];
  awaitingVisitIds: Set<number>;
}): UnifiedNurseReportEntry[] {
  const visitById = new Map<number, NurseVisit>();
  for (const v of visits) visitById.set(v.id, v);

  const draftByVisit = new Map<number, VisitDraftData>();
  for (const d of drafts) draftByVisit.set(d.visitId, d);

  const submittedByVisit = new Map<number, NurseReportItem>();
  for (const s of submitted) submittedByVisit.set(s.visit_id, s);

  const toFillByVisit = new Map<number, NurseReportItem>();
  for (const tf of toFill) toFillByVisit.set(tf.visit_id, tf);

  const allVisitIds = new Set<number>([
    ...submittedByVisit.keys(),
    ...draftByVisit.keys(),
    ...toFillByVisit.keys(),
  ]);

  const entries: UnifiedNurseReportEntry[] = [];

  for (const vid of allVisitIds) {
    const sub = submittedByVisit.get(vid);
    const dr = draftByVisit.get(vid);
    const tf = toFillByVisit.get(vid);
    const v = visitById.get(vid);

    let status: ReportLifecycleStatus;
    if (sub) {
      status = "submitted";
    } else if (dr) {
      status = "draft";
    } else if (tf) {
      status = "not_started";
    } else {
      continue;
    }

    const base = sub || tf;
    const patientId = base?.patient_id ?? dr?.patientId ?? v?.patient_id ?? 0;
    const patientName = base?.patient_name ?? v?.patient_name ?? `Patient #${patientId}`;
    const visitDate = base?.visit_date ?? v?.visit_date ?? "";
    const visitTime = base?.visit_time ?? v?.visit_time ?? "";
    const visitStatus = base?.visit_status ?? v?.status ?? "CONFIRMED";
    const awaitingCount =
      base?.extra_tests_awaiting ?? (awaitingVisitIds.has(vid) ? 1 : 0);

    entries.push({
      visitId: vid,
      patientId,
      patientName,
      visitDate,
      visitTime,
      visitStatus,
      status,
      visitNumber: base?.visit_number ?? 1,
      totalVisits: base?.total_visits ?? 1,
      templateNames: v?.template_names || [],
      extraTestsAwaiting: awaitingCount,
      draftStep: dr ? Math.min(5, Math.max(1, dr.step || 2)) : undefined,
      reportItem: base,
      draft: dr,
      visit: v,
    });
  }

  return entries.sort((a, b) => {
    if (a.status === "submitted" && b.status === "submitted") {
      // Newest first for Submitted
      if (a.visitDate !== b.visitDate) return a.visitDate > b.visitDate ? -1 : 1;
      return b.visitId - a.visitId;
    }
    // Chronological for To fill & Drafts
    if (a.visitDate !== b.visitDate) return a.visitDate < b.visitDate ? -1 : 1;
    return parseTimeMin(a.visitTime) - parseTimeMin(b.visitTime);
  });
}
