"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileText,
  Headphones,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Percent,
  PhoneCall,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { API_URL, getAdminSession } from "@/lib/adminAuth";
import { SITE_CONFIG } from "@/lib/siteConfig";
import { Avatar } from "./ui";

export interface NavItem {
  label: string;
  href: string;
  badgeKey?: "support_queue" | "extra_care_requests" | "cover_requests" | "patient_support" | "concerns" | "service_leads";
  pill?: string;
  icon?: React.ReactNode;
  children?: { label: string; href: string }[];
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

export function VivoQuestLogo({ light = false, subtitle }: { light?: boolean; subtitle?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-xs ${
          light ? "bg-white text-[#4520B8]" : "bg-[#4520B8] text-white"
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M3 10.5L12 3l9 7.5v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8.5Z"
          />
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M12 16.2s-3.2-2-3.2-4.1a1.8 1.8 0 0 1 3.2-1.1 1.8 1.8 0 0 1 3.2 1.1c0 2.1-3.2 4.1-3.2 4.1Z"
          />
        </svg>
      </div>
      <div className="min-w-0 leading-tight">
        <div
          className={`text-base font-extrabold tracking-tight ${light ? "text-white" : "text-[#17143A]"}`}
          style={{ fontFamily: "var(--font-poppins), sans-serif" }}
        >
          VivoQuest
        </div>
        {subtitle && (
          <div className={`truncate text-[11px] font-medium ${light ? "text-white/75" : "text-[#667085]"}`}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}

export const ROLE_NAV_CONFIG: Record<string, NavGroup[]> = {
  admin: [
    {
      group: "MONITOR",
      items: [
        { label: "Overview", href: "/admin", icon: <Home className="h-4 w-4 shrink-0" /> },
        {
          label: "Homecare Leads",
          href: "/admin/service-leads",
          badgeKey: "service_leads",
          pill: "New",
          icon: <PhoneCall className="h-4 w-4 shrink-0" />,
        },
        {
          label: "Extra care requests",
          href: "/admin/care-requests",
          badgeKey: "extra_care_requests",
          icon: <ClipboardList className="h-4 w-4 shrink-0" />,
        },
        {
          label: "Cover Requests",
          href: "/admin/covers",
          badgeKey: "cover_requests",
          icon: <RefreshCw className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      group: "MANAGE",
      items: [
        { label: "Care cases", href: "/admin/care-cases", icon: <FileText className="h-4 w-4 shrink-0" /> },
        { label: "Visits & Assignment", href: "/admin/visits", icon: <CalendarCheck className="h-4 w-4 shrink-0" /> },
        { label: "Accounts & Profiles", href: "/admin/accounts", icon: <Users className="h-4 w-4 shrink-0" /> },
      ],
    },
    {
      group: "COMMERCE AND INSIGHTS",
      items: [
        { label: "Store", href: "/admin/store", icon: <ShoppingBag className="h-4 w-4 shrink-0" /> },
        { label: "Payments", href: "/admin/payments", icon: <FileText className="h-4 w-4 shrink-0" /> },
        {
          label: "Insurance Management",
          href: "/admin/insurance",
          icon: <ShieldCheck className="h-4 w-4 shrink-0" />,
          children: [
            { label: "Overview", href: "/admin/insurance" },
            { label: "Patient Policies", href: "/admin/insurance/policies" },
            { label: "Document Verification", href: "/admin/insurance/verification" },
            { label: "Insurance Claims", href: "/admin/insurance/claims" },
            { label: "Settlements", href: "/admin/insurance/settlements" },
            { label: "Refunds", href: "/admin/insurance/refunds" },
            { label: "Reports", href: "/admin/insurance/reports" },
            { label: "Audit History", href: "/admin/insurance/audit" },
          ],
        },
        { label: "Extra Charges & Catalogs", href: "/admin/extra-charges", icon: <FileText className="h-4 w-4 shrink-0" /> },
        { label: "Rate Cards", href: "/admin/rate-cards", icon: <ClipboardList className="h-4 w-4 shrink-0" /> },
        { label: "Refund Policy", href: "/admin/refund-policy", icon: <FileText className="h-4 w-4 shrink-0" /> },
      ],
    },
    {
      group: "INSIGHT",
      items: [{ label: "Reports", href: "/admin/reports", icon: <BarChart3 className="h-4 w-4 shrink-0" /> }],
    },
    {
      group: "GOVERN",
      items: [
        {
          label: "Activity log",
          href: "/admin/activity-log",
          pill: "New",
          icon: <Activity className="h-4 w-4 shrink-0" />,
        },
        {
          label: "Concerns",
          href: "/admin/concerns",
          badgeKey: "concerns",
          icon: <ShieldAlert className="h-4 w-4 shrink-0" />,
        },
        { label: "Early Access", href: "/admin/early-access", icon: <Users className="h-4 w-4 shrink-0" /> },
        { label: "Settings", href: "/admin/settings", icon: <Settings className="h-4 w-4 shrink-0" /> },
      ],
    },
    {
      group: "SUPPORT",
      items: [
        {
          label: "Support Queue",
          href: "/admin/support-requests",
          badgeKey: "support_queue",
          icon: <MessageSquare className="h-4 w-4 shrink-0" />,
        },
      ],
    },
  ],
  doctor: [
    {
      group: "CLINICAL",
      items: [
        { label: "Plan Reviews", href: "/doctor", icon: <FileText className="h-4 w-4 shrink-0" /> },
        { label: "My Patients", href: "/doctor/patients", icon: <Users className="h-4 w-4 shrink-0" /> },
      ],
    },
  ],
  care_coordinator: [
    {
      group: "LEADS",
      items: [
        {
          label: "Care cases",
          href: "/admin/care-cases",
          icon: <FileText className="h-4 w-4 shrink-0" />,
        },
        {
          label: "Service leads",
          href: "/admin/service-leads",
          icon: <PhoneCall className="h-4 w-4 shrink-0" />,
        },
      ],
    },
  ],
  nurse: [
    {
      group: "DAILY CARE",
      items: [
        { label: "Today", href: "/nurse", icon: <Home className="h-4 w-4 shrink-0" /> },
        { label: "Visits", href: "/nurse/visits", icon: <CalendarCheck className="h-4 w-4 shrink-0" /> },
        { label: "Patients", href: "/nurse/patients", icon: <Users className="h-4 w-4 shrink-0" /> },
        { label: "Alerts", href: "/nurse/alerts", icon: <Bell className="h-4 w-4 shrink-0" /> },
      ],
    },
  ],
  patient: [
    {
      group: "CARE",
      items: [
        { label: "My Portal", href: "/patient", icon: <Home className="h-4 w-4 shrink-0" /> },
        { label: "Store", href: "/store", icon: <ShoppingBag className="h-4 w-4 shrink-0" /> },
      ],
    },
  ],
  family: [
    {
      group: "CARE",
      items: [
        { label: "Family View", href: "/family", icon: <Home className="h-4 w-4 shrink-0" /> },
        { label: "Store", href: "/store", icon: <ShoppingBag className="h-4 w-4 shrink-0" /> },
      ],
    },
  ],
};

export interface AppShellProps {
  title: string;
  userName?: string;
  role: string;
  navGroups?: NavGroup[];
  unreadCount?: number;
  onNotificationsClick?: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

type SidebarBadges = Record<string, number>;

interface AdminNotifItem {
  id: number;
  text: string;
  is_read: boolean;
  created_at: string;
}

function resolveAdminNotifHref(text: string): string {
  const t = (text || "").toLowerCase();
  if (t.includes("care case") || t.includes("discharge")) return "/admin/care-cases";
  if (t.includes("extra care") || t.includes("red alert")) return "/admin/care-requests";
  if (t.includes("payment") || t.includes("paid") || t.includes("refund")) return "/admin/payments";
  if (t.includes("cover")) return "/admin/covers";
  if (t.includes("concern")) return "/admin/concerns";
  if (t.includes("support")) return "/admin/support-requests";
  return "/admin";
}

export default function AppShell({
  title,
  userName = "VivoQuest User",
  role,
  navGroups,
  unreadCount = 0,
  onNotificationsClick,
  onLogout,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [badges, setBadges] = useState<SidebarBadges>({});
  const [navSearch, setNavSearch] = useState("");
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<AdminNotifItem[]>([]);
  const [autoRefreshBadges, setAutoRefreshBadges] = useState(true);
  const [showActionBadges, setShowActionBadges] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const headerRef = useRef<HTMLElement | null>(null);
  const desktopNavScrollRef = useRef<HTMLDivElement | null>(null);
  const groups = navGroups || ROLE_NAV_CONFIG[role.toLowerCase()] || [];

  useEffect(() => {
    const el = desktopNavScrollRef.current;
    if (!el) return;
    try {
      const saved = sessionStorage.getItem("vq_sidebar_scroll");
      if (saved !== null) {
        const y = Number(saved);
        if (!Number.isNaN(y) && y >= 0) el.scrollTop = y;
      }
    } catch {}
    const activeEl = el.querySelector<HTMLElement>('[data-sidebar-active="true"]');
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest", behavior: "auto" });
      try {
        sessionStorage.setItem("vq_sidebar_scroll", String(el.scrollTop));
      } catch {}
    }
  }, [pathname]);

  const allNavItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const searchMatches = useMemo(() => {
    const q = navSearch.trim().toLowerCase();
    if (!q) return [];
    return allNavItems.filter((it) => it.label.toLowerCase().includes(q)).slice(0, 6);
  }, [allNavItems, navSearch]);

  useEffect(() => {
    try {
      if (window.localStorage.getItem("vq_admin_sidebar_collapsed") === "true") setCollapsed(true);
      if (window.localStorage.getItem("vq_admin_auto_refresh") === "false") setAutoRefreshBadges(false);
      if (window.localStorage.getItem("vq_admin_show_badges") === "false") setShowActionBadges(false);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileMenuOpen(false);
        setNotifMenuOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
        setNotifMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onMouseDown);
    };
  }, []);

  const refreshAdminLiveNotifications = useCallback(() => {
    if (role.toLowerCase() !== "admin") return;
    const sess = getAdminSession();
    if (!sess) return;
    fetch(`${API_URL}/admin/sidebar-badges?fresh=1`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data === "object") {
          setBadges(data);
          try {
            sessionStorage.setItem("vq_sidebar_badges_cache", JSON.stringify({ ts: Date.now(), data }));
          } catch {}
        }
      })
      .catch(() => {});

    fetch(`${API_URL}/notifications`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((list) => {
        if (Array.isArray(list)) {
          setRecentNotifs(list.filter((n: AdminNotifItem) => !n.is_read));
        }
      })
      .catch(() => {});
  }, [role]);

  useEffect(() => {
    if (role.toLowerCase() !== "admin") return;
    const sess = getAdminSession();
    if (!sess) return;

    let cancelled = false;
    const runRefresh = () => {
      if (cancelled) return;
      refreshAdminLiveNotifications();
    };

    runRefresh();
    const onNotifUpdated = () => runRefresh();
    window.addEventListener("vq:notif-updated", onNotifUpdated);
    if (!autoRefreshBadges) {
      return () => {
        cancelled = true;
        window.removeEventListener("vq:notif-updated", onNotifUpdated);
      };
    }
    const timer = window.setInterval(runRefresh, 10_000);
    return () => {
      cancelled = true;
      window.removeEventListener("vq:notif-updated", onNotifUpdated);
      window.clearInterval(timer);
    };
  }, [role, autoRefreshBadges, refreshAdminLiveNotifications]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("vq_admin_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleAutoRefresh = () => {
    setAutoRefreshBadges((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("vq_admin_auto_refresh", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleShowBadges = () => {
    setShowActionBadges((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem("vq_admin_show_badges", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const bellUnreadCount = !showActionBadges
    ? 0
    : role.toLowerCase() === "admin"
      ? (typeof badges.unread_notifications === "number" ? badges.unread_notifications : recentNotifs.length)
      : unreadCount || 0;

  function handleNavSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = navSearch.trim().toLowerCase();
    if (!q) return;
    const match = allNavItems.find((it) => it.label.toLowerCase().includes(q));
    if (match) {
      router.push(match.href);
      setNavSearch("");
    }
  }

  const sidebarContent = (isMobile = false) => (
    <div className="flex h-full flex-col justify-between bg-[#2B1587] px-3.5 py-5 text-white">
      <div
        ref={isMobile ? undefined : desktopNavScrollRef}
        onScroll={
          isMobile
            ? undefined
            : (e) => {
                try {
                  sessionStorage.setItem("vq_sidebar_scroll", String(e.currentTarget.scrollTop));
                } catch {}
              }
        }
        className="vq-sidebar-scroll min-h-0 flex-1 overflow-y-auto pr-1"
      >
        <div
          className={`mb-6 flex px-1.5 ${
            collapsed && !isMobile ? "flex-col items-center gap-2.5" : "items-center justify-between gap-2"
          }`}
        >
          {(!collapsed || isMobile) ? (
            <VivoQuestLogo
              light
              subtitle={role.toLowerCase() === "admin" ? "Administrator console" : "Clinical workspace"}
            />
          ) : (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#4520B8] shadow-xs"
              title="VivoQuest"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3 10.5L12 3l9 7.5v8.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8.5Z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 16.2s-3.2-2-3.2-4.1a1.8 1.8 0 0 1 3.2-1.1 1.8 1.8 0 0 1 3.2 1.1c0 2.1-3.2 4.1-3.2 4.1Z"
                />
              </svg>
            </div>
          )}
          {isMobile ? (
            <button
              type="button"
              className="rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white cursor-pointer"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
            >
              <X className="h-5 w-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white/90 hover:bg-white/20 lg:inline-flex cursor-pointer"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          )}
        </div>

        <nav className="space-y-5" aria-label="Sidebar Navigation">
          {groups.map((grp) => (
            <div key={grp.group}>
              {(!collapsed || isMobile) && (
                <div className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-[0.09em] text-white/55">
                  {grp.group}
                </div>
              )}
              <ul className="space-y-1">
                {grp.items.map((item) => {
                  const hasChildren = Boolean(item.children && item.children.length > 0);
                  const childActive = hasChildren
                    ? item.children!.some(
                        (c) => pathname === c.href || (c.href !== "/admin/insurance" && pathname.startsWith(c.href))
                      )
                    : false;
                  const active = pathname === item.href || childActive;
                  const isExpanded =
                    expandedGroups[item.href] !== undefined ? expandedGroups[item.href] : childActive;
                  const badgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;
                  return (
                    <li key={item.href}>
                      <div className="flex items-center gap-1">
                        <Link
                          href={item.href}
                          prefetch
                          data-sidebar-active={active ? "true" : undefined}
                          title={collapsed && !isMobile ? item.label : undefined}
                          onClick={() => {
                            if (hasChildren) {
                              setExpandedGroups((prev) => ({ ...prev, [item.href]: true }));
                            }
                            if (!isMobile && desktopNavScrollRef.current) {
                              try {
                                sessionStorage.setItem("vq_sidebar_scroll", String(desktopNavScrollRef.current.scrollTop));
                              } catch {}
                            }
                            setDrawerOpen(false);
                          }}
                          className={`flex flex-1 min-w-0 items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors ${
                            pathname === item.href || (!hasChildren && active)
                              ? "bg-white font-bold text-[#2B1587] shadow-sm"
                              : active
                                ? "bg-white/15 font-bold text-white"
                                : "font-medium text-white/85 hover:bg-white/10 hover:text-white"
                          }`}
                        >
                          {item.icon}
                          {(!collapsed || isMobile) && <span className="flex-1 truncate">{item.label}</span>}
                          {(!collapsed || isMobile) && item.pill && (
                            <span className="inline-flex items-center rounded-full bg-[#EA580C] px-2 py-0.5 text-[10px] font-bold text-white">
                              {item.pill}
                            </span>
                          )}
                          {(!collapsed || isMobile) && showActionBadges && badgeCount > 0 && (
                            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D92D20] px-1.5 text-[11px] font-bold text-white">
                              {badgeCount}
                            </span>
                          )}
                        </Link>
                        {hasChildren && (!collapsed || isMobile) && (
                          <button
                            type="button"
                            aria-label={`Toggle ${item.label}`}
                            aria-expanded={isExpanded}
                            onClick={() =>
                              setExpandedGroups((prev) => ({ ...prev, [item.href]: !isExpanded }))
                            }
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white cursor-pointer"
                          >
                            <ChevronDown
                              className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                            />
                          </button>
                        )}
                      </div>
                      {hasChildren && isExpanded && (!collapsed || isMobile) && (
                        <ul className="mt-1 ml-4 space-y-0.5 border-l border-white/20 pl-3">
                          {item.children!.map((sub) => {
                            const subActive =
                              pathname === sub.href ||
                              (sub.href !== "/admin/insurance" && pathname.startsWith(sub.href));
                            return (
                              <li key={sub.href}>
                                <Link
                                  href={sub.href}
                                  prefetch
                                  onClick={() => setDrawerOpen(false)}
                                  className={`block rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors ${
                                    subActive
                                      ? "bg-white font-bold text-[#2B1587] shadow-xs"
                                      : "font-medium text-white/80 hover:bg-white/10 hover:text-white"
                                  }`}
                                >
                                  {sub.label}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="mt-4 rounded-xl border border-white/15 bg-white/10 p-3">
        {!collapsed || isMobile ? (
          <>
            <div className="text-[10px] font-bold uppercase tracking-wider text-white/60">Signed in role</div>
            <div className="mt-1 inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold capitalize text-white">
              {role}
            </div>
          </>
        ) : (
          <div className="text-center text-xs font-bold uppercase text-white">{role.slice(0, 3)}</div>
        )}
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen bg-[#F7F5FF] text-[#17143A]"
      style={{ fontFamily: "var(--font-manrope), sans-serif" }}
    >
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block transition-all duration-200 ${
          collapsed ? "lg:w-20" : "lg:w-64"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Slide-in Sidebar */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#17143A]/60"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw]">{sidebarContent(true)}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className={`transition-all duration-200 ${collapsed ? "lg:pl-20" : "lg:pl-64"}`}>
        <header
          ref={headerRef}
          className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[#E8E3F7] bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8"
        >
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              className="rounded-lg p-2 text-[#4A4766] hover:bg-[#F7F5FF] lg:hidden cursor-pointer"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {role.toLowerCase() === "admin" && (
              <div className="hidden items-center gap-1.5 md:flex">
                {[
                  { label: "Extra Care", href: "/admin/care-requests", count: badges.extra_care_requests || 0 },
                  { label: "Care Cases", href: "/admin/care-cases", count: badges.care_cases || 0 },
                  { label: "Covers", href: "/admin/covers", count: badges.cover_requests || 0 },
                  { label: "Today's Visits", href: "/admin/visits", count: 0 },
                  { label: "Payments", href: "/admin/payments", count: 0 },
                ].map((qa) => {
                  const active = pathname === qa.href;
                  return (
                    <Link
                      key={qa.href}
                      href={qa.href}
                      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-[#4520B8] bg-[#4520B8] text-white shadow-xs"
                          : "border-[#E8E3F7] bg-[#FAF9FE] text-[#17143A] hover:border-[#4520B8]/40 hover:bg-[#F3EFFE] hover:text-[#4520B8]"
                      }`}
                    >
                      <span>{qa.label}</span>
                      {qa.count > 0 && (
                        <span
                          className={`inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold ${
                            active ? "bg-white text-[#4520B8]" : "bg-[#D92D20] text-white"
                          }`}
                        >
                          {qa.count}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {role.toLowerCase() === "admin" && (
              <Link
                href="/admin/support"
                className="hidden items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#DDD6F3] bg-white px-3 py-1.5 text-xs font-bold text-[#17143A] hover:bg-[#F7F5FF] sm:inline-flex"
              >
                <Headphones className="h-3.5 w-3.5 text-[#4520B8]" />
                <span>Support</span>
                {(badges.patient_support || 0) > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D92D20] px-1 text-[10px] font-bold text-white">
                    {badges.patient_support}
                  </span>
                )}
              </Link>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (onNotificationsClick) {
                    onNotificationsClick();
                  } else if (role.toLowerCase() === "admin") {
                    const nextOpen = !notifMenuOpen;
                    setNotifMenuOpen(nextOpen);
                    setProfileMenuOpen(false);
                    if (nextOpen) refreshAdminLiveNotifications();
                  } else {
                    router.push("/admin/support-requests");
                  }
                }}
                aria-label="Notifications"
                aria-expanded={notifMenuOpen}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E8E3F7] bg-white text-[#4A4766] hover:bg-[#F7F5FF] hover:text-[#4520B8] cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {bellUnreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D92D20] px-1 text-[10px] font-bold text-white">
                    {bellUnreadCount}
                  </span>
                )}
              </button>

              {notifMenuOpen && role.toLowerCase() === "admin" && (
                <div className="absolute right-0 top-full z-40 mt-2 w-80 rounded-2xl border border-[#E4DFF5] bg-white p-2.5 shadow-xl shadow-[#4520B8]/10">
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                      Recent Notifications
                    </span>
                    {recentNotifs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const sess = getAdminSession();
                          if (!sess) return;
                          fetch(`${API_URL}/notifications/read-all`, {
                            method: "POST",
                            headers: { Authorization: `Bearer ${sess.token}` },
                          })
                            .then(() => {
                              setRecentNotifs([]);
                              setBadges((prev) => ({ ...prev, unread_notifications: 0 }));
                              refreshAdminLiveNotifications();
                            })
                            .catch(() => {});
                        }}
                        className="text-[10px] font-semibold text-[#4520B8] hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-1 max-h-60 space-y-1 overflow-y-auto">
                    {recentNotifs.length === 0 ? (
                      <div className="px-2.5 py-3 text-center text-[11px] text-[#667085]">
                        No new notifications.
                      </div>
                    ) : (
                      recentNotifs.slice(0, 6).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            const sess = getAdminSession();
                            setRecentNotifs((prev) => prev.filter((x) => x.id !== n.id));
                            setBadges((prev) => ({
                              ...prev,
                              unread_notifications: Math.max(
                                0,
                                (typeof prev.unread_notifications === "number"
                                  ? prev.unread_notifications
                                  : recentNotifs.length) - 1,
                              ),
                            }));
                            setNotifMenuOpen(false);
                            if (sess && !n.is_read) {
                              await fetch(`${API_URL}/notifications/${n.id}/read`, {
                                method: "POST",
                                headers: { Authorization: `Bearer ${sess.token}` },
                                keepalive: true,
                              }).catch(() => {});
                            }
                            router.push(resolveAdminNotifHref(n.text));
                          }}
                          className="w-full cursor-pointer rounded-xl bg-[#F5F2FF] px-2.5 py-2 text-left text-[11px] font-semibold text-[#17143A] transition hover:bg-[#EAE4FF]"
                        >
                          <div className="line-clamp-2">{n.text}</div>
                        </button>
                      ))
                    )}
                  </div>

                  <div className="mt-2 border-t border-[#EFEAF8] pt-2">
                    <Link
                      href="/admin/notifications"
                      onClick={() => setNotifMenuOpen(false)}
                      className="flex w-full items-center justify-center rounded-xl bg-[#F4F0FF] px-3 py-2 text-xs font-bold text-[#4520B8] hover:bg-[#EAE4FF]"
                    >
                      More · See all notifications →
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {/* Right-side Profile & Admin Settings Menu (includes Logout) */}
            <div className="relative border-l border-[#E8E3F7] pl-2.5 sm:pl-3">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setNotifMenuOpen(false);
                }}
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
                aria-label="Open profile and admin settings menu"
                className={`flex items-center gap-2.5 rounded-2xl border px-2 py-1.5 text-left transition-all cursor-pointer ${
                  profileMenuOpen
                    ? "border-[#4520B8] bg-[#F3EFFE] shadow-xs"
                    : "border-[#E8E3F7] bg-[#FAF9FE] hover:border-[#CBB8FF] hover:bg-[#F3EFFE]/60"
                }`}
              >
                <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#4520B8] to-[#6D42E8] text-xs font-extrabold text-white shadow-xs">
                  {userName
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || "")
                    .join("") || "VA"}
                  <span
                    className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#18845B]"
                    aria-hidden="true"
                  />
                </span>
                <div className="hidden min-w-0 leading-tight sm:block">
                  <div className="max-w-[140px] truncate text-xs font-extrabold text-[#17143A]">{userName}</div>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-[#4520B8]">{role}</div>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[#667085] transition-transform duration-150 ${
                    profileMenuOpen ? "rotate-180 text-[#4520B8]" : ""
                  }`}
                />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  aria-label="Admin profile and quick settings"
                  className="absolute right-0 top-full z-40 mt-2 w-72 rounded-2xl border border-[#E4DFF5] bg-white p-3 shadow-xl shadow-[#4520B8]/10"
                >
                  <div className="flex items-center gap-3 rounded-xl bg-[#FAF8FF] p-2.5">
                    <Avatar name={userName} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-extrabold text-[#17143A]">{userName}</div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#667085]">
                        <span className="rounded-full bg-[#EAE4FF] px-2 py-0.5 text-[10px] font-bold capitalize text-[#4520B8]">
                          {role}
                        </span>
                        <span>· {SITE_CONFIG.ENVIRONMENT}</span>
                      </div>
                    </div>
                  </div>

                  {role.toLowerCase() === "admin" && (
                    <div className="mt-2.5 space-y-0.5">
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                        Admin Settings
                      </div>
                      {[
                        { label: "Platform settings", href: "/admin/settings", icon: Settings },
                        { label: "Activity log", href: "/admin/activity-log", icon: Activity },
                        { label: "Team workload", href: "/admin/team-workload", icon: Users },
                      ].map((item) => {
                        const Icon = item.icon;
                        return (
                          <Link
                            key={item.href}
                            href={item.href}
                            role="menuitem"
                            onClick={() => setProfileMenuOpen(false)}
                            className={`flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors ${
                              pathname === item.href
                                ? "bg-[#F3EFFE] text-[#4520B8]"
                                : "text-[#17143A] hover:bg-[#FAF8FF] hover:text-[#4520B8]"
                            }`}
                          >
                            <Icon className="h-4 w-4 shrink-0 text-[#4520B8]" />
                            <span className="flex-1">{item.label}</span>
                            <ChevronRight className="h-3.5 w-3.5 text-[#98A2B3]" />
                          </Link>
                        );
                      })}
                    </div>
                  )}

                  <div className="mt-2.5 border-t border-[#EFEAFF] pt-2.5">
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#667085]">
                      Quick Toggles
                    </div>
                    <div className="space-y-1">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={collapsed}
                        onClick={toggleCollapsed}
                        className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] cursor-pointer"
                      >
                        <span>Compact sidebar</span>
                        <span
                          className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                            collapsed ? "bg-[#4520B8]" : "bg-[#D9D2EE]"
                          }`}
                        >
                          <span
                            className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                              collapsed ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </span>
                      </button>

                      {role.toLowerCase() === "admin" && (
                        <>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={autoRefreshBadges}
                            onClick={toggleAutoRefresh}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] cursor-pointer"
                          >
                            <span>Auto-refresh counts</span>
                            <span
                              className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                autoRefreshBadges ? "bg-[#4520B8]" : "bg-[#D9D2EE]"
                              }`}
                            >
                              <span
                                className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                  autoRefreshBadges ? "translate-x-4" : "translate-x-0"
                                }`}
                              />
                            </span>
                          </button>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={showActionBadges}
                            onClick={toggleShowBadges}
                            className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#17143A] hover:bg-[#FAF8FF] cursor-pointer"
                          >
                            <span>Show alert badges</span>
                            <span
                              className={`inline-flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${
                                showActionBadges ? "bg-[#4520B8]" : "bg-[#D9D2EE]"
                              }`}
                            >
                              <span
                                className={`h-4 w-4 rounded-full bg-white shadow-xs transition-transform ${
                                  showActionBadges ? "translate-x-4" : "translate-x-0"
                                }`}
                              />
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5 border-t border-[#EFEAFF] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-bold text-[#B42318] hover:bg-[#FEF2F2] cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Logout</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
