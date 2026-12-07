import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Text, TouchableOpacity, View } from "react-native";
import { Clock, MapPin, MessageSquare, Phone, ShieldAlert } from "lucide-react-native";
import {
  acceptCoverRequest,
  CoverRequestItem,
  declineCoverRequest,
  fetchIncomingCoverRequests,
} from "../../api";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";

function formatRemaining(expiresAtIso: string): string {
  const ms = Date.parse(expiresAtIso) - Date.now();
  if (Number.isNaN(ms) || ms <= 0) return "00:00";
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function IncomingCoverRequestsCard({
  token,
  lang = "en",
  refreshKey = 0,
  onAccepted,
  onOpenNurseChat,
}: {
  token: string;
  lang?: AppLang;
  refreshKey?: number;
  onAccepted?: () => void;
  onOpenNurseChat?: (
    otherNurseId: number,
    coverRequestId?: number | null,
    visitId?: number | null,
    otherNurseName?: string | null,
    visitDate?: string | null
  ) => Promise<void> | void;
}) {
  const [requests, setRequests] = useState<CoverRequestItem[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const list = await fetchIncomingCoverRequests(token);
      setRequests(list);
    } catch {
      // silent background fetch
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (requests.length === 0) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [requests.length]);

  if (requests.length === 0) return null;

  async function handleAccept(req: CoverRequestItem) {
    if (busyKey) return;
    setError("");
    setBusyKey(`accept_${req.id}`);
    try {
      await acceptCoverRequest(token, req.id);
      setRequests((prev) => prev.filter((x) => x.id !== req.id));
      onAccepted?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not accept cover request");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDecline(req: CoverRequestItem) {
    if (busyKey) return;
    setError("");
    setBusyKey(`decline_${req.id}`);
    try {
      await declineCoverRequest(token, req.id);
      setRequests((prev) => prev.filter((x) => x.id !== req.id));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not decline cover request");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMessageRequester(req: CoverRequestItem) {
    if (busyKey || !req.from_nurse || !onOpenNurseChat) return;
    setError("");
    setBusyKey(`msg_${req.id}`);
    try {
      await onOpenNurseChat(
        req.from_nurse,
        req.id,
        req.visit_id,
        req.requester_name ?? null,
        req.visit_date ?? null
      );
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not open chat");
    } finally {
      setBusyKey(null);
    }
  }

  function handleCallRequester(phone: string) {
    Linking.openURL(`tel:${phone}`).catch(() => {
      setError("Could not open phone dialer on this device.");
    });
  }

  return (
    <View style={{ marginBottom: 14, gap: 10 }}>
      {error ? (
        <View
          style={{
            backgroundColor: nurseTheme.colors.badBg,
            borderRadius: 12,
            padding: 12,
          }}
        >
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: nurseTheme.colors.badText }}>
            {error}
          </Text>
        </View>
      ) : null}

      {requests.map((req) => {
        const remaining = formatRemaining(req.expires_at);
        const acceptBusy = busyKey === `accept_${req.id}`;
        const declineBusy = busyKey === `decline_${req.id}`;
        return (
          <View
            key={req.id}
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1.5,
              borderColor: nurseTheme.colors.primary,
              padding: 16,
              gap: 10,
              ...nurseTheme.shadow.card,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <ShieldAlert size={16} color={nurseTheme.colors.primary} />
                <Text
                  style={{
                    fontSize: 13.5,
                    fontFamily: getNurseFont(lang, "bold"),
                    fontWeight: "700",
                    color: nurseTheme.colors.primary,
                    textTransform: "uppercase",
                  }}
                >
                  {getNurseStr(lang, "coverRequestTitle")}
                </Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Clock size={13} color={nurseTheme.colors.warnText} />
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.warnText }}>
                  {getNurseStr(lang, "expiresIn", { time: remaining })}
                </Text>
              </View>
            </View>

            <Text style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink }}>
              {req.requester_name
                ? getNurseStr(lang, "askingYouToCover", { name: req.requester_name })
                : getNurseStr(lang, "colleagueAskingToCover")}
            </Text>

            <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
              {req.visit_date ? formatFriendlyDate(req.visit_date, lang) : ""} · {req.visit_time}
              {req.duration_minutes ? ` (${req.duration_minutes} min)` : ""}
            </Text>

            {req.area ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <MapPin size={15} color={nurseTheme.colors.muted} />
                <Text style={{ fontSize: 14, fontWeight: "600", color: nurseTheme.colors.muted }}>
                  {req.area}
                </Text>
              </View>
            ) : null}

            {req.care_type && req.care_type.length > 0 ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {req.care_type.map((tag) => (
                  <View
                    key={tag}
                    style={{
                      backgroundColor: nurseTheme.colors.lavender,
                      borderRadius: 999,
                      paddingHorizontal: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {tag}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {req.requester_phone || (req.from_nurse && onOpenNurseChat) ? (
              <View style={{ flexDirection: "row", gap: 8 }}>
                {req.requester_phone ? (
                  <TouchableOpacity
                    disabled={busyKey !== null}
                    onPress={() => handleCallRequester(req.requester_phone!)}
                    accessibilityLabel={`${getNurseStr(lang, "callBtn")} ${req.requester_name || ""}`}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      borderRadius: nurseTheme.radii.control,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      backgroundColor: nurseTheme.colors.surface,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      opacity: busyKey !== null ? 0.6 : 1,
                    }}
                  >
                    <Phone size={16} color={nurseTheme.colors.primary} />
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {getNurseStr(lang, "callBtn")}
                    </Text>
                  </TouchableOpacity>
                ) : null}

                {req.from_nurse && onOpenNurseChat ? (
                  <TouchableOpacity
                    disabled={busyKey !== null}
                    onPress={() => handleMessageRequester(req)}
                    accessibilityLabel={`${getNurseStr(lang, "messageBtn")} ${req.requester_name || ""}`}
                    style={{
                      flex: 1,
                      minHeight: 48,
                      borderRadius: nurseTheme.radii.control,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      backgroundColor: nurseTheme.colors.surface,
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                      opacity: busyKey !== null ? 0.6 : 1,
                    }}
                  >
                    {busyKey === `msg_${req.id}` ? (
                      <ActivityIndicator size="small" color={nurseTheme.colors.primary} />
                    ) : (
                      <MessageSquare size={16} color={nurseTheme.colors.primary} />
                    )}
                    <Text style={{ fontSize: 14.5, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {getNurseStr(lang, "messageBtn")}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 2 }}>
              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => handleDecline(req)}
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: nurseTheme.radii.control,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  backgroundColor: nurseTheme.colors.surface,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  opacity: busyKey !== null ? 0.6 : 1,
                }}
              >
                {declineBusy ? (
                  <ActivityIndicator size="small" color={nurseTheme.colors.ink} />
                ) : null}
                <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  {getNurseStr(lang, "decline")}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                disabled={busyKey !== null}
                onPress={() => handleAccept(req)}
                style={{
                  flex: 1,
                  minHeight: 48,
                  borderRadius: nurseTheme.radii.control,
                  backgroundColor: nurseTheme.colors.primary,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  opacity: busyKey !== null ? 0.6 : 1,
                }}
              >
                {acceptBusy ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                  {getNurseStr(lang, "accept")}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
}
