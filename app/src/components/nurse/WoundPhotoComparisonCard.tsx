import React, { useEffect, useState } from "react";
import { Image, Modal, Text, TouchableOpacity, View } from "react-native";
import { X } from "lucide-react-native";
import { fetchWoundPhotos, WoundPhotoItem } from "../../api";
import { API_BASE_URL } from "../../config";
import { AppLang, getNurseStr } from "../../i18n";
import { nurseTheme } from "../../theme";

export function WoundPhotoComparisonCard({
  token,
  patientId,
  lang = "en",
}: {
  token: string;
  patientId: number;
  lang?: AppLang;
}) {
  const [latest, setLatest] = useState<WoundPhotoItem | null>(null);
  const [previous, setPrevious] = useState<WoundPhotoItem | null>(null);
  const [zoomed, setZoomed] = useState<WoundPhotoItem | null>(null);

  useEffect(() => {
    fetchWoundPhotos(token, patientId, 2)
      .then((res) => {
        setLatest(res.latest);
        setPrevious(res.previous);
      })
      .catch(() => {});
  }, [token, patientId]);

  if (!latest && !previous) return null;

  const cards: { label: string; item: WoundPhotoItem | null }[] = [
    { label: getNurseStr(lang, "previousPhoto"), item: previous },
    { label: getNurseStr(lang, "latestPhoto"), item: latest },
  ].filter((x) => x.item !== null);

  return (
    <View
      style={{
        backgroundColor: nurseTheme.colors.surface,
        borderRadius: nurseTheme.radii.card,
        borderWidth: 1,
        borderColor: nurseTheme.colors.line,
        padding: 16,
        marginBottom: 14,
        ...nurseTheme.shadow.card,
      }}
    >
      <Text style={{ fontSize: 17, fontWeight: "700", color: nurseTheme.colors.ink, marginBottom: 10 }}>
        {getNurseStr(lang, "woundPhotoComparison")}
      </Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {cards.map(({ label, item }) =>
          item ? (
            <TouchableOpacity
              key={item.id}
              accessibilityLabel={`${label} wound photo`}
              onPress={() => setZoomed(item)}
              style={{ flex: 1, minHeight: 120, gap: 6 }}
            >
              <Image
                source={{
                  uri: `${API_BASE_URL}${item.signed_url}`,
                  headers: { Authorization: `Bearer ${token}` },
                }}
                style={{
                  width: "100%",
                  height: 110,
                  borderRadius: 12,
                  backgroundColor: nurseTheme.colors.background,
                }}
                resizeMode="cover"
              />
              <Text style={{ fontSize: 13, fontWeight: "700", color: nurseTheme.colors.ink }}>
                {label} · {item.wound_site}
              </Text>
            </TouchableOpacity>
          ) : null
        )}
      </View>

      <Modal visible={zoomed !== null} transparent animationType="fade" onRequestClose={() => setZoomed(null)}>
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(15, 23, 42, 0.85)",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <TouchableOpacity
            accessibilityLabel="Close enlarged photo"
            onPress={() => setZoomed(null)}
            style={{
              alignSelf: "flex-end",
              width: 48,
              height: 48,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X size={26} color="#FFFFFF" />
          </TouchableOpacity>
          {zoomed ? (
            <Image
              source={{
                uri: `${API_BASE_URL}${zoomed.signed_url}`,
                headers: { Authorization: `Bearer ${token}` },
              }}
              style={{ width: "100%", height: 420, borderRadius: 16 }}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
