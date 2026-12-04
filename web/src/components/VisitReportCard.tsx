"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface ReportData {
  visit_id: number;
  visit_date: string;
  visit_time: string;
  nurse_name: string;
  vitals: { name: string; value: string; unit: string; highlight?: boolean }[];
  answers?: { key: string; label: string; value: string; highlight?: boolean }[];
  notes: string;
  photo_urls: string[];
}

export default function VisitReportCard({
  visitId,
  onClose,
}: {
  visitId: number;
  onClose: () => void;
}) {
  const [report, setReport] = useState<ReportData | null>(null);
  const [photoSrcs, setPhotoSrcs] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    let active = true;

    async function load() {
      try {
        const res = await fetch(`${API_URL}/visits/${visitId}/report`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!res.ok) {
          if (active) setError(data.detail || "Could not load report");
          return;
        }
        if (active) setReport(data);

        const urls: string[] = [];
        for (const path of data.photo_urls || []) {
          const pRes = await fetch(`${API_URL}${path}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (pRes.ok) {
            const blob = await pRes.blob();
            urls.push(URL.createObjectURL(blob));
          }
        }
        if (active) setPhotoSrcs(urls);
      } catch {
        if (active) setError("Could not reach backend");
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [visitId]);

  return (
    <div className="card" style={{ borderColor: "#0f766e", borderWidth: 2 }}>
      <div className="header" style={{ marginBottom: 12 }}>
        <h2>Visit #{visitId} Report</h2>
        <button type="button" className="secondary" onClick={onClose}>
          Close
        </button>
      </div>

      {error && <div className="error">{error}</div>}
      {!report && !error && <div className="muted">Loading report from CARE...</div>}

      {report && (
        <>
          <div className="muted" style={{ marginBottom: 12 }}>
            Date: {report.visit_date} at {report.visit_time} | Nurse: {report.nurse_name || "-"}
          </div>

          <table>
            <thead>
              <tr>
                <th>Vital</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {report.vitals.map((v, idx) => (
                <tr key={idx}>
                  <td>{v.name}</td>
                  <td style={{ color: v.highlight ? "#b91c1c" : "inherit" }}>
                    <strong>{v.value}</strong> {v.unit}
                  </td>
                </tr>
              ))}
              {(report.answers || []).map((a, idx) => (
                <tr key={`ans-${idx}`}>
                  <td>{a.label}</td>
                  <td style={{ color: a.highlight ? "#b91c1c" : "inherit" }}>
                    <strong>{a.value}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 14 }}>
            <strong>Nurse Notes:</strong>
            <div style={{ marginTop: 4 }}>{report.notes || "No notes."}</div>
          </div>

          {photoSrcs.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <strong>Photos:</strong>
              <div style={{ display: "flex", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
                {photoSrcs.map((src, i) => (
                  <a key={i} href={src} target="_blank" rel="noreferrer">
                    <img
                      src={src}
                      alt={`Visit photo ${i + 1}`}
                      style={{ width: 110, height: 110, objectFit: "cover", borderRadius: 6, border: "1px solid #d1d5db" }}
                    />
                  </a>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
