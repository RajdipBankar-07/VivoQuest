"use client";

import React, { useState } from "react";
import { Activity, CalendarCheck, HeartPulse, Users } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import AppShell from "@/components/AppShell";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Column,
  ConfirmDialog,
  EmptyState,
  Input,
  Modal,
  Pagination,
  SearchBox,
  Select,
  Skeleton,
  StatCard,
  StatusChip,
  Table,
  Tabs,
  Textarea,
  Toast,
} from "@/components/ui";

const SAMPLE_CHART = [
  { date: "Dec 01", systolic: 138, sugar: 142 },
  { date: "Dec 02", systolic: 132, sugar: 135 },
  { date: "Dec 03", systolic: 128, sugar: 126 },
  { date: "Dec 04", systolic: 122, sugar: 118 },
];

interface SampleRow {
  id: number;
  patient: string;
  nurse: string;
  date: string;
  status: string;
}

const SAMPLE_ROWS: SampleRow[] = [
  { id: 101, patient: "Asha Test Patient", nurse: "Nurse Priya", date: "2026-12-04", status: "COMPLETED" },
  { id: 102, patient: "Ramesh Kulkarni", nurse: "Nurse Priya", date: "2026-12-05", status: "CONFIRMED" },
  { id: 103, patient: "Meera Joshi", nurse: "Unassigned", date: "2026-12-06", status: "PROPOSED" },
  { id: 104, patient: "Suresh Patil", nurse: "Nurse Ananya", date: "2026-12-07", status: "DRAFT" },
  { id: 105, patient: "Kavita Deshmukh", nurse: "Nurse Ananya", date: "2026-12-08", status: "CANCELLED" },
];

export default function DesignSystemPreviewPage() {
  const isProd = process.env.NODE_ENV === "production";
  const [activeTab, setActiveTab] = useState("components");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toastOpen, setToastOpen] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  if (isProd) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FA] p-6">
        <Card title="Not Available">
          <p className="text-slate-600">The /design preview page is available in development only.</p>
        </Card>
      </div>
    );
  }

  const columns: Column<SampleRow>[] = [
    { key: "id", header: "Visit", render: (r) => <span className="font-semibold">#{r.id}</span> },
    {
      key: "patient",
      header: "Patient",
      render: (r) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={r.patient} size="sm" />
          <span>{r.patient}</span>
        </div>
      ),
    },
    { key: "nurse", header: "Nurse", render: (r) => r.nurse },
    { key: "date", header: "Date", render: (r) => r.date },
    { key: "status", header: "Status", render: (r) => <StatusChip status={r.status} /> },
  ];

  const filtered = SAMPLE_ROWS.filter((r) =>
    r.patient.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <AppShell
      title="Design System Preview"
      userName="Dr. Mehta"
      role="doctor"
      unreadCount={3}
      onNotificationsClick={() => setToastOpen(true)}
      onLogout={() => setToastOpen(true)}
    >
      <div className="space-y-6">
        <Tabs
          tabs={[
            { key: "components", label: "Components" },
            { key: "tables", label: "Tables & Charts" },
            { key: "states", label: "Empty & Loading States" },
          ]}
          activeKey={activeTab}
          onChange={setActiveTab}
        />

        {activeTab === "components" && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard label="Active Patients" value={24} trend="+12%" icon={<Users className="h-5 w-5" />} />
              <StatCard label="Visits Today" value={9} trend="On track" icon={<CalendarCheck className="h-5 w-5" />} />
              <StatCard label="Pending Plans" value={3} trend="-1" trendDirection="down" icon={<Activity className="h-5 w-5" />} />
              <StatCard label="Vitals Alerts" value={2} icon={<HeartPulse className="h-5 w-5" />} />
            </div>

            <Card title="Buttons & Overlays" subtitle="All interactive buttons support loading and disabled states">
              <div className="flex flex-wrap gap-3">
                <Button variant="primary">Primary Action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="danger">Danger</Button>
                <Button variant="ghost">Ghost</Button>
                <Button
                  variant="primary"
                  loading={loadingDemo}
                  loadingText="Please wait..."
                  onClick={() => {
                    setLoadingDemo(true);
                    setTimeout(() => setLoadingDemo(false), 1200);
                  }}
                >
                  Test Loading
                </Button>
                <Button variant="secondary" onClick={() => setModalOpen(true)}>
                  Open Modal
                </Button>
                <Button variant="danger" onClick={() => setConfirmOpen(true)}>
                  Confirm Dialog
                </Button>
                <Button variant="secondary" onClick={() => setToastOpen(true)}>
                  Show Toast
                </Button>
              </div>
            </Card>

            <Card title="Status Chips & Badges">
              <div className="flex flex-wrap gap-2.5">
                {[
                  "PROPOSED",
                  "NURSE_ACCEPTED",
                  "PATIENT_ACCEPTED",
                  "CONFIRMED",
                  "COMPLETED",
                  "CANCELLED",
                  "DRAFT",
                  "APPROVED",
                  "REJECTED",
                  "UNASSIGNED",
                ].map((s) => (
                  <StatusChip key={s} status={s} />
                ))}
                <Badge tone="info">Info Badge</Badge>
              </div>
            </Card>

            <Card title="Form Inputs" subtitle="Accessible labels, >= 14px text, clear focus rings">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Patient Name" placeholder="e.g., Asha Test Patient" hint="Full legal name" />
                <Select
                  label="Care Template"
                  options={[
                    { value: "general", label: "General" },
                    { value: "diabetes_heart", label: "Diabetes and heart" },
                    { value: "wound_care", label: "Wound care after surgery" },
                  ]}
                />
                <Input label="With Validation Error" defaultValue="invalid" error="Please enter a valid number" />
                <Textarea label="Clinical Note" placeholder="Enter observations..." />
              </div>
            </Card>
          </div>
        )}

        {activeTab === "tables" && (
          <div className="space-y-6">
            <Card
              title="Visits Table"
              subtitle="Sticky header with hover rows, search, and pagination"
              action={<SearchBox value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />}
            >
              <Table columns={columns} rows={filtered} rowKey={(r) => r.id} />
              <div className="mt-4">
                <Pagination page={page} totalPages={3} onPageChange={setPage} />
              </div>
            </Card>

            <Card title="Vitals Trend Chart (Recharts)" subtitle="Sample systolic BP and blood sugar trend">
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={SAMPLE_CHART}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="date" stroke="#64748B" />
                    <YAxis stroke="#64748B" />
                    <Tooltip />
                    <Line type="monotone" dataKey="systolic" stroke="#0F766E" strokeWidth={2.5} name="BP Systolic" />
                    <Line type="monotone" dataKey="sugar" stroke="#1D4ED8" strokeWidth={2.5} name="Blood Sugar" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        )}

        {activeTab === "states" && (
          <div className="grid gap-6 md:grid-cols-2">
            <Card title="Empty State">
              <EmptyState
                title="No visits scheduled yet"
                description="Once an admin creates visits from an approved care plan, they will appear here."
                action={<Button variant="primary">Create Visits</Button>}
              />
            </Card>
            <Card title="Skeleton Loader & Avatars">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <Avatar name="Asha Patient" size="sm" />
                  <Avatar name="Dr Mehta" size="md" />
                  <Avatar name="Nurse Priya" size="lg" />
                </div>
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        title="Sample Modal"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Close
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              Save Changes
            </Button>
          </>
        }
      >
        <p>This reusable modal supports keyboard focus and clean actions.</p>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        title="Revoke Family Access?"
        message="This family member will immediately lose access to visit schedules and reports."
        confirmLabel="Revoke Access"
        danger
        onConfirm={() => {
          setConfirmOpen(false);
          setToastOpen(true);
        }}
        onCancel={() => setConfirmOpen(false)}
      />

      <Toast
        open={toastOpen}
        tone="success"
        message="Action completed successfully."
        onClose={() => setToastOpen(false)}
      />
    </AppShell>
  );
}
