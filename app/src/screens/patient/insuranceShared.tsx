import React from "react";
import { Platform, Text, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { PatientAppHeader } from "../../components/PatientAppHeader";
import { AppLang } from "../../i18n";

export const INS_COLORS = {
  heroStart: "#3F1FA8",
  heroEnd: "#6D42E8",
  btnEnd: "#5B33D6",
  pageBg: "#F4F1FF",
  lightPurple: "#EDE7FF",
  text: "#1E1540",
  textSecondary: "#5B5478",
  border: "#E2DAF5",
  cardBg: "#FFFFFF",
  successBg: "#E6F4EC",
  successText: "#1B6E3C",
  warnBg: "#FFE7A8",
  warnText: "#8A5A00",
  dangerBg: "#FDE8E6",
  dangerText: "#B3261E",
};

export function formatInrFromPaise(paise?: number | null): string {
  const n = Number(paise || 0) / 100;
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function formatFileSize(bytes?: number | null): string {
  const n = Number(bytes || 0);
  if (n <= 0) return "Existing file";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatInsuranceStatusLabel(status: string): string {
  return (status || "pending")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getInsuranceStatusStyle(status: string): { bg: string; text: string } {
  const s = (status || "").toLowerCase();
  if (["verified", "approved", "received", "completed", "uploaded"].includes(s)) {
    return { bg: INS_COLORS.successBg, text: INS_COLORS.successText };
  }
  if (["rejected", "failed"].includes(s)) {
    return { bg: INS_COLORS.dangerBg, text: INS_COLORS.dangerText };
  }
  if (["paid_directly_to_patient", "not_eligible", "not_applicable"].includes(s)) {
    return { bg: INS_COLORS.lightPurple, text: INS_COLORS.btnEnd };
  }
  return { bg: INS_COLORS.warnBg, text: INS_COLORS.warnText };
}

export function InsuranceHeader({
  title,
  subtitle = "VivoQuest",
  onBack,
  lang = "en",
}: {
  title: string;
  subtitle?: string;
  onBack: () => void;
  lang?: AppLang;
}) {
  return (
    <PatientAppHeader
      title={title}
      subtitle={subtitle}
      lang={lang}
      onBack={onBack}
    />
  );
}

export interface PickedDocFile {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  fileUri?: string;
  webFile?: File;
}

export const MAX_INSURANCE_DOC_BYTES = 10 * 1024 * 1024;
export const ALLOWED_INSURANCE_MIME_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);

function normalizeMimeType(mime?: string | null, fileName?: string | null): string {
  const clean = (mime || "").toLowerCase().split(";")[0].trim();
  if (clean === "image/jpg") return "image/jpeg";
  if (ALLOWED_INSURANCE_MIME_TYPES.has(clean)) return clean;
  const lowerName = (fileName || "").toLowerCase();
  if (lowerName.endsWith(".pdf")) return "application/pdf";
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) return "image/jpeg";
  if (lowerName.endsWith(".png")) return "image/png";
  return clean;
}

export async function pickInsuranceDocumentFromPicker(): Promise<{ file?: PickedDocFile; error?: string }> {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/pdf,image/jpeg,image/png";
      input.onchange = () => {
        const f = input.files?.[0];
        if (!f) {
          resolve({});
          return;
        }
        const mime = normalizeMimeType(f.type, f.name);
        if (!ALLOWED_INSURANCE_MIME_TYPES.has(mime)) {
          resolve({ error: "Only PDF, JPEG, and PNG files are supported." });
          return;
        }
        if (f.size <= 0 || f.size > MAX_INSURANCE_DOC_BYTES) {
          resolve({ error: "File must be non-empty and smaller than 10 MB." });
          return;
        }
        resolve({
          file: {
            fileName: f.name,
            mimeType: mime,
            sizeBytes: f.size,
            webFile: f,
          },
        });
      };
      input.click();
    });
  }

  try {
    const res = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "image/jpeg", "image/png"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (res.canceled || !res.assets?.length) {
      return {};
    }
    const asset = res.assets[0];
    if (!asset.uri) {
      return { error: "Selected document could not be read." };
    }
    const mime = normalizeMimeType(asset.mimeType, asset.name);
    if (!ALLOWED_INSURANCE_MIME_TYPES.has(mime)) {
      return { error: "Only PDF, JPEG, and PNG files are supported." };
    }
    const size = Number(asset.size || 0);
    if (size > MAX_INSURANCE_DOC_BYTES) {
      return { error: "File must be smaller than 10 MB." };
    }
    return {
      file: {
        fileName: asset.name || `insurance_${Date.now()}.pdf`,
        mimeType: mime,
        sizeBytes: size,
        fileUri: asset.uri,
      },
    };
  } catch (e: unknown) {
    return { error: e instanceof Error ? e.message : "Could not open document picker." };
  }
}

export async function pickInsuranceFromGallery(): Promise<{ file?: PickedDocFile; error?: string }> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    return { error: "Media library permission is required to attach images." };
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.85,
  });
  if (res.canceled || !res.assets?.length) {
    return {};
  }
  const asset = res.assets[0];
  const mime = normalizeMimeType(asset.mimeType || "image/jpeg", asset.fileName);
  if (!ALLOWED_INSURANCE_MIME_TYPES.has(mime)) {
    return { error: "Only PDF, JPEG, and PNG files are supported." };
  }
  const size = Number(asset.fileSize || 0);
  if (size > MAX_INSURANCE_DOC_BYTES) {
    return { error: "File must be smaller than 10 MB." };
  }
  return {
    file: {
      fileName: asset.fileName || `insurance_${Date.now()}.jpg`,
      mimeType: mime,
      sizeBytes: size,
      fileUri: asset.uri,
    },
  };
}

export async function pickInsuranceFromCamera(): Promise<{ file?: PickedDocFile; error?: string }> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) {
    return { error: "Camera permission is required to capture documents." };
  }
  const res = await ImagePicker.launchCameraAsync({
    mediaTypes: ["images"],
    quality: 0.85,
  });
  if (res.canceled || !res.assets?.length) {
    return {};
  }
  const asset = res.assets[0];
  const mime = normalizeMimeType(asset.mimeType || "image/jpeg", asset.fileName);
  if (!ALLOWED_INSURANCE_MIME_TYPES.has(mime)) {
    return { error: "Only JPEG and PNG photos are supported." };
  }
  const size = Number(asset.fileSize || 0);
  if (size > MAX_INSURANCE_DOC_BYTES) {
    return { error: "Photo must be smaller than 10 MB." };
  }
  return {
    file: {
      fileName: asset.fileName || `insurance_photo_${Date.now()}.jpg`,
      mimeType: mime,
      sizeBytes: size,
      fileUri: asset.uri,
    },
  };
}

export async function openAuthorizedDocumentDownload(
  url: string,
  token: string,
  fileName = "insurance_document.pdf",
  mimeType = "application/pdf"
): Promise<void> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    const blob = await res.blob();
    const objUrl = URL.createObjectURL(blob);
    window.open(objUrl, "_blank", "noopener,noreferrer");
    return;
  }

  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_") || `ins_doc_${Date.now()}.pdf`;
  const dest = new ExpoFile(Paths.cache, `vq_tmp_${Date.now()}_${safeName}`);
  try {
    const downloaded = await ExpoFile.downloadFileAsync(url, dest, {
      headers: { Authorization: `Bearer ${token}` },
      idempotent: true,
    });
    const status = (downloaded as unknown as { status?: number }).status;
    if (typeof status === "number" && status >= 400) {
      throw new Error(`Could not download document (HTTP ${status})`);
    }
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(downloaded.uri, {
        mimeType,
        dialogTitle: fileName,
      });
    }
  } finally {
    try {
      dest.delete();
    } catch {
      // Ignore cleanup errors if already removed
    }
  }
}

export function cleanupInsuranceTempFiles(): void {
  if (Platform.OS === "web") return;
  try {
    const cacheDir = Paths.cache;
    if (cacheDir && typeof cacheDir.list === "function") {
      for (const entry of cacheDir.list()) {
        if (entry?.name?.startsWith("vq_tmp_") && typeof entry.delete === "function") {
          try {
            entry.delete();
          } catch {}
        }
      }
    }
  } catch {}
}

export async function previewLocalPickedFile(picked: PickedDocFile): Promise<void> {
  if (Platform.OS === "web" && picked.webFile && typeof window !== "undefined") {
    const objUrl = URL.createObjectURL(picked.webFile);
    window.open(objUrl, "_blank", "noopener,noreferrer");
    return;
  }
  if (picked.fileUri) {
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(picked.fileUri, {
        mimeType: picked.mimeType,
        dialogTitle: picked.fileName,
      });
    }
  }
}
