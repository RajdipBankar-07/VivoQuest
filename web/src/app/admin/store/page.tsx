"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Pencil, Plus, ShoppingBag, Upload } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Drawer,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Textarea,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";
import { formatInr, validateRupeeAmount } from "@/lib/formatters";

const CATEGORIES = ["Beds", "Chairs", "Nutrition", "Mobility", "Monitoring"];

interface AdminProduct {
  id: number;
  name: string;
  short_description: string;
  price_inr: number;
  category: string;
  image_url: string;
  buy_link: string;
  seller_name: string;
  is_active: boolean;
  click_count: number;
}

function resolveImgSrc(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_URL}${url}`;
  return url;
}

export default function AdminStorePage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [shortDesc, setShortDesc] = useState("");
  const [priceInr, setPriceInr] = useState("");
  const [category, setCategory] = useState("Beds");
  const [imageUrl, setImageUrl] = useState("");
  const [buyLink, setBuyLink] = useState("https://");
  const [sellerName, setSellerName] = useState("");
  const [isActive, setIsActive] = useState(true);

  const loadProducts = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/store/products`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) setProducts(await res.json());
    } catch {
      setToast({ open: true, msg: "Could not load store products.", tone: "error" });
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
    loadProducts(sess.token);
  }, [loadProducts, router]);

  function openAddDrawer() {
    setEditingId(null);
    setName("");
    setShortDesc("");
    setPriceInr("");
    setCategory("Beds");
    setImageUrl("");
    setBuyLink("https://");
    setSellerName("");
    setIsActive(true);
    setFormError("");
    setDrawerOpen(true);
  }

  function openEditDrawer(p: AdminProduct) {
    setEditingId(p.id);
    setName(p.name);
    setShortDesc(p.short_description);
    setPriceInr(String(p.price_inr));
    setCategory(p.category);
    setImageUrl(p.image_url);
    setBuyLink(p.buy_link === "#" ? "https://" : p.buy_link);
    setSellerName(p.seller_name);
    setIsActive(p.is_active);
    setFormError("");
    setDrawerOpen(true);
  }

  async function handleImageUpload(file: File | null) {
    if (!file || uploadingImg) return;
    const sess = getAdminSession();
    if (!sess) return;
    setUploadingImg(true);
    setFormError("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API_URL}/admin/store/upload-image`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Image upload failed");
      setImageUrl(data.image_url);
      setToast({ open: true, msg: "Product image uploaded.", tone: "success" });
    } catch (e: unknown) {
      setFormError(e instanceof Error ? e.message : "Image upload failed");
    } finally {
      setUploadingImg(false);
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusy(true);
    setFormError("");
    try {
      const payload = {
        name: name.trim(),
        short_description: shortDesc.trim(),
        price_inr: Number(priceInr),
        category,
        image_url: imageUrl.trim(),
        buy_link: buyLink.trim(),
        seller_name: sellerName.trim(),
        is_active: isActive,
      };
      const url = editingId
        ? `${API_URL}/admin/store/products/${editingId}`
        : `${API_URL}/admin/store/products`;
      const res = await fetch(url, {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(data.detail || "Could not save product.");
        return;
      }
      setDrawerOpen(false);
      setToast({ open: true, msg: editingId ? "Product updated." : "Product added.", tone: "success" });
      await loadProducts(sess.token);
    } catch {
      setFormError("Could not connect to backend.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(p: AdminProduct) {
    if (toggleBusyId !== null) return;
    const sess = getAdminSession();
    if (!sess) return;
    setToggleBusyId(p.id);
    try {
      const res = await fetch(`${API_URL}/admin/store/products/${p.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${sess.token}` },
        body: JSON.stringify({ is_active: !p.is_active }),
      });
      if (!res.ok) throw new Error("Failed");
      setToast({
        open: true,
        msg: !p.is_active ? `"${p.name}" is now visible in Store.` : `"${p.name}" is now hidden.`,
        tone: "success",
      });
      await loadProducts(sess.token);
    } catch {
      setToast({ open: true, msg: "Could not update visibility.", tone: "error" });
    } finally {
      setToggleBusyId(null);
    }
  }

  return (
    <AppShell
      title="Store Management"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <PageHeader
        eyebrow="COMMERCE AND INSIGHTS"
        title="Store management"
        subtitle="Manage home-care equipment and nutrition products in INR"
      />
      <div className="space-y-6">
        <Card
          title="Store Products"
          subtitle="Manage home-care equipment and nutrition links; track Buy clicks"
          action={
            <div className="flex items-center gap-2">
              <Link href="/store">
                <Button variant="secondary" size="sm">
                  <ExternalLink className="h-4 w-4" />
                  View Patient Store
                </Button>
              </Link>
              <Button variant="primary" size="sm" onClick={openAddDrawer}>
                <Plus className="h-4 w-4" />
                Add Product
              </Button>
            </div>
          }
        >
          {loading ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-slate-200 p-4">
                  <Skeleton className="h-36 w-full" />
                  <Skeleton className="mt-3 h-5 w-2/3" />
                  <Skeleton className="mt-2 h-4 w-1/2" />
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag className="h-6 w-6" />}
              title="No products in store"
              description="Add your first home-care product with an https:// seller link."
              action={
                <Button variant="primary" onClick={openAddDrawer}>
                  Add Product
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => (
                <div
                  key={p.id}
                  className={`flex flex-col justify-between rounded-xl border bg-white p-4 shadow-xs ${
                    p.is_active ? "border-slate-200" : "border-slate-200 bg-slate-50/70 opacity-80"
                  }`}
                >
                  <div>
                    {p.image_url ? (
                      <img
                        src={resolveImgSrc(p.image_url)}
                        alt={p.name}
                        className="mb-3 h-40 w-full rounded-lg object-cover border border-slate-100"
                      />
                    ) : (
                      <div className="mb-3 flex h-40 w-full items-center justify-center rounded-lg bg-slate-100 text-slate-400">
                        <ShoppingBag className="h-8 w-8" />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="info">{p.category}</Badge>
                      <Badge tone={p.is_active ? "success" : "neutral"}>
                        {p.is_active ? "Active" : "Hidden"}
                      </Badge>
                    </div>
                    <h3 className="mt-2 text-base font-bold text-slate-900">{p.name}</h3>
                    <p className="mt-1 text-sm text-slate-600 line-clamp-2">{p.short_description}</p>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-bold text-slate-900">
                        ₹{p.price_inr.toLocaleString("en-IN")}
                      </span>
                      <span className="text-sm font-semibold text-[#4520B8]">
                        {p.click_count} click{p.click_count === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">Seller: {p.seller_name || "—"}</div>
                    <div className="flex items-center justify-between gap-2">
                      <Button variant="secondary" size="sm" onClick={() => openEditDrawer(p)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </Button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={p.is_active}
                        disabled={toggleBusyId === p.id}
                        onClick={() => handleToggleActive(p)}
                        className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                          p.is_active
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-slate-300 bg-white text-slate-700"
                        }`}
                      >
                        {toggleBusyId === p.id ? "Please wait..." : p.is_active ? "Visible" : "Hidden"}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Drawer
        open={drawerOpen}
        title={editingId ? `Edit Product #${editingId}` : "Add New Product"}
        onClose={() => setDrawerOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800">
              {formError}
            </div>
          )}

          <Input label="Product Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              options={CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
            <Input
              label="Price (₹)"
              type="number"
              min={1}
              value={priceInr}
              onChange={(e) => setPriceInr(e.target.value)}
              required
            />
          </div>
          <Input label="Seller Name" value={sellerName} onChange={(e) => setSellerName(e.target.value)} placeholder="Amazon / Flipkart" />
          <Input
            label="Buy Link (must start with https://)"
            value={buyLink}
            onChange={(e) => setBuyLink(e.target.value)}
            placeholder="https://www.amazon.in/..."
            required
          />
          <Textarea label="Short Description" value={shortDesc} onChange={(e) => setShortDesc(e.target.value)} rows={2} />

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="text-sm font-semibold text-slate-700">Product Image (JPG or PNG, max 2 MB)</div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4" />
              <span>{uploadingImg ? "Uploading..." : "Upload Image"}</span>
              <input
                type="file"
                accept=".jpg,.jpeg,.png"
                className="hidden"
                disabled={uploadingImg}
                onChange={(e) => handleImageUpload(e.target.files?.[0] || null)}
              />
            </label>
            <Input
              label="Or paste Image URL"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="/store/images/... or https://..."
            />
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 accent-[#4520B8]"
            />
            Active (visible to patients &amp; family)
          </label>

          {/* Live Patient Preview Card */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
              Live Patient Preview
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              {imageUrl ? (
                <img
                  src={resolveImgSrc(imageUrl)}
                  alt={name || "Preview"}
                  className="mb-3 h-32 w-full rounded-lg object-cover"
                />
              ) : (
                <div className="mb-3 flex h-32 w-full items-center justify-center rounded-lg bg-slate-100 text-xs text-slate-400">
                  Image Preview
                </div>
              )}
              <div className="text-xs font-semibold text-[#4520B8]">{category}</div>
              <div className="mt-0.5 text-base font-bold text-slate-900">{name || "Product Name"}</div>
              <div className="mt-1 text-sm text-slate-600">{shortDesc || "Short product description..."}</div>
              <div className="mt-3 flex items-center justify-between">
                <span className="text-lg font-bold text-slate-900">
                  ₹{priceInr ? Number(priceInr).toLocaleString("en-IN") : "0"}
                </span>
                <span className="rounded-lg bg-[#4520B8] px-3 py-1.5 text-xs font-semibold text-white">Buy</span>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={busy} loadingText="Please wait...">
              {editingId ? "Update Product" : "Add Product"}
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
