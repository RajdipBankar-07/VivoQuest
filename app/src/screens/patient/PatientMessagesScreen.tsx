import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as Location from "expo-location";
import { ArrowLeft, Lock, MapPin, MessageCircle, MoreVertical, Navigation, Send, Shield } from "lucide-react-native";
import {
  clearChatMessages,
  deleteChatMessages,
  editChatMessage,
  fetchMessages,
  MessagesThreadResponse,
  PatientMessageItem,
  sendMessage,
  stopChatLiveLocation,
  updateChatLiveLocation,
} from "../../api";
import { API_BASE_URL } from "../../config";
import { ChatLocationCard } from "../../components/ChatLocationCard";
import {
  ChatConfirmDialog,
  ChatDeleteActionSheet,
  ChatEditModal,
  ChatHeaderMenuModal,
  ChatSelectionBar,
  copyTextSafely,
  getChatDeleteStrings,
  isMessageDeletableForEveryone,
  isMessageEditable,
} from "../../components/ChatDeleteModals";
import { getPatientHeaderTopPad } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { AppLang } from "../../i18n";
import { theme } from "../../theme";
import {
  startBackgroundLiveLocationTask,
  stopBackgroundLiveLocationTask,
} from "../../utils/liveLocationTask";
import { getLocationWithFallback, runLocationDiagnostics } from "../../utils/getLocationWithFallback";
import { BUILD_LABEL, logWarn } from "../../utils/logger";

type ShareMode = "current" | "live";
type LiveDurationKey = "1h" | "2h" | "day";

function getInitials(name: string): string {
  return (
    (name || "N")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || "")
      .join("") || "N"
  );
}

function formatTimeLeft(expiresIso: string | null | undefined): string {
  if (!expiresIso) return "";
  const ms = new Date(expiresIso).getTime() - Date.now();
  if (ms <= 0) return "0 min";
  const mins = Math.ceil(ms / 60000);
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return rem > 0 ? `${hrs} hr ${rem} min` : `${hrs} ${hrs === 1 ? "hour" : "hours"}`;
  }
  return `${mins} min`;
}

function formatClock(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function PatientMessagesScreen({
  token,
  patientName: _patientName,
  lang: _lang = "en",
  topInset,
  onBack,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  topInset?: number;
  onBack: () => void;
}) {
  const [thread, setThread] = useState<MessagesThreadResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  // Share location bottom sheet state
  const [shareSheetOpen, setShareSheetOpen] = useState(false);
  const [shareMode, setShareMode] = useState<ShareMode>("live");
  const [liveDuration, setLiveDuration] = useState<LiveDurationKey>("1h");
  const [shareBusy, setShareBusy] = useState(false);
  const [shareStatusText, setShareStatusText] = useState("");
  const [shareError, setShareError] = useState("");
  const [shareCanOpenSettings, setShareCanOpenSettings] = useState(false);
  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [stoppingId, setStoppingId] = useState<number | null>(null);
  const [, setTick] = useState(0);

  // Temporary Location Diagnostics panel (long-press 📍)
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagBusy, setDiagBusy] = useState(false);
  const [diagText, setDiagText] = useState("");

  // WhatsApp-style Delete & Clear Chat state
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [confirmScope, setConfirmScope] = useState<"for_me" | "for_everyone" | "clear" | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const delStr = getChatDeleteStrings(_lang);

  const liveTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        setThread(await fetchMessages(token));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load messages");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const activeLiveMessage: PatientMessageItem | null =
    (thread?.messages || []).find((m) => {
      if (m.message_type !== "LIVE_LOCATION" || !m.live_is_active || !m.is_mine) return false;
      if (m.live_expires_at && new Date(m.live_expires_at).getTime() <= Date.now()) return false;
      return true;
    }) || null;

  const scrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);

  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 80);
    });
    return () => sub.remove();
  }, []);

  // Foreground 12s updates while live share is active
  useEffect(() => {
    if (liveTimerRef.current) {
      clearInterval(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (!activeLiveMessage) {
      stopBackgroundLiveLocationTask().catch(() => {});
      return;
    }

    const msgId = activeLiveMessage.id;
    const expiresMs = activeLiveMessage.live_expires_at
      ? new Date(activeLiveMessage.live_expires_at).getTime()
      : Date.now() + 60 * 60 * 1000;

    liveTimerRef.current = setInterval(async () => {
      setTick((t) => t + 1);
      if (Date.now() >= expiresMs) {
        try {
          const stopped = await stopChatLiveLocation(token, msgId);
          setThread((prev) =>
            prev ? { ...prev, messages: prev.messages.map((m) => (m.id === msgId ? stopped : m)) } : prev
          );
        } catch {
          // ignore
        }
        await stopBackgroundLiveLocationTask().catch(() => {});
        return;
      }
      try {
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const updated = await updateChatLiveLocation(token, msgId, pos.coords.latitude, pos.coords.longitude);
        setThread((prev) =>
          prev ? { ...prev, messages: prev.messages.map((m) => (m.id === msgId ? updated : m)) } : prev
        );
      } catch {
        // ignore transient GPS failure during interval
      }
    }, 12000);

    return () => {
      if (liveTimerRef.current) {
        clearInterval(liveTimerRef.current);
        liveTimerRef.current = null;
      }
    };
  }, [activeLiveMessage?.id, activeLiveMessage?.live_expires_at, token]);

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending || !thread?.assigned_nurse) return;
    setSending(true);
    setError("");
    try {
      const created = await sendMessage(token, text);
      setDraft("");
      setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, created] } : prev));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  async function sendWithRetry(
    coords: { lat: number; lng: number },
    mode: ShareMode,
    durKey: LiveDurationKey
  ) {
    let lastUploadErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        if (mode === "current") {
          const created = await sendMessage(token, "Current location", undefined, {
            message_type: "LOCATION",
            lat: coords.lat,
            lng: coords.lng,
          });
          setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, created] } : prev));
          return;
        }

        let durationMinutes = 60;
        let durationLabel = "1 hour";
        let liveExpiresIso: string | undefined;
        if (durKey === "2h") {
          durationMinutes = 120;
          durationLabel = "2 hours";
        } else if (durKey === "day") {
          const endOfDay = new Date();
          endOfDay.setHours(23, 59, 0, 0);
          durationMinutes = Math.max(1, Math.ceil((endOfDay.getTime() - Date.now()) / 60000));
          durationLabel = "Whole day";
          liveExpiresIso = endOfDay.toISOString();
        }

        const created = await sendMessage(token, "Live location", undefined, {
          message_type: "LIVE_LOCATION",
          lat: coords.lat,
          lng: coords.lng,
          duration_minutes: durationMinutes,
          duration_label: durationLabel,
          live_expires_at: liveExpiresIso,
        });
        setThread((prev) => (prev ? { ...prev, messages: [...prev.messages, created] } : prev));
        if (created.live_expires_at) {
          await startBackgroundLiveLocationTask({
            token,
            messageId: created.id,
            expiresAtIso: created.live_expires_at,
          });
        }
        return;
      } catch (e) {
        lastUploadErr = e;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        }
      }
    }
    throw lastUploadErr;
  }

  async function handleConfirmShareLocation() {
    if (shareBusy || !thread?.assigned_nurse) return;
    setShareError("");
    setShareCanOpenSettings(false);
    setShareBusy(true);
    try {
      let coords = pendingCoords;
      if (!coords) {
        setShareStatusText("Getting your location...");
        const locRes = await getLocationWithFallback();
        if (!locRes.ok) {
          setShareError(locRes.message);
          setShareCanOpenSettings(locRes.canOpenSettings);
          return;
        }
        coords = { lat: locRes.lat, lng: locRes.lng };
        setPendingCoords(coords);
      }

      if (shareMode === "live" && Platform.OS !== "web") {
        try {
          const bg = await Location.getBackgroundPermissionsAsync();
          if (bg.status !== "granted") {
            const okBg = await new Promise<boolean>((resolve) => {
              Alert.alert(
                "Share live location in background",
                "VivoQuest uses background location only while your live share is active so your nurse can see updates even if your phone is locked.",
                [
                  { text: "Not now", style: "cancel", onPress: () => resolve(false) },
                  { text: "Allow", onPress: () => resolve(true) },
                ]
              );
            });
            if (okBg) {
              await Location.requestBackgroundPermissionsAsync().catch(() => {});
            }
          }
        } catch {
          // ignore on Expo Go / unsupported platforms
        }
      }

      setShareStatusText("Sending...");
      await sendWithRetry(coords, shareMode, liveDuration);
      setPendingCoords(null);
      setShareSheetOpen(false);
    } catch (uploadErr) {
      logWarn("LocationShare", "Upload failed:", uploadErr);
      setShareError("Could not send. Check your internet and try again.");
      setShareCanOpenSettings(false);
    } finally {
      setShareBusy(false);
      setShareStatusText("");
    }
  }

  async function handleStopLive(messageId: number) {
    if (stoppingId !== null) return;
    setStoppingId(messageId);
    try {
      const stopped = await stopChatLiveLocation(token, messageId);
      setThread((prev) =>
        prev ? { ...prev, messages: prev.messages.map((m) => (m.id === messageId ? stopped : m)) } : prev
      );
      await stopBackgroundLiveLocationTask().catch(() => {});
    } catch {
      // keep UI safe without red error box
    } finally {
      setStoppingId(null);
    }
  }

  async function handleRunLocationDiagnostics() {
    setDiagOpen(true);
    setDiagBusy(true);
    setDiagText(`Running diagnostics...\n${BUILD_LABEL}\nAPI URL: ${API_BASE_URL}`);
    try {
      const report = await runLocationDiagnostics();
      let apiStepText = "";
      try {
        if (report.coords) {
          const res = await fetch(`${API_BASE_URL}/messages`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              body: "Current location",
              message_type: "LOCATION",
              lat: report.coords.lat,
              lng: report.coords.lng,
            }),
          });
          const bodyText = await res.text();
          apiStepText = `5) Send/save to API (POST /messages): HTTP ${res.status}\n   Response: ${bodyText.slice(0, 300)}`;
        } else {
          const res = await fetch(`${API_BASE_URL}/messages`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const bodyText = await res.text();
          apiStepText = `5) Send/save to API: skipped POST (no GPS coords). GET /messages -> HTTP ${res.status}\n   Response: ${bodyText.slice(0, 200)}`;
        }
      } catch (apiErr) {
        apiStepText = `5) Send/save to API: FAILED (${apiErr instanceof Error ? apiErr.message : String(apiErr)})`;
      }

      const lines = [
        `Build: ${BUILD_LABEL}`,
        `Platform: ${report.platform}`,
        `Location services: ${report.servicesEnabled}`,
        `Foreground permission: ${report.foregroundPermission}`,
        `Precise location: ${report.preciseLocation}`,
        `API URL: ${API_BASE_URL}`,
        `Logged-in patient_id: ${thread?.patient_id ?? "unknown"}`,
        `Assigned nurse_id: ${thread?.assigned_nurse?.id ?? "none"} (${thread?.assigned_nurse?.full_name ?? "-"})`,
        "",
        "--- STEPS ---",
        ...report.steps.map((s) => `${s.step}: ${s.ok ? "OK" : "FAIL"} -> ${s.detail}`),
        apiStepText,
      ];
      setDiagText(lines.join("\n"));
    } catch (err) {
      setDiagText(
        `Diagnostics error (${BUILD_LABEL}): ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setDiagBusy(false);
    }
  }

  const nurseName = thread?.assigned_nurse?.full_name || "Care Circle";
  const membersSummary =
    thread?.members && thread.members.length > 0
      ? `Care Circle: ${thread.members.map((m) => m.full_name).join(", ")}`
      : "Assigned Home Nurse";
  const selectedMessages = (thread?.messages || []).filter((m) => selectedIds.includes(m.id));
  const canDeleteSelectedForEveryone =
    selectedMessages.length > 0 && selectedMessages.every(isMessageDeletableForEveryone);
  const canEditSelected =
    selectedMessages.length === 1 && isMessageEditable(selectedMessages[0]);
  const [editTarget, setEditTarget] = useState<PatientMessageItem | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const canCopySelected =
    selectedMessages.length === 1 &&
    !selectedMessages[0].deleted_for_everyone &&
    (!selectedMessages[0].message_type || selectedMessages[0].message_type === "TEXT");

  function toggleSelectMessage(id: number) {
    setSelectedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      if (next.length === 0) setMultiSelectMode(false);
      return next;
    });
  }

  async function handleConfirmDeleteOrClear() {
    if (!confirmScope || deleteBusy) return;
    setDeleteBusy(true);
    try {
      if (confirmScope === "clear") {
        await clearChatMessages(token);
        setThread((prev) => (prev ? { ...prev, messages: [] } : prev));
        setSelectedIds([]);
        setMultiSelectMode(false);
      } else {
        await deleteChatMessages(token, selectedIds, confirmScope);
        if (confirmScope === "for_me") {
          const rm = new Set(selectedIds);
          setThread((prev) =>
            prev ? { ...prev, messages: prev.messages.filter((m) => !rm.has(m.id)) } : prev
          );
        } else {
          const upd = new Set(selectedIds);
          setThread((prev) =>
            prev
              ? {
                  ...prev,
                  messages: prev.messages.map((m) =>
                    upd.has(m.id)
                      ? {
                          ...m,
                          deleted_for_everyone: true,
                          body: delStr.deletedPlaceholder,
                          message_type: "TEXT",
                          live_is_active: false,
                        }
                      : m
                  ),
                }
              : prev
          );
          if (selectedMessages.some((m) => m.live_is_active)) {
            await stopBackgroundLiveLocationTask().catch(() => {});
          }
        }
        setSelectedIds([]);
        setMultiSelectMode(false);
      }
      setConfirmScope(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete action");
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: "#F4F1FF" }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* Clean Header matching mockup */}
      <View
        style={{
          backgroundColor: "#3F1FA8",
          paddingTop: getPatientHeaderTopPad(topInset),
          paddingBottom: 12,
          paddingHorizontal: 14,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <TouchableOpacity
          accessibilityLabel="Back"
          onPress={onBack}
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            backgroundColor: "rgba(255,255,255,0.16)",
            borderWidth: 1,
            borderColor: "rgba(255,255,255,0.18)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ArrowLeft size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: "rgba(255,255,255,0.22)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "800", color: "#FFFFFF" }}>{getInitials(nurseName)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ fontSize: 17, fontWeight: "800", color: "#FFFFFF" }}>
            {thread?.members && thread.members.length > 0 ? "Care Circle Chat" : thread?.assigned_nurse ? nurseName : "Care Team Messages"}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 12.5, color: "rgba(255,255,255,0.82)" }}>{membersSummary}</Text>
        </View>
        {thread?.assigned_nurse ? (
          <TouchableOpacity
            accessibilityLabel="Chat options"
            onPress={() => setHeaderMenuOpen(true)}
            style={{
              width: 48,
              height: 48,
              borderRadius: 16,
              backgroundColor: "rgba(255,255,255,0.16)",
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.18)",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <MoreVertical size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}
      </View>

      {multiSelectMode ? (
        <ChatSelectionBar
          count={selectedIds.length}
          lang={_lang}
          onDeletePress={() => setActionSheetOpen(true)}
          onCancelPress={() => {
            setMultiSelectMode(false);
            setSelectedIds([]);
          }}
        />
      ) : null}

      {/* Active Live Location Banner */}
      {activeLiveMessage ? (
        <View
          style={{
            marginHorizontal: 14,
            marginTop: 10,
            backgroundColor: "#E6F6EC",
            borderRadius: 16,
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: "#16A34A" }} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#14693A" }}>
              Sharing live location with {nurseName}
            </Text>
            <Text style={{ fontSize: 12, color: "#166534", marginTop: 1 }}>
              Ends in {formatTimeLeft(activeLiveMessage.live_expires_at)} ·{" "}
              {formatClock(activeLiveMessage.live_expires_at)}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityLabel="Stop sharing live location"
            disabled={stoppingId === activeLiveMessage.id}
            onPress={() => handleStopLive(activeLiveMessage.id)}
            style={{
              backgroundColor: "#FFFFFF",
              borderWidth: 1,
              borderColor: "#86EFAC",
              borderRadius: 10,
              paddingHorizontal: 14,
              paddingVertical: 7,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "700", color: "#14693A" }}>Stop</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View
          style={{
            marginHorizontal: 14,
            marginTop: 10,
            backgroundColor: "#EDE7FF",
            borderRadius: 14,
            padding: 10,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Shield size={16} color="#3F1FA8" />
          <Text style={{ fontSize: 12, fontWeight: "600", color: "#3F1FA8", flex: 1 }}>
            For non-urgent care questions with your assigned nurse. In an emergency, contact your hospital or local emergency services immediately.
          </Text>
        </View>
      )}

      <ScrollView
        ref={scrollRef}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 20, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

        {thread?.join_notices && thread.join_notices.length > 0 ? (
          <View
            style={{
              backgroundColor: "#EDE7FF",
              borderColor: "#D1C4F9",
              borderWidth: 1,
              borderRadius: 12,
              padding: 10,
              marginBottom: 10,
              gap: 4,
            }}
          >
            {thread.join_notices.map((notice, idx) => (
              <Text key={idx} style={{ fontSize: 12.5, fontWeight: "700", color: "#3F1FA8" }}>
                {notice}
              </Text>
            ))}
          </View>
        ) : null}

        {loading ? (
          <LoadingState count={3} />
        ) : !thread?.assigned_nurse ? (
          <EmptyState
            icon={<MessageCircle size={26} color={theme.colors.primary} />}
            title="No nurse assigned yet"
            description="Once a home-care nurse is assigned to your care plan, you can message them directly here."
          />
        ) : thread.messages.length === 0 ? (
          <EmptyState
            icon={<MessageCircle size={26} color={theme.colors.primary} />}
            title={`Message ${nurseName}`}
            description="Ask non-urgent questions about your upcoming home visit or share your location."
          />
        ) : (
          thread.messages.map((m) => {
            const isLoc =
              !m.deleted_for_everyone &&
              (m.message_type === "LOCATION" || m.message_type === "LIVE_LOCATION");
            const isSelected = selectedIds.includes(m.id);
            return (
              <TouchableOpacity
                key={m.id}
                activeOpacity={0.85}
                onLongPress={() => {
                  if (!multiSelectMode) {
                    setSelectedIds([m.id]);
                    setActionSheetOpen(true);
                  } else {
                    toggleSelectMessage(m.id);
                  }
                }}
                onPress={() => {
                  if (multiSelectMode) toggleSelectMessage(m.id);
                }}
                style={{
                  alignSelf: m.is_mine ? "flex-end" : "flex-start",
                  maxWidth: "82%",
                  marginBottom: 12,
                  borderRadius: 18,
                  padding: isSelected ? 4 : 0,
                  backgroundColor: isSelected ? "#EDE7FF" : "transparent",
                }}
              >
                {m.deleted_for_everyone ? (
                  <View
                    style={{
                      backgroundColor: "#F8F7FC",
                      borderRadius: 16,
                      borderWidth: 1,
                      borderColor: "#E5E7EB",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontStyle: "italic", color: "#7C7694" }}>
                      {delStr.deletedPlaceholder}
                    </Text>
                  </View>
                ) : isLoc ? (
                  <ChatLocationCard
                    message={m}
                    isMine={m.is_mine}
                    onStopSharing={handleStopLive}
                    stopping={stoppingId === m.id}
                  />
                ) : (
                  <View
                    style={{
                      backgroundColor: m.is_mine ? "#5B33D6" : "#FFFFFF",
                      borderRadius: 16,
                      borderWidth: m.is_mine ? 0 : 1,
                      borderColor: "#E5E7EB",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    {!m.is_mine && m.sender_name ? (
                      <Text style={{ fontSize: 11.5, fontWeight: "800", color: "#5B33D6", marginBottom: 3 }}>
                        {m.sender_name}
                        {m.sender_role ? ` · ${m.sender_role.toUpperCase()}` : ""}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 14.5, color: m.is_mine ? "#FFFFFF" : "#1E1540", lineHeight: 20 }}>
                      {m.body}
                    </Text>
                  </View>
                )}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: m.is_mine ? "flex-end" : "flex-start",
                    gap: 6,
                    marginTop: 4,
                  }}
                >
                  <Text style={{ fontSize: 11.5, color: "#5B5478" }}>
                    {m.is_edited ? `${delStr.editedLabel} · ` : ""}
                    {formatClock(m.created_at)}
                    {m.is_mine ? (m.is_read ? " · Read" : " · Delivered") : ""}
                  </Text>
                  {!multiSelectMode ? (
                    <TouchableOpacity
                      accessibilityLabel="Message options"
                      onPress={() => {
                        setSelectedIds([m.id]);
                        setActionSheetOpen(true);
                      }}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <MoreVertical size={14} color="#7C7694" />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Bottom Input Bar */}
      {thread?.assigned_nurse ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            backgroundColor: "#FFFFFF",
            borderTopWidth: 1,
            borderTopColor: "#EFEAF8",
          }}
        >
          <TouchableOpacity
            accessibilityLabel="Share location"
            onPress={() => {
              setShareError("");
              setShareCanOpenSettings(false);
              setPendingCoords(null);
              setShareSheetOpen(true);
            }}
            onLongPress={handleRunLocationDiagnostics}
            delayLongPress={450}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: "#EDE7FF",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <MapPin size={20} color="#5B33D6" />
          </TouchableOpacity>
          <TextInput
            accessibilityLabel={`Message ${nurseName}`}
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message ${nurseName}...`}
            placeholderTextColor="#9CA3AF"
            style={{
              flex: 1,
              minHeight: 44,
              maxHeight: 100,
              borderRadius: 22,
              backgroundColor: "#F4F1FF",
              paddingHorizontal: 16,
              paddingVertical: 10,
              fontSize: 15,
              color: "#1E1540",
            }}
          />
          <TouchableOpacity
            accessibilityLabel="Send message"
            disabled={sending || !draft.trim()}
            onPress={handleSend}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              backgroundColor: "#5B33D6",
              alignItems: "center",
              justifyContent: "center",
              opacity: sending || !draft.trim() ? 0.5 : 1,
            }}
          >
            {sending ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Send size={18} color="#FFFFFF" />}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Share Location Bottom Sheet */}
      <Modal
        visible={shareSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setShareSheetOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" }}>
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 20,
              gap: 14,
            }}
          >
            <View style={{ alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "#DDD3FA" }} />
            <View>
              <Text style={{ fontSize: 19, fontWeight: "800", color: "#1E1540" }}>Share location</Text>
              <Text style={{ fontSize: 13.5, color: "#5B5478", marginTop: 2 }}>with {nurseName}</Text>
            </View>

            {/* Option 1: Send current location */}
            <TouchableOpacity
              onPress={() => {
                setShareMode("current");
                setShareError("");
              }}
              style={{
                borderRadius: 18,
                borderWidth: shareMode === "current" ? 1.8 : 1,
                borderColor: shareMode === "current" ? "#5B33D6" : "#E5E7EB",
                padding: 14,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
              }}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  backgroundColor: shareMode === "current" ? "#5B33D6" : "#EDE7FF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <MapPin size={20} color={shareMode === "current" ? "#FFFFFF" : "#5B33D6"} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>Send current location</Text>
                <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                  Sends where you are right now, one time.
                </Text>
              </View>
              <View
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  borderWidth: shareMode === "current" ? 6 : 1.5,
                  borderColor: shareMode === "current" ? "#5B33D6" : "#CBD5E1",
                }}
              />
            </TouchableOpacity>

            {/* Option 2: Share live location */}
            <TouchableOpacity
              onPress={() => {
                setShareMode("live");
                setShareError("");
              }}
              style={{
                borderRadius: 18,
                borderWidth: shareMode === "live" ? 1.8 : 1,
                borderColor: shareMode === "live" ? "#5B33D6" : "#E5E7EB",
                padding: 14,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 12,
                    backgroundColor: shareMode === "live" ? "#5B33D6" : "#EDE7FF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Navigation size={20} color={shareMode === "live" ? "#FFFFFF" : "#5B33D6"} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#1E1540" }}>Share live location</Text>
                  <Text style={{ fontSize: 12.5, color: "#5B5478", marginTop: 2 }}>
                    {nurseName} can see where you are as you move.
                  </Text>
                </View>
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    borderWidth: shareMode === "live" ? 6 : 1.5,
                    borderColor: shareMode === "live" ? "#5B33D6" : "#CBD5E1",
                  }}
                />
              </View>

              {shareMode === "live" ? (
                <>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {(
                      [
                        { key: "1h", label: "1 hour" },
                        { key: "2h", label: "2 hours" },
                        { key: "day", label: "Whole day" },
                      ] as const
                    ).map((opt) => {
                      const active = liveDuration === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => setLiveDuration(opt.key)}
                          style={{
                            flex: 1,
                            paddingVertical: 9,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: active ? "#5B33D6" : "#E5E7EB",
                            backgroundColor: active ? "#5B33D6" : "#FFFFFF",
                            alignItems: "center",
                          }}
                        >
                          <Text style={{ fontSize: 13, fontWeight: "700", color: active ? "#FFFFFF" : "#1E1540" }}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={{ fontSize: 11.5, color: "#5B5478" }}>
                    Whole day = until 11:59 PM today. You can stop any time.
                  </Text>
                </>
              ) : null}
            </TouchableOpacity>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Lock size={14} color="#5B5478" />
              <Text style={{ fontSize: 12.5, color: "#5B5478", flex: 1 }}>
                Only {nurseName} can see it. It stops automatically. VivoQuest uses your location only so your assigned nurse can see where you are.
              </Text>
            </View>

            {shareError ? (
              <View style={{ backgroundColor: "#FFF4F3", borderRadius: 12, padding: 12, gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: "#A31F18" }}>{shareError}</Text>
                {shareCanOpenSettings ? (
                  <TouchableOpacity
                    onPress={() => Linking.openSettings().catch(() => {})}
                    style={{
                      alignSelf: "flex-start",
                      backgroundColor: "#FFFFFF",
                      borderWidth: 1,
                      borderColor: "#F5C2C7",
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#A31F18" }}>Open settings</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={handleConfirmShareLocation}
                    style={{
                      alignSelf: "flex-start",
                      backgroundColor: "#FFFFFF",
                      borderWidth: 1,
                      borderColor: "#F5C2C7",
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 7,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#A31F18" }}>Try again</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null}

            <TouchableOpacity
              disabled={shareBusy}
              onPress={handleConfirmShareLocation}
              style={{
                minHeight: 50,
                borderRadius: 16,
                backgroundColor: "#5B33D6",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: shareBusy ? 0.65 : 1,
              }}
            >
              {shareBusy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
              <Text style={{ fontSize: 16, fontWeight: "700", color: "#FFFFFF" }}>
                {shareBusy
                  ? shareStatusText || "Getting your location..."
                  : shareMode === "live"
                    ? "Share live location"
                    : "Send current location"}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              disabled={shareBusy}
              onPress={() => setShareSheetOpen(false)}
              style={{ minHeight: 38, alignItems: "center", justifyContent: "center" }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#5B33D6" }}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Temporary Location Diagnostics Modal (long-press 📍) */}
      <Modal
        visible={diagOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setDiagOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(17,12,34,0.6)",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 18,
              padding: 16,
              maxHeight: "82%",
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 17, fontWeight: "800", color: "#1E1540" }}>
              Location diagnostics
            </Text>
            {diagBusy ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ActivityIndicator size="small" color="#5B33D6" />
                <Text style={{ fontSize: 13, color: "#5B5478" }}>Checking permissions & GPS...</Text>
              </View>
            ) : null}
            <ScrollView
              style={{
                backgroundColor: "#F7F5FF",
                borderRadius: 12,
                padding: 12,
                borderWidth: 1,
                borderColor: "#E5DEFF",
              }}
            >
              <Text
                selectable
                style={{
                  fontSize: 12,
                  lineHeight: 18,
                  color: "#1E1540",
                  fontFamily: Platform.OS === "ios" ? "Menlo" : "monospace",
                }}
              >
                {diagText}
              </Text>
            </ScrollView>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10 }}>
              <TouchableOpacity
                disabled={diagBusy}
                onPress={handleRunLocationDiagnostics}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  borderRadius: 12,
                  backgroundColor: "#EDE7FF",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: "#5B33D6" }}>Re-run</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setDiagOpen(false)}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  borderRadius: 12,
                  backgroundColor: "#5B33D6",
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: "700", color: "#FFFFFF" }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ChatDeleteActionSheet
        visible={actionSheetOpen}
        lang={_lang}
        canDeleteForEveryone={canDeleteSelectedForEveryone}
        canEdit={canEditSelected}
        canCopy={canCopySelected}
        showSelectMultiple={!multiSelectMode && selectedIds.length === 1}
        onDeleteForMe={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_me");
        }}
        onDeleteForEveryone={() => {
          setActionSheetOpen(false);
          setConfirmScope("for_everyone");
        }}
        onEdit={() => {
          const target = selectedMessages[0];
          setActionSheetOpen(false);
          setSelectedIds([]);
          if (target) setEditTarget(target);
        }}
        onCopy={async () => {
          if (selectedMessages[0]) {
            await copyTextSafely(selectedMessages[0].body);
          }
          setActionSheetOpen(false);
          setSelectedIds([]);
        }}
        onSelectMultiple={() => {
          setActionSheetOpen(false);
          setMultiSelectMode(true);
        }}
        onClose={() => {
          setActionSheetOpen(false);
          if (!multiSelectMode) setSelectedIds([]);
        }}
      />

      <ChatEditModal
        visible={Boolean(editTarget)}
        initialText={editTarget?.body || ""}
        busy={editBusy}
        lang={_lang}
        onCancel={() => setEditTarget(null)}
        onSave={async (newText) => {
          if (!editTarget || editBusy) return;
          setEditBusy(true);
          try {
            const updated = await editChatMessage(token, editTarget.id, newText);
            setThread((prev) =>
              prev
                ? { ...prev, messages: prev.messages.map((m) => (m.id === updated.id ? updated : m)) }
                : prev
            );
            setEditTarget(null);
          } catch (e: unknown) {
            setError(e instanceof Error ? e.message : "Could not edit message");
          } finally {
            setEditBusy(false);
          }
        }}
      />

      <ChatHeaderMenuModal
        visible={headerMenuOpen}
        lang={_lang}
        onClearChat={() => {
          setHeaderMenuOpen(false);
          setConfirmScope("clear");
        }}
        onClose={() => setHeaderMenuOpen(false)}
      />

      <ChatConfirmDialog
        visible={confirmScope !== null}
        message={
          confirmScope === "clear"
            ? delStr.confirmClearChat
            : selectedIds.length > 1
              ? delStr.confirmDeleteMulti(selectedIds.length)
              : delStr.confirmDeleteSingle
        }
        confirmLabel={confirmScope === "clear" ? delStr.clearBtn : delStr.deleteBtn}
        cancelLabel={delStr.cancel}
        busy={deleteBusy}
        onConfirm={handleConfirmDeleteOrClear}
        onCancel={() => setConfirmScope(null)}
      />
    </KeyboardAvoidingView>
  );
}
