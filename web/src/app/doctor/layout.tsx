import { RoleGuard } from "@/components/RoleGuard";

export default function DoctorLayout({ children }: { children: React.ReactNode }) {
  return <RoleGuard allowedRoles={["doctor"]}>{children}</RoleGuard>;
}
