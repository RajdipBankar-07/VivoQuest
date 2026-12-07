import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Image, Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { ExternalLink, ShoppingBag } from "lucide-react-native";
import { fetchStoreProducts, StoreProduct, trackStoreProductClick } from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { API_BASE_URL } from "../../config";
import { theme } from "../../theme";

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
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [category, setCategory] = useState("All");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [infoMsg, setInfoMsg] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (cat: string, isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError("");
    try {
      setProducts(await fetchStoreProducts(token, cat));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load store products");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [token]);

  useEffect(() => {
    load(category, false);
  }, [category, load]);

  async function handleBuy(p: StoreProduct) {
    if (busyId !== null) return;
    setBusyId(p.id);
    setError("");
    setInfoMsg("");
    try {
      const res = await trackStoreProductClick(token, p.id);
      const link = res.buy_link || p.buy_link;
      if (!link || link === "#" || !link.startsWith("https://")) {
        setInfoMsg(`"${p.name}" does not have a valid https:// seller link yet.`);
      } else {
        await Linking.openURL(link);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not open seller link");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader title="VivoQuest Store" patientName={patientName} onBack={onBack} />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(category, true)} />}
      >
        <View
          style={{
            backgroundColor: theme.colors.primaryTint,
            borderRadius: theme.radii.md,
            borderWidth: 1,
            borderColor: theme.colors.primarySoft,
            padding: 12,
            marginBottom: 12,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.primaryDark, lineHeight: 18 }}>
            You will go to the seller's website. VivoQuest does not process payments.
          </Text>
        </View>
        <View
          style={{
            backgroundColor: theme.colors.infoBg,
            borderColor: theme.colors.infoBorder,
            borderWidth: 1,
            borderRadius: theme.radii.md,
            padding: 12,
            marginBottom: 12,
          }}
        >
          <Text style={{ fontSize: 13, color: theme.colors.infoText, lineHeight: 18 }}>
            You will be taken to the seller&apos;s website. VivoQuest does not process this payment.
          </Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setCategory(cat)}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: theme.radii.full,
                    backgroundColor: active ? theme.colors.primary : theme.colors.card,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.primary : theme.colors.border,
                  }}
                >
                  <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#FFFFFF" : theme.colors.textPrimary }}>
                    {cat}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        {error ? <ErrorState message={error} onRetry={() => load(category, false)} /> : null}
        {infoMsg ? (
          <View
            style={{
              backgroundColor: theme.colors.infoBg,
              borderRadius: theme.radii.md,
              padding: 12,
              marginBottom: 12,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.infoText }}>{infoMsg}</Text>
          </View>
        ) : null}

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
            return (
              <View
                key={p.id}
                style={{
                  backgroundColor: theme.colors.card,
                  borderRadius: theme.radii.lg,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 16,
                  marginBottom: 12,
                  ...theme.shadow.card,
                }}
              >
                {imgUri && !isSvgDataUri ? (
                  <Image
                    source={{ uri: imgUri }}
                    style={{ width: "100%", height: 160, borderRadius: theme.radii.md, marginBottom: 12, backgroundColor: theme.colors.neutralBg }}
                  />
                ) : (
                  <View
                    style={{
                      width: "100%",
                      height: 110,
                      borderRadius: theme.radii.md,
                      backgroundColor: theme.colors.primaryTint,
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: 12,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.primary }}>
                      {p.category} • {p.name}
                    </Text>
                  </View>
                )}

                <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.primary }}>{p.category}</Text>
                <Text style={{ fontSize: 17, fontWeight: "700", color: theme.colors.textPrimary, marginTop: 2 }}>
                  {p.name}
                </Text>
                {p.short_description ? (
                  <Text style={{ fontSize: 14, color: theme.colors.textSecondary, marginTop: 4, lineHeight: 20 }}>
                    {p.short_description}
                  </Text>
                ) : null}

                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12 }}>
                  <View>
                    <Text style={{ fontSize: 20, fontWeight: "700", color: theme.colors.textPrimary }}>
                      ₹{p.price_inr.toLocaleString("en-IN")}
                    </Text>
                    {p.seller_name ? (
                      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                        Seller: {p.seller_name}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    disabled={busyId === p.id}
                    onPress={() => handleBuy(p)}
                    accessibilityLabel={`Buy ${p.name}`}
                    style={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      backgroundColor: theme.colors.primary,
                      borderRadius: theme.radii.md,
                      paddingHorizontal: 18,
                      paddingVertical: 11,
                      opacity: busyId === p.id ? 0.6 : 1,
                    }}
                  >
                    {busyId === p.id ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : null}
                    <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "700" }}>
                      {busyId === p.id ? "Please wait..." : "Buy"}
                    </Text>
                    {busyId !== p.id ? <ExternalLink size={15} color="#FFFFFF" strokeWidth={2.2} /> : null}
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
