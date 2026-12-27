"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { CheckCircle2, Clock, FileDown, Home, ShieldCheck, XCircle } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
    };
  }
}

interface PublicPayData {
  case_number?: string;
  patient_display: string;
  visit_count: number;
  date_range: string;
  nurse_name: string;
  amount_paise: number;
  currency: string;
  status: string;
  expires_at: string | null;
  days_left: number;
  payment_link_url?: string | null;
  checkout_mode?: "razorpay_order" | "payment_link";
  receipt_number: string | null;
  receipt_pdf_url?: string | null;
  is_test_mode?: boolean;
  provider?: string;
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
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
      const res = await fetch(`${API_URL}/public/pay/${encodeURIComponent(token)}`, {
        headers: { "ngrok-skip-browser-warning": "1" },
      });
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
    if (!data) return;
    setError(null);
    setCheckoutInfo(null);

    // Migration support: existing real Razorpay Payment Links open short_url
    if (data.checkout_mode === "payment_link" && data.payment_link_url) {
      setPaying(true);
      setWaitingWebhook(true);
      setCheckoutInfo("Opening Razorpay checkout...");
      window.location.href = data.payment_link_url;
      return;
    }

    setPaying(true);
    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setError("Could not load Razorpay Checkout. Please check your internet connection.");
        setPaying(false);
        return;
      }

      const ordRes = await fetch(`${API_URL}/public/pay/${encodeURIComponent(token)}/order`, {
        method: "POST",
        headers: { "ngrok-skip-browser-warning": "1" },
      });
      const ordData = await ordRes.json().catch(() => ({}));
      if (!ordRes.ok) {
        setError(ordData.detail || "Unable to start payment.");
        setPaying(false);
        return;
      }

      const rzp = new window.Razorpay({
        key: ordData.key_id,
        amount: ordData.amount_paise,
        currency: ordData.currency || "INR",
        name: "VivoQuest Care",
        description: ordData.description || `Care Case ${ordData.case_number || ""}`,
        order_id: ordData.order_id,
        prefill: ordData.prefill || {},
        theme: { color: "#4520B8" },
        handler: async (resp: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          setWaitingWebhook(true);
          setCheckoutInfo("Verifying payment...");
          try {
            const verRes = await fetch(`${API_URL}/public/pay/${encodeURIComponent(token)}/verify`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "ngrok-skip-browser-warning": "1",
              },
              body: JSON.stringify(resp),
            });
            const verData = await verRes.json().catch(() => ({}));
            if (!verRes.ok) {
              setError(verData.detail || "Payment verification failed.");
              setWaitingWebhook(false);
              setPaying(false);
              return;
            }
            setCheckoutInfo(null);
            await fetchSummary();
          } catch {
            setError("Network error verifying payment. Please refresh in a moment.");
          } finally {
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaying(false);
            setWaitingWebhook(false);
            setCheckoutInfo("Payment cancelled. You can tap Pay now whenever you are ready.");
          },
        },
      });
      rzp.on("payment.failed", (resp) => {
        setPaying(false);
        setWaitingWebhook(false);
        setError(resp?.error?.description || "Payment failed. Please try again.");
      });
      rzp.open();
    } catch {
      setError("Network error starting Razorpay Checkout.");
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
        {data?.is_test_mode && (
          <div className="mx-auto w-fit rounded-full border border-[#F59E0B]/40 bg-[#FFF8EB] px-3 py-1 text-[11px] font-bold text-[#92400E]">
            Test mode: no real money is charged
          </div>
        )}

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

              {data.case_number && (
                <div className="flex items-center justify-between text-xs py-1 border-b border-[#E6E0F5]">
                  <span className="text-[#4B5565]">Case ID</span>
                  <span className="font-bold text-[#1E1636]">{data.case_number}</span>
                </div>
              )}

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
                  Your receipt has been emailed (when configured) and our team will share your app link shortly.
                </div>
                {data.receipt_pdf_url && (
                  <a
                    href={`${API_URL}${data.receipt_pdf_url}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-xl bg-[#1B6E3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#155730]"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    Download receipt PDF
                  </a>
                )}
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
                  disabled={paying || waitingWebhook || (data.checkout_mode === "payment_link" && !data.payment_link_url)}
                  className="w-full rounded-xl bg-[#4520B8] px-5 py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#3A1A9C] disabled:opacity-60"
                >
                  {paying ? "Opening Razorpay..." : waitingWebhook ? "Confirming payment..." : "Pay now"}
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
