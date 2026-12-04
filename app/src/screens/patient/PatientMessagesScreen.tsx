import React, { useCallback, useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { MessageCircle, Send, Shield } from "lucide-react-native";
import { fetchMessages, MessagesThreadResponse, sendMessage } from "../../api";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { EmptyState, ErrorState, LoadingState } from "../../components/States";
import { theme } from "../../theme";

export default function PatientMessagesScreen({
  token,
  patientName,
  onBack,
}: {
  token: string;
  patientName: string;
  onBack: () => void;
}) {
  const [thread, setThread] = useState<MessagesThreadResponse | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (isRefresh = false) => {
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
  }, [token]);

  useEffect(() => {
    load(false);
  }, [load]);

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

  const nurseName = thread?.assigned_nurse?.full_name || "Assigned Nurse";

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <PatientAppHeader
        title={thread?.assigned_nurse ? nurseName : "Care Team Messages"}
        patientName={patientName}
        onBack={onBack}
      />

      <View
        style={{
          marginHorizontal: 16,
          marginTop: 10,
          backgroundColor: theme.colors.infoBg,
          borderColor: theme.colors.infoBorder,
          borderWidth: 1,
          borderRadius: theme.radii.md,
          padding: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Shield size={16} color={theme.colors.infoText} />
        <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.infoText, flex: 1 }}>
          For non-urgent care questions with your assigned nurse. In an emergency, contact your hospital or local emergency services immediately.
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 20, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <ErrorState message={error} onRetry={() => load(false)} /> : null}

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
            description="Ask non-urgent questions about your upcoming home visit or daily routine."
          />
        ) : (
          thread.messages.map((m) => (
            <View
              key={m.id}
              style={{
                alignSelf: m.is_mine ? "flex-end" : "flex-start",
                maxWidth: "82%",
                marginBottom: 10,
              }}
            >
              <View
                style={{
                  backgroundColor: m.is_mine ? theme.colors.primary : theme.colors.card,
                  borderRadius: 16,
                  borderWidth: m.is_mine ? 0 : 1,
                  borderColor: theme.colors.border,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  ...theme.shadow.card,
                }}
              >
                <Text style={{ fontSize: 14, color: m.is_mine ? "#FFFFFF" : theme.colors.textPrimary, lineHeight: 20 }}>
                  {m.body}
                </Text>
              </View>
              <Text
                style={{
                  fontSize: 12,
                  color: theme.colors.textSecondary,
                  marginTop: 3,
                  textAlign: m.is_mine ? "right" : "left",
                }}
              >
                {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                {m.is_mine ? (m.is_read ? " • Read" : " • Sent") : ""}
              </Text>
            </View>
          ))
        )}
      </ScrollView>

      {thread?.assigned_nurse ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 10,
            backgroundColor: theme.colors.card,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
          }}
        >
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={`Message ${nurseName}...`}
            multiline
            style={{
              flex: 1,
              minHeight: 42,
              maxHeight: 96,
              backgroundColor: theme.colors.neutralBg,
              borderRadius: theme.radii.md,
              paddingHorizontal: 12,
              paddingVertical: 10,
              fontSize: 14,
              color: theme.colors.textPrimary,
            }}
          />
          <TouchableOpacity
            disabled={sending || !draft.trim()}
            onPress={handleSend}
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: theme.colors.primary,
              alignItems: "center",
              justifyContent: "center",
              opacity: sending || !draft.trim() ? 0.5 : 1,
            }}
          >
            <Send size={18} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
