import { RoleGuard } from "@/components/RoleGuard";

export default function NurseLayout({ children }: { children: React.ReactNode }) {
  return <RoleGuard allowedRoles={["nurse"]}>{children}</RoleGuard>;
}
