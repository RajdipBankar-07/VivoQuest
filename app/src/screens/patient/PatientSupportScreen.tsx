import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { MessageCircle, Plus, Send } from "lucide-react-native";
import {
  askAboutCharge,
  CheckinInputMethod,
  fetchSupportThreadDetail,
  fetchSupportThreads,
  sendSupportMessage,
  SupportMessageItem,
  SupportThreadSummary,
  SupportTopic,
} from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { VoiceLangChoice, VoiceNoteInput } from "../../components/VoiceNoteInput";
import { AppLang, getStr } from "../../i18n";
import { theme } from "../../theme";

export interface ChargeQuestionContext {
  itemId: number;
  itemName: string;
  itemTotal: number;
  visitId: number;
}

export default function PatientSupportScreen({
  token,
  patientName,
  lang = "en",
  initialChargeContext = null,
  onClearChargeContext,
  onUnreadChange,
  onBack,
  onOpenNotifications,
}: {
  token: string;
  patientName: string;
  lang?: AppLang;
  initialChargeContext?: ChargeQuestionContext | null;
  onClearChargeContext?: () => void;
  onUnreadChange?: (count: number) => void;
  onBack: () => void;
  onOpenNotifications?: () => void;
}) {
  const [threads, setThreads] = useState<SupportThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(null);
  const [activeClosed, setActiveClosed] = useState(false);
  const [messages, setMessages] = useState<SupportMessageItem[]>([]);
  const [composeNew, setComposeNew] = useState(Boolean(initialChargeContext));
  const [topic, setTopic] = useState<SupportTopic>(
    initialChargeContext ? "CHARGE" : "GENERAL"
  );
  const [chargeCtx, setChargeCtx] = useState<ChargeQuestionContext | null>(
    initialChargeContext
  );
  const [draftText, setDraftText] = useState("");
  const [inputMethod, setInputMethod] = useState<CheckinInputMethod>("TYPED");
  const [voiceLang, setVoiceLang] = useState<VoiceLangChoice>(
    lang === "mr" || lang === "hi" ? lang : "en"
  );
  const [loading, setLoading] = useState(true);
  const [threadLoading, setThreadLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [androidKbHeight, setAndroidKbHeight] = useState(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    const showSub = Keyboard.addListener("keyboardDidShow", (e) => {
      setAndroidKbHeight(e.endCoordinates?.height || 0);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    });
    const hideSub = Keyboard.addListener("keyboardDidHide", () => {
      setAndroidKbHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const loadThreads = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError("");
      try {
        const list = await fetchSupportThreads(token);
        setThreads(list);
        onUnreadChange?.(list.reduce((acc, t) => acc + (t.unread_count || 0), 0));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : "Could not load support threads");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, onUnreadChange]
  );

  useEffect(() => {
    loadThreads(false);
  }, [loadThreads]);

  useEffect(() => {
    if (initialChargeContext) {
      setChargeCtx(initialChargeContext);
      setTopic("CHARGE");
      setComposeNew(true);
      setActiveThreadId(null);
      onClearChargeContext?.();
    }
  }, [initialChargeContext, onClearChargeContext]);

  async function openThread(threadId: number) {
    setActiveThreadId(threadId);
    setComposeNew(false);
    setThreadLoading(true);
    setError("");
    try {
      const res = await fetchSupportThreadDetail(token, threadId);
      setMessages(res.messages || []);
      setActiveClosed(res.thread.status === "CLOSED");
      setThreads((prev) => {
        const next = prev.map((t) => (t.id === threadId ? { ...t, unread_count: 0 } : t));
        onUnreadChange?.(next.reduce((acc, t) => acc + (t.unread_count || 0), 0));
        return next;
      });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not load messages");
    } finally {
      setThreadLoading(false);
    }
  }

  async function handleSend() {
    if (!draftText.trim() || sending || activeClosed) return;
    setSending(true);
    setError("");
    try {
      if (composeNew && chargeCtx) {
        const res = await askAboutCharge(token, chargeCtx.itemId, draftText.trim());
        setDraftText("");
        setChargeCtx(null);
        setComposeNew(false);
        await openThread(res.thread_id);
        await loadThreads(true);
      } else if (activeThreadId) {
        const res = await sendSupportMessage(token, {
          thread_id: activeThreadId,
          text: draftText.trim(),
        });
        setMessages((prev) => [...prev, res.message]);
        setDraftText("");
      } else {
        const res = await sendSupportMessage(token, {
          topic,
          text: draftText.trim(),
        });
        setDraftText("");
        setComposeNew(false);
        await openThread(res.thread_id);
        await loadThreads(true);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Could not send message");
    } finally {
      setSending(false);
    }
  }

  const TOPICS: { key: SupportTopic; label: string }[] = [
    { key: "GENERAL", label: getStr(lang, "topicGeneral") },
    { key: "CHARGE", label: getStr(lang, "topicCharge") },
    { key: "VISIT", label: getStr(lang, "topicVisit") },
    { key: "OTHER", label: getStr(lang, "topicOther") },
  ];

  const supportCopy = (() => {
    if (lang === "mr") {
      return {
        promptTitle: "तुम्हाला कशाबद्दल मदत हवी आहे?",
        promptSub: "खालीलपैकी विषय निवडा आणि तुमचा प्रश्न लिहा किंवा बोला.",
        quickLabel: "झटपट सुरू करा:",
        hints: {
          GENERAL: "ॲप किंवा खात्याबद्दल कोणतीही मदत",
          CHARGE: "पेमेंट, बिल किंवा विमा परतावा प्रश्न",
          VISIT: "नर्स व्हिजिट किंवा वेळेबद्दल मदत",
          OTHER: "विमा क्लेम, कागदपत्रे किंवा इतर प्रश्न",
        } as Record<SupportTopic, string>,
        starters: {
          GENERAL: "मला माझ्या खात्याबद्दल मदत हवी आहे.",
          CHARGE: "मला माझ्या पेमेंट / परताव्याबद्दल विचारायचे आहे.",
          VISIT: "मला माझ्या नर्स व्हिजिटच्या वेळेबद्दल मदत हवी आहे.",
          OTHER: "मला माझ्या विमा क्लेम / कागदपत्रांबद्दल मदत हवी आहे.",
        } as Record<SupportTopic, string>,
        placeholder: "तुमचा संदेश येथे लिहा किंवा माईक वापरा...",
      };
    }
    if (lang === "hi") {
      return {
        promptTitle: "आपको किस विषय में मदद चाहिए?",
        promptSub: "नीचे विषय चुनें और अपना सवाल लिखें या माइक से बोलें।",
        quickLabel: "जल्दी शुरू करें:",
        hints: {
          GENERAL: "ऐप या खाते से जुड़ी सामान्य मदद",
          CHARGE: "भुगतान, बिल या बीमा रिफंड सवाल",
          VISIT: "नर्स विज़िट या समय से जुड़ी मदद",
          OTHER: "बीमा क्लेम, दस्तावेज़ या अन्य सवाल",
        } as Record<SupportTopic, string>,
        starters: {
          GENERAL: "मुझे अपने खाते से जुड़ी मदद चाहिए।",
          CHARGE: "मुझे अपने भुगतान / रिफंड के बारे में पूछना है।",
          VISIT: "मुझे अपनी नर्स विज़िट के समय में मदद चाहिए।",
          OTHER: "मुझे अपने बीमा क्लेम / दस्तावेज़ में मदद चाहिए।",
        } as Record<SupportTopic, string>,
        placeholder: "अपना संदेश यहाँ लिखें या माइक दबाएँ...",
      };
    }
    return {
      promptTitle: "What do you need help with?",
      promptSub: "Pick a topic below, then type or speak your message.",
      quickLabel: "Quick start:",
      hints: {
        GENERAL: "General help with app or account",
        CHARGE: "Payments, bills, or insurance refunds",
        VISIT: "Nurse visits, schedule, or care updates",
        OTHER: "Insurance claims, documents, or other help",
      } as Record<SupportTopic, string>,
      starters: {
        GENERAL: "I need help with my VivoQuest account.",
        CHARGE: "I have a question about my payment or refund.",
        VISIT: "I need help with my upcoming nurse visit.",
        OTHER: "I need help with my insurance claim or documents.",
      } as Record<SupportTopic, string>,
      placeholder: "Type your message here or tap mic...",
    };
  })();

  // Thread detail OR New Message composer view
  if (activeThreadId !== null || composeNew) {
    return (
      <KeyboardAvoidingView
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          paddingBottom: Platform.OS === "android" ? androidKbHeight : 0,
        }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <PatientAppHeader
          title={getStr(lang, "contactSupport")}
          patientName={patientName}
          lang={lang}
          onBack={() => {
            setActiveThreadId(null);
            setComposeNew(false);
            setChargeCtx(null);
            setActiveClosed(false);
            loadThreads(true);
          }}
          onOpenNotifications={onOpenNotifications}
        />

        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 20, gap: 10, flexGrow: 1 }}
          onContentSizeChange={() => {
            if (messages.length > 0) scrollRef.current?.scrollToEnd({ animated: false });
          }}
        >
          {composeNew ? (
            <View
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 14,
                gap: 10,
              }}
            >
              <View>
                <Text style={{ fontSize: 16, fontWeight: "800", color: theme.colors.textPrimary }}>
                  {supportCopy.promptTitle}
                </Text>
                <Text style={{ fontSize: 12.5, color: theme.colors.textSecondary, marginTop: 2 }}>
                  {supportCopy.promptSub}
                </Text>
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {TOPICS.map((tp) => {
                  const active = topic === tp.key;
                  return (
                    <TouchableOpacity
                      key={tp.key}
                      disabled={sending}
                      onPress={() => setTopic(tp.key)}
                      style={{
                        minHeight: 40,
                        paddingHorizontal: 14,
                        borderRadius: theme.radii.full,
                        borderWidth: 1,
                        borderColor: active ? theme.colors.primary : theme.colors.border,
                        backgroundColor: active ? theme.colors.primary : theme.colors.background,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13.5,
                          fontWeight: "700",
                          color: active ? "#FFFFFF" : theme.colors.textPrimary,
                        }}
                      >
                        {tp.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View
                style={{
                  backgroundColor: theme.colors.primaryTint,
                  borderRadius: theme.radii.md,
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: theme.colors.primaryDark }}>
                  {supportCopy.hints[topic]}
                </Text>
              </View>

              {!draftText.trim() ? (
                <TouchableOpacity
                  onPress={() => {
                    setDraftText(supportCopy.starters[topic]);
                    setInputMethod("TYPED");
                  }}
                  style={{
                    borderRadius: theme.radii.md,
                    borderWidth: 1,
                    borderStyle: "dashed",
                    borderColor: theme.colors.primary,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>
                    {supportCopy.quickLabel}{" "}
                    <Text style={{ fontWeight: "700", color: theme.colors.primaryDark }}>
                      "{supportCopy.starters[topic]}"
                    </Text>
                  </Text>
                </TouchableOpacity>
              ) : null}

              {chargeCtx ? (
                <View
                  style={{
                    backgroundColor: theme.colors.primaryTint,
                    borderRadius: theme.radii.md,
                    borderWidth: 1,
                    borderColor: theme.colors.primarySoft,
                    padding: 12,
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primaryDark }}>
                    {chargeCtx.itemName} · ₹{chargeCtx.itemTotal} (Visit #{chargeCtx.visitId})
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {error ? <ErrorState message={error} onRetry={() => activeThreadId && openThread(activeThreadId)} /> : null}

          {threadLoading ? (
            <LoadingState count={3} />
          ) : !composeNew && messages.length === 0 ? (
            <EmptyState
              icon={<MessageCircle size={24} color={theme.colors.primary} />}
              title={getStr(lang, "noSupportThreads")}
              description={getStr(lang, "noSupportThreadsDesc")}
            />
          ) : (
            messages.map((m) => {
              const isMine = m.sender === "PATIENT";
              return (
                <View
                  key={m.id}
                  style={{
                    alignSelf: isMine ? "flex-end" : "flex-start",
                    maxWidth: "82%",
                    backgroundColor: isMine ? theme.colors.primary : theme.colors.card,
                    borderWidth: isMine ? 0 : 1,
                    borderColor: theme.colors.border,
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                  }}
                >
                  <Text style={{ fontSize: 15, color: isMine ? "#FFFFFF" : theme.colors.textPrimary, lineHeight: 21 }}>
                    {m.text}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      color: isMine ? theme.colors.primarySoft : theme.colors.textSecondary,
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

        {activeClosed ? (
          <View
            style={{
              padding: 16,
              backgroundColor: theme.colors.card,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              alignItems: "center",
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.textSecondary }}>
              This support thread is closed.
            </Text>
          </View>
        ) : (
          <View
            style={{
              padding: 12,
              backgroundColor: theme.colors.card,
              borderTopWidth: 1,
              borderTopColor: theme.colors.border,
              gap: 8,
            }}
          >
            <VoiceNoteInput
              value={draftText}
              onChangeText={setDraftText}
              inputMethod={inputMethod}
              onChangeInputMethod={setInputMethod}
              originalLang={voiceLang}
              onChangeOriginalLang={setVoiceLang}
              appLang={lang}
              placeholder={supportCopy.placeholder}
              accessibilityLabel={supportCopy.placeholder}
              multiline={true}
              minHeight={48}
            />
            <TouchableOpacity
              disabled={sending || !draftText.trim()}
              onPress={handleSend}
              accessibilityLabel="Send support message"
              style={{
                minHeight: 48,
                borderRadius: theme.radii.md,
                backgroundColor: theme.colors.primary,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                opacity: sending || !draftText.trim() ? 0.5 : 1,
              }}
            >
              {sending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Send size={18} color="#FFFFFF" />}
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
                Send
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <PatientAppHeader
        title={getStr(lang, "contactSupport")}
        patientName={patientName}
        lang={lang}
        onBack={onBack}
        onOpenNotifications={onOpenNotifications}
      />

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadThreads(true)} />}
      >
        <TouchableOpacity
          onPress={() => {
            setComposeNew(true);
            setTopic("GENERAL");
            setMessages([]);
          }}
          accessibilityLabel={getStr(lang, "startSupportMessage")}
          style={{
            minHeight: 48,
            borderRadius: theme.radii.md,
            backgroundColor: theme.colors.primary,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
          }}
        >
          <Plus size={18} color="#FFFFFF" />
          <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
            {getStr(lang, "startSupportMessage")}
          </Text>
        </TouchableOpacity>

        {error ? <ErrorState message={error} onRetry={() => loadThreads(false)} /> : null}

        {loading ? (
          <LoadingState count={3} />
        ) : threads.length === 0 ? (
          <EmptyState
            icon={<MessageCircle size={24} color={theme.colors.primary} />}
            title={getStr(lang, "noSupportThreads")}
            description={getStr(lang, "noSupportThreadsDesc")}
          />
        ) : (
          threads.map((th) => (
            <TouchableOpacity
              key={th.id}
              onPress={() => openThread(th.id)}
              style={{
                backgroundColor: theme.colors.card,
                borderRadius: theme.radii.lg,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 15,
                gap: 6,
                minHeight: 68,
                ...theme.shadow.card,
              }}
            >
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: theme.colors.primary }}>
                  {th.topic} · {th.status}
                </Text>
                {th.unread_count > 0 ? (
                  <View
                    style={{
                      minWidth: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: theme.colors.dangerText,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingHorizontal: 6,
                    }}
                  >
                    <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "700" }}>
                      {th.unread_count}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text numberOfLines={2} style={{ fontSize: 14.5, color: theme.colors.textPrimary }}>
                {th.last_message ? th.last_message.text : "Tap to view messages"}
              </Text>
            </TouchableOpacity>
          ))
        )}
      </ScrollView>
    </View>
  );
}
