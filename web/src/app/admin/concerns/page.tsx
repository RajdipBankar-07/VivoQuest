"use client";

import { useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { API_URL, getAdminSession } from "@/lib/adminAuth";

interface ConcernRow {
  id: number;
  reference_number: string;
  reporter_name: string;
  contact: string;
  city: string;
  category: string;
  description: string;
  status: string;
  created_at: string | null;
}

const STATUS_BADGES: Record<string, string> = {
  open: "bg-red-50 text-red-700 border-red-200",
  in_review: "bg-amber-50 text-amber-700 border-amber-200",
  resolved: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export default function AdminConcernsPage() {
  const [rows, setRows] = useState<ConcernRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const token = getAdminSession()?.token;
      const res = await fetch(`${API_URL}/admin/concerns`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.detail || "Failed to load concern reports");
        return;
      }
      setRows(await res.json());
    } catch {
      setError("Could not connect to backend");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function updateStatus(id: number, status: string) {
    try {
      const token = getAdminSession()?.token;
      const res = await fetch(`${API_URL}/admin/concerns/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        setRows((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      }
    } catch {
      // ignore
    }
  }

  const filtered = filter === "all" ? rows : rows.filter((r) => r.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <ShieldAlert className="h-6 w-6 text-[#5B2FD6]" />
            Safety &amp; Trust Concern Reports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Concerns submitted from the public /safety page.
          </p>
        </div>

        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
        >
          <option value="all">All statuses ({rows.length})</option>
          <option value="open">Open</option>
          <option value="in_review">In review</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading concern reports...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No concern reports found.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Reporter</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-[#1B0A5C]">
                    {r.reference_number}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.reporter_name}</div>
                    <div className="text-xs text-slate-500">{r.contact}</div>
                    {r.city && <div className="text-xs text-slate-400">{r.city}</div>}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-700">{r.category}</td>
                  <td className="max-w-xs px-4 py-3 text-xs text-slate-600">{r.description}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <select
                      value={r.status}
                      onChange={(e) => updateStatus(r.id, e.target.value)}
                      className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                        STATUS_BADGES[r.status] || "bg-slate-100 text-slate-700 border-slate-200"
                      }`}
                    >
                      <option value="open">Open</option>
                      <option value="in_review">In review</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                    {r.created_at ? new Date(r.created_at).toLocaleString() : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
