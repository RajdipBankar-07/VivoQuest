"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Bell,
  CheckCheck,
  ExternalLink,
  Trash2,
} from "lucide-react";
import AppShell from "@/components/AppShell";
import { Button, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface NotifItem {
  id: number;
  user_id?: number;
  text: string;
  category?: string;
  event_type?: string;
  navigation_target?: string;
  is_read: boolean;
  created_at: string;
}

type TabKey =
  | "all"
  | "insurance"
  | "support_queue"
  | "extra_care"
  | "care_cases"
  | "cover_requests"
  | "patient_support"
  | "concerns"
  | "payments";

const PAGE_SIZE = 20;

function classifyNotif(item: NotifItem): { category: TabKey; href: string; label: string } {
  const t = (item.text || "").toLowerCase();
  if (item.category === "insurance" || (item.navigation_target || "").startsWith("/admin/insurance") || t.includes("insurance")) {
    const safeHref = (item.navigation_target || "").startsWith("/admin/insurance")
      ? (item.navigation_target as string)
      : t.includes("settlement")
      ? "/admin/insurance/settlements"
      : t.includes("refund")
      ? "/admin/insurance/refunds"
      : t.includes("document") || t.includes("resubmitted")
      ? "/admin/insurance/verification"
      : t.includes("claim")
      ? "/admin/insurance/claims"
      : t.includes("policy")
      ? "/admin/insurance/policies"
      : "/admin/insurance";
    return { category: "insurance", href: safeHref, label: "Insurance" };
  }
  if (t.includes("care case") || t.includes("discharge")) {
    return { category: "care_cases", href: "/admin/care-cases", label: "Care Cases" };
  }
  if (t.includes("extra care") || t.includes("red alert")) {
    return { category: "extra_care", href: "/admin/care-requests", label: "Extra Care" };
  }
  if (t.includes("payment") || t.includes("paid") || t.includes("refund")) {
    return { category: "payments", href: "/admin/payments", label: "Payments" };
  }
  if (t.includes("cover") || t.includes("overdue") || t.includes("visit #")) {
    return { category: "cover_requests", href: "/admin/covers", label: "Cover & Visits" };
  }
  if (t.includes("concern")) {
    return { category: "concerns", href: "/admin/concerns", label: "Open Concerns" };
  }
  if (t.includes("patient support")) {
    return { category: "patient_support", href: "/admin/support", label: "Patient Support" };
  }
  if (t.includes("support") || t.includes("escalation")) {
    return { category: "support_queue", href: "/admin/support-requests", label: "Support Queue" };
  }
  return { category: "all", href: "/admin", label: "General" };
}

export default function AdminNotificationsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [loading, setLoading] = useState(true);
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const [badges, setBadges] = useState<Record<string, number>>({});
  const [activeTab, setActiveTab] = useState<TabKey>("all");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const loadAll = useCallback(async (token: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [nRes, bRes] = await Promise.all([
        fetch(`${API_URL}/notifications`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/sidebar-badges?fresh=1`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (nRes.status === 401 || nRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (nRes.ok) {
        const list = await nRes.json();
        if (Array.isArray(list)) {
          list.sort((a: NotifItem, b: NotifItem) => Number(b.id) - Number(a.id));
          setNotifs(list);
        }
      }
      if (bRes.ok) {
        setBadges(await bRes.json());
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const sess = getAdminSession();
    if (!sess) {
      router.replace("/login");
      return;
    }
    setUserName(sess.name);
    loadAll(sess.token);
    const timer = window.setInterval(() => loadAll(sess.token, true), 15_000);
    return () => window.clearInterval(timer);
  }, [loadAll, router]);

  const categorized = useMemo(() => {
    return notifs.map((n) => ({ ...n, ...classifyNotif(n) }));
  }, [notifs]);

  const filtered = useMemo(() => {
    if (activeTab === "all") return categorized;
    return categorized.filter((n) => n.category === activeTab);
  }, [categorized, activeTab]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const pageIds = useMemo(() => paged.map((n) => n.id), [paged]);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));

  const insuranceCount = useMemo(() => categorized.filter((n) => n.category === "insurance").length, [categorized]);

  const tabs: Array<{ key: TabKey; label: string; queueHref?: string; queueCount?: number }> = [
    { key: "all", label: `All (${categorized.length})` },
    { key: "insurance", label: "Insurance", queueHref: "/admin/insurance", queueCount: insuranceCount },
    { key: "support_queue", label: "Support Queue", queueHref: "/admin/support-requests", queueCount: badges.support_queue || 0 },
    { key: "extra_care", label: "Extra Care", queueHref: "/admin/care-requests", queueCount: badges.extra_care_requests || 0 },
    { key: "care_cases", label: "Care Cases", queueHref: "/admin/care-cases", queueCount: badges.care_cases || 0 },
    { key: "cover_requests", label: "Cover Requests", queueHref: "/admin/covers", queueCount: badges.cover_requests || 0 },
    { key: "patient_support", label: "Patient Support", queueHref: "/admin/support", queueCount: badges.patient_support || 0 },
    { key: "concerns", label: "Open Concerns", queueHref: "/admin/concerns", queueCount: badges.concerns || 0 },
    { key: "payments", label: "Payments", queueHref: "/admin/payments" },
  ];

  const activeTabMeta = tabs.find((t) => t.key === activeTab);

  const handleOpenNotif = async (item: NotifItem & { href: string }) => {
    const sess = getAdminSession();
    if (sess && !item.is_read) {
      await fetch(`${API_URL}/notifications/${item.id}/read`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}` },
        keepalive: true,
      }).catch(() => {});
      setNotifs((prev) => prev.map((x) => (x.id === item.id ? { ...x, is_read: true } : x)));
      window.dispatchEvent(new Event("vq:notif-updated"));
    }
    router.push(item.href);
  };

  const handleDismiss = async (id: number) => {
    const sess = getAdminSession();
    if (!sess) return;
    await fetch(`${API_URL}/notifications/${id}/dismiss`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sess.token}` },
    }).catch(() => {});
    setNotifs((prev) => prev.filter((x) => x.id !== id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    window.dispatchEvent(new Event("vq:notif-updated"));
  };

  const handleBulkDelete = async () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBulkDeleting(true);
    try {
      await Promise.all(
        idsToDelete.map((id) =>
          fetch(`${API_URL}/notifications/${id}/dismiss`, {
            method: "POST",
            headers: { Authorization: `Bearer ${sess.token}` },
          }).catch(() => {}),
        ),
      );
      setNotifs((prev) => prev.filter((x) => !selectedIds.has(x.id)));
      setSelectedIds(new Set());
      window.dispatchEvent(new Event("vq:notif-updated"));
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleMarkAllRead = async () => {
    const sess = getAdminSession();
    if (!sess) return;
    await fetch(`${API_URL}/notifications/read-all`, {
      method: "POST",
      headers: { Authorization: `Bearer ${sess.token}` },
    }).catch(() => {});
    loadAll(sess.token, true);
    window.dispatchEvent(new Event("vq:notif-updated"));
  };

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allOnPageSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleSelectOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <AppShell
      title="Notifications & Action Queues"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-5">
        <PageHeader
          eyebrow="MONITOR"
          title="All Notifications"
          subtitle="Newest alerts appear first · 20 per page across Support, Extra Care, Care Cases, Covers, Concerns, and Payments."
          action={
            <Button variant="secondary" size="sm" onClick={handleMarkAllRead} className="whitespace-nowrap">
              <CheckCheck className="h-4 w-4 shrink-0" />
              <span>Mark all read</span>
            </Button>
          }
        />

        {/* Section-wise Tabs */}
        <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E4DFF5] bg-[#FAF8FF] p-2">
          {tabs.map((t) => {
            const active = activeTab === t.key;
            const catCount = t.key === "all" ? categorized.length : categorized.filter((n) => n.category === t.key).length;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setActiveTab(t.key);
                  setPage(1);
                  setSelectedIds(new Set());
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-[#4520B8] text-white shadow-xs"
                    : "bg-white text-[#4B5565] border border-[#E4DFF5] hover:border-[#4520B8]/40 hover:text-[#4520B8]"
                }`}
              >
                <span>{t.label}</span>
                {t.key !== "all" && (t.queueCount || catCount) > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      active ? "bg-white text-[#4520B8]" : "bg-[#FEF2F2] text-[#B42318]"
                    }`}
                  >
                    {t.queueCount || catCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {activeTabMeta?.queueHref && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E4DFF5] bg-white px-4 py-3">
            <div className="text-xs font-semibold text-[#4B5565]">
              Open the <strong className="text-[#17143A]">{activeTabMeta.label}</strong> workspace to take direct action on pending items.
            </div>
            <Link href={activeTabMeta.queueHref}>
              <Button variant="primary" size="sm" className="whitespace-nowrap">
                <span>Open {activeTabMeta.label}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </Button>
            </Link>
          </div>
        )}

        <Card>
          {loading ? (
            <Skeleton className="h-40 w-full" />
          ) : filtered.length === 0 ? (
            <EmptyState
              icon={<Bell className="h-6 w-6 text-[#4520B8]" />}
              title="No notifications in this section"
              description="New alerts from payments, care cases, covers, and support will appear here automatically."
            />
          ) : (
            <div className="space-y-3">
              {/* Bulk Select All + Delete Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#EFEAFF] bg-[#FAF8FF] px-3.5 py-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-bold text-[#17143A]">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAllOnPage}
                    className="h-4 w-4 accent-[#4520B8]"
                  />
                  <span>
                    Select all on this page ({paged.length})
                  </span>
                </label>

                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-[#667085]">
                    Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length}
                  </span>
                  {selectedIds.size > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={bulkDeleting}
                      onClick={handleBulkDelete}
                      className="whitespace-nowrap border-[#FECDCA] bg-[#FEF2F2] text-[#B42318] hover:bg-[#FEE4E2]"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{bulkDeleting ? "Deleting..." : `Delete selected (${selectedIds.size})`}</span>
                    </Button>
                  )}
                </div>
              </div>

              {/* Notification Boxes */}
              <div className="space-y-2.5">
                {paged.map((n) => {
                  const checked = selectedIds.has(n.id);
                  return (
                    <div
                      key={n.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5 transition ${
                        checked
                          ? "border-[#4520B8] bg-[#F3EFFE]/70"
                          : n.is_read
                            ? "border-[#EFEAFF] bg-white hover:border-[#D8D2EC]"
                            : "border-[#C4B5FD] bg-[#F5F2FF]/80"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(n.id)}
                          aria-label={`Select notification ${n.id}`}
                          className="mt-2 h-4 w-4 shrink-0 cursor-pointer accent-[#4520B8]"
                        />
                        <button
                          type="button"
                          onClick={() => handleOpenNotif(n)}
                          className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left"
                        >
                          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAE4FF] text-[#4520B8]">
                            <Bell className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-[#EAE4FF] px-2.5 py-0.5 text-[10px] font-bold text-[#4520B8]">
                                {n.label}
                              </span>
                              {!n.is_read && (
                                <span className="rounded-full bg-[#D92D20] px-2 py-0.5 text-[10px] font-bold text-white">
                                  New
                                </span>
                              )}
                              <span className="text-[11px] font-medium text-[#667085]">
                                {new Date(n.created_at).toLocaleString()}
                              </span>
                            </div>
                            <div className="mt-1 text-xs font-semibold text-[#17143A]">{n.text}</div>
                          </div>
                        </button>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleOpenNotif(n)}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          <span>Open</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        </Button>
                        <button
                          type="button"
                          onClick={() => handleDismiss(n.id)}
                          className="cursor-pointer rounded-xl p-2 text-[#667085] hover:bg-[#FEF2F2] hover:text-[#B42318]"
                          title="Delete notification"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Controls (20 per page) */}
              {totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAFF] pt-3">
                  <div className="text-xs font-semibold text-[#667085]">
                    Page {safePage} of {totalPages} ({filtered.length} total)
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage === 1}
                      onClick={() => setPage(1)}
                    >
                      First
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage === 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      Prev
                    </Button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1).map((pNum) => (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => setPage(pNum)}
                        className={`h-8 min-w-8 rounded-lg px-2.5 text-xs font-bold transition cursor-pointer ${
                          pNum === safePage
                            ? "bg-[#4520B8] text-white"
                            : "border border-[#E4DFF5] bg-white text-[#17143A] hover:bg-[#FAF8FF]"
                        }`}
                      >
                        {pNum}
                      </button>
                    ))}
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage === totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    >
                      Next
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={safePage === totalPages}
                      onClick={() => setPage(totalPages)}
                    >
                      Last
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
