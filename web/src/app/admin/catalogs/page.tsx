"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, PackagePlus, Plus } from "lucide-react";
import AppShell from "@/components/AppShell";
import {
  Badge,
  Button,
  Card,
  Drawer,
  Input,
  PageHeader,
  Skeleton,
  Tabs,
  Toast,
} from "@/components/ui";
import { API_URL, clearSessionAndRedirect, getAdminSession } from "@/lib/adminAuth";

interface ExtraTestCatalogRow {
  id: number;
  name: string;
  unit: string;
  normal_low: number | null;
  normal_high: number | null;
  default_price: number | null;
  is_active: boolean;
  needs_clinical_review: boolean;
}

interface SupplyCatalogRow {
  id: number;
  name: string;
  unit: string;
  price: number;
  is_active: boolean;
}

export default function AdminCatalogsPage() {
  const router = useRouter();
  const [userName, setUserName] = useState("VivoQuest Admin");
  const [tab, setTab] = useState("tests");
  const [tests, setTests] = useState<ExtraTestCatalogRow[]>([]);
  const [supplies, setSupplies] = useState<SupplyCatalogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Add/Edit Extra Test drawer
  const [testDrawer, setTestDrawer] = useState<ExtraTestCatalogRow | "new" | null>(null);
  const [tName, setTName] = useState("");
  const [tUnit, setTUnit] = useState("");
  const [tLow, setTLow] = useState("");
  const [tHigh, setTHigh] = useState("");
  const [tPrice, setTPrice] = useState("");
  const [tActive, setTActive] = useState(false);

  // Add Supply drawer
  const [supplyDrawer, setSupplyDrawer] = useState(false);
  const [sName, setSName] = useState("");
  const [sUnit, setSUnit] = useState("unit");
  const [sPrice, setSPrice] = useState("");

  const [toast, setToast] = useState<{ open: boolean; msg: string; tone: "success" | "error" }>({
    open: false,
    msg: "",
    tone: "success",
  });

  const loadAll = useCallback(async (token: string) => {
    setLoading(true);
    try {
      const [tRes, sRes] = await Promise.all([
        fetch(`${API_URL}/admin/extra-test-catalog`, { headers: { Authorization: `Bearer ${token}` } }),
        fetch(`${API_URL}/admin/supply-catalog`, { headers: { Authorization: `Bearer ${token}` } }),
      ]);
      if (tRes.status === 401 || tRes.status === 403) {
        clearSessionAndRedirect(router);
        return;
      }
      if (tRes.ok) setTests(await tRes.json());
      if (sRes.ok) setSupplies(await sRes.json());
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
    loadAll(sess.token);
  }, [loadAll, router]);

  async function handleToggleActive(row: ExtraTestCatalogRow) {
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey(`toggle-${row.id}`);
    try {
      const res = await fetch(`${API_URL}/admin/extra-test-catalog/${row.id}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !row.is_active, needs_clinical_review: false }),
      });
      if (res.ok) {
        setToast({ open: true, msg: `${row.name} ${!row.is_active ? "activated" : "deactivated"}.`, tone: "success" });
        await loadAll(sess.token);
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveTest(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("save-test");
    try {
      const body = {
        name: tName.trim(),
        unit: tUnit.trim(),
        normal_low: tLow.trim() ? Number(tLow) : null,
        normal_high: tHigh.trim() ? Number(tHigh) : null,
        default_price: tPrice.trim() ? Number(tPrice) : null,
        is_active: tActive,
        needs_clinical_review: !tActive,
      };
      const isNew = testDrawer === "new";
      const url = isNew
        ? `${API_URL}/admin/extra-test-catalog`
        : `${API_URL}/admin/extra-test-catalog/${(testDrawer as ExtraTestCatalogRow).id}`;
      const res = await fetch(url, {
        method: isNew ? "POST" : "PATCH",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not save extra test.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Extra test catalog updated.", tone: "success" });
      setTestDrawer(null);
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveSupply(e: FormEvent) {
    e.preventDefault();
    if (busyKey) return;
    const sess = getAdminSession();
    if (!sess) return;
    setBusyKey("save-supply");
    try {
      const res = await fetch(`${API_URL}/admin/supply-catalog`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sess.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: sName.trim(),
          unit: sUnit.trim() || "unit",
          price: Math.max(0, Number(sPrice) || 0),
          is_active: true,
        }),
      });
      if (!res.ok) {
        setToast({ open: true, msg: "Could not create supply item.", tone: "error" });
        return;
      }
      setToast({ open: true, msg: "Supply item added.", tone: "success" });
      setSupplyDrawer(false);
      setSName("");
      setSPrice("");
      await loadAll(sess.token);
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell
      title="Clinical & Supply Catalogs"
      userName={userName}
      role="admin"
      onLogout={() => clearSessionAndRedirect(router)}
    >
      <div className="space-y-6">
        <Tabs
          activeKey={tab}
          onChange={setTab}
          tabs={[
            { key: "tests", label: `Extra Tests (${tests.length})` },
            { key: "supplies", label: `Supplies (${supplies.length})` },
          ]}
        />

        {tab === "tests" ? (
          <Card
            title="Extra Tests Catalog"
            subtitle="Seeded drafts remain inactive until reviewed and activated"
            action={
              <Button
                onClick={() => {
                  setTestDrawer("new");
                  setTName("");
                  setTUnit("");
                  setTLow("");
                  setTHigh("");
                  setTPrice("");
                  setTActive(false);
                }}
              >
                <Plus className="h-4 w-4 mr-1" />
                Add Extra Test
              </Button>
            }
          >
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : (
              <div className="space-y-2">
                {tests.map((t) => (
                  <div
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <FlaskConical className="h-4 w-4 text-[#4520B8]" />
                        <span className="font-bold text-slate-900">{t.name}</span>
                        <Badge tone={t.is_active ? "success" : "warning"}>
                          {t.is_active ? "Active" : "Draft / Inactive"}
                        </Badge>
                        {t.needs_clinical_review ? (
                          <Badge tone="danger">Needs clinical review</Badge>
                        ) : null}
                      </div>
                      <div className="text-xs text-slate-600 mt-1">
                        Unit: {t.unit || "—"} · Range:{" "}
                        {t.normal_low !== null || t.normal_high !== null
                          ? `${t.normal_low ?? "—"} – ${t.normal_high ?? "—"}`
                          : "Not configured"}
                        {t.default_price !== null ? ` · Default ₹${t.default_price}` : ""}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyKey !== null}
                        onClick={() => {
                          setTestDrawer(t);
                          setTName(t.name);
                          setTUnit(t.unit);
                          setTLow(t.normal_low !== null ? String(t.normal_low) : "");
                          setTHigh(t.normal_high !== null ? String(t.normal_high) : "");
                          setTPrice(t.default_price !== null ? String(t.default_price) : "");
                          setTActive(t.is_active);
                        }}
                      >
                        Edit Range
                      </Button>
                      <Button
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={() => handleToggleActive(t)}
                      >
                        {busyKey === `toggle-${t.id}` ? "Saving..." : t.is_active ? "Deactivate" : "Activate"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : (
          <Card
            title="Supplies Catalog"
            subtitle="Prices shown from catalog are locked for nurses"
            action={
              <Button onClick={() => setSupplyDrawer(true)}>
                <PackagePlus className="h-4 w-4 mr-1" />
                Add Supply
              </Button>
            }
          >
            {loading ? (
              <Skeleton className="h-28 w-full" />
            ) : supplies.length === 0 ? (
              <p className="text-sm text-slate-500">No supply items configured yet.</p>
            ) : (
              <div className="space-y-2">
                {supplies.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 p-3"
                  >
                    <div>
                      <div className="font-bold text-slate-900">{s.name}</div>
                      <div className="text-xs text-slate-600">
                        Unit: {s.unit} · Price: ₹{s.price}
                      </div>
                    </div>
                    <Badge tone={s.is_active ? "success" : "neutral"}>
                      {s.is_active ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}
      </div>

      <Drawer
        open={testDrawer !== null}
        title={testDrawer === "new" ? "Add Extra Test" : "Edit Extra Test"}
        onClose={() => !busyKey && setTestDrawer(null)}
      >
        <form onSubmit={handleSaveTest} className="space-y-3">
          {testDrawer === "new" ? (
            <Input label="Test Name" value={tName} onChange={(e) => setTName(e.target.value)} required />
          ) : null}
          <Input label="Unit" value={tUnit} onChange={(e) => setTUnit(e.target.value)} />
          <Input label="Normal Low" type="number" step="any" value={tLow} onChange={(e) => setTLow(e.target.value)} />
          <Input label="Normal High" type="number" step="any" value={tHigh} onChange={(e) => setTHigh(e.target.value)} />
          <Input label="Default Price (₹)" type="number" value={tPrice} onChange={(e) => setTPrice(e.target.value)} />
          <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" checked={tActive} onChange={(e) => setTActive(e.target.checked)} />
            Active for nurses
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setTestDrawer(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busyKey !== null}>
              {busyKey === "save-test" ? "Saving..." : "Save"}
            </Button>
          </div>
        </form>
      </Drawer>

      <Drawer open={supplyDrawer} title="Add Supply Item" onClose={() => !busyKey && setSupplyDrawer(false)}>
        <form onSubmit={handleSaveSupply} className="space-y-3">
          <Input label="Name" value={sName} onChange={(e) => setSName(e.target.value)} required />
          <Input label="Unit" value={sUnit} onChange={(e) => setSUnit(e.target.value)} required />
          <Input label="Price (₹)" type="number" value={sPrice} onChange={(e) => setSPrice(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" disabled={busyKey !== null} onClick={() => setSupplyDrawer(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busyKey !== null}>
              {busyKey === "save-supply" ? "Saving..." : "Save Supply"}
            </Button>
          </div>
        </form>
      </Drawer>

      <Toast
        open={toast.open}
        message={toast.msg}
        tone={toast.tone}
        onClose={() => setToast((t) => ({ ...t, open: false }))}
      />
    </AppShell>
  );
}
