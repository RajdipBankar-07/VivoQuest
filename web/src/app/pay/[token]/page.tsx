"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Clock, Home, ShieldCheck, XCircle } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

interface PublicPayData {
  patient_display: string;
  visit_count: number;
  date_range: string;
  nurse_name: string;
  amount_paise: number;
  currency: string;
  status: string;
  expires_at: string | null;
  days_left: number;
  receipt_number: string | null;
}

function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

export default function PublicPaymentPage() {
  const params = useParams();
  const token = String(params?.token || "");

  const [data, setData] = useState<PublicPayData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [waitingWebhook, setWaitingWebhook] = useState(false);
  const [checkoutInfo, setCheckoutInfo] = useState<string | null>(null);

  const fetchSummary = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`${API_URL}/public/pay/${encodeURIComponent(token)}`);
      if (res.status === 404) {
        setError("This payment link is invalid or no longer exists.");
        return;
      }
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.detail || "Unable to load payment details.");
        return;
      }
      const json: PublicPayData = await res.json();
      setData(json);
      if (json.status === "paid") {
        setWaitingWebhook(false);
      }
    } catch {
      setError("Network error loading payment details.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (!waitingWebhook) return;
    const id = setInterval(fetchSummary, 3000);
    return () => clearInterval(id);
  }, [waitingWebhook, fetchSummary]);

  const handlePayNow = async () => {
    if (!token || !data) return;
    setPaying(true);
    setError(null);
    setCheckoutInfo(null);
    try {
      const res = await fetch(`${API_URL}/public/pay/${encodeURIComponent(token)}/checkout`, {
        method: "POST",
      });
      const ck = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(ck.detail || "Could not start payment.");
        fetchSummary();
        return;
      }

      if (ck.provider === "razorpay" && ck.key_id) {
        const win = window as unknown as { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void } };
        if (!win.Razorpay) {
          await new Promise<void>((resolve, reject) => {
            const s = document.createElement("script");
            s.src = "https://checkout.razorpay.com/v1/checkout.js";
            s.onload = () => resolve();
            s.onerror = () => reject(new Error("Razorpay script failed"));
            document.body.appendChild(s);
          });
        }
        const RazorpayCtor = (window as unknown as { Razorpay: new (opts: Record<string, unknown>) => { open: () => void } }).Razorpay;
        const rzp = new RazorpayCtor({
          key: ck.key_id,
          amount: ck.amount_paise,
          currency: ck.currency || "INR",
          name: "VivoQuest",
          description: `Home Care (${data.visit_count} visits)`,
          order_id: ck.order_id,
          handler: () => {
            setWaitingWebhook(true);
            setCheckoutInfo("Payment submitted. Confirming with server...");
          },
          theme: { color: "#4520B8" },
        });
        rzp.open();
      } else {
        setWaitingWebhook(true);
        setCheckoutInfo(`Test order ${ck.order_id} created. Waiting for verified server webhook...`);
      }
    } catch {
      setError("Unable to open payment gateway. Please try again.");
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F5FF] text-[#1E1636] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#D8D2EC] bg-white p-6 shadow-xl shadow-[#4520B8]/5 space-y-5">
        {/* Brand header */}
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#4520B8] text-white">
            <Home className="h-4 w-4" />
          </span>
          <span className="text-lg font-extrabold tracking-tight text-[#4520B8]">VivoQuest</span>
        </div>

        <h1 className="text-center text-2xl font-extrabold text-[#1E1636]">Your care plan</h1>

        {loading ? (
          <div className="py-10 text-center text-sm text-[#4B5565]">Loading payment details...</div>
        ) : error && !data ? (
          <div className="rounded-2xl border border-[#F5C2C7] bg-[#FBE9EA] p-4 text-center text-sm text-[#B42332]">
            {error}
          </div>
        ) : data ? (
          <>
            <div className="rounded-2xl border border-[#E6E0F5] bg-[#FAF9FF] p-4 space-y-3">
              <div className="text-center pb-2 border-b border-[#E6E0F5]">
                <div className="text-xs text-[#4B5565]">Prepared for</div>
                <div className="text-base font-bold text-[#1E1636]">{data.patient_display}</div>
              </div>

              <div className="flex items-center justify-between text-xs py-1 border-b border-[#E6E0F5]">
                <span className="text-[#4B5565]">Home visits</span>
                <span className="font-bold text-[#1E1636]">{data.visit_count}</span>
              </div>
              <div className="flex items-center justify-between text-xs py-1 border-b border-[#E6E0F5]">
                <span className="text-[#4B5565]">Dates</span>
                <span className="font-bold text-[#1E1636]">{data.date_range}</span>
              </div>
              <div className="flex items-center justify-between text-xs py-1 border-b border-[#E6E0F5]">
                <span className="text-[#4B5565]">Nurse</span>
                <span className="font-bold text-[#1E1636]">{data.nurse_name}</span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-sm font-medium text-[#4B5565]">Total</span>
                <span className="text-xl font-extrabold text-[#1E1636]">{formatRupees(data.amount_paise)}</span>
              </div>
            </div>

            {data.status === "paid" ? (
              <div className="rounded-2xl border border-[#B7DFC7] bg-[#E6F4EC] p-4 text-center space-y-1.5">
                <CheckCircle2 className="mx-auto h-7 w-7 text-[#1B6E3C]" />
                <div className="text-sm font-bold text-[#1B6E3C]">Payment confirmed</div>
                {data.receipt_number && (
                  <div className="text-xs text-[#1B6E3C]">Receipt: {data.receipt_number}</div>
                )}
                <div className="text-xs text-[#1B6E3C]">
                  Your receipt has been emailed and our team will share your app link shortly.
                </div>
              </div>
            ) : data.status === "expired" || data.status === "cancelled" || data.status === "refunded" ? (
              <div className="rounded-2xl border border-[#F5C2C7] bg-[#FBE9EA] p-4 text-center space-y-1">
                <XCircle className="mx-auto h-6 w-6 text-[#B42332]" />
                <div className="text-sm font-bold text-[#B42332]">
                  {data.status === "expired"
                    ? "This payment link has expired"
                    : `This payment link is ${data.status}`}
                </div>
                <div className="text-xs text-[#B42332]">
                  Please contact VivoQuest on WhatsApp for a new payment link.
                </div>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePayNow}
                  disabled={paying || waitingWebhook}
                  className="w-full rounded-xl bg-[#4520B8] px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#3A1A9C] disabled:opacity-60"
                >
                  {paying ? "Starting payment..." : waitingWebhook ? "Confirming payment..." : "Pay now (UPI or card)"}
                </button>

                {checkoutInfo && (
                  <div className="flex items-center justify-center gap-2 rounded-xl bg-[#EAE4FF] px-3 py-2 text-xs font-semibold text-[#4520B8]">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{checkoutInfo}</span>
                  </div>
                )}

                {error && (
                  <div className="rounded-xl bg-[#FBE9EA] px-3 py-2 text-xs font-semibold text-[#B42332]">
                    {error}
                  </div>
                )}
              </>
            )}

            <div className="text-center space-y-1.5 pt-1">
              <p className="text-xs text-[#4B5565]">
                This link works for 3 days{data.status === "active" ? ` (${data.days_left} day${data.days_left !== 1 ? "s" : ""} left)` : ""}. After paying you get a receipt and the app link.
              </p>
              <p className="inline-flex items-center justify-center gap-1 text-[11px] text-[#4B5565]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#4520B8]" />
                No medical details are shown on this page.
              </p>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
