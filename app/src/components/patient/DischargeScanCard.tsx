import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Camera, Check, CheckCircle2, FileText, Image as ImageIcon } from "lucide-react-native";
import {
  acceptAllPlanVisits,
  DischargePlanSummary,
  fetchLocationCatalog,
  fetchPatientDischargePlans,
  LocationCatalog,
  uploadDischargePlan,
} from "../../api";

const MAX_BYTES = 10 * 1024 * 1024;

function statusStep(status: string): number {
  const s = (status || "").toLowerCase();
  if (s === "scheduled" || s === "approved") return 2;
  if (s === "in_review") return 1;
  return 0;
}

export function DischargeScanCard({
  token,
  patientId,
  onUpdated,
}: {
  token: string;
  patientId?: number;
  onUpdated?: () => void;
}) {
  const [plans, setPlans] = useState<DischargePlanSummary[]>([]);
  const [catalog, setCatalog] = useState<LocationCatalog>({});
  const [modalOpen, setModalOpen] = useState(false);

  const [stateVal, setStateVal] = useState("Maharashtra");
  const [cityVal, setCityVal] = useState("Mumbai");
  const [areaVal, setAreaVal] = useState("Andheri West");
  const [visitCount, setVisitCount] = useState("7");
  const [visitPattern, setVisitPattern] = useState("Once a day");
  const [consent, setConsent] = useState(false);
  const [pickedFile, setPickedFile] = useState<{
    uri: string;
    name: string;
    mime: string;
  } | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadProgressText, setUploadProgressText] = useState("");
  const [errMsg, setErrMsg] = useState("");
  const [busyAcceptId, setBusyAcceptId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [pRes, cRes] = await Promise.all([
        fetchPatientDischargePlans(token, patientId),
        fetchLocationCatalog(token),
      ]);
      setPlans(pRes);
      setCatalog(cRes);
    } catch {
      // ignore initial load errors
    }
  }, [token, patientId]);

  useEffect(() => {
    load();
  }, [load]);

  async function pickFromCameraOrGallery(source: "camera" | "gallery") {
    setErrMsg("");
    try {
      const perm =
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setErrMsg("Permission is required to access camera or gallery.");
        return;
      }
      const res =
        source === "camera"
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.85 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.85 });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      if (asset.fileSize && asset.fileSize > MAX_BYTES) {
        setErrMsg("File size must be 10 MB or less.");
        return;
      }
      setPickedFile({
        uri: asset.uri,
        name: asset.fileName || `discharge_${Date.now()}.jpg`,
        mime: asset.mimeType || "image/jpeg",
      });
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Could not select image.");
    }
  }

  async function handleUpload() {
    if (!pickedFile) {
      setErrMsg("Please capture or choose a discharge summary image.");
      return;
    }
    if (!consent) {
      setErrMsg("Please accept consent before uploading.");
      return;
    }
    setUploading(true);
    setUploadProgressText("Uploading securely...");
    setErrMsg("");
    try {
      await uploadDischargePlan(token, {
        uri: pickedFile.uri,
        fileName: pickedFile.name,
        mimeType: pickedFile.mime,
        state: stateVal,
        city: cityVal,
        area: areaVal,
        visitCount: Math.max(1, Math.min(60, Number(visitCount) || 7)),
        visitPattern: visitPattern.trim() || "Once a day",
        consentAccepted: consent,
        patientId,
      });
      setModalOpen(false);
      setPickedFile(null);
      setConsent(false);
      await load();
      onUpdated?.();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
      setUploadProgressText("");
    }
  }

  async function handleAcceptAll(planId: number) {
    setBusyAcceptId(planId);
    try {
      await acceptAllPlanVisits(token, planId);
      await load();
      onUpdated?.();
    } catch {
      // ignore
    } finally {
      setBusyAcceptId(null);
    }
  }

  const cities = Object.keys(catalog[stateVal] || { Mumbai: [], Thane: [], "Navi Mumbai": [] });
  const areas = catalog[stateVal]?.[cityVal] || ["Andheri West"];

  return (
    <View style={{ gap: 12 }}>
      <TouchableOpacity
        onPress={() => setModalOpen(true)}
        style={{
          backgroundColor: "#4520B8",
          borderRadius: 16,
          padding: 15,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
        }}
      >
        <FileText size={18} color="#FFFFFF" />
        <Text style={{ fontSize: 15, fontWeight: "700", color: "#FFFFFF" }}>
          Scan discharge summary
        </Text>
      </TouchableOpacity>

      {plans.slice(0, 3).map((p) => {
        const step = statusStep(p.status);
        return (
          <View
            key={p.id}
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 16,
              padding: 14,
              borderWidth: 1,
              borderColor: "#E4DFF5",
              gap: 10,
            }}
          >
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ fontSize: 14, fontWeight: "800", color: "#17143A" }}>
                Discharge plan #{p.id} · {p.service_city}, {p.service_area}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: "700", color: "#4520B8" }}>
                {p.visit_count} visits
              </Text>
            </View>

            <View style={{ flexDirection: "row", gap: 6 }}>
              {["Submitted", "Under review", "Visits scheduled"].map((lbl, idx) => {
                const done = idx <= step;
                return (
                  <View key={lbl} style={{ flex: 1, alignItems: "center" }}>
                    <View
                      style={{
                        height: 5,
                        width: "100%",
                        borderRadius: 4,
                        backgroundColor: done ? "#18845B" : "#E4DFF5",
                      }}
                    />
                    <Text
                      style={{
                        marginTop: 4,
                        fontSize: 10.5,
                        fontWeight: "700",
                        color: done ? "#18845B" : "#667085",
                      }}
                    >
                      {lbl}
                    </Text>
                  </View>
                );
              })}
            </View>

            {p.pending_accept_count > 0 ? (
              <TouchableOpacity
                disabled={busyAcceptId === p.id}
                onPress={() => handleAcceptAll(p.id)}
                style={{
                  backgroundColor: "#18845B",
                  borderRadius: 12,
                  paddingVertical: 10,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <CheckCircle2 size={16} color="#FFFFFF" />
                <Text style={{ fontSize: 13.5, fontWeight: "700", color: "#FFFFFF" }}>
                  {busyAcceptId === p.id
                    ? "Accepting..."
                    : `Accept all ${p.pending_accept_count} visits`}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        );
      })}

      <Modal visible={modalOpen} transparent animationType="slide" onRequestClose={() => setModalOpen(false)}>
        <View style={{ flex: 1, backgroundColor: "rgba(23,20,58,0.45)", justifyContent: "flex-end" }}>
          <ScrollView
            style={{ backgroundColor: "#FFFFFF", borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: "88%" }}
            contentContainerStyle={{ padding: 20, gap: 12 }}
          >
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#17143A" }}>
              Scan discharge summary
            </Text>
            <Text style={{ fontSize: 13, color: "#667085" }}>
              Upload a photo of your hospital discharge summary (JPG/PNG, max 10 MB). Our team will review it
              and schedule your home visits.
            </Text>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <TouchableOpacity
                onPress={() => pickFromCameraOrGallery("camera")}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D9D2EE",
                  paddingVertical: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <Camera size={16} color="#4520B8" />
                <Text style={{ fontWeight: "700", color: "#4520B8" }}>Camera</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => pickFromCameraOrGallery("gallery")}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D9D2EE",
                  paddingVertical: 12,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                }}
              >
                <ImageIcon size={16} color="#4520B8" />
                <Text style={{ fontWeight: "700", color: "#4520B8" }}>Gallery</Text>
              </TouchableOpacity>
            </View>

            {pickedFile ? (
              <View style={{ backgroundColor: "#ECFDF5", borderRadius: 10, padding: 10 }}>
                <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#18845B" }}>
                  Selected: {pickedFile.name}
                </Text>
              </View>
            ) : null}

            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#17143A" }}>City ({stateVal})</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {cities.map((c) => (
                <TouchableOpacity
                  key={c}
                  onPress={() => {
                    setCityVal(c);
                    const nextAreas = catalog[stateVal]?.[c] || [];
                    if (nextAreas.length) setAreaVal(nextAreas[0]);
                  }}
                  style={{
                    borderRadius: 20,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    backgroundColor: cityVal === c ? "#4520B8" : "#F3EFFE",
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "700", color: cityVal === c ? "#FFFFFF" : "#4520B8" }}>
                    {c}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={{ fontSize: 12.5, fontWeight: "700", color: "#17143A" }}>Area</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {areas.map((a) => (
                <TouchableOpacity
                  key={a}
                  onPress={() => setAreaVal(a)}
                  style={{
                    borderRadius: 20,
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    backgroundColor: areaVal === a ? "#4520B8" : "#FAF8FF",
                    borderWidth: 1,
                    borderColor: areaVal === a ? "#4520B8" : "#E4DFF5",
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: areaVal === a ? "#FFFFFF" : "#17143A" }}>
                    {a}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A" }}>Visits needed</Text>
                <TextInput
                  keyboardType="number-pad"
                  value={visitCount}
                  onChangeText={setVisitCount}
                  style={{
                    marginTop: 4,
                    borderWidth: 1,
                    borderColor: "#D9D2EE",
                    borderRadius: 10,
                    padding: 10,
                  }}
                />
              </View>
              <View style={{ flex: 2 }}>
                <Text style={{ fontSize: 12, fontWeight: "700", color: "#17143A" }}>Pattern</Text>
                <TextInput
                  value={visitPattern}
                  onChangeText={setVisitPattern}
                  style={{
                    marginTop: 4,
                    borderWidth: 1,
                    borderColor: "#D9D2EE",
                    borderRadius: 10,
                    padding: 10,
                  }}
                />
              </View>
            </View>

            <TouchableOpacity
              onPress={() => setConsent((v) => !v)}
              style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 4 }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 6,
                  borderWidth: 1.5,
                  borderColor: "#4520B8",
                  backgroundColor: consent ? "#4520B8" : "#FFFFFF",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {consent ? <Check size={14} color="#FFFFFF" /> : null}
              </View>
              <Text style={{ flex: 1, fontSize: 12, color: "#4B5565" }}>
                I consent to sharing this discharge summary privately with VivoQuest doctors and admins to
                schedule home nursing visits.
              </Text>
            </TouchableOpacity>

            {errMsg ? <Text style={{ fontSize: 12.5, color: "#B42318", fontWeight: "700" }}>{errMsg}</Text> : null}
            {uploading ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <ActivityIndicator color="#4520B8" />
                <Text style={{ fontSize: 12.5, color: "#4520B8", fontWeight: "700" }}>{uploadProgressText}</Text>
              </View>
            ) : null}

            <View style={{ flexDirection: "row", gap: 10, marginTop: 6 }}>
              <TouchableOpacity
                onPress={() => setModalOpen(false)}
                style={{
                  flex: 1,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: "#D9D2EE",
                  paddingVertical: 12,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#17143A" }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={uploading}
                onPress={handleUpload}
                style={{
                  flex: 2,
                  borderRadius: 12,
                  backgroundColor: "#4520B8",
                  paddingVertical: 12,
                  alignItems: "center",
                }}
              >
                <Text style={{ fontWeight: "700", color: "#FFFFFF" }}>
                  {uploading ? "Uploading..." : "Submit summary"}
                </Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
