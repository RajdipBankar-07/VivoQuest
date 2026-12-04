"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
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

export default function StorePage() {
  const router = useRouter();
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const loadProducts = useCallback(async (token: string, cat: string) => {
    setLoading(true);
    setError("");
    try {
      const qs = cat && cat !== "All" ? `?category=${encodeURIComponent(cat)}` : "";
      const res = await fetch(`${API_URL}/store/products${qs}`, {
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
    loadProducts(token, category);
  }, [category, loadProducts, router]);

  async function handleBuy(p: StoreProduct) {
    if (busyId !== null) return;
    const token = localStorage.getItem("vq_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    setBusyId(p.id);
    setMessage("");
    setError("");
    try {
      const res = await fetch(`${API_URL}/store/products/${p.id}/click`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        setError("Could not open product link.");
        return;
      }
      const data = await res.json();
      const link: string = data.buy_link || p.buy_link;
      if (!link || link === "#") {
        setMessage(`"${p.name}" is a sample product. Admin can add an https:// seller link.`);
      } else {
        window.open(link, "_blank", "noopener,noreferrer");
      }
    } catch {
      setError("Could not reach backend.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="container">
      <div className="header">
        <div>
          <h1>VivoQuest Home-Care Store</h1>
          <div className="muted">
            You will be taken to the seller&apos;s website. VivoQuest does not process this payment.
          </div>
        </div>
        <button type="button" className="secondary" onClick={() => router.back()}>
          ← Back
        </button>
      </div>

      <div className="card" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {CATEGORIES.map((cat) => (
          <button
            key={cat}
            type="button"
            className={category === cat ? "" : "secondary"}
            onClick={() => setCategory(cat)}
          >
            {cat}
          </button>
        ))}
      </div>

      {error && <div className="card error">{error}</div>}
      {message && <div className="card success">{message}</div>}

      {loading ? (
        <div className="card muted">Loading products...</div>
      ) : products.length === 0 ? (
        <div className="card muted">No products in this category.</div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))",
            gap: 16,
          }}
        >
          {products.map((p) => (
            <div key={p.id} className="card" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", marginBottom: 0 }}>
              <div>
                {p.image_url ? (
                  <img
                    src={p.image_url}
                    alt={p.name}
                    style={{ width: "100%", height: 150, objectFit: "cover", borderRadius: 8, marginBottom: 10 }}
                  />
                ) : null}
                <div className="muted" style={{ fontSize: 13, fontWeight: 600 }}>{p.category}</div>
                <h3 style={{ marginTop: 4, marginBottom: 6 }}>{p.name}</h3>
                {p.short_description && <p className="muted" style={{ fontSize: 14 }}>{p.short_description}</p>}
              </div>

              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>
                  ₹{p.price_inr.toLocaleString("en-IN")}
                </div>
                {p.seller_name && (
                  <div className="muted" style={{ fontSize: 13, marginBottom: 10 }}>
                    Seller: {p.seller_name}
                  </div>
                )}
                <button
                  type="button"
                  style={{ width: "100%" }}
                  disabled={busyId === p.id}
                  onClick={() => handleBuy(p)}
                >
                  {busyId === p.id ? "Please wait..." : "Buy"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
