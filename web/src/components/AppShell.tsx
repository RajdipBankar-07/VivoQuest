"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarCheck,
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
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShoppingBag,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { API_URL, getAdminSession } from "@/lib/adminAuth";
import { SITE_CONFIG } from "@/lib/siteConfig";
import { Avatar, Button } from "./ui";

export interface NavItem {
  label: string;
  href: string;
  badgeKey?: "support_queue" | "extra_care_requests" | "cover_requests" | "patient_support" | "concerns";
  icon?: React.ReactNode;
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
          label: "Support Queue",
          href: "/admin/support-requests",
          badgeKey: "support_queue",
          icon: <AlertTriangle className="h-4 w-4 shrink-0" />,
        },
        {
          label: "Extra care requests",
          href: "/admin/care-requests",
          badgeKey: "extra_care_requests",
          icon: <ClipboardList className="h-4 w-4 shrink-0" />,
        },
        { label: "Auto-Matching", href: "/admin/extra-care-requests", icon: <RefreshCw className="h-4 w-4 shrink-0" /> },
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
        { label: "Patients", href: "/admin/patients", icon: <Users className="h-4 w-4 shrink-0" /> },
        { label: "Visits & Assignment", href: "/admin/visits", icon: <CalendarCheck className="h-4 w-4 shrink-0" /> },
        { label: "Nurses", href: "/admin/nurses", icon: <UserCheck className="h-4 w-4 shrink-0" /> },
        {
          label: "Patient Support",
          href: "/admin/support",
          badgeKey: "patient_support",
          icon: <MessageSquare className="h-4 w-4 shrink-0" />,
        },
      ],
    },
    {
      group: "COMMERCE AND INSIGHTS",
      items: [
        { label: "Store", href: "/admin/store", icon: <ShoppingBag className="h-4 w-4 shrink-0" /> },
        { label: "Payments", href: "/admin/payments", icon: <FileText className="h-4 w-4 shrink-0" /> },
        { label: "Catalogs", href: "/admin/catalogs", icon: <ClipboardList className="h-4 w-4 shrink-0" /> },
        { label: "Extra Charges", href: "/admin/extra-charges", icon: <FileText className="h-4 w-4 shrink-0" /> },
        { label: "Platform Fees", href: "/admin/platform-fees", icon: <Percent className="h-4 w-4 shrink-0" /> },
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
          label: "Concerns",
          href: "/admin/concerns",
          badgeKey: "concerns",
          icon: <ShieldAlert className="h-4 w-4 shrink-0" />,
        },
        { label: "Early Access", href: "/admin/early-access", icon: <Users className="h-4 w-4 shrink-0" /> },
        { label: "Settings", href: "/admin/settings", icon: <Settings className="h-4 w-4 shrink-0" /> },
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
  const groups = navGroups || ROLE_NAV_CONFIG[role.toLowerCase()] || [];

  const allNavItems = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    if (role.toLowerCase() !== "admin") return;
    const sess = getAdminSession();
    if (!sess) return;

    let cancelled = false;
    const fetchBadges = () => {
      fetch(`${API_URL}/admin/sidebar-badges`, {
        headers: { Authorization: `Bearer ${sess.token}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!cancelled && data && typeof data === "object") {
            setBadges(data);
          }
        })
        .catch(() => {});
    };

    fetchBadges();
    const timer = window.setInterval(fetchBadges, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [role]);

  const totalActionBadges =
    unreadCount ||
    (badges.support_queue || 0) +
      (badges.extra_care_requests || 0) +
      (badges.cover_requests || 0) +
      (badges.patient_support || 0) +
      (badges.concerns || 0);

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
      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        <div className="mb-6 flex items-center justify-between gap-2 px-1.5">
          {(!collapsed || isMobile) && (
            <VivoQuestLogo
              light
              subtitle={role.toLowerCase() === "admin" ? "Administrator console" : "Clinical workspace"}
            />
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
              onClick={() => setCollapsed((v) => !v)}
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
                  const active = pathname === item.href;
                  const badgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed && !isMobile ? item.label : undefined}
                        onClick={() => setDrawerOpen(false)}
                        className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] transition-colors ${
                          active
                            ? "bg-white font-bold text-[#2B1587] shadow-sm"
                            : "font-medium text-white/85 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {item.icon}
                        {(!collapsed || isMobile) && <span className="flex-1 truncate">{item.label}</span>}
                        {(!collapsed || isMobile) && badgeCount > 0 && (
                          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#D92D20] px-1.5 text-[11px] font-bold text-white">
                            {badgeCount}
                          </span>
                        )}
                      </Link>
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
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-[#E8E3F7] bg-white/95 px-4 backdrop-blur-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="rounded-lg p-2 text-[#4A4766] hover:bg-[#F7F5FF] lg:hidden cursor-pointer"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <form onSubmit={handleNavSearch} className="hidden w-64 sm:block lg:w-80">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
                <input
                  type="search"
                  value={navSearch}
                  onChange={(e) => setNavSearch(e.target.value)}
                  placeholder="Search pages"
                  aria-label="Jump to admin page"
                  className="w-full rounded-xl border border-[#E8E3F7] bg-[#FAF9FE] py-1.5 pl-9 pr-3 text-sm text-[#17143A] placeholder:text-[#667085] focus:border-[#4520B8] focus:bg-white focus:outline-none"
                />
              </div>
            </form>

            <span className="hidden rounded-full border border-[#ABEFC6] bg-[#ECFDF3] px-3 py-1 text-xs font-bold text-[#18845B] md:inline-flex">
              {SITE_CONFIG.ENVIRONMENT}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
            {role.toLowerCase() === "admin" && (
              <Link
                href="/admin/support"
                className="hidden items-center gap-1.5 rounded-xl border border-[#DDD6F3] bg-white px-3 py-1.5 text-xs font-bold text-[#17143A] hover:bg-[#F7F5FF] sm:inline-flex"
              >
                <Headphones className="h-3.5 w-3.5 text-[#4520B8]" />
                Support
              </Link>
            )}

            <button
              type="button"
              onClick={onNotificationsClick || (() => router.push("/admin/support-requests"))}
              aria-label="Notifications"
              className="relative rounded-xl p-2 text-[#4A4766] hover:bg-[#F7F5FF] cursor-pointer"
            >
              <Bell className="h-5 w-5" />
              {totalActionBadges > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#D92D20] px-1 text-[10px] font-bold text-white">
                  {totalActionBadges}
                </span>
              )}
            </button>

            <div className="hidden items-center gap-2.5 border-l border-[#E8E3F7] pl-3 sm:flex">
              <Avatar name={userName} size="sm" />
              <div className="leading-tight">
                <div className="text-sm font-bold text-[#17143A]">{userName}</div>
                <div className="text-xs font-medium capitalize text-[#667085]">{role}</div>
              </div>
            </div>

            <Button variant="secondary" size="sm" onClick={onLogout}>
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
