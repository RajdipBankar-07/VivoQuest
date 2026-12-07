import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import * as Location from "expo-location";
import { MapPin, Navigation, Square } from "lucide-react-native";
import {
  shareVisitLiveLocation,
  shareVisitPinLocation,
  stopVisitLiveLocation,
  Visit,
} from "../../api";
import { AppLang, formatStr, getStr } from "../../i18n";
import { theme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

export function VisitLocationShareCard({
  token,
  visit,
  lang = "en",
  compact = false,
}: {
  token: string;
  visit: Visit;
  lang?: AppLang;
  compact?: boolean;
}) {
  const [pinBusy, setPinBusy] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveActive, setLiveActive] = useState(false);
  const [pinShared, setPinShared] = useState(false);
  const [error, setError] = useState("");
  const watcherRef = useRef<Location.LocationSubscription | null>(null);

  useEffect(() => {
    return () => {
      if (watcherRef.current) {
        watcherRef.current.remove();
        watcherRef.current = null;
      }
    };
  }, []);

  const isTerminal = visit.status === "COMPLETED" || visit.status === "CANCELLED";
  if (isTerminal) return null;

  const isArrangingNurse =
    Boolean(visit.needs_nurse) ||
    Boolean(visit.cover_needed) ||
    visit.status === "UNASSIGNED" ||
    !visit.nurse_name?.trim();

  if (isArrangingNurse) {
    return (
      <View
        style={{
          backgroundColor: theme.colors.infoBg,
          borderColor: theme.colors.infoBorder,
          borderWidth: 1,
          borderRadius: theme.radii.md,
          padding: 12,
          marginTop: compact ? 10 : 0,
        }}
      >
        <Text style={{ fontSize: 13.5, fontWeight: "600", color: theme.colors.infoText, lineHeight: 19 }}>
          {formatStr(lang, "arrangingNurseBanner", { date: formatFriendlyDate(visit.visit_date, lang) })}
        </Text>
      </View>
    );
  }

  const nurseFirstName = visit.nurse_name.trim().split(/\s+/)[0] || "your nurse";

  async function ensurePermission(): Promise<boolean> {
    const existing = await Location.getForegroundPermissionsAsync();
    if (existing.status === "granted") return true;
    const agreed = await new Promise<boolean>((resolve) => {
      Alert.alert(
        getStr(lang, "locationPermissionTitle"),
        getStr(lang, "locationPermissionBody"),
        [
          { text: getStr(lang, "cancel"), style: "cancel", onPress: () => resolve(false) },
          { text: "Continue", onPress: () => resolve(true) },
        ]
      );
    });
    if (!agreed) return false;
    const req = await Location.requestForegroundPermissionsAsync();
    if (req.status !== "granted") {
      setError(getStr(lang, "locationPermissionBody"));
      return false;
    }
    return true;
  }

  async function handleSharePin() {
    if (pinBusy) return;
    setError("");
    const ok = await ensurePermission();
    if (!ok) return;
    setPinBusy(true);
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await shareVisitPinLocation(token, visit.id, {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy ?? null,
      });
      setPinShared(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not share location");
    } finally {
      setPinBusy(false);
    }
  }

  async function handleStopLive() {
    if (liveBusy) return;
    setLiveBusy(true);
    setError("");
    try {
      if (watcherRef.current) {
        watcherRef.current.remove();
        watcherRef.current = null;
      }
      await stopVisitLiveLocation(token, visit.id);
      setLiveActive(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not stop live sharing");
    } finally {
      setLiveBusy(false);
    }
  }

  async function handleToggleLive(nextVal: boolean) {
    if (!nextVal) {
      await handleStopLive();
      return;
    }
    if (liveBusy) return;
    setError("");
    const ok = await ensurePermission();
    if (!ok) return;
    setLiveBusy(true);
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await shareVisitLiveLocation(token, visit.id, {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy ?? null,
      });
      if (watcherRef.current) {
        watcherRef.current.remove();
      }
      watcherRef.current = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 15000,
          distanceInterval: 20,
        },
        (update) => {
          shareVisitLiveLocation(token, visit.id, {
            lat: update.coords.latitude,
            lng: update.coords.longitude,
            accuracy: update.coords.accuracy ?? null,
          }).catch(() => {});
        }
      );
      setLiveActive(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not start live location");
      setLiveActive(false);
    } finally {
      setLiveBusy(false);
    }
  }

  return (
    <View
      style={{
        backgroundColor: theme.colors.card,
        borderRadius: theme.radii.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: compact ? 14 : 16,
        marginTop: compact ? 10 : 0,
        gap: 10,
      }}
    >
      <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary, lineHeight: 18 }}>
        {getStr(lang, "locationConsentNote").replace("{name}", nurseFirstName)}
      </Text>

      {error ? (
        <Text style={{ fontSize: 13, fontWeight: "600", color: theme.colors.dangerText }}>
          {error}
        </Text>
      ) : null}

      {pinShared ? (
        <View
          style={{
            backgroundColor: theme.colors.successBg,
            borderRadius: theme.radii.md,
            padding: 10,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <MapPin size={16} color={theme.colors.successText} />
          <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: theme.colors.successText }}>
            {getStr(lang, "locationSharedPin")}
          </Text>
        </View>
      ) : null}

      <TouchableOpacity
        disabled={pinBusy}
        onPress={handleSharePin}
        style={{
          minHeight: 48,
          borderRadius: theme.radii.md,
          borderWidth: 1,
          borderColor: theme.colors.primary,
          backgroundColor: theme.colors.primaryTint,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          opacity: pinBusy ? 0.65 : 1,
        }}
      >
        {pinBusy ? (
          <ActivityIndicator size="small" color={theme.colors.primary} />
        ) : (
          <Navigation size={16} color={theme.colors.primary} />
        )}
        <Text style={{ fontSize: 14.5, fontWeight: "700", color: theme.colors.primaryDark }}>
          {getStr(lang, "shareLocationWithNurse")}
        </Text>
      </TouchableOpacity>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingTop: 4,
        }}
      >
        <Text style={{ flex: 1, fontSize: 13.5, fontWeight: "600", color: theme.colors.textPrimary }}>
          {getStr(lang, "shareLiveLocationToggle")}
        </Text>
        <Switch
          disabled={liveBusy}
          value={liveActive}
          onValueChange={handleToggleLive}
          trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
          thumbColor="#FFFFFF"
        />
      </View>

      {liveActive ? (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.colors.successText }}>
            {getStr(lang, "locationSharingLiveActive")}
          </Text>
          <TouchableOpacity
            disabled={liveBusy}
            onPress={handleStopLive}
            style={{
              minHeight: 48,
              borderRadius: theme.radii.md,
              backgroundColor: theme.colors.dangerBg,
              borderWidth: 1,
              borderColor: theme.colors.dangerBorder,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              opacity: liveBusy ? 0.65 : 1,
            }}
          >
            {liveBusy ? (
              <ActivityIndicator size="small" color={theme.colors.dangerText} />
            ) : (
              <Square size={15} color={theme.colors.dangerText} />
            )}
            <Text style={{ fontSize: 14.5, fontWeight: "700", color: theme.colors.dangerText }}>
              {getStr(lang, "stopSharingLocation")}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
