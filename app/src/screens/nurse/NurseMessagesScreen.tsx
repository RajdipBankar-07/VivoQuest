import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AlertTriangle, ChevronLeft, MapPin, MessageSquare, MoreVertical, Send } from "lucide-react-native";
import {
  CheckinInputMethod,
  clearChatMessages,
  deleteChatMessages,
  fetchMessages,
  fetchNursePatients,
  fetchNurseThreadMessages,
  fetchNurseThreads,
  fetchNurseVisits,
  NurseMessageItem,
  NursePatient,
  NurseThreadItem,
  NurseVisit,
  PatientMessageItem,
  sendMessage,
  sendNurseThreadMessage,
} from "../../api";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { ChatLocationCard } from "../../components/ChatLocationCard";
import {
  ChatConfirmDialog,
  ChatDeleteActionSheet,
  ChatHeaderMenuModal,
  ChatSelectionBar,
  copyTextSafely,
  getChatDeleteStrings,
  isMessageDeletableForEveryone,
} from "../../components/ChatDeleteModals";
import { getInitials, NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { VoiceLangChoice, VoiceNoteInput } from "../../components/VoiceNoteInput";
import { AppLang, getNurseStr } from "../../i18n";
import { getNurseFont, nurseTheme } from "../../theme";
import { formatFriendlyDate } from "../../utils/dateFormat";
import { filterActiveNursePatients } from "../../utils/nurseAccess";

interface PatientThreadSummary {
  patient: NursePatient;
  latestMessage: PatientMessageItem | null;
  unreadCount: number;
}

export interface NurseChatLaunchTarget {
  threadId: number;
  otherNurseName?: string | null;
  visitDate?: string | null;
}

export default function NurseMessagesScreen({
  token,
  lang = "en",
  currentUserId,
  initialNurseThread = null,
  onClearInitialNurseThread,
  onUnreadNurseCountChange,
}: {
  token: string;
  lang?: AppLang;
  currentUserId?: number;
  initialNurseThread?: NurseChatLaunchTarget | null;
  onClearInitialNurseThread?: () => void;
  onUnreadNurseCountChange?: (count: number) => void;
}) {
  const [segment, setSegment] = useState<"patients" | "nurses">(
    initialNurseThread ? "nurses" : "patients"
  );
  const [threads, setThreads] = useState<PatientThreadSummary[]>([]);
  const [nurseThreads, setNurseThreads] = useState<NurseThreadItem[]>([]);
  const [visitDateById, setVisitDateById] = useState<Record<number, string>>({});
  const [selectedPatient, setSelectedPatient] = useState<NursePatient | null>(null);
  const [selectedNurseThread, setSelectedNurseThread] = useState<{
    id: number;
    otherNurseName: string;
    topic: string;
    closedAt: string | null;
  } | null>(null);
  const [messages, setMessages] = useState<PatientMessageItem[]>([]);
  const [nurseMessages, setNurseMessages] = useState<NurseMessageItem[]>([]);
  const [draftText, setDraftText] = useState("");
  const [nurseDraftText, setNurseDraftText] = useState("");
  const [nurseInputMethod, setNurseInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [nurseVoiceLang, setNurseVoiceLang] = useState<VoiceLangChoice>(
    lang === "mr" || lang === "hi" ? lang : "en"
  );
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // WhatsApp-style Delete & Clear Chat state (for patient-nurse thread)
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [actionSheetOpen, setActionSheetOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [confirmScope, setConfirmScope] = useState<"for_me" | "for_everyone" | "clear" | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const delStr = getChatDeleteStrings(lang);

  const selectedMessages = messages.filter((m) => selectedIds.includes(m.id));
  const canDeleteSelectedForEveryone =
    selectedMessages.length > 0 && selectedMessages.every(isMessageDeletableForEveryone);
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
    if (!confirmScope || deleteBusy || !selectedPatient) return;
    setDeleteBusy(true);
    try {
      if (confirmScope === "clear") {
        await clearChatMessages(token, selectedPatient.id);
        setMessages([]);
        setSelectedIds([]);
        setMultiSelectMode(false);
      } else {
        await deleteChatMessages(token, selectedIds, confirmScope);
        if (confirmScope === "for_me") {
          const rm = new Set(selectedIds);
          setMessages((prev) => prev.filter((m) => !rm.has(m.id)));
        } else {
          const upd = new Set(selectedIds);
          setMessages((prev) =>
            prev.map((m) =>
              upd.has(m.id)
                ? {
                    ...m,
                    deleted_for_everyone: true,
                    body: delStr.deletedPlaceholder,
                    message_type: "TEXT",
                    live_is_active: false,
                  }
                : m
            )
          );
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

  const loadList = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const [visits, patients, nThreads] = await Promise.all([
          fetchNurseVisits(token),
          fetchNursePatients(token),
          fetchNurseThreads(token).catch(() => [] as NurseThreadItem[]),
        ]);
        const vMap: Record<number, string> = {};
        for (const v of visits as NurseVisit[]) {
          vMap[v.id] = v.visit_date;
        }
        setVisitDateById(vMap);
        setNurseThreads(nThreads);
        onUnreadNurseCountChange?.(
          nThreads.reduce((acc, t) => acc + (t.unread_count || 0), 0)
        );
        const activePatients = filterActiveNursePatients(visits, patients);
        const list = await Promise.all(
          activePatients.map(async (p) => {
            try {
              const res = await fetchMessages(token, p.id);
              const msgs = res.messages || [];
              const latest = msgs.length > 0 ? msgs[msgs.length - 1] : null;
              const unread = msgs.filter((m) => !m.is_mine && !m.is_read).length;
              return { patient: p, latestMessage: latest, unreadCount: unread };
            } catch {
              return { patient: p, latestMessage: null, unreadCount: 0 };
            }
          })
        );
        setThreads(list);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load messages");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, onUnreadNurseCountChange]
  );

  useEffect(() => {
    loadList(false);
  }, [loadList]);

  const openNurseThread = useCallback(
    async (
      threadId: number,
      otherNurseName: string,
      topic: string,
      closedAt: string | null = null
    ) => {
      setSelectedNurseThread({ id: threadId, otherNurseName, topic, closedAt });
      setThreadLoading(true);
      setError("");
      try {
        const res = await fetchNurseThreadMessages(token, threadId);
        setNurseMessages(res.messages || []);
        setSelectedNurseThread((prev) =>
          prev ? { ...prev, closedAt: res.thread.closed_at } : prev
        );
        setNurseThreads((prev) => {
          const next = prev.map((t) => (t.id === threadId ? { ...t, unread_count: 0 } : t));
          onUnreadNurseCountChange?.(
            next.reduce((acc, t) => acc + (t.unread_count || 0), 0)
          );
          return next;
        });
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load conversation");
      } finally {
        setThreadLoading(false);
      }
    },
    [token, onUnreadNurseCountChange]
  );

  useEffect(() => {
    if (initialNurseThread) {
      setSegment("nurses");
      const topic = initialNurseThread.visitDate
        ? getNurseStr(lang, "coverForTopic", {
            date: formatFriendlyDate(initialNurseThread.visitDate, lang),
          })
        : getNurseStr(lang, "coverRequestTopic");
      openNurseThread(
        initialNurseThread.threadId,
        initialNurseThread.otherNurseName || getNurseStr(lang, "nursesSegment"),
        topic
      );
      onClearInitialNurseThread?.();
    }
  }, [initialNurseThread, lang, openNurseThread, onClearInitialNurseThread]);

  async function handleSendNurseMessage() {
    if (!selectedNurseThread || !nurseDraftText.trim() || sending || selectedNurseThread.closedAt) {
      return;
    }
    setSending(true);
    setError("");
    try {
      const created = await sendNurseThreadMessage(
        token,
        selectedNurseThread.id,
        nurseDraftText.trim()
      );
      setNurseMessages((prev) => [...prev, created]);
      setNurseDraftText("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  const hasActiveLive = messages.some(
    (m) => m.message_type === "LIVE_LOCATION" && m.live_is_active
  );

  useEffect(() => {
    if (!selectedPatient || !hasActiveLive) return;
    const timer = setInterval(async () => {
      try {
        const res = await fetchMessages(token, selectedPatient.id);
        setMessages(res.messages || []);
      } catch {
        // ignore transient poll error
      }
    }, 10000);
    return () => clearInterval(timer);
  }, [selectedPatient?.id, hasActiveLive, token]);

  async function openThread(patient: NursePatient) {
    setSelectedPatient(patient);
    setThreadLoading(true);
    setError("");
    try {
      const res = await fetchMessages(token, patient.id);
      setMessages(res.messages || []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load conversation");
    } finally {
      setThreadLoading(false);
    }
  }

  async function handleSend() {
    if (!selectedPatient || !draftText.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await sendMessage(token, draftText.trim(), selectedPatient.id);
      setMessages((prev) => [...prev, created]);
      setDraftText("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  // Nurse-to-nurse thread view
  if (selectedNurseThread) {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <NurseSyncPill lang={lang} token={token} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 }}>
            <TouchableOpacity
              onPress={() => {
                setSelectedNurseThread(null);
                loadList(true);
              }}
              accessibilityLabel="Back"
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                backgroundColor: nurseTheme.colors.surface,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ChevronLeft size={22} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                {getInitials(selectedNurseThread.otherNurseName)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {selectedNurseThread.otherNurseName}
              </Text>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                {selectedNurseThread.topic}
              </Text>
            </View>
          </View>

          <View
            style={{
              backgroundColor: nurseTheme.colors.warnBg,
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              marginBottom: 8,
            }}
          >
            <AlertTriangle size={16} color={nurseTheme.colors.warnText} />
            <Text style={{ flex: 1, fontSize: 13, fontWeight: "700", color: nurseTheme.colors.warnText }}>
              {getNurseStr(lang, "nurseChatNotice")}
            </Text>
          </View>
        </View>

        {error ? (
          <View style={{ paddingHorizontal: 16 }}>
            <ErrorState
              message={error}
              onRetry={() =>
                openNurseThread(
                  selectedNurseThread.id,
                  selectedNurseThread.otherNurseName,
                  selectedNurseThread.topic,
                  selectedNurseThread.closedAt
                )
              }
            />
          </View>
        ) : null}

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
        >
          {threadLoading ? (
            <LoadingState count={3} />
          ) : nurseMessages.length === 0 ? (
            <EmptyState
              icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
              title={getNurseStr(lang, "noNurseThreads")}
              description={getNurseStr(lang, "nurseChatNotice")}
            />
          ) : (
            nurseMessages.map((m) => {
              const isMine = currentUserId !== undefined && m.sender_id === currentUserId;
              return (
                <View
                  key={m.id}
                  style={{
                    alignSelf: isMine ? "flex-end" : "flex-start",
                    maxWidth: "82%",
                    backgroundColor: isMine ? nurseTheme.colors.primary : nurseTheme.colors.surface,
                    borderWidth: isMine ? 0 : 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 18,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    marginBottom: 10,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 15.5,
                      color: isMine ? "#FFFFFF" : nurseTheme.colors.ink,
                      lineHeight: 21,
                    }}
                  >
                    {m.text}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11.5,
                      color: isMine ? "#E0E7FF" : nurseTheme.colors.muted,
                      marginTop: 4,
                      alignSelf: "flex-end",
                    }}
                  >
                    {new Date(m.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        {selectedNurseThread.closedAt ? (
          <View
            style={{
              padding: 16,
              backgroundColor: nurseTheme.colors.surface,
              borderTopWidth: 1,
              borderTopColor: nurseTheme.colors.line,
              alignItems: "center",
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: nurseTheme.colors.muted }}>
              {getNurseStr(lang, "threadClosedNotice")}
            </Text>
          </View>
        ) : (
          <View
            style={{
              padding: 12,
              backgroundColor: nurseTheme.colors.surface,
              borderTopWidth: 1,
              borderTopColor: nurseTheme.colors.line,
              gap: 8,
            }}
          >
            <VoiceNoteInput
              value={nurseDraftText}
              onChangeText={setNurseDraftText}
              inputMethod={nurseInputMethod}
              onChangeInputMethod={setNurseInputMethod}
              originalLang={nurseVoiceLang}
              onChangeOriginalLang={setNurseVoiceLang}
              appLang={lang}
              placeholder={getNurseStr(lang, "messageBtn")}
              accessibilityLabel={getNurseStr(lang, "messageBtn")}
              multiline={false}
              minHeight={48}
            />
            <TouchableOpacity
              disabled={sending || !nurseDraftText.trim()}
              onPress={handleSendNurseMessage}
              accessibilityLabel="Send message"
              style={{
                minHeight: 48,
                borderRadius: nurseTheme.radii.control,
                backgroundColor: nurseTheme.colors.primary,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: sending || !nurseDraftText.trim() ? 0.5 : 1,
              }}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Send size={18} color="#FFFFFF" />
              )}
              <Text style={{ fontSize: 15.5, fontWeight: "700", color: "#FFFFFF" }}>
                Send
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    );
  }

  // Thread view (Prototype 15)
  if (selectedPatient) {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
          <NurseSyncPill lang={lang} token={token} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 12 }}>
            <TouchableOpacity
              onPress={() => {
                setSelectedPatient(null);
                loadList(true);
              }}
              accessibilityLabel="Back"
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                backgroundColor: nurseTheme.colors.surface,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ChevronLeft size={22} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: nurseTheme.colors.lavender,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                {getInitials(selectedPatient.name)}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 18, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {selectedPatient.name}
              </Text>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted }}>
                Patient · Non-urgent messages
              </Text>
            </View>
            <TouchableOpacity
              accessibilityLabel="Chat options"
              onPress={() => setHeaderMenuOpen(true)}
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                backgroundColor: nurseTheme.colors.surface,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MoreVertical size={20} color={nurseTheme.colors.ink} />
            </TouchableOpacity>
          </View>
        </View>

        {multiSelectMode ? (
          <ChatSelectionBar
            count={selectedIds.length}
            lang={lang}
            onDeletePress={() => setActionSheetOpen(true)}
            onCancelPress={() => {
              setMultiSelectMode(false);
              setSelectedIds([]);
            }}
          />
        ) : null}

        {error ? (
          <View style={{ paddingHorizontal: 16 }}>
            <ErrorState message={error} onRetry={() => openThread(selectedPatient)} />
          </View>
        ) : null}

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
        >
          {threadLoading ? (
            <LoadingState count={3} />
          ) : messages.length === 0 ? (
            <EmptyState
              icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
              title="No messages yet"
              description={`Start a non-urgent message thread with ${selectedPatient.name}.`}
            />
          ) : (
            messages.map((m) => {
              const isLocation =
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
                    marginBottom: 10,
                    borderRadius: 20,
                    padding: isSelected ? 4 : 0,
                    backgroundColor: isSelected ? "#EDE7FF" : "transparent",
                  }}
                >
                  {m.deleted_for_everyone ? (
                    <View
                      style={{
                        backgroundColor: "#F8F7FC",
                        borderWidth: 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: 18,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
                          fontStyle: "italic",
                          color: nurseTheme.colors.muted,
                        }}
                      >
                        {delStr.deletedPlaceholder}
                      </Text>
                    </View>
                  ) : isLocation ? (
                    <ChatLocationCard message={m} isMine={m.is_mine} />
                  ) : (
                    <View
                      style={{
                        backgroundColor: m.is_mine
                          ? nurseTheme.colors.primary
                          : nurseTheme.colors.surface,
                        borderWidth: m.is_mine ? 0 : 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: 18,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          color: m.is_mine ? "#FFFFFF" : nurseTheme.colors.ink,
                          lineHeight: 22,
                        }}
                      >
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
                    <Text
                      style={{
                        fontSize: 11.5,
                        color: nurseTheme.colors.muted,
                      }}
                    >
                      {m.created_at ? new Date(m.created_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""}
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
                        <MoreVertical size={14} color={nurseTheme.colors.muted} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            padding: 12,
            backgroundColor: nurseTheme.colors.surface,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
          }}
        >
          <TextInput
            value={draftText}
            onChangeText={setDraftText}
            placeholder="Write a message"
            placeholderTextColor={nurseTheme.colors.muted}
            style={{
              flex: 1,
              backgroundColor: nurseTheme.colors.background,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              borderRadius: nurseTheme.radii.pill,
              paddingHorizontal: 16,
              paddingVertical: 10,
              fontSize: 16,
              minHeight: 48,
              color: nurseTheme.colors.ink,
            }}
          />
          <TouchableOpacity
            disabled={sending || !draftText.trim()}
            onPress={handleSend}
            accessibilityLabel="Send message"
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: nurseTheme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
              opacity: sending || !draftText.trim() ? 0.5 : 1,
            }}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Send size={19} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>

        <ChatDeleteActionSheet
          visible={actionSheetOpen}
          lang={lang}
          canDeleteForEveryone={canDeleteSelectedForEveryone}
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

        <ChatHeaderMenuModal
          visible={headerMenuOpen}
          lang={lang}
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

  const patientUnreadTotal = threads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
  const nurseUnreadTotal = nurseThreads.reduce((acc, t) => acc + (t.unread_count || 0), 0);

  // Messages List View (Prototype 14)
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
      contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadList(true)} />}
    >
      <NurseSyncPill lang={lang} token={token} />

      <Text
        style={{
          fontSize: 26,
          fontFamily: getNurseFont(lang, "extrabold"),
          fontWeight: "800",
          color: nurseTheme.colors.ink,
          marginBottom: 14,
        }}
      >
        {getNurseStr(lang, "tabMessages")}
      </Text>

      {/* Patients / Nurses segmented switch */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: nurseTheme.radii.control,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          padding: 4,
          marginBottom: 14,
          gap: 4,
        }}
      >
        {(
          [
            {
              key: "patients" as const,
              label: getNurseStr(lang, "patientsSegment"),
              badge: patientUnreadTotal,
            },
            {
              key: "nurses" as const,
              label: getNurseStr(lang, "nursesSegment"),
              badge: nurseUnreadTotal,
            },
          ]
        ).map((tab) => {
          const active = segment === tab.key;
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => setSegment(tab.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={{
                flex: 1,
                minHeight: 48,
                borderRadius: 12,
                backgroundColor: active ? nurseTheme.colors.primary : "transparent",
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: "700",
                  color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                }}
              >
                {tab.label}
              </Text>
              {tab.badge > 0 ? (
                <View
                  style={{
                    minWidth: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: active ? "#FFFFFF" : nurseTheme.colors.badText,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 5,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: "800",
                      color: active ? nurseTheme.colors.primary : "#FFFFFF",
                    }}
                  >
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {error ? <ErrorState message={error} onRetry={() => loadList(false)} /> : null}

      {loading ? (
        <LoadingState count={3} />
      ) : segment === "nurses" ? (
        nurseThreads.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
            title={getNurseStr(lang, "noNurseThreads")}
            description={getNurseStr(lang, "noNurseThreadsDesc")}
          />
        ) : (
          <View
            style={{
              backgroundColor: nurseTheme.colors.surface,
              borderRadius: nurseTheme.radii.card,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              paddingHorizontal: 16,
              ...nurseTheme.shadow.card,
            }}
          >
            {nurseThreads.map((th, idx) => {
              const otherName = th.other_nurse_name || getNurseStr(lang, "nursesSegment");
              const vDate = th.visit_id ? visitDateById[th.visit_id] : undefined;
              const topic = vDate
                ? getNurseStr(lang, "coverForTopic", { date: formatFriendlyDate(vDate, lang) })
                : getNurseStr(lang, "coverRequestTopic");
              return (
                <TouchableOpacity
                  key={th.id}
                  onPress={() => openNurseThread(th.id, otherName, topic, th.closed_at)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: 14,
                    borderTopWidth: idx === 0 ? 0 : 1,
                    borderTopColor: nurseTheme.colors.line,
                    gap: 12,
                    minHeight: 72,
                  }}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: 23,
                      backgroundColor: nurseTheme.colors.lavender,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                      {getInitials(otherName)}
                    </Text>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                      {otherName}
                    </Text>
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: nurseTheme.colors.primary, marginTop: 1 }}>
                      {topic}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}
                    >
                      {th.last_message ? th.last_message.text : "Tap to send a message"}
                    </Text>
                  </View>

                  <View style={{ alignItems: "flex-end", gap: 4 }}>
                    {th.last_message ? (
                      <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted }}>
                        {new Date(th.last_message.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                    ) : null}
                    {th.unread_count > 0 ? (
                      <View
                        style={{
                          backgroundColor: nurseTheme.colors.badText,
                          borderRadius: 10,
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                        }}
                      >
                        <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}>
                          {th.unread_count}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )
      ) : threads.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
          title="No active patient threads"
          description="Messages with your currently assigned patients will appear here."
        />
      ) : (
        <View
          style={{
            backgroundColor: nurseTheme.colors.surface,
            borderRadius: nurseTheme.radii.card,
            borderWidth: 1,
            borderColor: nurseTheme.colors.line,
            paddingHorizontal: 16,
            ...nurseTheme.shadow.card,
          }}
        >
          {threads.map(({ patient, latestMessage, unreadCount }, idx) => (
            <TouchableOpacity
              key={patient.id}
              onPress={() => openThread(patient)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 14,
                borderTopWidth: idx === 0 ? 0 : 1,
                borderTopColor: nurseTheme.colors.line,
                gap: 12,
                minHeight: 68,
              }}
            >
              <View
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 23,
                  backgroundColor: nurseTheme.colors.lavender,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: nurseTheme.colors.primary }}>
                  {getInitials(patient.name)}
                </Text>
              </View>

              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: "700", color: nurseTheme.colors.ink }}>
                  {patient.name}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 14, color: nurseTheme.colors.muted, marginTop: 2 }}
                >
                  {latestMessage ? latestMessage.body : "Tap to send a message"}
                </Text>
              </View>

              <View style={{ alignItems: "flex-end", gap: 4 }}>
                {latestMessage ? (
                  <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted }}>
                    {new Date(latestMessage.created_at).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Text>
                ) : null}
                {unreadCount > 0 ? (
                  <View
                    style={{
                      backgroundColor: nurseTheme.colors.primary,
                      borderRadius: 10,
                      paddingHorizontal: 7,
                      paddingVertical: 2,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}>
                      {unreadCount}
                    </Text>
                  </View>
                ) : null}
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <Text
        style={{
          fontSize: 13.5,
          color: nurseTheme.colors.muted,
          textAlign: "center",
          marginTop: 16,
          lineHeight: 20,
        }}
      >
        {segment === "nurses"
          ? getNurseStr(lang, "nurseMessagesBanner")
          : "For non-urgent messages with assigned patients only. For urgent issues, contact the doctor or clinic directly."}
      </Text>
    </ScrollView>
  );
}
