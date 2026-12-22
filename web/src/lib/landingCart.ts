export interface LandingCartEntry {
  id: number;
  qty: number;
}

export interface PublicStoreProduct {
  id: number;
  name: string;
  category: string;
  photo: string;
  price: number;
  short_description: string;
  in_stock: boolean;
}

const STORAGE_KEY = "vq_landing_cart";

export function getCartEntries(): LandingCartEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x) => x && Number.isInteger(Number(x.id)) && Number(x.qty) > 0)
      .map((x) => ({ id: Number(x.id), qty: Math.min(20, Math.floor(Number(x.qty))) }));
  } catch {
    return [];
  }
}

function saveCartEntries(items: LandingCartEntry[]): LandingCartEntry[] {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new Event("vq-cart-updated"));
  }
  return items;
}

export function addToCart(productId: number, qty = 1): LandingCartEntry[] {
  const current = getCartEntries();
  const existing = current.find((c) => c.id === productId);
  const next = existing
    ? current.map((c) => (c.id === productId ? { ...c, qty: Math.min(20, c.qty + qty) } : c))
    : [...current, { id: productId, qty: Math.min(20, Math.max(1, qty)) }];
  return saveCartEntries(next);
}

export function updateCartQty(productId: number, qty: number): LandingCartEntry[] {
  if (qty <= 0) return removeFromCart(productId);
  const next = getCartEntries().map((c) =>
    c.id === productId ? { ...c, qty: Math.min(20, Math.floor(qty)) } : c
  );
  return saveCartEntries(next);
}

export function removeFromCart(productId: number): LandingCartEntry[] {
  const next = getCartEntries().filter((c) => c.id !== productId);
  return saveCartEntries(next);
}

export function clearCart(): LandingCartEntry[] {
  return saveCartEntries([]);
}
