"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Receipt } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { csvSafeCell } from "@/lib/formatters";

interface ExtraItemRow {
  id: number;
  visit_id: number;
  nurse_id: number;
  catalog_id: number | null;
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  original_total?: number | null;
  reason: string;
  receipt_photo: string | null;
  is_reimbursable: boolean;
  status: "PENDING_REVIEW" | "PENDING" | "CONFIRMED" | "ADJUSTED" | "APPROVED" | "REJECTED" | "WITHDRAWN" | "SETTLED" | string;
  is_pending?: boolean;
  patient_ack: boolean;
  admin_note?: string;
  updated_by_vivoquest?: boolean;
  patient_update_note?: string;
  created_at: string;
}

interface VisitRow {
  id: number;
  patient_name: string;
  nurse_name: string;
  visit_date: string;
  visit_time: string;
  price?: number | null;
  visit_total?: number;
  charges_status?: "OPEN" | "SETTLED";
  charges_settled_at?: string | null;
  charges_settled_note?: string | null;
}

const isPendingStatus = (s: string) => s === "PENDING_REVIEW" || s === "PENDING";
const isConfirmedStatus = (s: string) =>
  s === "CONFIRMED" || s === "ADJUSTED" || s === "APPROVED" || s === "SETTLED";

export default function AdminExtraChargesPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [items, setItems] = useState<ExtraItemRow[]>([]);
  const [visits, setVisits] = useState<VisitRow[]>([]);
  const [nurses, setNurses] = useState<{ id: number; full_name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [exportNurseId, setExportNurseId] = useState("ALL");
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");

  const [decideItem, setDecideItem] = useState<{
    item: ExtraItemRow;
    action: "CONFIRMED" | "ADJUSTED" | "WITHDRAWN";
    requireNote?: boolean;
  } | null>(null);
  const [adjustedTotal, setAdjustedTotal] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [settleVisitId, setSettleVisitId] = useState<number | null>(null);
  const [settleDate, setSettleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [settleNote, setSettleNote] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [eiRes, vRes, nRes] = await Promise.all([
        fetch(`${API_URL}/admin/extra-items`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/visits`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/nurses`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (eiRes.status === 401 || eiRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (eiRes.ok) setItems(await eiRes.json());
      if (vRes.ok) setVisits(await vRes.json());
      if (nRes.ok) setNurses(await nRes.json());
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadAll(sess.token);
  }, [loadAll, router]);

  const visitMap = useMemo(() => {
    const m: Record<number, VisitRow> = {};
    for (const v of visits) m[v.id] = v;
    return m;
  }, [visits]);

  const nurseMap = useMemo(() => {
    const m: Record<number, string> = {};
    for (const n of nurses) m[n.id] = n.full_name;
    return m;
  }, [nurses]);

  const groupedByVisit = useMemo(() => {
    const map: Record<number, ExtraItemRow[]> = {};
    for (const it of items) {
      if (!map[it.visit_id]) map[it.visit_id] = [];
      map[it.visit_id].push(it);
    }
    return Object.entries(map)
      .map(([vid, list]) => {
        const sortedList = [...list].sort((a, b) => {
          const ap = isPendingStatus(a.status) ? 0 : 1;
          const bp = isPendingStatus(b.status) ? 0 : 1;
          if (ap !== bp) return ap - bp;
          return b.id - a.id;
        });
        return {
          visitId: Number(vid),
          visit: visitMap[Number(vid)],
          hasPending: sortedList.some((x) => isPendingStatus(x.status)),
          list: sortedList,
        };
      })
      .sort((a, b) => {
        if (a.hasPending !== b.hasPending) return a.hasPending ? -1 : 1;
        return b.visitId - a.visitId;
      });
  }, [items, visitMap]);

  async function handleQuickConfirm(item: ExtraItemRow) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`decide-${item.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/extra-items/${item.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "CONFIRMED" }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not confirm item.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Item confirmed.", tone: "success" });
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDecideSubmit() {
    if (!decideItem || busyKey) return;
    if (decideItem.requireNote && !adminNote.trim()) {
      setToast({ open: true, msg: "A note is required when adjusting or withdrawing an item.", tone: "error" });
      return;
    }
    if (decideItem.action === "ADJUSTED" && (!adjustedTotal.trim() || Number.isNaN(Number(adjustedTotal)) || Number(adjustedTotal) < 0)) {
      setToast({ open: true, msg: "Enter a valid non-negative amount.", tone: "error" });
      return;
    }
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`decide-${decideItem.item.id}`);
    try {
      const body: Record<string, unknown> = {
        status: decideItem.action,
        admin_note: adminNote.trim(),
        patient_update_note: adminNote.trim(),
      };
      if (decideItem.action === "ADJUSTED" && adjustedTotal.trim()) {
        body.adjusted_total = Math.max(0, Number(adjustedTotal) || 0);
      }
      const res = await fetch(`${API_URL}/admin/extra-items/${decideItem.item.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not save decision.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: `Item ${decideItem.action.toLowerCase()}.`, tone: "success" });
      setDecideItem(null);
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSettleSubmit() {
    if (!settleVisitId || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`settle-${settleVisitId}`);
    try {
      const isoDate = settleDate ? `${settleDate}T00:00:00Z` : undefined;
      const res = await fetch(`${API_URL}/admin/visits/${settleVisitId}/charges/settle`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SETTLED", settled_at: isoDate, note: settleNote.trim() }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not mark visit settled.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Visit charges marked settled.", tone: "success" });
      setSettleVisitId(null);
      setSettleNote("");
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  function exportReimbursableCsv() {
    const approved = items.filter((it) => {
      if (!isConfirmedStatus(it.status) || !it.is_reimbursable) return false;
      if (exportNurseId !== "ALL" && String(it.nurse_id) !== exportNurseId) return false;
      const vDate = visitMap[it.visit_id]?.visit_date || it.created_at.slice(0, 10);
      if (exportFrom && vDate < exportFrom) return false;
      if (exportTo && vDate > exportTo) return false;
      return true;
    });
    const header = "Item ID,Visit ID,Date,Nurse,Item,Quantity,Amount,Reason";
    const lines = approved.map((it) => {
      const vDate = visitMap[it.visit_id]?.visit_date || it.created_at.slice(0, 10);
      const nName = nurseMap[it.nurse_id] || `Nurse #${it.nurse_id}`;
      return [it.id, it.visit_id, vDate, nName, it.name, it.quantity, it.total.toFixed(2), it.reason].map(csvSafeCell).join(",");
    });
    const csv = [header, ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "approved_reimbursable_items.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <AppShell
      title="Extra Charges & Reimbursements"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <Card title="Export Approved Reimbursable Items (CSV)">
          <div className="grid gap-3 sm:grid-cols-4 items-end">
            <Select
              label="Nurse"
              value={exportNurseId}
              onChange={(e) => setExportNurseId(e.target.value)}
              options={[
                { value: "ALL", label: "All Nurses" },
                ...nurses.map((n) => ({ value: String(n.id), label: n.full_name })),
              ]}
            />
            <Input label="From Date" type="date" value={exportFrom} onChange={(e) => setExportFrom(e.target.value)} />
            <Input label="To Date" type="date" value={exportTo} onChange={(e) => setExportTo(e.target.value)} />
            <Button disabled={loading || busyKey !== null} onClick={exportReimbursableCsv}>
              <Download className="h-4 w-4 mr-1" />
              Export CSV
            </Button>
          </div>
        </Card>

        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : groupedByVisit.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Receipt className="h-6 w-6 text-[#4520B8]" />}
              title="No extra items submitted"
              description="Extra supplies or custom charges submitted by nurses appear here."
            />
          </Card>
        ) : (
          groupedByVisit.map(({ visitId, visit, list }) => {
            const fixedPrice = visit?.price ?? 0;
            const confirmedList = list.filter((x) => isConfirmedStatus(x.status));
            const pendingList = list.filter((x) => isPendingStatus(x.status));
            const patientVisibleList = list.filter(
              (x) => isPendingStatus(x.status) || isConfirmedStatus(x.status) || x.status === "WITHDRAWN"
            );
            const confirmedExtras = confirmedList.reduce((acc, x) => acc + x.total, 0);
            const pendingExtras = pendingList.reduce((acc, x) => acc + x.total, 0);
            const total = fixedPrice + confirmedExtras;
            const chargesStatus = visit?.charges_status || "OPEN";
            return (
              <Card
                key={visitId}
                title={`Visit #${visitId} · ${visit?.patient_name || "Patient"}`}
                subtitle={`${visit?.visit_date || ""} ${visit?.visit_time || ""} · Nurse: ${visit?.nurse_name || nurseMap[list[0]?.nurse_id] || "Assigned Nurse"} · Confirmed Extras ₹${confirmedExtras}${pendingExtras > 0 ? ` · Pending ₹${pendingExtras}` : ""} · Fixed ₹${fixedPrice} · Total ₹${total}`}
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700">
                      <span>Charges Status:</span>
                      <StatusChip status={chargesStatus} />
                      {visit?.charges_settled_at ? (
                        <span className="text-slate-500">
                          Settled {new Date(visit.charges_settled_at).toLocaleDateString()}
                          {visit.charges_settled_note ? ` (${visit.charges_settled_note})` : ""}
                        </span>
                      ) : null}
                    </div>
                    {chargesStatus !== "SETTLED" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={loading || busyKey !== null}
                        onClick={() => {
                          setSettleVisitId(visitId);
                          setSettleDate(new Date().toISOString().slice(0, 10));
                          setSettleNote("");
                        }}
                      >
                        Mark Settled
                      </Button>
                    ) : null}
                  </div>

                  {list.map((it) => (
                    <div
                      key={it.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">
                            {it.name} × {it.quantity} (
                            {it.original_total != null && it.original_total !== it.total ? (
                              <>
                                <span className="line-through text-slate-400 mr-1">₹{it.original_total}</span>
                                ₹{it.total}
                              </>
                            ) : (
                              `₹${it.total}`
                            )}
                            )
                          </span>
                          <StatusChip status={it.status} />
                          {it.patient_ack ? (
                            <Badge tone="success">
                              <CheckCircle2 className="h-3 w-3 mr-1 inline" />
                              Patient/family agreed
                            </Badge>
                          ) : null}
                          {it.is_reimbursable ? <Badge tone="info">Reimbursable</Badge> : null}
                        </div>
                        <div className="text-xs text-slate-600">
                          Nurse: {nurseMap[it.nurse_id] || `Nurse #${it.nurse_id}`}
                          {it.reason ? ` · Reason: ${it.reason}` : ""}
                          {it.receipt_photo ? ` · Receipt: ${it.receipt_photo}` : ""}
                        </div>
                        {it.patient_update_note ? (
                          <div className="text-xs text-[#4520B8]">Patient note: {it.patient_update_note}</div>
                        ) : null}
                        {it.admin_note ? (
                          <div className="text-xs text-slate-500">Admin note: {it.admin_note}</div>
                        ) : null}
                      </div>

                      {isPendingStatus(it.status) ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            disabled={loading || busyKey !== null}
                            onClick={() => handleQuickConfirm(it)}
                          >
                            {busyKey === `decide-${it.id}` ? "Saving..." : "Confirm"}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={loading || busyKey !== null}
                            onClick={() => {
                              setDecideItem({ item: it, action: "ADJUSTED", requireNote: true });
                              setAdjustedTotal(String(it.total));
                              setAdminNote("");
                            }}
                          >
                            Adjust
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={loading || busyKey !== null}
                            onClick={() => {
                              setDecideItem({ item: it, action: "WITHDRAWN", requireNote: true });
                              setAdjustedTotal("");
                              setAdminNote("");
                            }}
                          >
                            Withdraw
                          </Button>
                        </div>
                      ) : isConfirmedStatus(it.status) ? (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={loading || busyKey !== null}
                            onClick={() => {
                              setDecideItem({ item: it, action: "ADJUSTED", requireNote: true });
                              setAdjustedTotal(String(it.total));
                              setAdminNote("");
                            }}
                          >
                            Adjust
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={loading || busyKey !== null}
                            onClick={() => {
                              setDecideItem({ item: it, action: "WITHDRAWN", requireNote: true });
                              setAdjustedTotal("");
                              setAdminNote("");
                            }}
                          >
                            Withdraw
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ))}

                  {/* Patient statement history preview */}
                  <div className="rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] p-3 text-xs text-[#4A4766]">
                    <div className="font-bold text-[#1B0A5C]">What the patient sees ({chargesStatus})</div>
                    {patientVisibleList.length === 0 ? (
                      <div className="mt-1 text-slate-500">No extra items visible to patient.</div>
                    ) : (
                      <ul className="mt-1 space-y-1.5">
                        {patientVisibleList.map((pv) => (
                          <li key={pv.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              {pv.name} × {pv.quantity}
                              {isPendingStatus(pv.status) ? (
                                <span className="ml-1.5 font-semibold text-amber-700">· Pending confirmation</span>
                              ) : pv.status === "WITHDRAWN" ? (
                                <span className="ml-1.5 font-semibold text-slate-500">
                                  · Withdrawn{pv.patient_update_note ? ` (${pv.patient_update_note})` : ""}
                                </span>
                              ) : pv.updated_by_vivoquest ? (
                                <span className="ml-1.5 font-semibold text-[#4520B8]">
                                  · Updated by VivoQuest{pv.patient_update_note ? ` (${pv.patient_update_note})` : ""}
                                </span>
                              ) : null}
                            </span>
                            <span className={`font-bold ${pv.status === "WITHDRAWN" ? "line-through text-slate-400" : ""}`}>
                              {pv.original_total != null && pv.original_total !== pv.total ? (
                                <span className="line-through text-slate-400 mr-1">₹{pv.original_total}</span>
                              ) : null}
                              ₹{pv.total}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              </Card>
            );
          })
        )}
      </div>

      <Modal
        open={decideItem !== null}
        onClose={() => !busyKey && setDecideItem(null)}
        title={
          decideItem
            ? `${decideItem.action === "ADJUSTED" ? "Adjust" : decideItem.action === "WITHDRAWN" ? "Withdraw" : "Confirm"} · ${decideItem.item.name}`
            : "Decision"
        }
      >
        <div className="space-y-3">
          {decideItem?.action === "ADJUSTED" ? (
            <Input
              label="Adjusted Amount (₹)"
              type="number"
              value={adjustedTotal}
              onChange={(e) => setAdjustedTotal(e.target.value)}
            />
          ) : null}
          <Input
            label={decideItem?.requireNote ? "Note (required)" : "Admin note"}
            value={adminNote}
            onChange={(e) => setAdminNote(e.target.value)}
            placeholder="Reason or note shown on adjustment"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setDecideItem(null)}>
              Cancel
            </Button>
            <Button disabled={busyKey !== null} onClick={handleDecideSubmit}>
              {busyKey?.startsWith("decide-") ? "Saving..." : "Confirm"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={settleVisitId !== null}
        onClose={() => !busyKey && setSettleVisitId(null)}
        title={`Mark Visit #${settleVisitId || ""} Charges Settled`}
      >
        <div className="space-y-3">
          <Input
            label="Settled Date"
            type="date"
            value={settleDate}
            onChange={(e) => setSettleDate(e.target.value)}
          />
          <Input
            label="Settlement Note"
            value={settleNote}
            onChange={(e) => setSettleNote(e.target.value)}
            placeholder="e.g. Paid at clinic desk"
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setSettleVisitId(null)}>
              Cancel
            </Button>
            <Button disabled={busyKey !== null} onClick={handleSettleSubmit}>
              {busyKey?.startsWith("settle-") ? "Saving..." : "Confirm Settled"}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
