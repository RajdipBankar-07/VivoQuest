import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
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
import { AlertTriangle, Check, ChevronLeft, MapPin, MessageSquare, MoreVertical, Phone, Search, Send, Trash2, Users, WifiOff } from "lucide-react-native";
import {
  acceptCoverRequest,
  cancelCoverRequest,
  CareCircleMember,
  CheckinInputMethod,
  clearChatMessages,
  createCoverRequest,
  declineCoverRequest,
  deleteChatMessages,
  deleteNurseThreads,
  editChatMessage,
  fetchMessages,
  fetchNurseAdminChat,
  fetchNursePatients,
  fetchNurseThreadMessages,
  fetchNurseThreads,
  fetchNurseVisits,
  NurseAdminMessageItem,
  NurseMessageItem,
  NursePatient,
  NurseThreadCoverRequest,
  NurseThreadItem,
  NurseVisit,
  PatientMessageItem,
  sendMessage,
  sendNurseAdminMessage,
  sendNurseThreadMessage,
} from "../../api";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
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
import { getInitials, NurseSyncPill } from "../../components/nurse/NurseSyncPill";
import { NurseSubScreenHeader } from "../../components/nurse/NurseSubScreenHeader";
import { NurseTopBar } from "../../components/nurse/NurseTopBar";
import { VoiceLangChoice, VoiceNoteInput } from "../../components/VoiceNoteInput";
import { AppLang, getNurseStr } from "../../i18n";
import { useNurseConnectivity } from "../../storage/nurseOffline";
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

function formatShortDateTime(isoStr?: string | null): string {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = d.getDate();
  const mon = months[d.getMonth()];
  const h24 = d.getHours();
  const min = String(d.getMinutes()).padStart(2, "0");
  const ap = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${day} ${mon}, ${h12}:${min} ${ap}`;
}

function formatHMS(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function NurseMessagesScreen({
  token,
  lang = "en",
  unreadNotifs = 0,
  currentUserId,
  initialPatient = null,
  onClearInitialPatient,
  initialNurseThread = null,
  onClearInitialNurseThread,
  initialAdminChatPrefill = null,
  onClearInitialAdminChatPrefill,
  onUnreadNurseCountChange,
  onOpenNotifications,
  onFindCoverNurse,
}: {
  token: string;
  lang?: AppLang;
  unreadNotifs?: number;
  currentUserId?: number;
  initialPatient?: NursePatient | null;
  onClearInitialPatient?: () => void;
  initialNurseThread?: NurseChatLaunchTarget | null;
  onClearInitialNurseThread?: () => void;
  initialAdminChatPrefill?: string | null;
  onClearInitialAdminChatPrefill?: () => void;
  onUnreadNurseCountChange?: (count: number) => void;
  onOpenNotifications?: () => void;
  onFindCoverNurse?: () => void;
}) {
  const { isOnline } = useNurseConnectivity();
  const [searchQuery, setSearchQuery] = useState("");
  const [visitTodayPatientIds, setVisitTodayPatientIds] = useState<Set<number>>(new Set());
  const [segment, setSegment] = useState<"patients" | "nurses">(
    initialNurseThread ? "nurses" : "patients"
  );
  const [threads, setThreads] = useState<PatientThreadSummary[]>([]);
  const [nurseThreads, setNurseThreads] = useState<NurseThreadItem[]>([]);
  const [visitDateById, setVisitDateById] = useState<Record<number, string>>({});
  const [selectedPatient, setSelectedPatient] = useState<NursePatient | null>(null);
  const [selectedNurseThread, setSelectedNurseThread] = useState<{
    id: number;
    otherNurseId?: number | null;
    otherNurseName: string;
    otherNursePhone?: string | null;
    topic: string;
    closedAt: string | null;
    visitId?: number | null;
    coverRequestId?: number | null;
    coverStatus?: string | null;
    coverCreatedAt?: string | null;
    coverExpiresAt?: string | null;
    coverVisitDate?: string | null;
    coverVisitTime?: string | null;
    coverVisitDuration?: number | null;
    coverArea?: string | null;
    coverCareType?: string[];
    isIncoming?: boolean;
    canAssign?: boolean;
    currentNurseId?: number | null;
    currentNurseName?: string | null;
    mainNurseId?: number | null;
    isOtherMainNurse?: boolean;
    isBackWithMain?: boolean;
  } | null>(null);
  const [confirmAssignOpen, setConfirmAssignOpen] = useState(false);
  const [assignBusy, setAssignBusy] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [threadSelectMode, setThreadSelectMode] = useState(false);
  const [selectedThreadIds, setSelectedThreadIds] = useState<number[]>([]);
  const [confirmThreadDeleteOpen, setConfirmThreadDeleteOpen] = useState(false);
  const [threadDeleteBusy, setThreadDeleteBusy] = useState(false);
  const [toastBanner, setToastBanner] = useState("");
  const nurseScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const adminScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const patientScrollRef = useRef<React.ElementRef<typeof ScrollView> | null>(null);
  const [nurseCoverRequests, setNurseCoverRequests] = useState<NurseThreadCoverRequest[]>([]);
  const [launchFromCoverSearch, setLaunchFromCoverSearch] = useState(false);
  const [adminChatOpen, setAdminChatOpen] = useState(false);
  const [adminMessages, setAdminMessages] = useState<NurseAdminMessageItem[]>([]);
  const [adminDraftText, setAdminDraftText] = useState("");
  const [adminLoading, setAdminLoading] = useState(false);
  const [messages, setMessages] = useState<PatientMessageItem[]>([]);
  const [patientMembers, setPatientMembers] = useState<CareCircleMember[]>([]);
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
        const d = new Date();
        const todayIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const todayPids = new Set<number>();
        for (const v of visits as NurseVisit[]) {
          vMap[v.id] = v.visit_date;
          if (v.visit_date === todayIso && v.status !== "COMPLETED" && v.status !== "CANCELLED") {
            todayPids.add(v.patient_id);
          }
        }
        setVisitDateById(vMap);
        setVisitTodayPatientIds(todayPids);
        setNurseThreads(nThreads);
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

  useEffect(() => {
    onUnreadNurseCountChange?.(
      nurseThreads.reduce((acc, t) => acc + (t.unread_count || 0), 0)
    );
  }, [nurseThreads, onUnreadNurseCountChange]);

  const openNurseThread = useCallback(
    async (
      threadId: number,
      otherNurseName: string,
      topic: string,
      closedAt: string | null = null,
      coverMeta?: {
        coverRequestId?: number | null;
        coverStatus?: string | null;
        isIncoming?: boolean;
        fromCoverSearch?: boolean;
      }
    ) => {
      if (coverMeta?.fromCoverSearch !== undefined) {
        setLaunchFromCoverSearch(coverMeta.fromCoverSearch);
      }
      setSelectedNurseThread({
        id: threadId,
        otherNurseName,
        topic,
        closedAt,
        coverRequestId: coverMeta?.coverRequestId ?? null,
        coverStatus: coverMeta?.coverStatus ?? null,
        isIncoming: coverMeta?.isIncoming ?? false,
      });
      setThreadLoading(true);
      setError("");
      try {
        const res = await fetchNurseThreadMessages(token, threadId);
        if (res.thread.server_now) {
          const sMs = Date.parse(res.thread.server_now);
          if (!Number.isNaN(sMs)) {
            setServerOffsetMs(sMs - Date.now());
          }
        }
        setNowTick(Date.now());
        setNurseMessages(res.messages || []);
        setNurseCoverRequests(res.cover_requests || []);
        setSelectedNurseThread((prev) =>
          prev
            ? {
                ...prev,
                otherNurseId: res.thread.other_nurse_id ?? prev.otherNurseId,
                otherNurseName: res.thread.other_nurse_name || prev.otherNurseName,
                otherNursePhone: res.thread.other_nurse_phone ?? prev.otherNursePhone,
                closedAt: res.thread.closed_at,
                visitId: res.thread.visit_id ?? prev.visitId,
                coverRequestId: res.thread.cover_request_id ?? null,
                coverStatus: res.thread.cover_request_status ?? null,
                coverCreatedAt: res.thread.cover_request_created_at ?? null,
                coverExpiresAt: res.thread.cover_request_expires_at ?? null,
                coverVisitDate: res.thread.cover_visit_date ?? prev.coverVisitDate,
                coverVisitTime: res.thread.cover_visit_time ?? prev.coverVisitTime,
                coverVisitDuration: res.thread.cover_visit_duration_minutes ?? prev.coverVisitDuration,
                coverArea: res.thread.cover_area ?? prev.coverArea,
                coverCareType: res.thread.cover_care_type ?? prev.coverCareType,
                isIncoming: res.thread.is_incoming ?? prev.isIncoming,
                canAssign: res.thread.can_assign ?? prev.canAssign,
                currentNurseId: res.thread.current_nurse_id ?? prev.currentNurseId,
                currentNurseName: res.thread.current_nurse_name ?? prev.currentNurseName,
                mainNurseId: res.thread.main_nurse_id ?? prev.mainNurseId,
                isOtherMainNurse: res.thread.is_other_main_nurse ?? prev.isOtherMainNurse,
                isBackWithMain: res.thread.is_back_with_main ?? prev.isBackWithMain,
              }
            : prev
        );
        setNurseThreads((prev) =>
          prev.map((t) => (t.id === threadId ? { ...t, unread_count: 0 } : t))
        );
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load conversation");
      } finally {
        setThreadLoading(false);
      }
    },
    [token, onUnreadNurseCountChange]
  );

  useEffect(() => {
    if (initialPatient) {
      setSegment("patients");
      setSelectedNurseThread(null);
      openThread(initialPatient);
      onClearInitialPatient?.();
    }
  }, [initialPatient, onClearInitialPatient]);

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
        topic,
        null,
        { fromCoverSearch: true }
      );
      onClearInitialNurseThread?.();
    }
  }, [initialNurseThread, lang, openNurseThread, onClearInitialNurseThread]);

  useEffect(() => {
    if (initialAdminChatPrefill) {
      setSegment("nurses");
      setSelectedNurseThread(null);
      setSelectedPatient(null);
      setAdminChatOpen(true);
      setAdminDraftText(initialAdminChatPrefill);
      setAdminLoading(true);
      fetchNurseAdminChat(token)
        .then((res) => setAdminMessages(res.messages || []))
        .catch(() => {})
        .finally(() => setAdminLoading(false));
      onClearInitialAdminChatPrefill?.();
    }
  }, [initialAdminChatPrefill, token, onClearInitialAdminChatPrefill]);

  useEffect(() => {
    const hasPendingReq =
      (selectedNurseThread?.coverStatus || "").toUpperCase() === "PENDING" ||
      nurseCoverRequests.some((r) => (r.status || "").toUpperCase() === "PENDING");
    if (!selectedNurseThread || !hasPendingReq) {
      return;
    }
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, [selectedNurseThread?.id, selectedNurseThread?.coverStatus, nurseCoverRequests]);

  useEffect(() => {
    const sub = Keyboard.addListener("keyboardDidShow", () => {
      setTimeout(() => {
        nurseScrollRef.current?.scrollToEnd({ animated: true });
        adminScrollRef.current?.scrollToEnd({ animated: true });
        patientScrollRef.current?.scrollToEnd({ animated: true });
      }, 80);
    });
    return () => sub.remove();
  }, []);

  function toggleThreadSelection(threadId: number) {
    setSelectedThreadIds((prev) => {
      const next = prev.includes(threadId) ? prev.filter((x) => x !== threadId) : [...prev, threadId];
      return next;
    });
  }

  async function handleConfirmDeleteThreads() {
    if (selectedThreadIds.length === 0 || threadDeleteBusy) return;
    setThreadDeleteBusy(true);
    setError("");
    try {
      const res = await deleteNurseThreads(token, selectedThreadIds);
      const removed = new Set(res.deleted_ids || selectedThreadIds);
      setNurseThreads((prev) => prev.filter((t) => !removed.has(t.id)));
      setConfirmThreadDeleteOpen(false);
      setThreadSelectMode(false);
      setSelectedThreadIds([]);
      const count = removed.size;
      setToastBanner(count === 1 ? "Conversation deleted." : `${count} conversations deleted.`);
      setTimeout(() => setToastBanner(""), 3500);
    } catch (e: unknown) {
      setConfirmThreadDeleteOpen(false);
      setError(e instanceof Error ? e.message : "Could not delete conversations");
    } finally {
      setThreadDeleteBusy(false);
    }
  }

  async function handleSendAdminMessage() {
    if (!adminDraftText.trim() || sending) return;
    setSending(true);
    setError("");
    try {
      const created = await sendNurseAdminMessage(token, adminDraftText.trim());
      setAdminMessages((prev) => [...prev, created]);
      setAdminDraftText("");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  async function handleAssignVisitToNurse() {
    if (!selectedNurseThread?.visitId || !selectedNurseThread?.otherNurseId || assignBusy) return;
    setAssignBusy(true);
    setError("");
    try {
      const req = await createCoverRequest(
        token,
        selectedNurseThread.visitId,
        selectedNurseThread.otherNurseId,
        ""
      );
      setConfirmAssignOpen(false);
      await openNurseThread(
        selectedNurseThread.id,
        selectedNurseThread.otherNurseName,
        selectedNurseThread.topic,
        selectedNurseThread.closedAt,
        {
          coverRequestId: req.id,
          coverStatus: req.status,
          isIncoming: false,
        }
      );
      loadList(true);
    } catch (e: unknown) {
      setConfirmAssignOpen(false);
      setError(e instanceof Error ? e.message : "Could not send cover request");
    } finally {
      setAssignBusy(false);
    }
  }

  async function handleCancelCoverRequest(requestId?: number) {
    const targetId = requestId ?? selectedNurseThread?.coverRequestId;
    if (!selectedNurseThread || !targetId || assignBusy) return;
    setAssignBusy(true);
    setError("");
    try {
      await cancelCoverRequest(token, targetId);
      await openNurseThread(
        selectedNurseThread.id,
        selectedNurseThread.otherNurseName,
        selectedNurseThread.topic,
        selectedNurseThread.closedAt
      );
      loadList(true);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not cancel request");
    } finally {
      setAssignBusy(false);
    }
  }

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
        setPatientMembers(res.members || []);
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
      setPatientMembers(res.members || []);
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

  // Nurse-to-admin chat view
  if (adminChatOpen) {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: "#F5F3FF" }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <NurseSubScreenHeader
          title="Message the admin"
          onBack={() => {
            setAdminChatOpen(false);
            loadList(true);
          }}
        />

        <ScrollView
          ref={adminScrollRef}
          onContentSizeChange={() => adminScrollRef.current?.scrollToEnd({ animated: true })}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 20 }}
        >
          {adminLoading ? (
            <LoadingState count={3} />
          ) : adminMessages.length === 0 ? (
            <EmptyState
              icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
              title="Message VivoQuest Admin"
              description="Send a message to the admin team about your visit."
            />
          ) : (
            adminMessages.map((m) => {
              const isMine = m.sender_role === "NURSE";
              return (
                <View
                  key={m.id}
                  style={{
                    alignSelf: isMine ? "flex-end" : "flex-start",
                    maxWidth: "82%",
                    backgroundColor: isMine ? "#5B33D6" : "#FFFFFF",
                    borderWidth: isMine ? 0 : 1,
                    borderColor: nurseTheme.colors.line,
                    borderRadius: 18,
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    marginBottom: 10,
                  }}
                >
                  <Text style={{ fontSize: 15, color: isMine ? "#FFFFFF" : nurseTheme.colors.ink, lineHeight: 21 }}>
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
                    {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                </View>
              );
            })
          )}
        </ScrollView>

        <View
          style={{
            paddingHorizontal: 12,
            paddingVertical: 10,
            backgroundColor: nurseTheme.colors.surface,
            borderTopWidth: 1,
            borderTopColor: nurseTheme.colors.line,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
          }}
        >
          <TextInput
            value={adminDraftText}
            onChangeText={setAdminDraftText}
            placeholder="Message..."
            placeholderTextColor={nurseTheme.colors.muted}
            returnKeyType="send"
            onSubmitEditing={handleSendAdminMessage}
            accessibilityLabel="Message admin"
            style={{
              flex: 1,
              minHeight: 46,
              maxHeight: 110,
              backgroundColor: "#F5F3FF",
              borderRadius: 23,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              paddingHorizontal: 16,
              paddingVertical: 10,
              fontSize: 15.5,
              color: nurseTheme.colors.ink,
            }}
          />
          <TouchableOpacity
            disabled={sending || !adminDraftText.trim()}
            onPress={handleSendAdminMessage}
            accessibilityLabel="Send message"
            style={{
              width: 46,
              height: 46,
              borderRadius: 23,
              backgroundColor: "#5B33D6",
              alignItems: "center",
              justifyContent: "center",
              opacity: sending || !adminDraftText.trim() ? 0.45 : 1,
            }}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Send size={19} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    );
  }

  // Nurse-to-nurse thread view
  if (selectedNurseThread) {
    const coverSt = (selectedNurseThread.coverStatus || "").toUpperCase();
    const adjustedNow = nowTick + serverOffsetMs;
    const createdMs = selectedNurseThread.coverCreatedAt
      ? Date.parse(selectedNurseThread.coverCreatedAt)
      : NaN;
    const expiresMs = selectedNurseThread.coverExpiresAt
      ? Date.parse(selectedNurseThread.coverExpiresAt)
      : !Number.isNaN(createdMs)
      ? createdMs + 60 * 60 * 1000
      : NaN;
    const remainingMs = !Number.isNaN(expiresMs) ? Math.max(0, expiresMs - adjustedNow) : 0;
    const isTimerExpired =
      coverSt === "EXPIRED" || (coverSt === "PENDING" && !Number.isNaN(expiresMs) && remainingMs <= 0);
    const requestSentLabel = formatShortDateTime(selectedNurseThread.coverCreatedAt);
    const expiresAtLabel = !Number.isNaN(expiresMs)
      ? formatShortDateTime(new Date(expiresMs).toISOString())
      : "";
    const timeRemainingHMS = formatHMS(remainingMs);
    const visitDateFriendly = selectedNurseThread.coverVisitDate
      ? formatFriendlyDate(selectedNurseThread.coverVisitDate, lang)
      : "";
    const visitTimeLabel = selectedNurseThread.coverVisitTime || "";
    const visitDur = selectedNurseThread.coverVisitDuration || 60;
    const endTimeLabel = (() => {
      const m = String(visitTimeLabel).trim().toUpperCase().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
      if (!m) return "";
      let hr = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const ap = m[3];
      if (ap === "PM" && hr < 12) hr += 12;
      if (ap === "AM" && hr === 12) hr = 0;
      const endTotal = hr * 60 + min + visitDur;
      const eH24 = Math.floor((endTotal % 1440) / 60);
      const eM = endTotal % 60;
      const eAp = eH24 >= 12 ? "PM" : "AM";
      const eH12 = eH24 % 12 || 12;
      return `${eH12}:${String(eM).padStart(2, "0")} ${eAp}`;
    })();
    const careTypesStr =
      (selectedNurseThread.coverCareType && selectedNurseThread.coverCareType.length > 0
        ? selectedNurseThread.coverCareType.join(" · ")
        : "General · Care visit");
    const areaStr = selectedNurseThread.coverArea || "Mumbai";

    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: "#F5F3FF" }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        {/* Purple Header */}
        <NurseSubScreenHeader
          title="Messages"
          onBack={() => {
            setSelectedNurseThread(null);
            loadList(true);
          }}
        />

        {/* Nurse Info Card + Privacy Warning */}
        <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10 }}>
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 20,
              padding: 14,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              ...nurseTheme.shadow.card,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "#EDE7FF",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "800", color: "#5B33D6" }}>
                {getInitials(selectedNurseThread.otherNurseName)}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={{ fontSize: 16.5, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {selectedNurseThread.otherNurseName}
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 13, color: nurseTheme.colors.muted, marginTop: 1 }}>
                {selectedNurseThread.topic}
              </Text>
            </View>
            <TouchableOpacity
              disabled={!selectedNurseThread.otherNursePhone}
              onPress={() => {
                if (selectedNurseThread.otherNursePhone) {
                  Linking.openURL(`tel:${selectedNurseThread.otherNursePhone}`).catch(() => {});
                }
              }}
              style={{
                minHeight: 38,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: "#FFFFFF",
                borderWidth: 1.5,
                borderColor: "#D6CEF0",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                opacity: selectedNurseThread.otherNursePhone ? 1 : 0.45,
              }}
            >
              <Phone size={15} color="#5B33D6" strokeWidth={2.2} />
              <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#5B33D6" }}>Call</Text>
            </TouchableOpacity>
          </View>

          <View
            style={{
              backgroundColor: "#FEF3C7",
              borderRadius: 14,
              paddingHorizontal: 12,
              paddingVertical: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <AlertTriangle size={16} color="#92400E" />
            <Text style={{ flex: 1, fontSize: 12.5, fontWeight: "700", color: "#92400E", lineHeight: 17 }}>
              Do not share the patient's name or health details here until the request is accepted.
            </Text>
          </View>
        </View>

        {error ? (
          <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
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
          ref={nurseScrollRef}
          onContentSizeChange={() => nurseScrollRef.current?.scrollToEnd({ animated: true })}
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 20, gap: 10 }}
        >
          {threadLoading ? (
            <LoadingState count={3} />
          ) : nurseMessages.length === 0 && nurseCoverRequests.length === 0 ? (
            <View style={{ paddingVertical: 16, alignItems: "center" }}>
              <Text style={{ fontSize: 13.5, color: nurseTheme.colors.muted, textAlign: "center" }}>
                Say hi to check if she is free, then assign the visit below.
              </Text>
            </View>
          ) : (
            (() => {
              type TimelineItem =
                | { kind: "msg"; sortMs: number; key: string; msg: NurseMessageItem }
                | { kind: "req"; sortMs: number; key: string; req: NurseThreadCoverRequest };
              const timeline: TimelineItem[] = [
                ...nurseMessages.map((m) => ({
                  kind: "msg" as const,
                  sortMs: Date.parse(m.created_at) || 0,
                  key: `msg-${m.id}`,
                  msg: m,
                })),
                ...nurseCoverRequests.map((r) => ({
                  kind: "req" as const,
                  sortMs: (r.created_at ? Date.parse(r.created_at) : 0) || 0,
                  key: `req-${r.id}`,
                  req: r,
                })),
              ].sort((a, b) => a.sortMs - b.sortMs);

              return timeline.map((item) => {
                if (item.kind === "msg") {
                  const m = item.msg;
                  const isMine = currentUserId !== undefined && m.sender_id === currentUserId;
                  return (
                    <View
                      key={item.key}
                      style={{
                        alignSelf: isMine ? "flex-end" : "flex-start",
                        maxWidth: "82%",
                        backgroundColor: isMine ? "#5B33D6" : "#FFFFFF",
                        borderWidth: isMine ? 0 : 1,
                        borderColor: nurseTheme.colors.line,
                        borderRadius: 18,
                        paddingHorizontal: 14,
                        paddingVertical: 11,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 15,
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
                }

                const req = item.req;
                const rSt = (req.status || "").toUpperCase();
                const rCreatedMs = req.created_at ? Date.parse(req.created_at) : NaN;
                const rExpiresMs = req.expires_at
                  ? Date.parse(req.expires_at)
                  : !Number.isNaN(rCreatedMs)
                  ? rCreatedMs + 60 * 60 * 1000
                  : NaN;
                const rRemainingMs = !Number.isNaN(rExpiresMs)
                  ? Math.max(0, rExpiresMs - adjustedNow)
                  : 0;
                const rExpired =
                  rSt === "EXPIRED" ||
                  (rSt === "PENDING" && !Number.isNaN(rExpiresMs) && rRemainingMs <= 0);
                const rSentLabel = formatShortDateTime(req.created_at);
                const rExpLabel = !Number.isNaN(rExpiresMs)
                  ? formatShortDateTime(new Date(rExpiresMs).toISOString())
                  : "";
                const rHms = formatHMS(rRemainingMs);
                const rDateFriendly = req.visit_date
                  ? formatFriendlyDate(req.visit_date, lang)
                  : "";
                const rTimeLabel = req.visit_time || "";
                const rDur = req.duration_minutes || 60;
                const rEndLabel = (() => {
                  const m = String(rTimeLabel)
                    .trim()
                    .toUpperCase()
                    .match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/);
                  if (!m) return "";
                  let hr = parseInt(m[1], 10);
                  const min = parseInt(m[2], 10);
                  const ap = m[3];
                  if (ap === "PM" && hr < 12) hr += 12;
                  if (ap === "AM" && hr === 12) hr = 0;
                  const endTotal = hr * 60 + min + rDur;
                  const eH24 = Math.floor((endTotal % 1440) / 60);
                  const eM = endTotal % 60;
                  const eAp = eH24 >= 12 ? "PM" : "AM";
                  const eH12 = eH24 % 12 || 12;
                  return `${eH12}:${String(eM).padStart(2, "0")} ${eAp}`;
                })();
                const rCareStr =
                  req.care_type && req.care_type.length > 0
                    ? req.care_type.join(" · ")
                    : "General · Care visit";
                const rAreaStr = req.area || "Mumbai";

                return (
                  <View
                    key={item.key}
                    style={{
                      backgroundColor: "#FFFFFF",
                      borderRadius: 22,
                      padding: 16,
                      borderWidth: 1,
                      borderColor: nurseTheme.colors.line,
                      marginVertical: 4,
                      gap: 8,
                      ...nurseTheme.shadow.card,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "800",
                        color: "#5B33D6",
                        letterSpacing: 0.8,
                      }}
                    >
                      VISIT TO ASSIGN
                    </Text>
                    <Text style={{ fontSize: 17, fontWeight: "800", color: nurseTheme.colors.ink }}>
                      {rDateFriendly}
                      {rTimeLabel ? ` · ${rTimeLabel}${rEndLabel ? ` – ${rEndLabel}` : ""}` : ""}
                    </Text>
                    <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>
                      {rAreaStr} · {rCareStr}
                    </Text>

                    <View style={{ marginTop: 2, gap: 2 }}>
                      {rSentLabel ? (
                        <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted }}>
                          Request Sent:{" "}
                          <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>
                            {rSentLabel}
                          </Text>
                        </Text>
                      ) : null}
                      {rExpLabel ? (
                        <Text style={{ fontSize: 12.5, color: nurseTheme.colors.muted }}>
                          Expires At:{" "}
                          <Text style={{ fontWeight: "700", color: nurseTheme.colors.ink }}>
                            {rExpLabel}
                          </Text>
                        </Text>
                      ) : null}
                    </View>

                    {req.is_incoming && rSt === "PENDING" && !rExpired ? (
                      <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await acceptCoverRequest(token, req.id);
                              await openNurseThread(
                                selectedNurseThread.id,
                                selectedNurseThread.otherNurseName,
                                selectedNurseThread.topic,
                                selectedNurseThread.closedAt
                              );
                              loadList(true);
                            } catch (e: unknown) {
                              setError(
                                e instanceof Error
                                  ? e.message
                                  : "This request is no longer available"
                              );
                            }
                          }}
                          style={{
                            flex: 1,
                            minHeight: 46,
                            borderRadius: 14,
                            backgroundColor: "#5B33D6",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#FFFFFF" }}>
                            Accept
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await declineCoverRequest(token, req.id);
                              await openNurseThread(
                                selectedNurseThread.id,
                                selectedNurseThread.otherNurseName,
                                selectedNurseThread.topic,
                                selectedNurseThread.closedAt
                              );
                              loadList(true);
                            } catch {}
                          }}
                          style={{
                            flex: 1,
                            minHeight: 46,
                            borderRadius: 14,
                            backgroundColor: "#FDE8E6",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 14.5, fontWeight: "700", color: "#A31F18" }}>
                            Decline
                          </Text>
                        </TouchableOpacity>
                      </View>
                    ) : rSt === "PENDING" && !rExpired && !req.is_incoming ? (
                      <>
                        <View
                          style={{
                            backgroundColor: "#FEF3C7",
                            borderRadius: 14,
                            padding: 12,
                            marginTop: 2,
                          }}
                        >
                          <Text style={{ fontSize: 14, fontWeight: "800", color: "#78350F" }}>
                            Time Remaining: {rHms}
                          </Text>
                          <Text style={{ fontSize: 12.5, color: "#92400E", marginTop: 2 }}>
                            If she does not reply in 1 hour, call or message her.
                          </Text>
                        </View>
                        <View style={{ flexDirection: "row", gap: 10, marginTop: 4 }}>
                          <TouchableOpacity
                            disabled={!selectedNurseThread.otherNursePhone}
                            onPress={() => {
                              if (selectedNurseThread.otherNursePhone) {
                                Linking.openURL(`tel:${selectedNurseThread.otherNursePhone}`).catch(
                                  () => {}
                                );
                              }
                            }}
                            style={{
                              flex: 1,
                              minHeight: 42,
                              borderRadius: 14,
                              backgroundColor: "#FFFFFF",
                              borderWidth: 1.5,
                              borderColor: "#D6CEF0",
                              flexDirection: "row",
                              alignItems: "center",
                              justifyContent: "center",
                              gap: 6,
                              opacity: selectedNurseThread.otherNursePhone ? 1 : 0.45,
                            }}
                          >
                            <Phone size={15} color="#5B33D6" strokeWidth={2.2} />
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#5B33D6" }}>
                              Call
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            disabled={assignBusy}
                            onPress={() => handleCancelCoverRequest(req.id)}
                            style={{
                              flex: 1,
                              minHeight: 42,
                              borderRadius: 14,
                              backgroundColor: "#FDE8E6",
                              alignItems: "center",
                              justifyContent: "center",
                              opacity: assignBusy ? 0.6 : 1,
                            }}
                          >
                            <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#A31F18" }}>
                              Cancel request
                            </Text>
                          </TouchableOpacity>
                        </View>
                      </>
                    ) : rSt === "ACCEPTED" ? (
                      <View
                        style={{
                          backgroundColor: "#E6F6EC",
                          borderRadius: 12,
                          padding: 10,
                          marginTop: 2,
                        }}
                      >
                        <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#14693A" }}>
                          {req.is_transferred_back
                            ? `Transferred back${
                                req.decided_at ? ` · ${formatShortDateTime(req.decided_at)}` : ""
                              }`
                            : `${req.current_nurse_name || selectedNurseThread.otherNurseName} accepted${
                                req.decided_at ? ` · ${formatShortDateTime(req.decided_at)}` : ""
                              }`}
                        </Text>
                      </View>
                    ) : rExpired ? (
                      <View
                        style={{
                          backgroundColor: "#FDE8E6",
                          borderRadius: 12,
                          padding: 10,
                          marginTop: 2,
                        }}
                      >
                        <Text style={{ fontSize: 13.5, fontWeight: "800", color: "#A31F18" }}>
                          Request Expired
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={{
                          backgroundColor: "#F1F5F9",
                          borderRadius: 12,
                          padding: 10,
                          marginTop: 2,
                        }}
                      >
                        <Text style={{ fontSize: 13, fontWeight: "700", color: "#475569" }}>
                          Request {rSt.toLowerCase()}
                          {req.decided_at ? ` · ${formatShortDateTime(req.decided_at)}` : ""}
                        </Text>
                      </View>
                    )}
                  </View>
                );
              });
            })()
          )}

          {/* NEW transfer card: shown ONLY when opened from Find a cover nurse and no pending request for this visit */}
          {launchFromCoverSearch &&
          selectedNurseThread.visitId &&
          selectedNurseThread.canAssign &&
          !nurseCoverRequests.some(
            (r) =>
              r.visit_id === selectedNurseThread.visitId &&
              (r.status || "").toUpperCase() === "PENDING"
          ) ? (
            <View
              style={{
                backgroundColor: "#FFFFFF",
                borderRadius: 22,
                padding: 16,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                marginTop: 6,
                gap: 8,
                ...nurseTheme.shadow.card,
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: "800", color: "#5B33D6", letterSpacing: 0.8 }}>
                VISIT TO ASSIGN
              </Text>
              <Text style={{ fontSize: 17.5, fontWeight: "800", color: nurseTheme.colors.ink }}>
                {visitDateFriendly}
                {visitTimeLabel ? ` · ${visitTimeLabel}${endTimeLabel ? ` – ${endTimeLabel}` : ""}` : ""}
              </Text>
              <Text style={{ fontSize: 13, color: nurseTheme.colors.muted }}>
                {areaStr} · {careTypesStr}
              </Text>
              <TouchableOpacity
                disabled={assignBusy}
                onPress={() => setConfirmAssignOpen(true)}
                style={{
                  minHeight: 48,
                  borderRadius: 24,
                  backgroundColor: "#5B33D6",
                  alignItems: "center",
                  justifyContent: "center",
                  marginTop: 4,
                  opacity: assignBusy ? 0.6 : 1,
                }}
              >
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                  {selectedNurseThread.isOtherMainNurse
                    ? `Transfer back to ${selectedNurseThread.otherNurseName}`
                    : `Transfer this visit to ${selectedNurseThread.otherNurseName}`}
                </Text>
              </TouchableOpacity>
              <Text style={{ fontSize: 12, color: nurseTheme.colors.muted, textAlign: "center" }}>
                She has 1 hour to accept. The admin is told.
              </Text>
            </View>
          ) : null}
        </ScrollView>

        <ConfirmDialog
          visible={confirmAssignOpen}
          title={
            selectedNurseThread.isOtherMainNurse
              ? `Transfer back to ${selectedNurseThread.otherNurseName}?`
              : `Transfer this visit to ${selectedNurseThread.otherNurseName}?`
          }
          message="She will have 1 hour to accept. The admin is informed."
          confirmLabel="Send request"
          busy={assignBusy}
          onConfirm={handleAssignVisitToNurse}
          onCancel={() => setConfirmAssignOpen(false)}
        />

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
              paddingHorizontal: 12,
              paddingVertical: 10,
              backgroundColor: nurseTheme.colors.surface,
              borderTopWidth: 1,
              borderTopColor: nurseTheme.colors.line,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
            }}
          >
            <TextInput
              value={nurseDraftText}
              onChangeText={setNurseDraftText}
              placeholder="Message..."
              placeholderTextColor={nurseTheme.colors.muted}
              returnKeyType="send"
              onSubmitEditing={handleSendNurseMessage}
              accessibilityLabel="Message"
              style={{
                flex: 1,
                minHeight: 46,
                maxHeight: 110,
                backgroundColor: "#F5F3FF",
                borderRadius: 23,
                borderWidth: 1,
                borderColor: nurseTheme.colors.line,
                paddingHorizontal: 16,
                paddingVertical: 10,
                fontSize: 15.5,
                color: nurseTheme.colors.ink,
              }}
            />
            <TouchableOpacity
              disabled={sending || !nurseDraftText.trim()}
              onPress={handleSendNurseMessage}
              accessibilityLabel="Send message"
              style={{
                width: 46,
                height: 46,
                borderRadius: 23,
                backgroundColor: "#5B33D6",
                alignItems: "center",
                justifyContent: "center",
                opacity: sending || !nurseDraftText.trim() ? 0.45 : 1,
              }}
            >
              {sending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Send size={19} color="#FFFFFF" />
              )}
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
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <NurseSubScreenHeader
          title={selectedPatient.name}
          subtitle={
            patientMembers.length > 0
              ? `Care Circle: ${patientMembers.map((m) => m.full_name).join(", ")}`
              : "Patient · Non-urgent messages"
          }
          onBack={() => {
            setSelectedPatient(null);
            loadList(true);
          }}
          rightAction={
            <TouchableOpacity
              accessibilityLabel="Chat options"
              onPress={() => setHeaderMenuOpen(true)}
              style={{
                width: 48,
                height: 48,
                borderRadius: 16,
                backgroundColor: "rgba(255,255,255,0.16)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <MoreVertical size={20} color="#FFFFFF" />
            </TouchableOpacity>
          }
        />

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
          ref={patientScrollRef}
          onContentSizeChange={() => patientScrollRef.current?.scrollToEnd({ animated: true })}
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
                      {!m.is_mine && m.sender_name ? (
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: "800",
                            color: nurseTheme.colors.primary,
                            marginBottom: 3,
                          }}
                        >
                          {m.sender_name}
                          {m.sender_role ? ` · ${m.sender_role.toUpperCase()}` : ""}
                        </Text>
                      ) : null}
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
                      {m.is_edited ? `${delStr.editedLabel} · ` : ""}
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
          lang={lang}
          onCancel={() => setEditTarget(null)}
          onSave={async (newText) => {
            if (!editTarget || editBusy) return;
            setEditBusy(true);
            try {
              const updated = await editChatMessage(token, editTarget.id, newText);
              setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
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

  const qLower = searchQuery.trim().toLowerCase();
  const filteredPatientThreads = qLower
    ? threads.filter((t) => (t.patient.name || "").toLowerCase().includes(qLower))
    : threads;
  const filteredNurseThreads = qLower
    ? nurseThreads.filter((th) => (th.other_nurse_name || "").toLowerCase().includes(qLower))
    : nurseThreads;

  // Messages List View
  return (
    <View style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}>
      <NurseTopBar
        lang={lang}
        unreadNotifs={unreadNotifs}
        onOpenNotifications={onOpenNotifications}
      />
      <ScrollView
        style={{ flex: 1, backgroundColor: nurseTheme.colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: 28 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadList(true)} />}
      >
      {!isOnline ? (
        <View
          style={{
            backgroundColor: "#FEF3C7",
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 8,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <WifiOff size={15} color="#92400E" />
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#92400E" }}>
            Offline · messages will send when back online
          </Text>
        </View>
      ) : null}

      <Text
        style={{
          fontSize: 25,
          fontFamily: getNurseFont(lang, "extrabold"),
          fontWeight: "800",
          color: nurseTheme.colors.ink,
          marginBottom: 12,
        }}
      >
        {getNurseStr(lang, "tabMessages")}
      </Text>

      {/* Patients (n) / Nurses (n) segmented switch */}
      <View
        style={{
          flexDirection: "row",
          backgroundColor: "#EDE7FF",
          borderRadius: 16,
          padding: 4,
          marginBottom: 12,
          gap: 4,
        }}
      >
        {(
          [
            {
              key: "patients" as const,
              label: `${getNurseStr(lang, "patientsSegment")} ${threads.length}`,
            },
            {
              key: "nurses" as const,
              label: `${getNurseStr(lang, "nursesSegment")} ${nurseThreads.length}`,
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
                minHeight: 42,
                borderRadius: 12,
                backgroundColor: active ? "#5B33D6" : "transparent",
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 8,
              }}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: "700",
                  color: active ? "#FFFFFF" : nurseTheme.colors.ink,
                }}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Search chats */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          backgroundColor: nurseTheme.colors.surface,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: nurseTheme.colors.line,
          paddingHorizontal: 14,
          minHeight: 46,
          marginBottom: 14,
          gap: 10,
        }}
      >
        <Search size={18} color={nurseTheme.colors.muted} strokeWidth={2.2} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search chats"
          placeholderTextColor={nurseTheme.colors.muted}
          style={{
            flex: 1,
            fontSize: 15,
            color: nurseTheme.colors.ink,
            paddingVertical: 8,
          }}
        />
      </View>

      {toastBanner ? (
        <View
          style={{
            backgroundColor: "#E6F6EC",
            borderRadius: 12,
            paddingHorizontal: 14,
            paddingVertical: 10,
            marginBottom: 12,
            borderWidth: 1,
            borderColor: "#A7E3BE",
          }}
        >
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#14693A" }}>
            {toastBanner}
          </Text>
        </View>
      ) : null}

      {error ? <ErrorState message={error} onRetry={() => loadList(false)} /> : null}

      {loading ? (
        <LoadingState count={3} />
      ) : segment === "nurses" ? (
        <View style={{ gap: 12 }}>
          {/* Find a cover nurse card */}
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 22,
              borderWidth: 1,
              borderColor: nurseTheme.colors.line,
              padding: 16,
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              ...nurseTheme.shadow.card,
            }}
          >
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 14,
                backgroundColor: "#5B33D6",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Users size={20} color="#FFFFFF" strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 14.5, fontWeight: "800", color: nurseTheme.colors.ink }}>
                Can't attend a visit?
              </Text>
              <Text style={{ fontSize: 12, color: nurseTheme.colors.muted, marginTop: 2, lineHeight: 16 }}>
                Ask a nearby nurse who is free at that time.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => onFindCoverNurse?.()}
              style={{
                minHeight: 40,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: "#5B33D6",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" }}>
                Find a cover nurse
              </Text>
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 }}>
            <Text style={{ fontSize: 11.5, fontWeight: "800", color: nurseTheme.colors.muted, letterSpacing: 0.8 }}>
              COVER REQUESTS
            </Text>
            {filteredNurseThreads.length > 0 ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {threadSelectMode && selectedThreadIds.length > 0 ? (
                  <TouchableOpacity
                    onPress={() => setConfirmThreadDeleteOpen(true)}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      backgroundColor: "#FDE8E6",
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 10,
                    }}
                  >
                    <Trash2 size={14} color="#A31F18" />
                    <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#A31F18" }}>
                      Delete ({selectedThreadIds.length})
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  onPress={() => {
                    if (threadSelectMode) {
                      setThreadSelectMode(false);
                      setSelectedThreadIds([]);
                    } else {
                      setThreadSelectMode(true);
                    }
                  }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 10,
                    backgroundColor: threadSelectMode ? "#EDE7FF" : "#FFFFFF",
                    borderWidth: 1,
                    borderColor: nurseTheme.colors.line,
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#5B33D6" }}>
                    {threadSelectMode ? "Cancel" : "Select"}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {filteredNurseThreads.length === 0 ? (
            <EmptyState
              icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
              title={getNurseStr(lang, "noNurseThreads")}
              description={getNurseStr(lang, "noNurseThreadsDesc")}
            />
          ) : (
            <View style={{ gap: 10 }}>
              {filteredNurseThreads.map((th) => {
                const otherName = th.other_nurse_name || getNurseStr(lang, "nursesSegment");
                const vDate = th.cover_visit_date || (th.visit_id ? visitDateById[th.visit_id] : undefined);
                const topic = vDate
                  ? getNurseStr(lang, "coverForTopic", { date: formatFriendlyDate(vDate, lang) })
                  : getNurseStr(lang, "coverRequestTopic");
                const reqSt = th.cover_request_id
                  ? (th.cover_request_status || (th.closed_at ? "CLOSED" : "PENDING")).toUpperCase()
                  : "CHAT";
                const statusBg =
                  reqSt === "ACCEPTED"
                    ? "#E6F6EC"
                    : reqSt === "DECLINED" || reqSt === "CANCELLED"
                    ? "#FDE8E6"
                    : reqSt === "EXPIRED" || reqSt === "CLOSED"
                    ? "#F1F5F9"
                    : reqSt === "CHAT"
                    ? "#EDE7FF"
                    : "#FEF3C7";
                const statusColor =
                  reqSt === "ACCEPTED"
                    ? "#14693A"
                    : reqSt === "DECLINED" || reqSt === "CANCELLED"
                    ? "#A31F18"
                    : reqSt === "EXPIRED" || reqSt === "CLOSED"
                    ? "#475569"
                    : reqSt === "CHAT"
                    ? "#5B33D6"
                    : "#92400E";
                const statusLabel =
                  reqSt === "ACCEPTED"
                    ? `${th.is_back_with_main ? "Transferred back" : "Accepted"}${
                        vDate ? ` · ${formatFriendlyDate(vDate, lang)}` : ""
                      }${th.cover_visit_time ? ` · ${th.cover_visit_time}` : ""}`
                    : reqSt === "DECLINED"
                    ? "Declined"
                    : reqSt === "CANCELLED"
                    ? "Cancelled"
                    : reqSt === "EXPIRED" || reqSt === "CLOSED"
                    ? "Expired"
                    : reqSt === "CHAT"
                    ? "Chat open"
                    : "Waiting for reply";

                const isSelected = selectedThreadIds.includes(th.id);
                return (
                  <View
                    key={th.id}
                    style={{
                      backgroundColor: isSelected ? "#F5F3FF" : "#FFFFFF",
                      borderRadius: 20,
                      borderWidth: isSelected ? 1.5 : 1,
                      borderColor: isSelected ? "#5B33D6" : nurseTheme.colors.line,
                      padding: 14,
                      ...nurseTheme.shadow.card,
                    }}
                  >
                    <TouchableOpacity
                      onLongPress={() => {
                        if (!threadSelectMode) setThreadSelectMode(true);
                        if (!isSelected) toggleThreadSelection(th.id);
                      }}
                      onPress={() => {
                        if (threadSelectMode) {
                          toggleThreadSelection(th.id);
                          return;
                        }
                        openNurseThread(th.id, otherName, topic, th.closed_at, {
                          coverRequestId: th.cover_request_id,
                          coverStatus: th.cover_request_status,
                          isIncoming: th.is_incoming,
                          fromCoverSearch: false,
                        });
                      }}
                      style={{ flexDirection: "row", alignItems: "center", gap: 12 }}
                    >
                      {threadSelectMode ? (
                        <View
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 12,
                            borderWidth: 2,
                            borderColor: isSelected ? "#5B33D6" : "#C4B5FD",
                            backgroundColor: isSelected ? "#5B33D6" : "#FFFFFF",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {isSelected ? <Check size={14} color="#FFFFFF" strokeWidth={3} /> : null}
                        </View>
                      ) : null}
                      <View
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: 23,
                          backgroundColor: statusBg,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 15, fontWeight: "800", color: statusColor }}>
                          {getInitials(otherName)}
                        </Text>
                      </View>

                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                          <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink, flex: 1 }}>
                            {otherName}
                          </Text>
                          {th.last_message ? (
                            <Text style={{ fontSize: 12, color: nurseTheme.colors.muted, marginLeft: 8 }}>
                              {new Date(th.last_message.created_at).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </Text>
                          ) : null}
                        </View>
                        <Text numberOfLines={1} style={{ fontSize: 13.5, color: nurseTheme.colors.muted, marginTop: 2 }}>
                          {th.last_message ? th.last_message.text : topic}
                        </Text>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                          <View
                            style={{
                              backgroundColor: statusBg,
                              borderRadius: 999,
                              paddingHorizontal: 10,
                              paddingVertical: 3,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: "700", color: statusColor }}>
                              {statusLabel}
                            </Text>
                          </View>
                          {th.unread_count > 0 ? (
                            <View
                              style={{
                                minWidth: 22,
                                height: 22,
                                borderRadius: 11,
                                backgroundColor: "#5B33D6",
                                alignItems: "center",
                                justifyContent: "center",
                                paddingHorizontal: 6,
                              }}
                            >
                              <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}>
                                {th.unread_count}
                              </Text>
                            </View>
                          ) : null}
                        </View>
                      </View>
                    </TouchableOpacity>

                    {th.is_incoming && reqSt === "PENDING" && th.cover_request_id ? (
                      <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await acceptCoverRequest(token, th.cover_request_id!);
                              loadList(true);
                            } catch (e: unknown) {
                              setError(e instanceof Error ? e.message : "This request is no longer available");
                            }
                          }}
                          style={{
                            flex: 1,
                            minHeight: 40,
                            borderRadius: 12,
                            backgroundColor: "#5B33D6",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>Accept</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={async () => {
                            try {
                              await declineCoverRequest(token, th.cover_request_id!);
                              loadList(true);
                            } catch {}
                          }}
                          style={{
                            flex: 1,
                            minHeight: 40,
                            borderRadius: 12,
                            backgroundColor: "#FDE8E6",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#A31F18" }}>Decline</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
        </View>
      ) : filteredPatientThreads.length === 0 ? (
        <EmptyState
          icon={<MessageSquare size={26} color={nurseTheme.colors.primary} />}
          title="No active patient threads"
          description="Messages with your currently assigned patients will appear here."
        />
      ) : (
        <View style={{ gap: 10 }}>
          {filteredPatientThreads.map(({ patient, latestMessage, unreadCount }) => {
            const hasVisitToday = visitTodayPatientIds.has(patient.id);
            const isDeletedPreview = Boolean(
              latestMessage &&
                ((latestMessage as { is_deleted?: boolean }).is_deleted ||
                  latestMessage.body === "This message was deleted")
            );
            return (
              <TouchableOpacity
                key={patient.id}
                onPress={() => openThread(patient)}
                style={{
                  backgroundColor: "#FFFFFF",
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: nurseTheme.colors.line,
                  padding: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  ...nurseTheme.shadow.card,
                }}
              >
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 23,
                    backgroundColor: "#EDE7FF",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "800", color: "#5B33D6" }}>
                    {getInitials(patient.name)}
                  </Text>
                </View>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: "800", color: nurseTheme.colors.ink, flex: 1 }}>
                      {patient.name}
                    </Text>
                    {latestMessage ? (
                      <Text style={{ fontSize: 12, color: nurseTheme.colors.muted, marginLeft: 8 }}>
                        {new Date(latestMessage.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </Text>
                    ) : null}
                  </View>

                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13.5,
                      color: nurseTheme.colors.muted,
                      fontStyle: isDeletedPreview ? "italic" : "normal",
                      marginTop: 2,
                    }}
                  >
                    {latestMessage ? latestMessage.body : "Tap to send a message"}
                  </Text>

                  {hasVisitToday || unreadCount > 0 ? (
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
                      {hasVisitToday ? (
                        <View
                          style={{
                            backgroundColor: "#EDE7FF",
                            borderRadius: 999,
                            paddingHorizontal: 10,
                            paddingVertical: 3,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#5B33D6" }}>
                            Visit today
                          </Text>
                        </View>
                      ) : (
                        <View />
                      )}
                      {unreadCount > 0 ? (
                        <View
                          style={{
                            minWidth: 22,
                            height: 22,
                            borderRadius: 11,
                            backgroundColor: "#5B33D6",
                            alignItems: "center",
                            justifyContent: "center",
                            paddingHorizontal: 6,
                          }}
                        >
                          <Text style={{ color: "#FFFFFF", fontSize: 11.5, fontWeight: "700" }}>
                            {unreadCount}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <Text
        style={{
          fontSize: 12.5,
          color: nurseTheme.colors.muted,
          textAlign: "center",
          marginTop: 16,
          lineHeight: 18,
        }}
      >
        {segment === "nurses"
          ? "Nurse-to-nurse coordination only. Patient names and health details are shared only after a nurse accepts the cover."
          : "For non-urgent messages with assigned patients only. For urgent issues, contact the doctor or clinic directly."}
      </Text>
      </ScrollView>

      <ConfirmDialog
        visible={confirmThreadDeleteOpen}
        title="Delete conversation(s)?"
        message="Are you sure you want to delete the selected conversation(s)?"
        confirmLabel="Delete"
        danger={true}
        busy={threadDeleteBusy}
        onConfirm={handleConfirmDeleteThreads}
        onCancel={() => setConfirmThreadDeleteOpen(false)}
      />
    </View>
  );
}
