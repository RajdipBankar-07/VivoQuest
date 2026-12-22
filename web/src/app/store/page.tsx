"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { SiteFooter } from "@/components/landing/SiteFooter";
import { AppStoreButtons } from "@/components/AppStoreButtons";
import { useLanguage } from "@/i18n/LanguageContext";
import { API_URL, getAdminSession } from "@/lib/adminAuth";
import {
  addToCart,
  clearCart,
  getCartEntries,
  LandingCartEntry,
  PublicStoreProduct,
  removeFromCart,
  updateCartQty,
} from "@/lib/landingCart";

const CATEGORIES = ["All", "Beds", "Chairs", "Nutrition", "Mobility", "Monitoring"];
const PAGE_SIZE = 24;

function resolveImgSrc(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export default function StorePage() {
  const { lang } = useLanguage();
  const isMr = lang === "mr";

  const [products, setProducts] = useState<PublicStoreProduct[]>([]);
  const [catalogMap, setCatalogMap] = useState<Record<number, PublicStoreProduct>>({});
  const [category, setCategory] = useState("All");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [addedId, setAddedId] = useState<number | null>(null);

  const [cartEntries, setCartEntries] = useState<LandingCartEntry[]>([]);
  const [session, setSession] = useState<{ token: string; name: string; role: string } | null>(null);
  const [validatedTotal, setValidatedTotal] = useState<number | null>(null);
  const [checkoutMsg, setCheckoutMsg] = useState("");
  const [checkoutLoading, setCheckoutLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qParam = new URLSearchParams(window.location.search).get("q") || "";
      if (qParam) {
        const trimmed = qParam.slice(0, 100);
        setSearchInput(trimmed);
        setActiveQuery(trimmed);
      }
    }
    setSession(getAdminSession());
    setCartEntries(getCartEntries());
    const syncCart = () => setCartEntries(getCartEntries());
    window.addEventListener("vq-cart-updated", syncCart);
    return () => window.removeEventListener("vq-cart-updated", syncCart);
  }, []);

  const loadProducts = useCallback(
    async (cat: string, q: string, offset = 0, append = false) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(false);
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          offset: String(offset),
        });
        if (cat && cat !== "All") params.set("category", cat);
        if (q.trim()) params.set("q", q.trim().slice(0, 100));

        const res = await fetch(`${API_URL}/public/store/products?${params.toString()}`);
        if (!res.ok) throw new Error("Failed");
        const data = await res.json();
        const items: PublicStoreProduct[] = Array.isArray(data.items) ? data.items : [];
        setProducts((prev) => (append ? [...prev, ...items] : items));
        setHasMore(Boolean(data.has_more));
        setCatalogMap((prev) => {
          const next = { ...prev };
          for (const p of items) next[p.id] = p;
          return next;
        });
      } catch {
        setError(true);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    loadProducts(category, activeQuery, 0, false);
  }, [category, activeQuery, loadProducts]);

  // Also fetch up to 50 active products for live cart price resolution
  useEffect(() => {
    if (cartEntries.length === 0) return;
    fetch(`${API_URL}/public/store/products?limit=50`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!data?.items) return;
        setCatalogMap((prev) => {
          const next = { ...prev };
          for (const p of data.items as PublicStoreProduct[]) next[p.id] = p;
          return next;
        });
      })
      .catch(() => {});
  }, [cartEntries.length]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setActiveQuery(searchInput.trim().slice(0, 100));
  }

  function handleAdd(p: PublicStoreProduct) {
    if (!p.in_stock) return;
    addToCart(p.id, 1);
    setValidatedTotal(null);
    setCheckoutMsg("");
    setAddedId(p.id);
    window.setTimeout(() => setAddedId((prev) => (prev === p.id ? null : prev)), 1400);
  }

  async function handleCheckoutReview() {
    if (cartEntries.length === 0) return;
    const sess = getAdminSession();
    setSession(sess);
    if (!sess) return;

    const role = sess.role.toLowerCase();
    if (role !== "patient" && role !== "family") {
      setCheckoutMsg(
        isMr
          ? `फक्त रुग्ण (Patient) आणि कुटुंब (Family) खाती ऑर्डर देऊ शकतात. तुम्ही सध्या "${sess.role}" म्हणून लॉगिन आहात.`
          : `Only patient and family accounts can place an order. You are signed in as ${sess.role}.`
      );
      setValidatedTotal(null);
      return;
    }

    setCheckoutLoading(true);
    setCheckoutMsg("");
    try {
      const res = await fetch(`${API_URL}/store/cart/validate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sess.token}`,
        },
        body: JSON.stringify({
          items: cartEntries.map((c) => ({ product_id: c.id, quantity: c.qty })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCheckoutMsg(data.detail || "Could not validate cart items with server.");
        setValidatedTotal(null);
        return;
      }
      setValidatedTotal(Number(data.total_inr));
      setCheckoutMsg(
        isMr
          ? "सर्व्हरवरून किंमती तपासल्या आहेत. पेमेंट प्रक्रिया लवकरच उपलब्ध होईल."
          : "Prices verified with server. Order placement & payment will be enabled soon."
      );
    } catch {
      setCheckoutMsg("Could not reach server to verify prices. Please retry.");
    } finally {
      setCheckoutLoading(false);
    }
  }

  const cartCount = cartEntries.reduce((sum, c) => sum + c.qty, 0);
  const estimatedTotal = cartEntries.reduce((sum, c) => {
    const p = catalogMap[c.id];
    return sum + (p ? p.price * c.qty : 0);
  }, 0);

  const isBuyerRole =
    session && (session.role.toLowerCase() === "patient" || session.role.toLowerCase() === "family");

  return (
    <div className="min-h-screen bg-[#FAF9FE] text-[#17143A]" style={{ fontFamily: "var(--font-manrope), sans-serif" }}>
      <SiteHeader />

      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-widest text-[#5B2FD6]">
              {isMr ? "VIVOQUEST स्टोअर" : "VIVOQUEST MEDICAL STORE"}
            </span>
            <h1
              className="mt-1.5 text-2xl font-bold tracking-tight text-[#17143A] sm:text-3xl"
              style={{ fontFamily: "var(--font-poppins), sans-serif" }}
            >
              {isMr ? "होमकेअर उपकरणे व उत्पादने" : "Homecare Equipment & Supplies"}
            </h1>
            <p className="mt-1 text-sm text-[#4A4766]">
              {isMr
                ? "लॉगिन न करता उत्पादने पहा. ऑर्डर देण्यासाठी फक्त लॉगिन करा."
                : "Browse without signing in. Sign in only when you place your order."}
            </p>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex w-full max-w-sm gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B6785]" />
              <input
                type="search"
                maxLength={100}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={isMr ? "उत्पादन शोधा..." : "Search products..."}
                className="w-full rounded-xl border border-[#DDD6F3] bg-white py-2 pl-9 pr-3 text-sm text-[#17143A] focus:border-[#5B2FD6] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-[#4520B8] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A1A9C]"
            >
              {isMr ? "शोधा" : "Search"}
            </button>
          </form>
        </div>

        {/* Category pills */}
        <div className="mt-6 flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                category === cat
                  ? "bg-[#4520B8] text-white shadow-sm"
                  : "border border-[#E2DAF8] bg-white text-[#4A4766] hover:border-[#A78BFF] hover:text-[#3A1A9C]"
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-12">
          {/* Product grid */}
          <div className="lg:col-span-8">
            {error && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-900">
                <span>
                  {isMr ? "स्टोअर आयटम्स लोड होऊ शकले नाहीत." : "Store items could not be loaded."}
                </span>
                <button
                  type="button"
                  onClick={() => loadProducts(category, activeQuery, 0, false)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-red-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {isMr ? "पुन्हा प्रयत्न करा" : "Retry"}
                </button>
              </div>
            )}

            {loading ? (
              <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {[1, 2, 3, 4, 5, 6].map((i) => (
                  <div key={i} className="h-72 animate-pulse rounded-2xl border border-[#ECE8F8] bg-white" />
                ))}
              </div>
            ) : !error && products.length === 0 ? (
              <div className="rounded-2xl border border-[#ECE8F8] bg-white p-10 text-center">
                <ShoppingBag className="mx-auto h-9 w-9 text-[#5B2FD6]" />
                <p className="mt-3 text-sm font-bold text-[#17143A]">
                  {isMr ? "कोणतेही उत्पादन सापडले नाही." : "No products found."}
                </p>
              </div>
            ) : (
              <>
                <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
                  {products.map((p) => {
                    const isAdded = addedId === p.id;
                    return (
                      <div
                        key={p.id}
                        className="flex flex-col justify-between rounded-2xl border border-[#ECE8F8] bg-white p-4 shadow-xs transition hover:-translate-y-0.5 hover:border-[#C9B8FF] hover:shadow-md"
                      >
                        <div>
                          <Link href={`/store/${p.id}`} className="block">
                            {p.photo ? (
                              <img
                                src={resolveImgSrc(p.photo)}
                                alt={p.name}
                                loading="lazy"
                                className="mb-3 h-40 w-full rounded-xl border border-[#ECE8F8] object-cover"
                              />
                            ) : (
                              <div className="mb-3 flex h-40 w-full items-center justify-center rounded-xl bg-[#FAF9FE] text-[#A78BFF]">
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
                            <h2 className="mt-2 text-sm font-bold text-[#17143A] hover:text-[#4520B8]">{p.name}</h2>
                          </Link>
                          {p.short_description && (
                            <p className="mt-1 line-clamp-2 text-xs text-[#4A4766]">{p.short_description}</p>
                          )}
                        </div>

                        <div className="mt-4 border-t border-[#F1EEFA] pt-3">
                          <div className="text-base font-extrabold text-[#1B0A5C]">
                            ₹{p.price.toLocaleString("en-IN")}
                          </div>
                          <button
                            type="button"
                            disabled={!p.in_stock}
                            onClick={() => handleAdd(p)}
                            className={`mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                              isAdded ? "bg-[#15803D] text-white" : "bg-[#4520B8] text-white hover:bg-[#3A1A9C]"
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

                {hasMore && (
                  <div className="mt-8 text-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => loadProducts(category, activeQuery, products.length, true)}
                      className="rounded-full border border-[#DDD6F3] bg-white px-6 py-2.5 text-xs font-bold text-[#3A1A9C] hover:border-[#5B2FD6]"
                    >
                      {loadingMore
                        ? isMr
                          ? "लोड होत आहे..."
                          : "Loading..."
                        : isMr
                        ? "आणखी उत्पादने पहा"
                        : "Load more products"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Cart & Checkout sidebar */}
          <aside className="lg:col-span-4">
            <div className="sticky top-32 rounded-2xl border border-[#E8E3F7] bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-[#F1EEFA] pb-3">
                <div className="flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-[#4520B8]" />
                  <h2 className="text-base font-bold text-[#1B0A5C]">
                    {isMr ? `तुमचे कार्ट (${cartCount})` : `Your Cart (${cartCount})`}
                  </h2>
                </div>
                {cartEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCartEntries(clearCart());
                      setValidatedTotal(null);
                      setCheckoutMsg("");
                    }}
                    className="text-xs font-semibold text-[#6B6785] hover:text-red-600"
                  >
                    {isMr ? "रिकामे करा" : "Clear"}
                  </button>
                )}
              </div>

              {cartEntries.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#6B6785]">
                  {isMr
                    ? "कार्टमध्ये अद्याप काहीही नाही. उत्पादने निवडा."
                    : "Your cart is empty. Add items from the store."}
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {cartEntries.map((entry) => {
                    const p = catalogMap[entry.id];
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-[#FAF9FE] p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-bold text-[#17143A]">
                            {p ? p.name : `Product #${entry.id}`}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#6B6785]">
                            {p ? `₹${p.price.toLocaleString("en-IN")}` : "Server price"}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCartEntries(updateCartQty(entry.id, entry.qty - 1))}
                            className="rounded-lg border border-[#DDD6F3] bg-white p-1 text-[#4A4766]"
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-5 text-center text-xs font-bold">{entry.qty}</span>
                          <button
                            type="button"
                            onClick={() => setCartEntries(updateCartQty(entry.id, entry.qty + 1))}
                            className="rounded-lg border border-[#DDD6F3] bg-white p-1 text-[#4A4766]"
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCartEntries(removeFromCart(entry.id))}
                            className="rounded-lg p-1 text-[#6B6785] hover:text-red-600"
                            aria-label="Remove item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex items-center justify-between border-t border-[#F1EEFA] pt-3">
                    <span className="text-xs font-semibold text-[#6B6785]">
                      {validatedTotal !== null
                        ? isMr
                          ? "सर्व्हर-तपासलेली एकूण रक्कम"
                          : "Server-verified total"
                        : isMr
                        ? "अंदाजे एकूण"
                        : "Total"}
                    </span>
                    <span className="text-base font-extrabold text-[#1B0A5C]">
                      ₹{(validatedTotal !== null ? validatedTotal : estimatedTotal).toLocaleString("en-IN")}
                    </span>
                  </div>

                  <div className="space-y-3 rounded-2xl bg-[#EAE4FF] p-4">
                    <div className="text-xs font-extrabold text-[#17143A]">
                      {isMr ? "VivoQuest अ‍ॅपमध्ये ऑर्डर करा" : "Order in the VivoQuest app"}
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#3A1A9C]">
                      {isMr
                        ? "तुमच्या कार्टमधील वस्तू ऑर्डर करण्यासाठी VivoQuest अ‍ॅप डाउनलोड करा."
                        : "Download the VivoQuest app to place your order and track delivery."}
                    </p>
                    <AppStoreButtons compact />
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
