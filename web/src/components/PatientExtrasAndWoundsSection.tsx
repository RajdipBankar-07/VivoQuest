"use client";

import { useEffect, useState } from "react";
import { FlaskConical, Image as ImageIcon } from "lucide-react";
import { Badge, Card, Skeleton } from "@/components/ui";
import { API_URL, getAdminSession } from "@/lib/adminAuth";

interface ExtraTestRow {
  id: number;
  visit_id: number | null;
  patient_id: number;
  test_name: string;
  result_value: number | null;
  unit: string;
  result_text: string;
  status: string;
  source: string;
  doctor_confirmation: string;
  flag: string;
  interpretation: string;
  created_at: string;
}

interface WoundItem {
  id: number;
  visit_id: number;
  wound_site: string;
  note: string;
  created_at: string;
  signed_url: string;
}

export default function PatientExtrasAndWoundsSection({ patientId }: { patientId: number }) {
  const [tests, setTests] = useState<ExtraTestRow[]>([]);
  const [latest, setLatest] = useState<WoundItem | null>(null);
  const [previous, setPrevious] = useState<WoundItem | null>(null);
  const [blobUrls, setBlobUrls] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess || !patientId) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [etRes, wpRes] = await Promise.all([
          fetch(`${API_URL}/doctor/extra-tests`, { headers: { Authorization: `Bearer ${sess.token}` } }),
          fetch(`${API_URL}/doctor/patients/${patientId}/wound-photos?limit=2`, {
            headers: { Authorization: `Bearer ${sess.token}` },
          }),
        ]);
        if (!cancelled && etRes.ok) {
          const all: ExtraTestRow[] = await etRes.json();
          setTests(all.filter((x) => x.patient_id === patientId));
        }
        if (!cancelled && wpRes.ok) {
          const wp = await wpRes.json();
          setLatest(wp.latest || null);
          setPrevious(wp.previous || null);
          const list: WoundItem[] = [wp.previous, wp.latest].filter(Boolean);
          for (const item of list) {
            fetch(`${API_URL}${item.signed_url}`, {
              headers: { Authorization: `Bearer ${sess.token}` },
            })
              .then((r) => (r.ok ? r.blob() : null))
              .then((blob) => {
                if (blob && !cancelled) {
                  setBlobUrls((prev) => ({ ...prev, [item.id]: URL.createObjectURL(blob) }));
                }
              })
              .catch(() => {});
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  if (loading) {
    return <Skeleton className="h-28 w-full" />;
  }

  return (
    <div className="space-y-4 mt-4">
      <Card title="Extra Tests History">
        {tests.length === 0 ? (
          <p className="text-sm text-slate-500">No extra tests recorded for this patient.</p>
        ) : (
          <div className="space-y-2">
            {tests.map((et) => (
              <div key={et.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-teal-700" />
                    <span className="font-bold text-slate-900">{et.test_name}</span>
                    {et.flag === "NEEDS_REVIEW" ? (
                      <Badge tone="danger">Needs review</Badge>
                    ) : et.interpretation === "recorded, not interpreted" ? (
                      <Badge tone="neutral">Recorded, not interpreted</Badge>
                    ) : null}
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Result:{" "}
                    {et.status === "AWAITING_RESULT"
                      ? "Awaiting result"
                      : et.result_value !== null
                      ? `${et.result_value} ${et.unit}`.trim()
                      : et.result_text || "—"}
                    {" · "}Source: {et.source} ({et.doctor_confirmation})
                  </div>
                </div>
                <span className="text-xs text-slate-500">{new Date(et.created_at).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      {(previous || latest) && (
        <Card title="Wound Photo Comparison">
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { label: "Previous", item: previous },
              { label: "Latest", item: latest },
            ]
              .filter((x) => x.item !== null)
              .map(({ label, item }) =>
                item ? (
                  <div key={item.id} className="rounded-lg border border-slate-200 p-3 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <ImageIcon className="h-4 w-4 text-teal-700" />
                      {label} · {item.wound_site}
                    </div>
                    {blobUrls[item.id] ? (
                      <img src={blobUrls[item.id]} alt={`${label} wound`} className="w-full h-48 object-cover rounded-md" />
                    ) : (
                      <div className="h-48 rounded-md bg-slate-100 flex items-center justify-center text-xs text-slate-400">
                        Loading image...
                      </div>
                    )}
                    <div className="text-xs text-slate-500">{new Date(item.created_at).toLocaleString()}</div>
                  </div>
                ) : null
              )}
          </div>
        </Card>
      )}
    </div>
  );
}
