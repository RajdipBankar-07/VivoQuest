"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, Check } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Badge, Button, Card, EmptyState, Skeleton, Toast } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NotifItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

export default function NurseAlertsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("Nurse");
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadNotifs = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_URL}/notifications`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (res.ok) setNotifs(await res.json());
    } catch {
      setToast({ open: true, msg: "Could not load alerts.", tone: "error" });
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
    loadNotifs(sess.token);
  }, [loadNotifs, router]);

  async function handleMarkRead(id: number) {
    if (busyId !== null) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyId(id);
    try {
      const res = await fetch(`${API_URL}/notifications/${id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
      });
      if (!res.ok) throw new Error("Failed");
      setNotifs((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch {
      setToast({ open: true, msg: "Could not mark alert as read.", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  const unreadCount = notifs.filter((n) => !n.is_read).length;

  return (
    <AppShell
      title="Alerts & Notifications"
      userName={userName}
      role="nurse"
      unreadCount={unreadCount}
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <Card title={`Notifications (${unreadCount} unread)`}>
        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : notifs.length === 0 ? (
          <EmptyState icon={<Bell className="h-6 w-6" />} title="No alerts yet" description="Visit assignments, confirmations, and reschedule updates will appear here." />
        ) : (
          <ul className="divide-y divide-slate-200">
            {notifs.map((n) => (
              <li
                key={n.id}
                className={`flex flex-wrap items-center justify-between gap-3 py-3.5 ${
                  n.is_read ? "opacity-75" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    {!n.is_read && <Badge tone="info">New</Badge>}
                    <span className="font-medium text-slate-900">{n.text}</span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>
                {!n.is_read && (
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={busyId === n.id}
                    loadingText="Please wait..."
                    onClick={() => handleMarkRead(n.id)}
                  >
                    <Check className="h-4 w-4" />
                    Mark Read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Toast open={toast.open} tone={toast.tone} message={toast.msg} onClose={() => setToast((t) => ({ ...t, open: false }))} />
    </AppShell>
  );
}
