"use client";

import React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./Button";

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export function Table<T>({
  columns,
  rows,
  rowKey,
  maxHeight = "max-h-[460px]",
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string | number;
  maxHeight?: string;
}) {
  return (
    <div className={`overflow-auto rounded-2xl border border-[#E8E3F7] bg-white ${maxHeight}`}>
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-[#F7F5FF] shadow-[inset_0_-1px_0_#E8E3F7]">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className={`px-4 py-3 text-xs font-bold uppercase tracking-wider text-[#667085] ${c.className || ""}`}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#F1EEFA] bg-white">
          {rows.map((row, idx) => (
            <tr key={rowKey(row, idx)} className="transition-colors hover:bg-[#FAF9FE]">
              {columns.map((c) => (
                <td key={c.key} className={`px-4 py-3 text-sm text-[#17143A] ${c.className || ""}`}>
                  {c.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const DataTable = Table;

export function Pagination({
  page,
  totalPages,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  onPageChange: (next: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 pt-3 text-sm text-[#667085]">
      <span>
        Page <strong className="text-[#17143A]">{page}</strong> of{" "}
        <strong className="text-[#17143A]">{Math.max(1, totalPages)}</strong>
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
