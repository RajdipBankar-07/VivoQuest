import React from "react";
import { Linking, Text, TouchableOpacity, View } from "react-native";
import Svg, { Circle, Line, Rect } from "react-native-svg";
import { PatientMessageItem } from "../api";

function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function openCoordinatesInMaps(lat: number, lng: number) {
  const url = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  Linking.openURL(url).catch(() => {});
}

export function ChatLocationCard({
  message,
  isMine,
  onStopSharing,
  stopping = false,
}: {
  message: PatientMessageItem;
  isMine: boolean;
  onStopSharing?: (messageId: number) => void;
  stopping?: boolean;
}) {
  const lat = message.lat;
  const lng = message.lng;
  const hasCoords = lat !== null && lat !== undefined && lng !== null && lng !== undefined;
  const isLive = message.message_type === "LIVE_LOCATION";
  const isExpired =
    Boolean(message.live_expires_at) && new Date(message.live_expires_at as string).getTime() <= Date.now();
  const isActiveLive = isLive && Boolean(message.live_is_active) && !isExpired;

  // Slight visual offset for marker when live coords update so nurse sees it move
  const markerDx = hasCoords && isLive ? ((Math.round((lat as number) * 10000) % 11) - 5) * 2.2 : 0;
  const markerDy = hasCoords && isLive ? ((Math.round((lng as number) * 10000) % 9) - 4) * 2.0 : 0;

  return (
    <View
      style={{
        width: 246,
        backgroundColor: "#FFFFFF",
        borderRadius: 16,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: "#E3DBFF",
      }}
    >
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={!hasCoords}
        onPress={() => {
          if (hasCoords) openCoordinatesInMaps(lat as number, lng as number);
        }}
      >
        {/* Stylized Map Preview */}
        <View style={{ height: 112, backgroundColor: "#EBE6FA", overflow: "hidden" }}>
          <Svg width="100%" height="112" viewBox="0 0 246 112">
            <Rect x="0" y="0" width="246" height="112" fill="#EBE6FA" />
            <Line x1="0" y1="36" x2="246" y2="54" stroke="#FFFFFF" strokeWidth="7" />
            <Line x1="54" y1="0" x2="32" y2="112" stroke="#FFFFFF" strokeWidth="6" />
            <Line x1="168" y1="0" x2="196" y2="112" stroke="#FFFFFF" strokeWidth="8" />
            <Line x1="90" y1="112" x2="246" y2="26" stroke="#FFFFFF" strokeWidth="5" />
            <Circle
              cx={123 + markerDx}
              cy={56 + markerDy}
              r="20"
              fill={isActiveLive ? "rgba(22, 163, 74, 0.2)" : "rgba(91, 51, 214, 0.18)"}
            />
            <Circle
              cx={123 + markerDx}
              cy={56 + markerDy}
              r="9"
              fill={isActiveLive ? "#16A34A" : "#5B33D6"}
              stroke="#FFFFFF"
              strokeWidth="2.5"
            />
          </Svg>
        </View>

        <View style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 2 }}>
          {isLive ? (
            <>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: isActiveLive ? "#16A34A" : "#6B7280",
                  }}
                />
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>
                  {isActiveLive ? "Live location" : "Live location ended"}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: "#5B5478" }}>
                {isActiveLive
                  ? `Until ${formatTimeShort(message.live_expires_at)}${
                      message.live_duration_label ? ` · ${message.live_duration_label}` : ""
                    }`
                  : hasCoords
                    ? "Last known position · Tap to open in Maps"
                    : "Ended"}
              </Text>
            </>
          ) : (
            <>
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#1E1540" }}>
                Current location
              </Text>
              <Text style={{ fontSize: 12, color: "#5B5478" }}>
                Opens in Google Maps
              </Text>
            </>
          )}
        </View>
      </TouchableOpacity>

      {isActiveLive && isMine && onStopSharing ? (
        <TouchableOpacity
          disabled={stopping}
          onPress={() => onStopSharing(message.id)}
          style={{
            borderTopWidth: 1,
            borderTopColor: "#EFEAF8",
            paddingVertical: 10,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#B3261E" }}>
            {stopping ? "Stopping..." : "Stop sharing"}
          </Text>
        </TouchableOpacity>
      ) : null}

      {!isMine && hasCoords ? (
        <TouchableOpacity
          onPress={() => openCoordinatesInMaps(lat as number, lng as number)}
          style={{
            borderTopWidth: 1,
            borderTopColor: "#EFEAF8",
            paddingVertical: 9,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#F8F6FF",
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "700", color: "#5B33D6" }}>
            Open in Maps
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
