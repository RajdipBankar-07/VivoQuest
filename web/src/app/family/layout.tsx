import { RoleGuard } from "@/components/RoleGuard";

export default function FamilyLayout({ children }: { children: React.ReactNode }) {
  return <RoleGuard allowedRoles={["family"]}>{children}</RoleGuard>;
}
