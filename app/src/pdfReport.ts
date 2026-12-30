import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { API_BASE_URL } from "./config";

export async function downloadAndShareVisitReportPdf(
  token: string,
  visitId: number,
  mode: "download" | "share"
): Promise<{ fileName: string; shared: boolean }> {
  const filename = `VivoQuest_Visit_${visitId}_Report.pdf`;
  const dest = new File(Paths.cache, filename);
  const url = `${API_BASE_URL}/visits/${visitId}/report/pdf`;
  const file = await File.downloadFileAsync(url, dest, {
    headers: { Authorization: `Bearer ${token}` },
    idempotent: true,
  });
  const fileStatus = (file as unknown as { status?: number }).status;
  if (typeof fileStatus === "number" && fileStatus >= 400) {
    throw new Error(`Report PDF is not available yet (HTTP ${fileStatus})`);
  }

  const canShare = await Sharing.isAvailableAsync();
  if (mode === "share" || canShare) {
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle: `VivoQuest Visit #${visitId} Medical Report`,
    });
    return { fileName: file.name, shared: true };
  }
  return { fileName: file.name, shared: false };
}
