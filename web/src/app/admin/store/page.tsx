"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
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

export default function AdminStorePage() {
  const router = useRouter();
  const [products, setProducts] = useState<AdminProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toggleBusyId, setToggleBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [shortDesc, setShortDesc] = useState("");
  const [priceInr, setPriceInr] = useState("");
  const [category, setCategory] = useState("Beds");
  const [imageUrl, setImageUrl] = useState("");
  const [buyLink, setBuyLink] = useState("");
  const [sellerName, setSellerName] = useState("");
  const [isActive, setIsActive] = useState(true);

  const loadProducts = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/store/products`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        router.replace("/login");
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
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    loadProducts(token);
  }, [loadProducts, router]);

  function resetForm() {
    setEditingId(null);
    setName("");
    setShortDesc("");
    setPriceInr("");
    setCategory("Beds");
    setImageUrl("");
    setBuyLink("");
    setSellerName("");
    setIsActive(true);
  }

  function startEdit(p: AdminProduct) {
    setEditingId(p.id);
    setName(p.name);
    setShortDesc(p.short_description);
    setPriceInr(String(p.price_inr));
    setCategory(p.category);
    setImageUrl(p.image_url);
    setBuyLink(p.buy_link === "#" ? "https://" : p.buy_link);
    setSellerName(p.seller_name);
    setIsActive(p.is_active);
    setError("");
    setMsg("");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setBusy(true);
    setError("");
    setMsg("");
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
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.detail || "Could not save product.");
        return;
      }
      setMsg(editingId ? "Product updated." : "Product added.");
      resetForm();
      await loadProducts(token);
    } catch {
      setError("Could not reach backend.");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleActive(p: AdminProduct) {
    if (toggleBusyId !== null) return;
    const token = localStorage.getItem("vq_token");
    if (!token) return;
    setToggleBusyId(p.id);
    setError("");
    setMsg("");
    try {
      const res = await fetch(`${API_URL}/admin/store/products/${p.id}`, {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ is_active: !p.is_active }),
      });
      if (!res.ok) {
        setError("Could not update product visibility.");
        return;
      }
      await loadProducts(token);
    } catch {
      setError("Could not reach backend.");
    } finally {
      setToggleBusyId(null);
    }
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>Admin — Store Products</h1>
          <div className="muted">Add, edit, or hide products and view Buy click counts</div>
        </div>
        <div className="row">
          <Link href="/store">
            <button type="button" className="secondary">View Store</button>
          </Link>
          <Link href="/admin">
            <button type="button" className="secondary">← Patients</button>
          </Link>
        </div>
      </div>

      <div className="card">
        <h2>{editingId ? `Edit Product #${editingId}` : "Add New Product"}</h2>
        {error && <div className="error" style={{ marginBottom: 10 }}>{error}</div>}
        {msg && <div className="success" style={{ marginBottom: 10 }}>{msg}</div>}
        <form onSubmit={handleSave}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <div>
              <label>Product Name *</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g., Pulse Oximeter" />
            </div>
            <div>
              <label>Category *</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label>Price (₹) *</label>
              <input type="number" min={1} value={priceInr} onChange={(e) => setPriceInr(e.target.value)} required placeholder="e.g., 1499" />
            </div>
            <div>
              <label>Seller Name</label>
              <input value={sellerName} onChange={(e) => setSellerName(e.target.value)} placeholder="e.g., Amazon / Flipkart" />
            </div>
            <div>
              <label>Buy Link (must start with https://) *</label>
              <input value={buyLink} onChange={(e) => setBuyLink(e.target.value)} required placeholder="https://www.amazon.in/..." />
            </div>
            <div>
              <label>Image URL</label>
              <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://..." />
            </div>
          </div>
          <div style={{ marginTop: 10 }}>
            <label>Short Description</label>
            <input value={shortDesc} onChange={(e) => setShortDesc(e.target.value)} placeholder="1–2 lines about the product" />
          </div>
          <div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} style={{ width: "auto" }} />
            <span>Active (visible in Store)</span>
          </div>
          <div className="row" style={{ marginTop: 14 }}>
            <button type="submit" disabled={busy}>
              {busy ? "Please wait..." : editingId ? "Update Product" : "Add Product"}
            </button>
            {editingId && (
              <button type="button" className="secondary" onClick={resetForm}>
                Cancel Edit
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="card">
        <h2>All Products</h2>
        {loading ? (
          <div className="muted">Loading products...</div>
        ) : products.length === 0 ? (
          <div className="muted">No products yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Product</th>
                <th>Category</th>
                <th>Price</th>
                <th>Seller</th>
                <th>Clicks</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>#{p.id}</td>
                  <td><strong>{p.name}</strong></td>
                  <td>{p.category}</td>
                  <td>₹{p.price_inr.toLocaleString("en-IN")}</td>
                  <td>{p.seller_name || "—"}</td>
                  <td><strong>{p.click_count}</strong></td>
                  <td>{p.is_active ? "Active" : "Hidden"}</td>
                  <td>
                    <div className="row">
                      <button type="button" className="secondary" onClick={() => startEdit(p)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={toggleBusyId === p.id}
                        onClick={() => handleToggleActive(p)}
                      >
                        {toggleBusyId === p.id ? "Please wait..." : p.is_active ? "Hide" : "Show"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
