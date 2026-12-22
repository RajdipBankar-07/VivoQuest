"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Check, Plus, RefreshCw, ShoppingBag } from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL } from "@/lib/adminAuth";
import { addToCart, PublicStoreProduct } from "@/lib/landingCart";

function resolveImgSrc(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export default function StoreProductDetailPage() {
  const params = useParams<{ id: string }>();
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  const [product, setProduct] = useState<PublicStoreProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [added, setAdded] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!params?.id) return;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`${API_URL}/public/store/products/${encodeURIComponent(params.id)}`);
      if (!res.ok) throw new Error("Failed");
      setProduct(await res.json());
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [params?.id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  function handleAdd() {
    if (!product || !product.in_stock) return;
    addToCart(product.id, 1);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1500);
  }

  return (
    <div className="min-h-screen bg-[#FAF9FE] text-[#17143A]" style={{ fontFamily: "var(--font-manrope), sans-serif" }}>
      <SiteHeader />

      <main className="mx-auto max-w-4xl px-4 py-10 sm:px-6 lg:px-8">
        <Link
          href="/store"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4520B8] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          {isMr ? "स्टोअरवर परत जा" : "Back to Store"}
        </Link>

        {loading ? (
          <div className="mt-6 h-80 animate-pulse rounded-3xl border border-[#ECE8F8] bg-white" />
        ) : error || !product ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-3xl border border-[#ECE8F8] bg-white p-10 text-center">
            <ShoppingBag className="h-10 w-10 text-[#A78BFF]" />
            <p className="mt-3 text-sm font-bold text-[#17143A]">
              {isMr ? "उत्पादन लोड होऊ शकले नाही." : "Could not load product details."}
            </p>
            <button
              type="button"
              onClick={loadDetail}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#4520B8] px-5 py-2 text-xs font-bold text-white hover:bg-[#3A1A9C]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isMr ? "पुन्हा प्रयत्न करा" : "Retry"}
            </button>
          </div>
        ) : (
          <div className="mt-6 grid gap-8 rounded-3xl border border-[#ECE8F8] bg-white p-6 shadow-sm sm:grid-cols-2 sm:p-8">
            <div>
              {product.photo ? (
                <img
                  src={resolveImgSrc(product.photo)}
                  alt={product.name}
                  loading="lazy"
                  className="h-72 w-full rounded-2xl border border-[#ECE8F8] object-cover"
                />
              ) : (
                <div className="flex h-72 w-full items-center justify-center rounded-2xl bg-[#FAF9FE] text-[#A78BFF]">
                  <ShoppingBag className="h-12 w-12" />
                </div>
              )}
            </div>

            <div className="flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="inline-block rounded-full bg-[#EFEAFE] px-3 py-0.5 text-xs font-bold text-[#4520B8]">
                    {product.category}
                  </span>
                  <span
                    className={`text-xs font-bold ${
                      product.in_stock ? "text-[#15803D]" : "text-red-600"
                    }`}
                  >
                    {product.in_stock
                      ? isMr
                        ? "स्टॉकमध्ये उपलब्ध"
                        : "In stock"
                      : isMr
                      ? "स्टॉक संपला"
                      : "Out of stock"}
                  </span>
                </div>

                <h1
                  className="mt-3 text-2xl font-bold text-[#17143A]"
                  style={{ fontFamily: "var(--font-poppins), sans-serif" }}
                >
                  {product.name}
                </h1>
                {product.short_description && (
                  <p className="mt-3 text-sm leading-relaxed text-[#4A4766]">{product.short_description}</p>
                )}

                <div className="mt-6 text-2xl font-extrabold text-[#1B0A5C]">
                  ₹{product.price.toLocaleString("en-IN")}
                </div>
              </div>

              <div className="mt-6 space-y-2.5">
                <button
                  type="button"
                  disabled={!product.in_stock}
                  onClick={handleAdd}
                  className={`flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    added ? "bg-[#15803D] text-white" : "bg-[#4520B8] text-white hover:bg-[#3A1A9C]"
                  }`}
                >
                  {added ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                  <span>
                    {!product.in_stock
                      ? isMr
                        ? "स्टॉक संपला"
                        : "Out of stock"
                      : added
                      ? isMr
                        ? "कार्टमध्ये जोडले"
                        : "Added to cart"
                      : isMr
                      ? "कार्टमध्ये जोडा"
                      : "Add to cart"}
                  </span>
                </button>
                <Link
                  href="/store?checkout=1"
                  className="block w-full rounded-xl border border-[#DDD6F3] bg-[#FAF9FE] px-5 py-2.5 text-center text-xs font-bold text-[#3A1A9C] hover:border-[#5B2FD6]"
                >
                  {isMr ? "कार्ट आणि चेकआउट पहा" : "View Cart & Checkout"}
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>

      <SiteFooter />
    </div>
  );
}
