"use client";

import { usePathname } from "next/navigation";
import { RoleGuard } from "@/components/RoleGuard";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const allowedRoles =
    pathname?.startsWith("/admin/service-leads") || pathname?.startsWith("/admin/care-cases")
      ? ["admin", "care_coordinator"]
      : ["admin"];
  return <RoleGuard allowedRoles={allowedRoles}>{children}</RoleGuard>;
}
