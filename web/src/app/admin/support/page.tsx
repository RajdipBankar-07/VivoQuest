"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Send, XCircle } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  PageHeader,
  Skeleton,
  StatusChip,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface SupportThreadRow {
  id: number;
  patient_id: number;
  topic: string;
  linked_item_id: number | null;
  linked_item_context: {
    id: number;
    name: string;
    total: number;
    status: string;
    admin_note: string;
  } | null;
  visit_id: number | null;
  status: "OPEN" | "CLOSED";
  created_at: string;
  closed_at: string | null;
  last_message: {
    id: number;
    sender: "PATIENT" | "ADMIN";
    text: string;
    created_at: string;
  } | null;
}

interface SupportMessageRow {
  id: number;
  sender: "PATIENT" | "ADMIN";
  text: string;
  created_at: string;
  read_at: string | null;
}

export default function AdminSupportInboxPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [filter, setFilter] = useState<"all" | "open" | "charge">("open");
  const [threads, setThreads] = useState<SupportThreadRow[]>([]);
  const [selectedThread, setSelectedThread] = useState<SupportThreadRow | null>(null);
  const [messages, setMessages] = useState<SupportMessageRow[]>([]);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadThreads = useCallback(async (token: string, mode: "all" | "open" | "charge") => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (mode === "open") qs.set("status", "OPEN");
      if (mode === "charge") qs.set("topic", "CHARGE");
      const url = `${API_URL}/admin/support/threads${qs.toString() ? `?${qs.toString()}` : ""}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (!res.ok) {
        setError("Could not load support threads.");
        return;
      }
      setThreads(await res.json());
    } catch {
      setError("Could not reach backend.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadThreads(sess.token, filter);
  }, [filter, loadThreads, router]);

  async function openThread(th: SupportThreadRow) {
    const sess = getAdminSession();
    if (!sess) return;
    setSelectedThread(th);
    setDetailLoading(true);
    try {
      const res = await fetch(`${API_URL}/admin/support/threads/${th.id}`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setMessages(data.messages || []);
      }
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleReply() {
    if (!selectedThread || !replyText.trim() || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("reply");
    try {
      const res = await fetch(`${API_URL}/admin/support/threads/${selectedThread.id}/reply`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: replyText.trim() }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not send reply.", tone: "error" });
        return;
      }
      const created = await res.json();
      setMessages((prev) => [...prev, created]);
      setReplyText("");
      setToast({ open: true, msg: "Reply sent to patient.", tone: "success" });
      await loadThreads(sess.token, filter);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCloseThread() {
    if (!selectedThread || busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("close");
    try {
      const res = await fetch(`${API_URL}/admin/support/threads/${selectedThread.id}/close`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not close thread.", tone: "error" });
        return;
      }
      setSelectedThread((prev) => (prev ? { ...prev, status: "CLOSED" } : prev));
      setToast({ open: true, msg: "Thread closed.", tone: "success" });
      await loadThreads(sess.token, filter);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell
      title="Patient Support Inbox"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: "open", label: "Open" },
              { key: "charge", label: "Charge questions" },
              { key: "all", label: "All threads" },
            ] as const
          ).map((f) => (
            <Button
              key={f.key}
              size="sm"
              variant={filter === f.key ? "primary" : "secondary"}
              disabled={busyKey !== null}
              onClick={() => setFilter(f.key)}
            >
              {f.label}
            </Button>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-3">
            <Card title={`Threads (${threads.length})`}>
              {loading ? (
                <Skeleton className="h-32 w-full" />
              ) : threads.length === 0 ? (
                <EmptyState
                  icon={<MessageSquare className="h-6 w-6 text-[#4520B8]" />}
                  title="No support threads"
                  description="Patient support messages and charge questions appear here."
                />
              ) : (
                <div className="divide-y divide-[#F1EEFA]">
                  {threads.map((th) => (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => openThread(th)}
                      className={`w-full text-left py-3 px-2 rounded-lg transition-colors cursor-pointer ${
                        selectedThread?.id === th.id ? "bg-[#F3EFFE]" : "hover:bg-[#FAF9FE]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          Patient #{th.patient_id}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Badge tone={th.topic === "CHARGE" ? "info" : "neutral"}>{th.topic}</Badge>
                          <StatusChip status={th.status} />
                        </div>
                      </div>
                      {th.linked_item_context ? (
                        <div className="mt-1 text-xs font-semibold text-[#4520B8]">
                          Charge: {th.linked_item_context.name} (₹{th.linked_item_context.total})
                        </div>
                      ) : th.visit_id ? (
                        <div className="mt-1 text-xs font-semibold text-[#667085]">
                          Visit #{th.visit_id}
                        </div>
                      ) : null}
                      {th.last_message ? (
                        <div className="mt-1 text-xs text-[#667085] line-clamp-2">
                          {th.last_message.text}
                        </div>
                      ) : null}
                    </button>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <div className="lg:col-span-7">
            <Card
              title={
                selectedThread
                  ? `Thread #${selectedThread.id} · Patient #${selectedThread.patient_id}`
                  : "Select a thread"
              }
            >
              {!selectedThread ? (
                <EmptyState
                  icon={<MessageSquare className="h-6 w-6 text-[#4520B8]" />}
                  title="No thread selected"
                  description="Pick a thread from the left to view context and reply."
                />
              ) : detailLoading ? (
                <Skeleton className="h-40 w-full" />
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF9FE] p-3 text-xs">
                    <div className="space-y-1">
                      <div className="font-bold text-[#17143A]">
                        Topic: {selectedThread.topic} · Status: {selectedThread.status}
                      </div>
                      {selectedThread.linked_item_context ? (
                        <div className="text-[#667085]">
                          Linked item: <strong>{selectedThread.linked_item_context.name}</strong> (₹
                          {selectedThread.linked_item_context.total}, {selectedThread.linked_item_context.status})
                          {selectedThread.linked_item_context.admin_note
                            ? ` · Note: ${selectedThread.linked_item_context.admin_note}`
                            : ""}
                        </div>
                      ) : selectedThread.visit_id ? (
                        <div className="text-[#667085]">Linked Visit #{selectedThread.visit_id}</div>
                      ) : null}
                    </div>
                    {selectedThread.status === "OPEN" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyKey !== null}
                        loading={busyKey === "close"}
                        onClick={() => setConfirmCloseOpen(true)}
                      >
                        <XCircle className="h-4 w-4 mr-1" />
                        Close Thread
                      </Button>
                    ) : null}
                  </div>

                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {messages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl px-3.5 py-2.5 text-sm ${
                          m.sender === "ADMIN"
                            ? "ml-8 bg-[#4520B8] text-white"
                            : "mr-8 border border-[#E8E3F7] bg-white text-[#17143A]"
                        }`}
                      >
                        <div className="text-[11px] font-bold opacity-80">
                          {m.sender === "ADMIN" ? "VivoQuest Support" : `Patient #${selectedThread.patient_id}`}
                        </div>
                        <div className="mt-0.5">{m.text}</div>
                      </div>
                    ))}
                  </div>

                  {selectedThread.status === "OPEN" ? (
                    <div className="flex gap-2 items-end pt-2 border-t border-slate-200">
                      <div className="flex-1">
                        <Input
                          label="Reply to patient"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Write a helpful reply..."
                        />
                      </div>
                      <Button
                        disabled={busyKey !== null || !replyText.trim()}
                        loading={busyKey === "reply"}
                        onClick={handleReply}
                      >
                        <Send className="h-4 w-4 mr-1" />
                        Send
                      </Button>
                    </div>
                  ) : (
                    <div className="text-xs font-semibold text-slate-500">
                      This thread is closed.
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCloseOpen}
        title="Close support thread?"
        message="This will mark the support thread as closed. The patient will no longer see it as open."
        confirmLabel="Close Thread"
        danger
        loading={busyKey === "close"}
        onCancel={() => setConfirmCloseOpen(false)}
        onConfirm={async () => {
          setConfirmCloseOpen(false);
          await handleCloseThread();
        }}
      />

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
