"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  Bell,
  CalendarCheck,
  ClipboardList,
  FileText,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Percent,
  RefreshCw,
  Settings,
  ShoppingBag,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { API_URL, getAdminSession } from "@/lib/adminAuth";
import { Avatar, Badge, Button } from "./ui";

export interface NavItem {
  label: string;
  href: string;
  icon?: React.ReactNode;
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

export function VivoQuestLogo({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg
        width="32"
        height="32"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill={light ? "#FFFFFF" : "#0F766E"} />
        <path
          d="M16 8V24M8 16H24"
          stroke={light ? "#0F766E" : "#FFFFFF"}
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <span className={`text-lg font-bold tracking-tight ${light ? "text-white" : "text-slate-900"}`}>
        VivoQuest
      </span>
    </div>
  );
}

export const ROLE_NAV_CONFIG: Record<string, NavGroup[]> = {
  admin: [
    {
      group: "Dashboard",
      items: [
        { label: "Overview", href: "/admin", icon: <Home className="h-4 w-4" /> },
        { label: "Support Queue", href: "/admin/support-requests", icon: <AlertTriangle className="h-4 w-4" /> },
        { label: "Extra care requests", href: "/admin/care-requests", icon: <ClipboardList className="h-4 w-4" /> },
        { label: "Auto-Matching", href: "/admin/extra-care-requests", icon: <RefreshCw className="h-4 w-4" /> },
        { label: "Cover Requests", href: "/admin/covers", icon: <RefreshCw className="h-4 w-4" /> },
        { label: "Patients", href: "/admin/patients", icon: <Users className="h-4 w-4" /> },
        { label: "Visits & Assignment", href: "/admin/visits", icon: <CalendarCheck className="h-4 w-4" /> },
        { label: "Nurses", href: "/admin/nurses", icon: <UserCheck className="h-4 w-4" /> },
      ],
    },
    {
      group: "Commerce & Insights",
      items: [
        { label: "Catalogs", href: "/admin/catalogs", icon: <ClipboardList className="h-4 w-4" /> },
        { label: "Extra Charges", href: "/admin/extra-charges", icon: <FileText className="h-4 w-4" /> },
        { label: "Platform Fees", href: "/admin/platform-fees", icon: <Percent className="h-4 w-4" /> },
        { label: "Rate Cards", href: "/admin/rate-cards", icon: <ClipboardList className="h-4 w-4" /> },
        { label: "Refund Policy", href: "/admin/refund-policy", icon: <FileText className="h-4 w-4" /> },
        { label: "Payments", href: "/admin/payments", icon: <FileText className="h-4 w-4" /> },
        { label: "Patient Support", href: "/admin/support", icon: <MessageSquare className="h-4 w-4" /> },
        { label: "Store", href: "/admin/store", icon: <ShoppingBag className="h-4 w-4" /> },
        { label: "Reports", href: "/admin/reports", icon: <BarChart3 className="h-4 w-4" /> },
        { label: "Settings", href: "/admin/settings", icon: <Settings className="h-4 w-4" /> },
      ],
    },
  ],
  doctor: [
    {
      group: "Clinical",
      items: [
        { label: "Plan Reviews", href: "/doctor", icon: <FileText className="h-4 w-4" /> },
        { label: "My Patients", href: "/doctor/patients", icon: <Users className="h-4 w-4" /> },
      ],
    },
  ],
  nurse: [
    {
      group: "Daily Care",
      items: [
        { label: "Today", href: "/nurse", icon: <Home className="h-4 w-4" /> },
        { label: "Visits", href: "/nurse/visits", icon: <CalendarCheck className="h-4 w-4" /> },
        { label: "Patients", href: "/nurse/patients", icon: <Users className="h-4 w-4" /> },
        { label: "Alerts", href: "/nurse/alerts", icon: <Bell className="h-4 w-4" /> },
      ],
    },
  ],
  patient: [
    {
      group: "Care",
      items: [
        { label: "My Portal", href: "/patient", icon: <Home className="h-4 w-4" /> },
        { label: "Store", href: "/store", icon: <ShoppingBag className="h-4 w-4" /> },
      ],
    },
  ],
  family: [
    {
      group: "Care",
      items: [
        { label: "Family View", href: "/family", icon: <Home className="h-4 w-4" /> },
        { label: "Store", href: "/store", icon: <ShoppingBag className="h-4 w-4" /> },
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openSupportCount, setOpenSupportCount] = useState(0);
  const groups = navGroups || ROLE_NAV_CONFIG[role.toLowerCase()] || [];

  useEffect(() => {
    if (role.toLowerCase() !== "admin") return;
    const sess = getAdminSession();
    if (!sess) return;
    fetch(`${API_URL}/admin/support/threads?status=OPEN`, {
      headers: { Authorization: `Bearer ${sess.token}` },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (Array.isArray(rows)) setOpenSupportCount(rows.length);
      })
      .catch(() => {});
  }, [role, pathname]);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white px-4 py-5 border-r border-slate-200">
      <div>
        <div className="mb-6 flex items-center justify-between px-2">
          <VivoQuestLogo />
          <button
            type="button"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden cursor-pointer"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-6" aria-label="Sidebar Navigation">
          {groups.map((grp) => (
            <div key={grp.group}>
              <div className="mb-2 px-3 text-xs font-bold uppercase tracking-wider text-slate-400">
                {grp.group}
              </div>
              <ul className="space-y-1">
                {grp.items.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setDrawerOpen(false)}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition-colors ${
                          active
                            ? "bg-teal-50 text-teal-800 font-semibold"
                            : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                        }`}
                      >
                        {item.icon}
                        <span className="flex-1">{item.label}</span>
                        {item.href === "/admin/support" && openSupportCount > 0 && (
                          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-xs font-bold text-white">
                            {openSupportCount}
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

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">Signed in role</div>
        <div className="mt-1">
          <Badge tone="info" className="capitalize">
            {role}
          </Badge>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F7FA]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-in Sidebar */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw]">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Column */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-lg font-bold text-slate-900 sm:text-xl">{title}</h1>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onNotificationsClick}
              aria-label="Notifications"
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100 cursor-pointer"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                  {unreadCount}
                </span>
              )}
            </button>

            <div className="hidden items-center gap-2.5 border-l border-slate-200 pl-3 sm:flex">
              <Avatar name={userName} size="sm" />
              <div className="leading-tight">
                <div className="text-sm font-semibold text-slate-900">{userName}</div>
                <div className="text-xs font-medium capitalize text-slate-500">{role}</div>
              </div>
            </div>

            <Button variant="secondary" size="sm" onClick={onLogout}>
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto max-w-6xl p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
