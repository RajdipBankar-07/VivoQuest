"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Plus, RefreshCw, ShoppingBag } from "lucide-react";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL } from "@/lib/adminAuth";
import { addToCart, PublicStoreProduct } from "@/lib/landingCart";

const CATEGORIES = ["All", "Beds", "Chairs", "Nutrition", "Mobility", "Monitoring"];

function resolveImgSrc(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export function StoreMarketplaceSection() {
  const { lang } = useLanguage();
  const isMr = lang === "mr";
  const [products, setProducts] = useState<PublicStoreProduct[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [addedId, setAddedId] = useState<number | null>(null);

  const loadProducts = useCallback(async (cat: string) => {
    setLoading(true);
    setError(false);
    try {
      const params = new URLSearchParams({ limit: "8" });
      if (cat !== "All") params.set("category", cat);
      const res = await fetch(`${API_URL}/public/store/products?${params.toString()}`);
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      setProducts(Array.isArray(data.items) ? data.items : []);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts(category);
  }, [category, loadProducts]);

  function handleAdd(p: PublicStoreProduct) {
    if (!p.in_stock) return;
    addToCart(p.id, 1);
    setAddedId(p.id);
    window.setTimeout(() => {
      setAddedId((prev) => (prev === p.id ? null : prev));
    }, 1500);
  }

  return (
    <section id="store-marketplace" className="scroll-mt-32 border-t border-[#ECE8F8] bg-white py-16 lg:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#5B2FD6]">
              {isMr ? "स्टोअर" : "MARKETPLACE AND STORE"}
            </span>
            <h2
              className="mt-2 text-2xl font-bold tracking-tight text-[#17143A] sm:text-3xl"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {isMr ? "VivoQuest मेडिकल स्टोअर" : "VivoQuest Medical Store"}
            </h2>
            <p className="mt-2 text-sm text-[#4A4766]">
              {isMr
                ? "बेड, खुर्च्या, पोषण आणि मॉनिटरिंग उपकरणे. लॉगिन न करता पहा."
                : "Beds, chairs, mobility aids, nutrition and monitoring devices. Browse without signing in."}
            </p>
          </div>
          <Link
            href="/store"
            className="inline-flex items-center gap-1.5 self-start rounded-full border border-[#DDD6F3] bg-[#FAF9FE] px-4 py-2 text-xs font-bold text-[#3A1A9C] transition hover:border-[#5B2FD6] hover:bg-[#F3EFFE]"
          >
            {isMr ? "सर्व उत्पादने पहा" : "View all products"}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Category filter pills */}
        <div className="mt-6 flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                category === cat
                  ? "bg-[#4520B8] text-white shadow-sm"
                  : "border border-[#E2DAF8] bg-[#FAF9FE] text-[#4A4766] hover:border-[#A78BFF] hover:text-[#3A1A9C]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E8E3F7] bg-[#FAF9FE] px-5 py-4 text-sm text-[#4A4766]">
            <span>
              {isMr ? "स्टोअर आयटम्स लोड होऊ शकले नाहीत." : "Store items could not be loaded right now."}
            </span>
            <button
              type="button"
              onClick={() => loadProducts(category)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#4520B8] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#3A1A9C]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {isMr ? "पुन्हा प्रयत्न करा" : "Retry"}
            </button>
          </div>
        )}

        {loading ? (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-72 animate-pulse rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE]" />
            ))}
          </div>
        ) : !error && products.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-8 text-center">
            <ShoppingBag className="mx-auto h-8 w-8 text-[#5B2FD6]" />
            <p className="mt-3 text-sm font-semibold text-[#17143A]">
              {isMr ? `"${category}" मध्ये कोणतेही आयटम नाहीत.` : `No items found in "${category}".`}
            </p>
          </div>
        ) : (
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {products.map((p) => {
              const isAdded = addedId === p.id;
              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#ECE8F8] bg-[#FAF9FE] p-4 transition hover:-translate-y-0.5 hover:border-[#C9B8FF] hover:bg-white hover:shadow-lg hover:shadow-[#5B2FD6]/10"
                >
                  <div>
                    <Link href={`/store/${p.id}`} className="block">
                      {p.photo ? (
                        <img
                          src={resolveImgSrc(p.photo)}
                          alt={p.name}
                          loading="lazy"
                          className="mb-3 h-40 w-full rounded-xl border border-[#ECE8F8] bg-white object-cover"
                        />
                      ) : (
                        <div className="mb-3 flex h-40 w-full items-center justify-center rounded-xl border border-[#ECE8F8] bg-white text-[#A78BFF]">
                          <ShoppingBag className="h-9 w-9" />
                        </div>
                      )}
                    </Link>

                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-block rounded-full bg-[#EFEAFE] px-2.5 py-0.5 text-[11px] font-bold text-[#4520B8]">
                        {p.category}
                      </span>
                      {!p.in_stock && (
                        <span className="text-[11px] font-bold text-red-600">
                          {isMr ? "स्टॉक संपला" : "Out of stock"}
                        </span>
                      )}
                    </div>

                    <Link href={`/store/${p.id}`}>
                      <h3 className="mt-2 text-sm font-bold text-[#17143A] hover:text-[#4520B8]">{p.name}</h3>
                    </Link>
                    {p.short_description && (
                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#4A4766]">
                        {p.short_description}
                      </p>
                    )}
                  </div>

                  <div className="mt-4 border-t border-[#E8E3F7] pt-3">
                    <div className="text-base font-extrabold text-[#1B0A5C]">
                      ₹{p.price.toLocaleString("en-IN")}
                    </div>

                    <button
                      type="button"
                      disabled={!p.in_stock}
                      onClick={() => handleAdd(p)}
                      className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                        isAdded
                          ? "bg-[#15803D] text-white"
                          : "bg-[#4520B8] text-white hover:bg-[#3A1A9C]"
                      }`}
                    >
                      {isAdded ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      <span>
                        {!p.in_stock
                          ? isMr
                            ? "स्टॉक संपला"
                            : "Out of stock"
                          : isAdded
                          ? isMr
                            ? "जोडले"
                            : "Added"
                          : isMr
                          ? "कार्टमध्ये जोडा"
                          : "Add to cart"}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="mt-5 text-xs text-[#6B6785]">
          {isMr ? "ऑर्डर देण्यासाठी फक्त लॉगिन करा." : "Sign in only when you place an order."}
        </p>
      </div>
    </section>
  );
}
