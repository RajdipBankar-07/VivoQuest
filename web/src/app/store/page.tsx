"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, ShoppingBag } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, EmptyState, Skeleton, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

const CATEGORIES = ["All", "Beds", "Chairs", "Nutrition", "Mobility", "Monitoring"];

interface StoreProduct {
  id: number;
  name: string;
  short_description: string;
  price_inr: number;
  category: string;
  image_url: string;
  buy_link: string;
  seller_name: string;
}

function resolveImgSrc(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export default function StorePage() {
  const router = useRouter();
  const [userName, setUserName] = useState("User");
  const [userRole, setUserRole] = useState("patient");
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" | "info" }>({
    open: false,
    msg: "",
    tone: "info",
  });

  const loadProducts = useCallback(async (token: string, cat: string) => {
    setLoading(true);
    setError("");
    try {
      const qs = cat && cat !== "All" ? `?category=${encodeURIComponent(cat)}` : "";
      const res = await fetch(`${API_URL}/store/products${qs}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load store products.");
        return;
      }
      setProducts(await res.json());
    } catch {
      setError("Could not reach backend.");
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
    setUserRole(sess.role);
    loadProducts(sess.token, category);
  }, [category, loadProducts, router]);

  async function handleBuy(p: StoreProduct) {
    if (busyId !== null) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyId(p.id);
    try {
      const res = await fetch(`${API_URL}/store/products/${p.id}/click`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      const link: string = data.buy_link || p.buy_link;
      if (!link || link === "#") {
        setToast({
          open: true,
          msg: `"${p.name}" is a sample product. Admin can add an https:// seller link.`,
          tone: "info",
        });
      } else {
        window.open(link, "_blank", "noopener,noreferrer");
      }
    } catch {
      setToast({ open: true, msg: "Could not open seller link.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell
      title="VivoQuest Store"
      userName={userName}
      role={userRole}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="rounded-xl border border-blue-200 bg-blue-50 px-5 py-3.5 text-sm font-medium text-blue-900">
          You will be taken to the seller&apos;s website. VivoQuest does not process this payment.
        </div>

        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <Button
              key={cat}
              variant={category === cat ? "primary" : "secondary"}
              size="sm"
              onClick={() => setCategory(cat)}
            >
              {cat}
            </Button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i}>
                <Skeleton className="h-36 w-full" />
                <Skeleton className="mt-3 h-5 w-2/3" />
                <Skeleton className="mt-2 h-4 w-1/2" />
              </Card>
            ))}
          </div>
        ) : products.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag className="h-6 w-6" />}
            title="No products in this category"
            description="Try selecting All or another category."
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((p) => (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div>
                  {p.image_url ? (
                    <img
                      src={resolveImgSrc(p.image_url)}
                      alt={p.name}
                      className="mb-3 h-40 w-full rounded-lg border border-slate-100 object-cover"
                    />
                  ) : (
                    <div className="mb-3 flex h-40 w-full items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                      <ShoppingBag className="h-8 w-8" />
                    </div>
                  )}
                  <Badge tone="info">{p.category}</Badge>
                  <h3 className="mt-2 text-lg font-bold text-slate-900">{p.name}</h3>
                  {p.short_description && (
                    <p className="mt-1 text-sm text-slate-600">{p.short_description}</p>
                  )}
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
                  <div className="text-xl font-bold text-slate-900">
                    ₹{p.price_inr.toLocaleString("en-IN")}
                  </div>
                  {p.seller_name && (
                    <div className="text-xs text-slate-500">Seller: {p.seller_name}</div>
                  )}
                  <Button
                    variant="primary"
                    className="w-full"
                    loading={busyId === p.id}
                    loadingText="Please wait..."
                    onClick={() => handleBuy(p)}
                  >
                    <span>Buy</span>
                    <ExternalLink className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
