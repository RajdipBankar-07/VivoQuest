import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AlertTriangle, Minus, Package, Plus, ShoppingBag, ShoppingCart, Trash2 } from "lucide-react-native";
import {
  ActiveRefundPolicy,
  checkStoreOrderDuplicates,
  createStoreOrder,
  fetchRefundPolicy,
  fetchStoreDefaultAddress,
  fetchStoreOrders,
  fetchStoreProducts,
  mockPayStoreOrder,
  StoreDuplicateWarning,
  StoreOrder,
  StoreProduct,
  verifyStoreOrderPayment,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { RazorpayCheckoutModal } from "../../components/RazorpayCheckoutModal";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { API_BASE_URL } from "../../config";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

const CATEGORIES = ["All", "Beds", "Chairs", "Nutrition", "Mobility", "Monitoring"];

function resolveImgUri(url: string): string {
  if (!url) return "";
  if (url.startsWith("/")) return `${API_BASE_URL}${url}`;
  return url;
}

export default function PatientStoreScreen({
  token,
  patientName,
  onBack,
}: {
  token: string;
  patientName: string;
  onBack: () => void;
}) {
  const [segment, setSegment] = useState<"catalog" | "orders">("catalog");
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [orders, setOrders] = useState<StoreOrder[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  // Cart & checkout state
  const [cart, setCart] = useState<Record<number, number>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState(false);

  // Duplicate warning modal (shown once per product per checkout)
  const [dupWarnings, setDupWarnings] = useState<StoreDuplicateWarning[]>([]);
  const [dupModalOpen, setDupModalOpen] = useState(false);

  // Payment modal state (Razorpay or dev mock)
  const [pendingPay, setPendingPay] = useState<{
    order: StoreOrder;
    provider: string;
    keyId: string;
    gatewayOrderId: string;
    amountPaise: number;
    currency: string;
  } | null>(null);
  const [rzpOpen, setRzpOpen] = useState(false);
  const [mockPayOpen, setMockPayOpen] = useState(false);
  const [storePolicy, setStorePolicy] = useState<ActiveRefundPolicy | null>(null);

  const load = useCallback(
    async (cat: string, isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [prods, ords, addrRes, polRes] = await Promise.all([
          fetchStoreProducts(token, cat),
          fetchStoreOrders(token).catch(() => []),
          fetchStoreDefaultAddress(token).catch(() => ({ delivery_address: "" })),
          fetchRefundPolicy(token, "store").catch(() => null),
        ]);
        setProducts(prods);
        setOrders(ords);
        if (polRes) setStorePolicy(polRes);
        if (addrRes.delivery_address && !deliveryAddress) {
          setDeliveryAddress(addrRes.delivery_address);
        }
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load store");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, deliveryAddress]
  );

  useEffect(() => {
    load(category, false);
  }, [category, load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  }

  function updateQty(productId: number, delta: number) {
    setCart((prev) => {
      const nextQty = (prev[productId] || 0) + delta;
      if (nextQty <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: Math.min(20, nextQty) };
    });
  }

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([pidStr, qty]) => {
        const product = products.find((p) => p.id === Number(pidStr));
        return product ? { product, qty } : null;
      })
      .filter((x): x is { product: StoreProduct; qty: number } => Boolean(x));
  }, [cart, products]);

  const cartCount = useMemo(() => cartItems.reduce((s, it) => s + it.qty, 0), [cartItems]);
  const cartTotalInr = useMemo(
    () => cartItems.reduce((s, it) => s + it.product.price_inr * it.qty, 0),
    [cartItems]
  );

  async function startCheckout() {
    if (cartItems.length === 0 || checkoutBusy) return;
    setCheckoutBusy(true);
    setError("");
    try {
      const pids = cartItems.map((it) => it.product.id);
      const dupRes = await checkStoreOrderDuplicates(token, pids);
      if (dupRes.warnings && dupRes.warnings.length > 0) {
        setDupWarnings(dupRes.warnings);
        setDupModalOpen(true);
        setCheckoutBusy(false);
        return;
      }
      await proceedToPayment();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not check order");
      setCheckoutBusy(false);
    }
  }

  async function proceedToPayment() {
    setDupModalOpen(false);
    setCheckoutBusy(true);
    setError("");
    try {
      const res = await createStoreOrder(
        token,
        cartItems.map((it) => ({ product_id: it.product.id, quantity: it.qty })),
        deliveryAddress
      );
      setCartOpen(false);
      setPendingPay({
        order: res.order,
        provider: res.payment.provider,
        keyId: res.payment.key_id,
        gatewayOrderId: res.payment.order_id,
        amountPaise: res.payment.amount_paise,
        currency: res.payment.currency,
      });
      if (res.payment.provider === "razorpay" && res.payment.key_id) {
        setRzpOpen(true);
      } else {
        setMockPayOpen(true);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not start checkout");
    } finally {
      setCheckoutBusy(false);
    }
  }

  async function handleMockPayConfirm() {
    if (!pendingPay || checkoutBusy) return;
    setCheckoutBusy(true);
    setError("");
    try {
      const paid = await mockPayStoreOrder(token, pendingPay.order.id);
      setMockPayOpen(false);
      setPendingPay(null);
      setCart({});
      setOrders((prev) => [paid, ...prev.filter((o) => o.id !== paid.id)]);
      setSegment("orders");
      showToast("Order placed and paid!");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Payment failed");
    } finally {
      setCheckoutBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="VivoQuest Store" patientName={patientName} onBack={onBack} />

      {/* Catalog / Orders Switcher */}
      <View style={styles.segmentWrap}>
        <TouchableOpacity
          onPress={() => setSegment("catalog")}
          style={[styles.segmentBtn, segment === "catalog" && styles.segmentBtnActive]}
        >
          <Text style={[styles.segmentText, segment === "catalog" && styles.segmentTextActive]}>
            Catalog
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            setSegment("orders");
            load(category, true);
          }}
          style={[styles.segmentBtn, segment === "orders" && styles.segmentBtnActive]}
        >
          <Text style={[styles.segmentText, segment === "orders" && styles.segmentTextActive]}>
            Orders ({orders.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: cartCount > 0 && segment === "catalog" ? 96 : 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(category, true)} />}
      >
        {toast ? (
          <View style={styles.toastBox}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        ) : null}
        {error ? <ErrorState message={error} onRetry={() => load(category, false)} /> : null}

        {segment === "catalog" ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <TouchableOpacity
                      key={cat}
                      onPress={() => setCategory(cat)}
                      style={[
                        styles.catChip,
                        active ? styles.catChipActive : null,
                      ]}
                    >
                      <Text style={[styles.catChipText, active ? styles.catChipTextActive : null]}>
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>

            {loading ? (
              <LoadingState count={3} />
            ) : products.length === 0 ? (
              <EmptyState
                icon={<ShoppingBag size={26} color={theme.colors.primary} strokeWidth={2} />}
                title="No products in this category"
                description="Try selecting All or another category above."
              />
            ) : (
              products.map((p) => {
                const imgUri = resolveImgUri(p.image_url);
                const isSvgDataUri = imgUri.startsWith("data:image/svg");
                const qty = cart[p.id] || 0;
                return (
                  <View key={p.id} style={styles.productCard}>
                    {imgUri && !isSvgDataUri ? (
                      <Image source={{ uri: imgUri }} style={styles.productImg} />
                    ) : (
                      <View style={styles.productImgFallback}>
                        <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.primary }}>
                          {p.category} • {p.name}
                        </Text>
                      </View>
                    )}

                    <Text style={styles.productCat}>{p.category}</Text>
                    <Text style={styles.productTitle}>{p.name}</Text>
                    {p.short_description ? (
                      <Text style={styles.productDesc}>{p.short_description}</Text>
                    ) : null}

                    <View style={styles.productFooter}>
                      <View>
                        <Text style={styles.productPrice}>₹{p.price_inr.toLocaleString("en-IN")}</Text>
                        {p.seller_name ? (
                          <Text style={styles.productSeller}>Seller: {p.seller_name}</Text>
                        ) : null}
                      </View>

                      {qty > 0 ? (
                        <View style={styles.qtyStepper}>
                          <TouchableOpacity
                            onPress={() => updateQty(p.id, -1)}
                            style={styles.qtyBtn}
                            accessibilityLabel={`Decrease ${p.name}`}
                          >
                            <Minus size={16} color={theme.colors.primary} />
                          </TouchableOpacity>
                          <Text style={styles.qtyVal}>{qty}</Text>
                          <TouchableOpacity
                            onPress={() => updateQty(p.id, 1)}
                            style={styles.qtyBtn}
                            accessibilityLabel={`Increase ${p.name}`}
                          >
                            <Plus size={16} color={theme.colors.primary} />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => updateQty(p.id, 1)}
                          accessibilityLabel={`Add ${p.name} to cart`}
                          style={styles.addBtn}
                        >
                          <ShoppingCart size={16} color="#FFFFFF" />
                          <Text style={styles.addBtnText}>Add to cart</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </>
        ) : (
          /* ORDERS TAB */
          loading ? (
            <LoadingState count={3} />
          ) : orders.length === 0 ? (
            <EmptyState
              icon={<Package size={26} color={theme.colors.primary} />}
              title="No orders yet"
              description="Orders placed by you or your Care Circle will appear here."
            />
          ) : (
            <View style={{ gap: 12 }}>
              {orders.map((o) => {
                const isPaid = o.status === "paid" || o.status === "dispatched" || o.status === "delivered";
                const isRefunded = o.status === "refunded";
                return (
                  <View key={o.id} style={styles.orderCard}>
                    <View style={styles.orderHeaderRow}>
                      <Text style={styles.orderId}>Order #{o.id}</Text>
                      <View
                        style={[
                          styles.orderPill,
                          isPaid
                            ? { backgroundColor: "#E6F4EC" }
                            : isRefunded
                              ? { backgroundColor: "#FCEAEA" }
                              : { backgroundColor: "#FEF3C7" },
                        ]}
                      >
                        <Text
                          style={[
                            styles.orderPillText,
                            isPaid
                              ? { color: "#1B6E3C" }
                              : isRefunded
                                ? { color: "#B42332" }
                                : { color: "#9A5B00" },
                          ]}
                        >
                          {o.status.replace(/_/g, " ").toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.orderMeta}>
                      Ordered by {o.ordered_by_name}
                      {o.created_at ? ` · ${formatFriendlyDate(o.created_at.slice(0, 10), "en")}` : ""}
                    </Text>

                    <View style={styles.orderItemsBox}>
                      {o.items.map((it) => (
                        <View key={it.id} style={styles.orderItemRow}>
                          <Text style={styles.orderItemName}>
                            {it.quantity} × {it.product_name}
                          </Text>
                          <Text style={styles.orderItemPrice}>
                            ₹{((it.unit_price_paise * it.quantity) / 100).toLocaleString("en-IN")}
                          </Text>
                        </View>
                      ))}
                    </View>

                    <View style={styles.orderTotalRow}>
                      <Text style={styles.orderTotalLabel}>Total</Text>
                      <Text style={styles.orderTotalVal}>
                        ₹{(o.total_paise / 100).toLocaleString("en-IN")}
                      </Text>
                    </View>

                    {o.is_mine && o.receipt_number ? (
                      <Text style={styles.receiptText}>
                        Receipt: {o.receipt_number} ({o.receipt_name})
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )
        )}
      </ScrollView>

      {/* Floating Cart Bar */}
      {segment === "catalog" && cartCount > 0 ? (
        <View style={styles.cartBar}>
          <View>
            <Text style={styles.cartBarTitle}>
              {cartCount} item{cartCount === 1 ? "" : "s"} in cart
            </Text>
            <Text style={styles.cartBarTotal}>₹{cartTotalInr.toLocaleString("en-IN")}</Text>
          </View>
          <TouchableOpacity onPress={() => setCartOpen(true)} style={styles.cartBarBtn}>
            <Text style={styles.cartBarBtnText}>Checkout</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Cart & Delivery Address Modal */}
      <Modal visible={cartOpen} transparent animationType="slide" onRequestClose={() => setCartOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <Text style={styles.modalTitle}>Your Cart</Text>
            {cartItems.map(({ product, qty }) => (
              <View key={product.id} style={styles.cartRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cartItemName}>{product.name}</Text>
                  <Text style={styles.cartItemSub}>
                    {qty} × ₹{product.price_inr.toLocaleString("en-IN")}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => updateQty(product.id, -qty)} style={styles.trashBtn}>
                  <Trash2 size={18} color="#B42332" />
                </TouchableOpacity>
              </View>
            ))}

            <Text style={styles.addrLabel}>Delivery address</Text>
            <TextInput
              value={deliveryAddress}
              onChangeText={setDeliveryAddress}
              placeholder="Patient delivery address"
              multiline
              style={styles.addrInput}
            />

            <View style={styles.orderTotalRow}>
              <Text style={styles.orderTotalLabel}>Total to pay</Text>
              <Text style={styles.orderTotalVal}>₹{cartTotalInr.toLocaleString("en-IN")}</Text>
            </View>

            {storePolicy?.enabled !== false && storePolicy && storePolicy.tiers.length > 0 ? (
              <View
                style={{
                  backgroundColor: "#FFFBEB",
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#FDE68A",
                  padding: 10,
                  gap: 4,
                  marginBottom: 8,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#92400E" }}>
                  STORE RETURN & REFUND POLICY (v{storePolicy.version})
                </Text>
                {storePolicy.tiers.map((t) => (
                  <Text key={t.id} style={{ fontSize: 12, color: "#78350F", lineHeight: 17 }}>
                    • {t.label}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity onPress={() => setCartOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Close</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={startCheckout}
                disabled={checkoutBusy}
                style={styles.confirmBtn}
              >
                {checkoutBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmBtnText}>Pay ₹{cartTotalInr.toLocaleString("en-IN")}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Duplicate Order Warning Modal (once per product per checkout) */}
      <Modal visible={dupModalOpen} transparent animationType="fade" onRequestClose={() => setDupModalOpen(false)}>
        <View style={styles.centerBackdrop}>
          <View style={styles.dupCard}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <AlertTriangle size={22} color="#B45309" />
              <Text style={styles.dupTitle}>Already ordered</Text>
            </View>
            {dupWarnings.map((w) => (
              <Text key={w.product_id} style={styles.dupMsg}>
                • {w.product_name}: {w.message}
              </Text>
            ))}
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity onPress={() => setDupModalOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={proceedToPayment} style={styles.confirmBtn}>
                <Text style={styles.confirmBtnText}>Confirm order</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dev Mock Pay Modal */}
      <Modal visible={mockPayOpen} transparent animationType="fade" onRequestClose={() => setMockPayOpen(false)}>
        <View style={styles.centerBackdrop}>
          <View style={styles.dupCard}>
            <Text style={styles.dupTitle}>Complete Store Payment</Text>
            <Text style={styles.dupMsg}>
              Total: ₹{((pendingPay?.amountPaise || 0) / 100).toLocaleString("en-IN")}
            </Text>
            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity onPress={() => setMockPayOpen(false)} style={styles.cancelBtn}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleMockPayConfirm}
                disabled={checkoutBusy}
                style={styles.confirmBtn}
              >
                {checkoutBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.confirmBtnText}>Pay now</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Razorpay Checkout Modal */}
      {pendingPay && pendingPay.provider === "razorpay" && pendingPay.keyId ? (
        <RazorpayCheckoutModal
          visible={rzpOpen}
          keyId={pendingPay.keyId}
          orderId={pendingPay.gatewayOrderId}
          amountPaise={pendingPay.amountPaise}
          currency={pendingPay.currency}
          description={`VivoQuest Store Order #${pendingPay.order.id}`}
          onSuccess={async (res) => {
            setRzpOpen(false);
            try {
              const verified = await verifyStoreOrderPayment(token, pendingPay.order.id, res);
              setPendingPay(null);
              setCart({});
              setOrders((prev) => [verified, ...prev.filter((o) => o.id !== verified.id)]);
              setSegment("orders");
              showToast("Order placed and paid!");
            } catch (e: unknown) {
              setError(e instanceof Error ? e.message : "Payment verification failed");
            }
          }}
          onFailed={(reason) => {
            setRzpOpen(false);
            setError(reason);
          }}
          onDismiss={() => setRzpOpen(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  segmentWrap: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  segmentText: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  segmentTextActive: {
    color: "#FFFFFF",
  },
  toastBox: {
    backgroundColor: theme.colors.successBg,
    borderColor: theme.colors.successBorder,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  toastText: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.successText,
  },
  catChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: theme.colors.card,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  catChipActive: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  catChipText: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  catChipTextActive: {
    color: "#FFFFFF",
  },
  productCard: {
    backgroundColor: theme.colors.card,
    borderRadius: theme.radii.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    marginBottom: 12,
  },
  productImg: {
    width: "100%",
    height: 160,
    borderRadius: theme.radii.md,
    marginBottom: 12,
    backgroundColor: theme.colors.neutralBg,
  },
  productImgFallback: {
    width: "100%",
    height: 110,
    borderRadius: theme.radii.md,
    backgroundColor: theme.colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  productCat: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.primary,
  },
  productTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: theme.colors.textPrimary,
    marginTop: 2,
  },
  productDesc: {
    fontSize: 14,
    color: theme.colors.textSecondary,
    marginTop: 4,
    lineHeight: 20,
  },
  productFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
  },
  productPrice: {
    fontSize: 20,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  productSeller: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  addBtn: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radii.md,
    paddingHorizontal: 16,
  },
  addBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  qtyStepper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F3F0FF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    minHeight: 44,
  },
  qtyBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyVal: {
    fontSize: 16,
    fontWeight: "800",
    color: theme.colors.primaryDark,
    minWidth: 24,
    textAlign: "center",
  },
  cartBar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    backgroundColor: "#4520B8",
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  cartBarTitle: {
    fontSize: 14,
    color: "rgba(255,255,255,0.88)",
    fontWeight: "600",
  },
  cartBarTotal: {
    fontSize: 18,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  cartBarBtn: {
    minHeight: 44,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  cartBarBtnText: {
    fontSize: 15,
    fontWeight: "800",
    color: "#4520B8",
  },
  orderCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 16,
    gap: 8,
  },
  orderHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  orderId: {
    fontSize: 16,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  orderPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  orderPillText: {
    fontSize: 14,
    fontWeight: "700",
  },
  orderMeta: {
    fontSize: 14,
    fontWeight: "600",
    color: theme.colors.primaryDark,
  },
  orderItemsBox: {
    borderTopWidth: 1,
    borderTopColor: "#EFEBF8",
    paddingTop: 8,
    gap: 4,
  },
  orderItemRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 8,
  },
  orderItemName: {
    fontSize: 14,
    color: theme.colors.textPrimary,
    flex: 1,
  },
  orderItemPrice: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  orderTotalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: "#EFEBF8",
    paddingTop: 8,
  },
  orderTotalLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textSecondary,
  },
  orderTotalVal: {
    fontSize: 17,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  receiptText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#1B6E3C",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  modalSheet: {
    backgroundColor: "#FFFFFF",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  cartRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  cartItemName: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  cartItemSub: {
    fontSize: 14,
    color: theme.colors.textSecondary,
  },
  trashBtn: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  addrLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: theme.colors.textPrimary,
  },
  addrInput: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: theme.colors.textPrimary,
    minHeight: 60,
  },
  centerBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 20,
  },
  dupCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    gap: 12,
  },
  dupTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: theme.colors.textPrimary,
  },
  dupMsg: {
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.textSecondary,
  },
  cancelBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: theme.colors.textSecondary,
  },
  confirmBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: theme.colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmBtnText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
