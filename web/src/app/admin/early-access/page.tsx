"use client";

import React, { useEffect, useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import { API_URL, getAdminSession } from "@/lib/adminAuth";

interface LeadRow {
  id: number;
  name: string;
  email: string;
  phone: string;
  message: string;
  created_at: string | null;
}

export default function AdminEarlyAccessPage() {
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function loadLeads() {
    const s = getAdminSession();
    if (!s) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`${API_URL}/admin/early-access`, {
        headers: { Authorization: `Bearer ${s.token}` },
      });
      if (!res.ok) throw new Error("Failed to load leads");
      setLeads(await res.json());
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load leads");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadLeads();
  }, []);

  async function handleExportCsv() {
    const s = getAdminSession();
    if (!s) return;
    const res = await fetch(`${API_URL}/admin/early-access/export-csv`, {
      headers: { Authorization: `Bearer ${s.token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "early_access_leads.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-[#F4F7FA] p-6 sm:p-10">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Early Access Leads</h1>
            <p className="text-sm text-slate-600">
              Submitted from the public landing page (stored in VivoQuest database).
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={loadLeads}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800"
            >
              <Download className="w-4 h-4" /> Export CSV
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-600">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    Loading leads...
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                    No early access leads yet.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                      {lead.created_at ? new Date(lead.created_at).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{lead.name}</td>
                    <td className="px-4 py-3 text-slate-700">{lead.email}</td>
                    <td className="px-4 py-3 text-slate-700">{lead.phone || "—"}</td>
                    <td className="px-4 py-3 text-slate-600 max-w-xs">{lead.message || "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
